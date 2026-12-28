import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseTransport, SyncService, type CloudTransport, type SyncRepository } from '../src/cloud/syncService';
import type { SyncRecord, SyncTable } from '../src/data/expenseRepository';

class FakeRepository implements SyncRepository {
  events: string[] = [];
  pending = new Map<SyncTable, SyncRecord[]>();
  remoteApplied = new Map<SyncTable, SyncRecord[]>();
  cursors = new Map<SyncTable, string>();

  async claimLocalData(userId: string) { this.events.push(`claim:${userId}`); }
  async getPendingRecords(table: SyncTable) { return this.pending.get(table) ?? []; }
  async markRecordsSynced(table: SyncTable, records: SyncRecord[]) { this.events.push(`marked:${table}:${records.length}`); }
  async getSyncCursor(_userId: string, table: SyncTable) { return this.cursors.get(table) ?? '1970-01-01T00:00:00.000Z'; }
  async setSyncCursor(_userId: string, table: SyncTable, value: string) { this.cursors.set(table, value); }
  async applyRemoteRecords(table: SyncTable, records: SyncRecord[]) { this.remoteApplied.set(table, records); }
}

class FakeTransport implements CloudTransport {
  pushes: SyncTable[] = [];
  conflicts: string[] = [];
  pulls: SyncTable[] = [];
  remote = new Map<SyncTable, SyncRecord[]>();
  failOn: SyncTable | null = null;

  async upsert(table: SyncTable, _records: SyncRecord[], conflict: string) {
    this.pushes.push(table);
    this.conflicts.push(conflict);
    if (this.failOn === table) throw new Error('network unavailable');
  }
  async pullSince(table: SyncTable) { this.pulls.push(table); return this.remote.get(table) ?? []; }
}

describe('sync service', () => {
  it('leaves guest data alone, pushes dependencies in order, then pulls only the user\'s changes', async () => {
    const repository = new FakeRepository();
    const transport = new FakeTransport();
    repository.pending.set('categories', [{ owner_id: 'user_1', id: 'category_food', updated_at: '2026-07-18T10:00:00Z' }]);
    repository.pending.set('recurring_schedules', [{ owner_id: 'user_1', id: 'schedule', updated_at: '2026-07-18T10:01:00Z' }]);
    repository.pending.set('expenses', [{ owner_id: 'user_1', id: 'expense_1', updated_at: '2026-07-18T10:02:00Z' }]);
    transport.remote.set('expenses', [{ owner_id: 'user_1', id: 'expense_1', server_updated_at: '2026-07-18T12:00:00Z' }]);

    await new SyncService(repository, transport).sync('user_1');

    assert.ok(!repository.events.some(event => event.startsWith('claim:')));
    assert.deepEqual(transport.pushes, ['categories', 'recurring_schedules', 'expenses']);
    assert.deepEqual(transport.pulls, ['categories', 'recurring_schedules', 'expenses']);
    assert.equal(repository.remoteApplied.get('expenses')?.length, 1);
    assert.equal(repository.cursors.get('expenses'), '2026-07-18T12:00:00Z');
    assert.deepEqual(transport.conflicts, ['owner_id,id', 'owner_id,id', 'owner_id,id']);
  });

  it('stops a suspended sync when the active account changes', async () => {
    const repository = new FakeRepository();
    const transport = new FakeTransport();
    let active = true;
    transport.pullSince = async () => {
      active = false;
      return [{ id: 'other-account' }];
    };
    await assert.rejects(new SyncService(repository, transport).sync('user_1', () => active), /account has changed/);
    assert.equal(repository.remoteApplied.size, 0);
    assert.equal(repository.cursors.size, 0);
  });

  it('rejects a foreign record before upload, local storage, or cursor advance', async () => {
    const repository = new FakeRepository();
    const transport = new FakeTransport();
    const foreign = [{ owner_id: 'user_2', id: 'private' }];
    const service = new SyncService(repository, transport);
    repository.pending.set('expenses', foreign);
    await assert.rejects(service.sync('user_1'), /owner/);
    assert.equal(transport.pushes.length, 0);
    repository.pending.clear();
    transport.remote.set('expenses', foreign);
    await assert.rejects(service.sync('user_1'), /owner/);
    assert.equal(repository.remoteApplied.size, 0);
    assert.equal(repository.cursors.size, 0);
  });

  it('does not mark a failed push as synced', async () => {
    const repository = new FakeRepository();
    const transport = new FakeTransport();
    repository.pending.set('expenses', [{ owner_id: 'user_1', id: 'expense_1', updated_at: '2026-07-18T10:02:00Z' }]);
    transport.failOn = 'expenses';

    await assert.rejects(() => new SyncService(repository, transport).sync('user_1'), /network unavailable/);
    assert.ok(!repository.events.some((event) => event.startsWith('marked:expenses')));
  });
});

describe('Supabase transport', () => {
  it('paginates deterministic pulls beyond the server row limit', async () => {
    const rows = Array.from({ length: 2005 }, (_, index) => ({
      id: `expense_${index.toString().padStart(4, '0')}`,
      server_updated_at: '2026-07-18T12:00:00Z',
    }));
    const ranges: Array<[number, number]> = [];
    const orderedBy: string[] = [];
    const query = {
      select: () => query,
      eq: (column: string, id: string) => {
        assert.equal(column, 'owner_id');
        assert.equal(id, 'user_1');
        return query;
      },
      gt: () => query,
      order: (column: string) => { orderedBy.push(column); return query; },
      range: async (from: number, to: number) => {
        ranges.push([from, to]);
        return { data: rows.slice(from, to + 1), error: null };
      },
    };
    const client = { from: () => query } as unknown as SupabaseClient;

    const pulled = await new SupabaseTransport(client).pullSince('expenses', '1970-01-01T00:00:00.000Z', 'user_1');

    assert.equal(pulled.length, 2005);
    assert.deepEqual(ranges, [[0, 999], [1000, 1999], [2000, 2999]]);
    assert.deepEqual(orderedBy, ['server_updated_at', 'id', 'server_updated_at', 'id', 'server_updated_at', 'id']);
  });
});
