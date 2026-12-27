import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { SQLiteDatabase } from 'expo-sqlite';
import { migrateDatabase } from '../src/data/database';
import { ExpenseRepository } from '../src/data/expenseRepository';
import { nextOccurrence } from '../src/domain/date';
import { NodeSqliteAdapter } from './helpers/nodeSqliteAdapter';

const lunch = { amountMinor: 1200, currency: 'CAD', categoryId: 'category_food', expenseDate: '2026-01-12' };

describe('SQLite expense repository', () => {
  let adapter: NodeSqliteAdapter;
  let repository: ExpenseRepository;

  beforeEach(async () => {
    adapter = new NodeSqliteAdapter();
    const database = adapter as unknown as SQLiteDatabase;
    await migrateDatabase(database);
    repository = new ExpenseRepository(database);
  });

  afterEach(() => adapter.close());

  const account = (id: string) => new ExpenseRepository(adapter as unknown as SQLiteDatabase, id);

  it('skips paused months while preserving the original billing day', async () => {
    await repository.addRecurringSchedule({ ...lunch, expenseDate: '2026-01-31', frequency: 'monthly' });
    const [plan] = (await repository.getSnapshot()).recurringSchedules;
    await repository.setSchedulePaused(plan.id, true, '2026-02-01');
    assert.equal(await repository.materializeDueRecurring('2026-03-15'), 0);
    await repository.setSchedulePaused(plan.id, false, '2026-03-15');
    assert.equal(await repository.materializeDueRecurring('2026-03-31'), 1);
    assert.deepEqual((await repository.getSnapshot()).expenses.map(e => e.expenseDate), ['2026-03-31', '2026-01-31']);
  });

  it('repairs legacy defaults without exposing custom categories to guests', async () => {
    await repository.addCategory({ name: 'Private', icon: 'P', color: '#ffffff' });
    await adapter.execAsync("UPDATE categories SET owner_id = 'old'; PRAGMA user_version = 2;");
    await migrateDatabase(adapter as unknown as SQLiteDatabase);
    assert.equal((await repository.getSnapshot()).categories.length, 7);
    assert.equal((await account('old').getSnapshot()).categories.length, 8);
    assert.equal((await account('new').getSnapshot()).categories.length, 7);
  });

  it('isolates pending writes immediately, and transfers only guest data on explicit import', async () => {
    const alice = account('alice');
    const bob = account('bob');
    await alice.addExpense(lunch);
    await alice.addGroup({ name: 'Private group', color: '#aaaaaa' });
    await alice.addCategory({ name: 'Private category', icon: 'P', color: '#aaaaaa' });
    await repository.addExpense({ ...lunch, title: 'Guest' });
    const mine = await alice.getSnapshot();
    assert.equal(mine.expenses.length, 1);
    assert.equal((await bob.getSnapshot()).expenses.length, 0);
    assert.equal((await repository.getSnapshot()).groups.length, 0);
    assert.equal((await repository.getSnapshot()).categories.length, 7);
    await assert.rejects(bob.deleteExpense(mine.expenses[0].id), /owner/);
    await assert.rejects(bob.addExpense({ ...lunch, groupId: mine.groups[0].id }), /group/);
    await assert.rejects(bob.addExpense({ ...lunch, categoryId: mine.categories.at(-1)!.id }), /category/);
    assert.equal(await bob.hasGuestData(), true);
    await bob.claimLocalData('bob');
    assert.equal(await bob.hasGuestData(), false);
    assert.equal((await bob.getPendingRecords('categories', 'bob')).length, 0);
    assert.equal((await bob.getPendingRecords('expenses', 'bob'))[0].title, 'Guest');
    assert.equal((await alice.getPendingRecords('expenses', 'alice')).length, 1);
    assert.equal((await repository.getSnapshot()).expenses.length, 0);
  });

  it('materializes only owned schedules and restores history on a new membership', async () => {
    const alice = account('alice');
    const bob = account('bob');
    await alice.addGroup({ name: 'Family', color: '#123456' });
    const groupId = (await alice.getSnapshot()).groups[0].id;
    await alice.addRecurringSchedule({ ...lunch, frequency: 'daily', groupId });
    for (const table of ['expense_groups', 'recurring_schedules', 'expenses'] as const) {
      await alice.markRecordsSynced(table, await alice.getPendingRecords(table, 'alice'));
    }
    const now = new Date().toISOString();
    await bob.setSyncCursor('bob', 'expenses', now);
    await bob.setSyncCursor('bob', 'recurring_schedules', now);
    const members = [{ group_id: groupId, user_id: 'bob', role: 'member', display_name: null, joined_at: now, updated_at: now }];
    await bob.applyRemoteRecords('group_memberships', members, 'bob');
    assert.match(await bob.getSyncCursor('bob', 'expenses'), /^1970/);
    assert.match(await bob.getSyncCursor('bob', 'recurring_schedules'), /^1970/);
    const shared = await bob.getSnapshot();
    assert.ok(shared.expenses[0].readOnly && shared.recurringSchedules[0].readOnly && shared.groups[0].readOnly);
    await assert.rejects(bob.setSchedulePaused(shared.recurringSchedules[0].id, true), /owner/);
    await assert.rejects(bob.deleteExpense(shared.expenses[0].id), /owner/);
    assert.equal(await bob.materializeDueRecurring('2026-01-13'), 0);
    assert.equal(await repository.materializeDueRecurring('2026-01-13'), 0);
    assert.equal(await alice.materializeDueRecurring('2026-01-13'), 1);
    const pending = await alice.getPendingRecords('expenses', 'alice');
    assert.equal(pending[0].id, `recurring:${shared.recurringSchedules[0].id}:2026-01-13`);
    assert.equal((await bob.getSnapshot()).expenses.length, 1);
    await bob.setSyncCursor('bob', 'expenses', now);
    await bob.applyRemoteRecords('group_memberships', members, 'bob');
    assert.equal(await bob.getSyncCursor('bob', 'expenses'), now);
    await bob.applyRemoteRecords('group_memberships', [], 'bob');
    assert.equal((await bob.getSnapshot()).groups.length, 0);
    assert.equal((await bob.getSnapshot()).expenses.length, 0);
  });

  it('does not lose pending deletions to a concurrent remote pull', async () => {
    const alice = account('alice');
    await alice.addExpense(lunch);
    const [record] = await alice.getPendingRecords('expenses', 'alice');
    await alice.deleteExpense(String(record.id));
    const [deleted] = await alice.getPendingRecords('expenses', 'alice');
    await alice.markRecordsSynced('expenses', [{ ...record, updated_at: deleted.updated_at }]);
    await alice.applyRemoteRecords('expenses', [{ ...record, updated_at: '2030-01-01T00:00:00Z' }]);
    assert.equal((await alice.getSnapshot()).expenses.length, 0);
    assert.ok((await alice.getPendingRecords('expenses', 'alice'))[0].deleted_at);
  });

  it('isolates remote category IDs from other accounts, including reserved default IDs', async () => {
    const alice = account('alice');
    const bob = account('bob');
    await alice.addCategory({ name: 'Private', icon: 'P', color: '#abcdef' });
    const [privateCategory] = await alice.getPendingRecords('categories', 'alice');
    await bob.applyRemoteRecords('categories', [{ ...privateCategory, id: 'category_food', owner_id: 'bob' }]);
    await bob.addRecurringSchedule({ ...lunch, frequency: 'weekly' });
    const [schedule] = await bob.getPendingRecords('recurring_schedules', 'bob');
    const [record] = await bob.getPendingRecords('expenses', 'bob');
    await bob.applyRemoteRecords('recurring_schedules', [{ ...schedule, id: 'remote', category_id: privateCategory.id }]);
    await bob.applyRemoteRecords('expenses', [{ ...record, id: 'remote-expense', recurring_schedule_id: 'remote', category_id: privateCategory.id }]);
    await bob.applyRemoteRecords('expenses', [{ ...record, id: 'alternate-id', recurring_schedule_id: 'remote', category_id: privateCategory.id }]);
    const snapshot = await bob.getSnapshot();
    assert.equal(snapshot.categories.find(item => item.id === 'category_food')?.name, 'Food');
    assert.equal(snapshot.expenses.length, 2);
    assert.equal(snapshot.expenses.find(item => item.id === 'alternate-id')?.categoryId, 'category_other');
    assert.equal(snapshot.recurringSchedules.find(item => item.id === 'remote')?.categoryId, 'category_other');
  });

  it('runs migrations repeatedly and seeds the default categories only once', async () => {
    await migrateDatabase(adapter as unknown as SQLiteDatabase);
    const snapshot = await repository.getSnapshot();
    assert.equal(snapshot.categories.length, 7);
    assert.deepEqual(snapshot.categories.map((category) => category.name), [
      'Bills', 'Food', 'Fun', 'Health', 'Other', 'Shopping', 'Transport',
    ]);
  });

  it('persists personal expenses, custom categories, and group ledgers', async () => {
    await repository.addCategory({ name: 'Coffee', icon: '☕', color: '#7B5B45' });
    let snapshot = await repository.getSnapshot();
    const coffee = snapshot.categories.find((category) => category.name === 'Coffee');
    assert.ok(coffee);

    await repository.addGroup({ name: 'Family', color: '#1D6B4F' });
    snapshot = await repository.getSnapshot();
    assert.equal(snapshot.groups.length, 1);

    await repository.addExpense({
      amountMinor: 525,
      currency: 'CAD',
      title: 'Latte',
      categoryId: coffee.id,
      groupId: snapshot.groups[0].id,
      expenseDate: '2026-07-18',
    });
    snapshot = await new ExpenseRepository(adapter as unknown as SQLiteDatabase).getSnapshot();
    assert.equal(snapshot.expenses.length, 1);
    assert.equal(snapshot.expenses[0].amountMinor, 525);
    assert.equal(snapshot.expenses[0].groupId, snapshot.groups[0].id);
  });

  it('materializes a recurring occurrence once and advances its schedule', async () => {
    await repository.addRecurringSchedule({
      amountMinor: 4275,
      currency: 'CAD',
      title: 'Groceries',
      categoryId: 'category_food',
      expenseDate: '2026-07-18',
      frequency: 'monthly',
    });

    let snapshot = await repository.getSnapshot();
    assert.equal(snapshot.expenses.length, 1);
    assert.equal(snapshot.recurringSchedules.length, 1);
    assert.equal(snapshot.recurringSchedules[0].nextOccurrence, nextOccurrence('2026-07-18', 'monthly', 1, '2026-07-18'));

    assert.equal(await repository.materializeDueRecurring('2026-07-18'), 0);
    snapshot = await repository.getSnapshot();
    assert.equal(snapshot.expenses.length, 1);
  });

  it('keeps failed cloud work pending until the exact version is acknowledged', async () => {
    await repository.addExpense({
      amountMinor: 1200,
      currency: 'CAD',
      title: 'Lunch',
      categoryId: 'category_food',
      expenseDate: '2026-07-18',
    });
    await repository.claimLocalData('user-1');
    const pending = await repository.getPendingRecords('expenses', 'user-1');
    assert.equal(pending.length, 1);

    await repository.markRecordsSynced('expenses', [{ ...pending[0], updated_at: 'stale-version' }]);
    assert.equal((await repository.getPendingRecords('expenses', 'user-1')).length, 1);

    await repository.markRecordsSynced('expenses', pending);
    assert.equal((await repository.getPendingRecords('expenses', 'user-1')).length, 0);
  });
});
