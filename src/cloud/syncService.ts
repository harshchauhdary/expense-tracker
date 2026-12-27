import type { SupabaseClient } from '@supabase/supabase-js';
import type { SyncRecord, SyncTable } from '../data/expenseRepository';

const PUSH_ORDER: SyncTable[] = ['categories', 'expense_groups', 'recurring_schedules', 'expenses'];
const PULL_ORDER: SyncTable[] = ['categories', 'expense_groups', 'group_memberships', 'recurring_schedules', 'expenses'];
const PULL_PAGE_SIZE = 1000;

const PULL_TIE_BREAKERS: Record<SyncTable, string[]> = {
  categories: ['owner_id', 'id'],
  expense_groups: ['id'],
  group_memberships: ['group_id', 'user_id'],
  recurring_schedules: ['id'],
  expenses: ['id'],
};

const CONFLICT_COLUMNS: Record<SyncTable, string> = {
  categories: 'owner_id,id',
  expense_groups: 'id',
  group_memberships: 'group_id,user_id',
  recurring_schedules: 'id',
  expenses: 'id',
};

export interface CloudTransport {
  upsert(table: SyncTable, records: SyncRecord[], onConflict: string): Promise<void>;
  pullSince(table: SyncTable, cursor: string): Promise<SyncRecord[]>;
}

export interface SyncRepository {
  getPendingRecords(table: SyncTable, userId: string): Promise<SyncRecord[]>;
  markRecordsSynced(table: SyncTable, records: SyncRecord[]): Promise<void>;
  getSyncCursor(userId: string, table: SyncTable): Promise<string>;
  setSyncCursor(userId: string, table: SyncTable, value: string): Promise<void>;
  applyRemoteRecords(table: SyncTable, records: SyncRecord[], userId: string): Promise<void>;
}

export class SupabaseTransport implements CloudTransport {
  constructor(private readonly client: SupabaseClient) {}

  async upsert(table: SyncTable, records: SyncRecord[], onConflict: string): Promise<void> {
    if (table === 'expenses' && onConflict === 'recurring_schedule_id,recurrence_occurrence_date') {
      // Generating an occurrence is insert-only: a second offline device
      // must not clear another device's already-synced deletion.
      const generated = records.filter(row => !row.deleted_at);
      if (generated.length) {
        const { error } = await this.client.from(table).upsert(generated, { onConflict, ignoreDuplicates: true });
        if (error) throw error;
      }
      records = records.filter(row => row.deleted_at);
      if (!records.length) return;
    }
    const { error } = await this.client.from(table).upsert(records, { onConflict });
    if (error) throw error;
  }

  async pullSince(table: SyncTable, cursor: string): Promise<SyncRecord[]> {
    const records: SyncRecord[] = [];
    let page = 0;

    while (true) {
      let query = this.client
        .from(table)
        .select('*')
        .gt('server_updated_at', cursor)
        .order('server_updated_at', { ascending: true });
      for (const column of PULL_TIE_BREAKERS[table]) {
        query = query.order(column, { ascending: true });
      }

      const from = page * PULL_PAGE_SIZE;
      const { data, error } = await query.range(from, from + PULL_PAGE_SIZE - 1);
      if (error) throw error;
      const pageRecords = (data ?? []) as SyncRecord[];
      records.push(...pageRecords);
      if (pageRecords.length < PULL_PAGE_SIZE) break;
      page += 1;
    }

    return records;
  }
}

export class SyncService {
  constructor(
    private readonly repository: SyncRepository,
    private readonly transport: CloudTransport,
  ) {}

  async sync(userId: string, isActive = () => true): Promise<void> {
    const checkAccount = () => {
      if (!isActive()) throw new Error('The active account has changed.');
    };

    for (const table of PUSH_ORDER) {
      const pending = await this.repository.getPendingRecords(table, userId);
      checkAccount();
      if (pending.length === 0) continue;
      // Old clients assigned random IDs to occurrences. Their cross-device
      // identity is the schedule/date, whereas manual expenses use the ID.
      const groups: [string, SyncRecord[]][] = table === 'expenses'
        ? [
            ['id', pending.filter(row => !row.recurring_schedule_id)],
            ['recurring_schedule_id,recurrence_occurrence_date', pending.filter(row => row.recurring_schedule_id)],
          ]
        : [[CONFLICT_COLUMNS[table], pending]];
      for (const [conflict, rows] of groups) {
        for (let offset = 0; offset < rows.length; offset += 500) {
          checkAccount();
          const batch = rows.slice(offset, offset + 500);
          await this.transport.upsert(table, batch, conflict);
          checkAccount();
          await this.repository.markRecordsSynced(table, batch);
        }
      }
    }

    for (const table of PULL_ORDER) {
      // Reference rows may become visible long after their last edit, e.g.
      // the first use of an old custom category in a newly shared expense.
      const incremental = table === 'expenses' || table === 'recurring_schedules';
      const cursor = incremental
        ? await this.repository.getSyncCursor(userId, table)
        : '1970-01-01T00:00:00.000Z';
      checkAccount();
      const remote = await this.transport.pullSince(table, cursor);
      checkAccount();
      if (remote.length === 0 && table !== 'group_memberships') continue;
      await this.repository.applyRemoteRecords(table, remote, userId);
      // Transport orders by the server timestamp, including sub-millisecond precision.
      const newestCursor = remote.at(-1)?.server_updated_at;
      if (incremental && typeof newestCursor === 'string') {
        await this.repository.setSyncCursor(userId, table, newestCursor);
      }
    }
  }
}
