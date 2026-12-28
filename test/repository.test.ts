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

  const coffee = { name: 'Coffee', icon: '☕', color: '#7B5B45' };

  it('edits only active owned categories and protects built-ins and other ledgers', async () => {
    const alice = account('alice');
    const bob = account('bob');
    await repository.addCategory(coffee);
    await alice.addCategory(coffee);
    const [initial] = await alice.getPendingRecords('categories', 'alice');
    const id = String(initial.id);
    await alice.markRecordsSynced('categories', [initial]);
    for (const other of [repository, bob]) {
      await assert.rejects(other.updateCategory(id, { ...coffee, name: 'Private' }));
      await assert.rejects(other.archiveCategory(id));
    }
    await assert.rejects(repository.archiveCategory('category_food'));
    await assert.rejects(alice.updateCategory('category_food', coffee));
    await assert.rejects(alice.addCategory({ ...coffee, name: '  cOFFee  ' }));
    await assert.rejects(alice.updateCategory(id, { ...coffee, name: 'Food' }));
    await assert.rejects(alice.updateCategory(id, { ...coffee, name: '   ' }));
    const edit = { name: 'Tea', color: '#114632', icon: '🍵' };
    await alice.updateCategory(id, edit);
    const [changed] = await alice.getPendingRecords('categories', 'alice');
    assert.deepEqual({ name: changed.name, color: changed.color, icon: changed.icon, id: changed.id }, { ...edit, id });
    await alice.markRecordsSynced('categories', [{ ...initial, updated_at: changed.updated_at }]);
    assert.equal((await alice.getPendingRecords('categories', 'alice')).length, 1);
    assert.equal((await repository.getSnapshot()).categories.at(-1)?.name, 'Coffee');
  });

  it('archives a guest category without losing historical labels or allowing new use', async () => {
    await repository.addCategory(coffee);
    const { id } = (await repository.getSnapshot()).categories.at(-1)!;
    await repository.addExpense({ ...lunch, categoryId: id });
    await repository.archiveCategory(id);
    const snapshot = await repository.getSnapshot();
    const label = snapshot.categories.find(item => item.id === snapshot.expenses[0].categoryId);
    assert.ok(label?.archived && label.name === coffee.name);
    await assert.rejects(repository.updateCategory(id, coffee));
    await assert.rejects(repository.addExpense({ ...lunch, categoryId: id }));
    await assert.rejects(repository.addRecurringSchedule({ ...lunch, frequency: 'daily', categoryId: id }));
    await repository.addCategory(coffee);
    assert.equal((await repository.getSnapshot()).categories.filter(item => !item.archived && item.name === coffee.name).length, 1);
  });

  it('atomically reassigns paused and active templates while preserving recorded occurrences', async () => {
    const alice = account('alice');
    await alice.addCategory(coffee);
    const [category] = await alice.getPendingRecords('categories', 'alice');
    const categoryId = String(category.id);
    await alice.addRecurringSchedule({ ...lunch, frequency: 'weekly', categoryId });
    const [weekly] = (await alice.getSnapshot()).recurringSchedules;
    await alice.setSchedulePaused(weekly.id, true);
    for (const table of ['categories', 'recurring_schedules'] as const) {
      await alice.markRecordsSynced(table, await alice.getPendingRecords(table, 'alice'));
    }
    await assert.rejects(alice.archiveCategory(categoryId), /replacement/);
    await alice.addRecurringSchedule({ ...lunch, frequency: 'daily', categoryId });
    const old = await alice.getPendingRecords('recurring_schedules', 'alice');
    await alice.markRecordsSynced('recurring_schedules', old);
    await repository.addCategory(coffee);
    const guest = (await repository.getSnapshot()).categories.at(-1)!;
    await assert.rejects(alice.archiveCategory(categoryId, guest.id));
    await assert.rejects(alice.archiveCategory(categoryId, categoryId));
    assert.equal((await alice.getPendingRecords('categories', 'alice')).length, 0);
    assert.equal((await alice.getPendingRecords('recurring_schedules', 'alice')).length, 0);
    await alice.archiveCategory(categoryId, 'category_food');
    const [removed] = await alice.getPendingRecords('categories', 'alice');
    assert.ok(removed.archived && removed.deleted_at);
    const updated = await alice.getPendingRecords('recurring_schedules', 'alice');
    assert.equal(updated.length, 2);
    assert.ok(updated.every(row => row.category_id === 'category_food'));
    assert.equal(updated.filter(row => row.paused).length, 1);
    await alice.markRecordsSynced('recurring_schedules', [{ ...old[0], updated_at: updated[0].updated_at }]);
    assert.equal((await alice.getPendingRecords('recurring_schedules', 'alice')).length, 2);
    assert.ok((await alice.getSnapshot()).expenses.every(item => item.categoryId === categoryId));
    assert.equal(await alice.materializeDueRecurring('2026-01-13'), 1);
    assert.equal((await alice.getSnapshot()).expenses[0].categoryId, 'category_food');
  });

  it('skips paused months while preserving the original billing day', async () => {
    await repository.addRecurringSchedule({ ...lunch, expenseDate: '2026-01-31', frequency: 'monthly' });
    const [plan] = (await repository.getSnapshot()).recurringSchedules;
    await repository.setSchedulePaused(plan.id, true, '2026-02-01');
    assert.equal(await repository.materializeDueRecurring('2026-03-15'), 0);
    await repository.setSchedulePaused(plan.id, false, '2026-03-15');
    assert.equal(await repository.materializeDueRecurring('2026-03-31'), 1);
    assert.deepEqual((await repository.getSnapshot()).expenses.map(e => e.expenseDate), ['2026-03-31', '2026-01-31']);
  });

  it('isolates pending writes immediately, and transfers only guest data on explicit import', async () => {
    const alice = account('alice');
    const bob = account('bob');
    await alice.addExpense(lunch);
    await alice.addCategory({ name: 'Private category', icon: 'P', color: '#aaaaaa' });
    await repository.addExpense({ ...lunch, title: 'Guest', sharedWithFamily: true, familyMembershipId: 'old' });
    await repository.addRecurringSchedule({ ...lunch, frequency: 'daily', sharedWithFamily: true, familyMembershipId: 'old' });
    const mine = await alice.getSnapshot();
    assert.equal(mine.expenses.length, 1);
    assert.equal((await bob.getSnapshot()).expenses.length, 0);
    assert.equal((await repository.getSnapshot()).categories.length, 7);
    await assert.rejects(bob.deleteExpense(mine.expenses[0].id), /owner/);
    await assert.rejects(bob.addExpense({ ...lunch, categoryId: mine.categories.at(-1)!.id }), /category/);
    assert.equal(await bob.hasGuestData(), true);
    await bob.claimLocalData('bob');
    assert.equal(await bob.hasGuestData(), false);
    assert.equal((await bob.getPendingRecords('categories', 'bob')).length, 0);
    const imported = await bob.getSnapshot();
    assert.ok(imported.expenses.some(item => item.title === 'Guest'));
    assert.ok(imported.expenses.every(item => !item.sharedWithFamily && !item.familyMembershipId));
    assert.equal(imported.recurringSchedules[0].sharedWithFamily, false);
    assert.equal(imported.recurringSchedules[0].familyMembershipId, null);
    assert.equal((await alice.getPendingRecords('expenses', 'alice')).length, 1);
    assert.equal((await repository.getSnapshot()).expenses.length, 0);
  });

  it('shares only explicitly selected occurrences and applies schedule changes to future dates', async () => {
    const alice = account('alice');
    const bob = account('bob');
    await alice.addRecurringSchedule({ ...lunch, frequency: 'daily', sharedWithFamily: true, familyMembershipId: 'first' });
    const { expenses: [original], recurringSchedules: [plan] } = await alice.getSnapshot();
    assert.equal(original.familyMembershipId, 'first');
    assert.ok(plan.sharedWithFamily && original.sharedWithFamily);
    await assert.rejects(bob.setScheduleShared(plan.id, true, 'someone-else'), /owner/);
    await assert.rejects(bob.setExpenseShared(original.id, true, 'someone-else'), /owner/);
    await assert.rejects(alice.setExpenseShared(original.id, true), /family/);
    assert.equal(await bob.materializeDueRecurring('2026-01-13'), 0);
    assert.equal((await bob.getSnapshot()).expenses.length, 0);
    await alice.setScheduleShared(plan.id, false);
    assert.equal(await alice.materializeDueRecurring('2026-01-13'), 1);
    const { expenses: [second, first] } = await alice.getSnapshot();
    assert.equal(second.id, `recurring:${plan.id}:2026-01-13`);
    assert.equal(second.sharedWithFamily, false);
    assert.equal(first.sharedWithFamily, true);
    await alice.setExpenseShared(first.id, false);
    await alice.setScheduleShared(plan.id, true, 'second');
    await alice.materializeDueRecurring('2026-01-14');
    assert.deepEqual((await alice.getSnapshot()).expenses.map(item => item.familyMembershipId), ['second', null, null]);
    await alice.deleteExpense(first.id);
    await assert.rejects(alice.setExpenseShared(first.id, true, 'second'), /owner/);
  });

  it('keeps a visibility edit pending during sync and accepts a server-side privacy reset', async () => {
    const alice = account('alice');
    await alice.addExpense(lunch);
    const [privateRow] = await alice.getPendingRecords('expenses', 'alice');
    assert.equal(privateRow.shared_with_family, false);
    await alice.setExpenseShared(String(privateRow.id), true, 'first');
    const [shared] = await alice.getPendingRecords('expenses', 'alice');
    assert.equal(shared.shared_with_family, true);
    assert.equal(shared.family_membership_id, 'first');
    await alice.markRecordsSynced('expenses', [{ ...privateRow, updated_at: shared.updated_at }]);
    await alice.applyRemoteRecords('expenses', [privateRow]);
    assert.equal((await alice.getSnapshot()).expenses[0].syncStatus, 'pending');
    await alice.markRecordsSynced('expenses', [shared]);
    await alice.applyRemoteRecords('expenses', [privateRow]);
    assert.equal((await alice.getSnapshot()).expenses[0].sharedWithFamily, false);
  });

  it('distinguishes automatic schedule advancement from explicit privacy changes', async () => {
    const alice = account('alice');
    await alice.addRecurringSchedule({ ...lunch, frequency: 'weekly' });
    const [initial] = await alice.getPendingRecords('recurring_schedules', 'alice');
    assert.equal(initial.shared_with_family, false);
    await alice.materializeDueRecurring('2026-01-19');
    const [advanced] = await alice.getPendingRecords('recurring_schedules', 'alice');
    assert.equal(advanced.updated_at, initial.updated_at);
    await alice.markRecordsSynced('recurring_schedules', [initial]);
    await alice.setScheduleShared(String(initial.id), true, 'current');
    const [changed] = await alice.getPendingRecords('recurring_schedules', 'alice');
    assert.ok(Date.parse(String(changed.updated_at)) > Date.parse(String(initial.updated_at)));
    await alice.markRecordsSynced('recurring_schedules', [{ ...advanced, updated_at: changed.updated_at }]);
    assert.equal((await alice.getPendingRecords('recurring_schedules', 'alice')).length, 1);

    const [generated] = await alice.getPendingRecords('expenses', 'alice');
    assert.equal(generated.created_at, generated.updated_at);
    await alice.setExpenseShared(String(generated.id), true, 'current');
    const edited = (await alice.getPendingRecords('expenses', 'alice')).find(row => row.id === generated.id)!;
    assert.notEqual(edited.updated_at, edited.created_at);
  });

  it('round-trips signed-in sharing settings without storing anyone else’s records', async () => {
    const alice = account('alice');
    await alice.addRecurringSchedule({ ...lunch, frequency: 'weekly', sharedWithFamily: true, familyMembershipId: 'member' });
    const [schedule] = await alice.getPendingRecords('recurring_schedules', 'alice');
    const [expense] = await alice.getPendingRecords('expenses', 'alice');
    assert.equal(schedule.shared_with_family, true);
    assert.equal(expense.shared_with_family, true);
    const otherDevice = new NodeSqliteAdapter();
    try {
      const db = otherDevice as unknown as SQLiteDatabase;
      await migrateDatabase(db);
      const restored = new ExpenseRepository(db, 'alice');
      await restored.applyRemoteRecords('recurring_schedules', [schedule]);
      await restored.applyRemoteRecords('expenses', [expense]);
      const snapshot = await restored.getSnapshot();
      assert.equal(snapshot.expenses[0].familyMembershipId, 'member');
      assert.equal(snapshot.recurringSchedules[0].familyMembershipId, 'member');
      await assert.rejects(restored.applyRemoteRecords('expenses', [{ ...expense, owner_id: 'bob' }]), /owner/);
      await assert.rejects(restored.getPendingRecords('expenses', 'bob'), /account/);
    } finally {
      otherDevice.close();
    }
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

  it('persists private expenses and custom categories', async () => {
    await repository.addCategory({ name: 'Coffee', icon: '☕', color: '#7B5B45' });
    let snapshot = await repository.getSnapshot();
    const coffee = snapshot.categories.find((category) => category.name === 'Coffee');
    assert.ok(coffee);

    await repository.addExpense({
      amountMinor: 525,
      currency: 'CAD',
      title: 'Latte',
      categoryId: coffee.id,
      expenseDate: '2026-07-18',
    });
    snapshot = await new ExpenseRepository(adapter as unknown as SQLiteDatabase).getSnapshot();
    assert.equal(snapshot.expenses.length, 1);
    assert.equal(snapshot.expenses[0].amountMinor, 525);
    assert.equal(snapshot.expenses[0].sharedWithFamily, false);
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
    repository = account('user-1');
    await repository.claimLocalData('user-1');
    const pending = await repository.getPendingRecords('expenses', 'user-1');
    assert.equal(pending.length, 1);

    await repository.markRecordsSynced('expenses', [{ ...pending[0], updated_at: 'stale-version' }]);
    assert.equal((await repository.getPendingRecords('expenses', 'user-1')).length, 1);

    await repository.markRecordsSynced('expenses', pending);
    assert.equal((await repository.getPendingRecords('expenses', 'user-1')).length, 0);
  });
});
