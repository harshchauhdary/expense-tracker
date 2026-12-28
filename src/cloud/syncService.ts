import type { SupabaseClient } from '@supabase/supabase-js';
import type { SyncRecord, SyncTable } from '../data/expenseRepository';

// Push and pull dependencies before the records that reference them.
// Generated expenses use deterministic IDs; the server preserves existing
// occurrences on retries while accepting explicit visibility changes.
const TABLES: SyncTable[] = ['categories', 'recurring_schedules', 'expenses'];
const PULL_PAGE_SIZE = 1000;

export interface CloudTransport {
  upsert(table: SyncTable, records: SyncRecord[], onConflict: string): Promise<void>;
  pullSince(table: SyncTable, cursor: string, userId: string): Promise<SyncRecord[]>;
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
    const { error } = await this.client.from(table).upsert(records, { onConflict });
    if (error) throw error;
  }

  async pullSince(table: SyncTable, cursor: string, userId: string): Promise<SyncRecord[]> {
    const records: SyncRecord[] = [];
    let page = 0;

    while (true) {
      const query = this.client
        .from(table)
        .select('*')
        .eq('owner_id', userId)
        .gt('server_updated_at', cursor)
        .order('server_updated_at', { ascending: true })
        .order('id', { ascending: true });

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

    for (const table of TABLES) {
      const pending = await this.repository.getPendingRecords(table, userId);
      checkAccount();
      for (let offset = 0; offset < pending.length; offset += 500) {
        checkAccount();
        const batch = pending.slice(offset, offset + 500);
        if (batch.some(row => row.owner_id !== userId)) throw new Error('Unexpected owner in personal sync.');
        await this.transport.upsert(table, batch, 'owner_id,id');
        checkAccount();
        await this.repository.markRecordsSynced(table, batch);
      }
    }

    for (const table of TABLES) {
      const cursor = await this.repository.getSyncCursor(userId, table);
      checkAccount();
      const remote = await this.transport.pullSince(table, cursor, userId);
      checkAccount();
      if (remote.length === 0) continue;
      if (remote.some(row => row.owner_id !== userId)) throw new Error('Unexpected owner in personal sync.');
      await this.repository.applyRemoteRecords(table, remote, userId);
      // Transport orders by the server timestamp, including sub-millisecond precision.
      const newestCursor = remote.at(-1)?.server_updated_at;
      if (typeof newestCursor === 'string') {
        await this.repository.setSyncCursor(userId, table, newestCursor);
      }
    }
  }
}
