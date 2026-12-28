import type { SQLiteDatabase } from 'expo-sqlite';
import { fromDateKey, nextOccurrence, toDateKey } from '../domain/date';
import { serializeWrite, withWriteTransaction } from './transactions';
import type {
  AddCategoryInput,
  AddExpenseInput,
  AddGroupInput,
  AddRecurringScheduleInput,
  Category,
  Expense,
  ExpenseGroup,
  ExpenseSnapshot,
  RecurringSchedule,
  RecurrenceFrequency,
  SyncStatus,
} from '../domain/models';

interface CategoryRow {
  id: string;
  name: string;
  icon: string;
  color: string;
  is_default: number;
  archived: number;
  sync_status: SyncStatus;
  owner_id: string | null;
}

interface ExpenseRow {
  id: string;
  amount_minor: number;
  currency: string;
  title: string | null;
  category_id: string;
  group_id: string | null;
  expense_date: string;
  recurring_schedule_id: string | null;
  created_at: string;
  sync_status: SyncStatus;
  owner_id: string | null;
}

interface GroupRow {
  role: ExpenseGroup['role'] | null;
  id: string;
  name: string;
  color: string;
  member_count: number;
  sync_status: SyncStatus;
  owner_id: string | null;
}

export type SyncTable = 'categories' | 'expense_groups' | 'group_memberships' | 'recurring_schedules' | 'expenses';
export type SyncRecord = Record<string, string | number | boolean | null>;

// A tombstone may be the last use of a shared category; its owner can then
// become the only person allowed to pull that category. Never match an
// inaccessible category by ID alone against another account's private data.
const REMOTE_CATEGORY = `COALESCE((
  SELECT id FROM categories WHERE id = ? AND (is_default = 1 OR owner_id = ?)
), 'category_other')`;

interface RecurringRow {
  id: string;
  amount_minor: number;
  currency: string;
  title: string | null;
  category_id: string;
  group_id: string | null;
  frequency: RecurrenceFrequency;
  interval_count: number;
  start_date: string;
  next_occurrence: string;
  end_date: string | null;
  paused: number;
  sync_status: SyncStatus;
  owner_id: string | null;
}

function createId(prefix: string): string {
  const randomUUID = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  return randomUUID ? randomUUID() : `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

function mapCategory(row: CategoryRow, userId: string | null): Category {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    color: row.color,
    isDefault: row.is_default === 1,
    archived: row.archived === 1,
    syncStatus: row.sync_status,
    readOnly: !row.is_default && row.owner_id !== userId,
  };
}

function mapExpense(row: ExpenseRow, userId: string | null): Expense {
  return {
    id: row.id,
    amountMinor: row.amount_minor,
    currency: row.currency,
    title: row.title,
    categoryId: row.category_id,
    groupId: row.group_id,
    expenseDate: row.expense_date,
    recurringScheduleId: row.recurring_schedule_id,
    createdAt: row.created_at,
    syncStatus: row.sync_status,
    readOnly: row.owner_id !== userId,
  };
}

function mapGroup(row: GroupRow, userId: string | null): ExpenseGroup {
  const role = row.owner_id === userId ? 'owner' : row.role === 'admin' ? 'admin' : 'member';
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    memberCount: row.member_count,
    syncStatus: row.sync_status,
    role,
    readOnly: role === 'member',
  };
}

function mapRecurring(row: RecurringRow, userId: string | null): RecurringSchedule {
  return {
    id: row.id,
    amountMinor: row.amount_minor,
    currency: row.currency,
    title: row.title,
    categoryId: row.category_id,
    groupId: row.group_id,
    frequency: row.frequency,
    intervalCount: row.interval_count,
    startDate: row.start_date,
    nextOccurrence: row.next_occurrence,
    endDate: row.end_date,
    paused: row.paused === 1,
    syncStatus: row.sync_status,
    readOnly: row.owner_id !== userId,
  };
}

export class ExpenseRepository {
  constructor(private readonly db: SQLiteDatabase, private readonly owner: string | null = null) {}

  async getSnapshot(userId: string | null = this.owner): Promise<ExpenseSnapshot> {
    // A shared ledger grants read access to published rows, never to another
    // account's offline edits or to guest rows awaiting explicit import.
    const sharedGroups = 'SELECT group_id FROM group_memberships WHERE user_id = ?';
    const visibleRecord = `(owner_id IS ? OR (
      owner_id IS NOT NULL AND sync_status = 'synced' AND group_id IN (${sharedGroups})
    ))`;
    const sharedCategory = (source: 'expenses' | 'recurring_schedules') => `EXISTS (
      SELECT 1 FROM ${source} r WHERE r.category_id = categories.id AND r.owner_id = categories.owner_id
      AND r.deleted_at IS NULL AND r.sync_status = 'synced' AND r.group_id IN (${sharedGroups})
    )`;
    const [categoryRows, expenseRows, groupRows, recurringRows] = await Promise.all([
      this.db.getAllAsync<CategoryRow>(
        // Archived labels still describe past expenses, including shared ones.
        `SELECT * FROM categories WHERE is_default = 1 OR owner_id IS ? OR (
          sync_status = 'synced' AND (${sharedCategory('expenses')} OR ${sharedCategory('recurring_schedules')})
        ) ORDER BY is_default DESC, name`,
        userId, userId, userId,
      ),
      this.db.getAllAsync<ExpenseRow>(
        `SELECT * FROM expenses WHERE deleted_at IS NULL AND ${visibleRecord} ORDER BY expense_date DESC, created_at DESC`,
        userId, userId,
      ),
      this.db.getAllAsync<GroupRow>(
        `SELECT *, (SELECT role FROM group_memberships WHERE group_id = expense_groups.id AND user_id = ?) AS role
         FROM expense_groups WHERE deleted_at IS NULL AND (
          owner_id IS ? OR (sync_status = 'synced' AND id IN (${sharedGroups}))
        ) ORDER BY created_at DESC`,
        userId, userId, userId,
      ),
      this.db.getAllAsync<RecurringRow>(
        `SELECT * FROM recurring_schedules WHERE deleted_at IS NULL AND ${visibleRecord} ORDER BY next_occurrence, created_at DESC`,
        userId, userId,
      ),
    ]);

    return {
      categories: categoryRows.map(row => mapCategory(row, userId)),
      expenses: expenseRows.map(row => mapExpense(row, userId)),
      groups: groupRows.map(row => mapGroup(row, userId)),
      recurringSchedules: recurringRows.map(row => mapRecurring(row, userId)),
    };
  }

  private async requireAvailableCategory(db: SQLiteDatabase, id: string): Promise<void> {
    const category = await db.getFirstAsync(
      'SELECT id FROM categories WHERE id = ? AND archived = 0 AND (owner_id IS ? OR is_default = 1)',
      id, this.owner,
    );
    if (!category) throw new Error('Choose an available category.');
  }

  private async validateExpense(db: SQLiteDatabase, input: AddExpenseInput): Promise<void> {
    fromDateKey(input.expenseDate);
    if (!/^[A-Z]{3}$/.test(input.currency)) throw new Error('Choose a valid currency.');
    if ((input.title?.trim().length ?? 0) > 80) throw new Error('Use a title of up to 80 characters.');
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 || input.amountMinor > 2_147_483_647) {
      throw new Error('Enter an amount between $0.01 and $21,474,836.47.');
    }
    await this.requireAvailableCategory(db, input.categoryId);
    if (input.groupId != null) {
      const group = await db.getFirstAsync(
        `SELECT id FROM expense_groups WHERE id = ? AND deleted_at IS NULL AND
          (owner_id IS ? OR id IN (SELECT group_id FROM group_memberships WHERE user_id = ?))`,
        input.groupId, this.owner, this.owner,
      );
      if (!group) throw new Error('This group is no longer available.');
    }
  }

  async addExpense(input: AddExpenseInput): Promise<void> {
    const now = new Date().toISOString();
    await withWriteTransaction(this.db, async transaction => {
      await this.validateExpense(transaction, input);
      await transaction.runAsync(
        `INSERT INTO expenses
          (id, amount_minor, currency, title, category_id, group_id, expense_date,
           recurring_schedule_id, recurrence_occurrence_date, created_at, updated_at, owner_id, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, 'pending')`,
        createId('expense'),
        input.amountMinor,
        input.currency,
        input.title?.trim() || null,
        input.categoryId,
        input.groupId ?? null,
        input.expenseDate,
        now,
        now,
        this.owner,
      );
    });
  }

  async addRecurringSchedule(input: AddRecurringScheduleInput): Promise<void> {
    const now = new Date().toISOString();
    const id = createId('recurring');
    if (input.endDate) {
      fromDateKey(input.endDate);
      if (input.endDate < input.expenseDate) throw new Error('End date must not precede start date.');
    }
    await withWriteTransaction(this.db, async transaction => {
      await this.validateExpense(transaction, input);
      await transaction.runAsync(
        `INSERT INTO recurring_schedules
          (id, amount_minor, currency, title, category_id, group_id, frequency, interval_count,
           start_date, next_occurrence, end_date, paused, created_at, updated_at, owner_id, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'pending')`,
        id,
        input.amountMinor,
        input.currency,
        input.title?.trim() || null,
        input.categoryId,
        input.groupId ?? null,
        input.frequency,
        input.intervalCount ?? 1,
        input.expenseDate,
        input.expenseDate,
        input.endDate ?? null,
        now,
        now,
        this.owner,
      );
    });
    if (input.expenseDate <= toDateKey(new Date())) await this.materializeDueRecurring(input.expenseDate);
  }

  async addCategory(input: AddCategoryInput): Promise<void> {
    await this.saveCategory(input);
  }

  async updateCategory(id: string, input: AddCategoryInput): Promise<void> {
    await this.saveCategory(input, id);
  }

  private async saveCategory(input: AddCategoryInput, id?: string): Promise<void> {
    const name = input.name.trim();
    if (!name || name.length > 40) throw new Error('Use a category name of 1–40 characters.');
    await withWriteTransaction(this.db, async transaction => {
      const existing = await transaction.getAllAsync<{ name: string }>(
        `SELECT name FROM categories WHERE archived = 0 AND (owner_id IS ? OR is_default = 1) AND id IS NOT ?`,
        this.owner, id ?? null,
      );
      if (existing.some(item => item.name.toLowerCase() === name.toLowerCase())) {
        throw new Error('You already have a category with this name.');
      }
      const now = new Date().toISOString();
      if (id === undefined) {
        await transaction.runAsync(
          `INSERT INTO categories
            (id, name, icon, color, is_default, archived, created_at, updated_at, owner_id, sync_status)
           VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, 'pending')`,
          createId('category'), name, input.icon, input.color, now, now, this.owner,
        );
      } else {
        const result = await transaction.runAsync(
          `UPDATE categories SET name = ?, icon = ?, color = ?, updated_at = ?, sync_status = 'pending'
           WHERE id = ? AND owner_id IS ? AND is_default = 0 AND archived = 0`,
          name, input.icon, input.color, now, id, this.owner,
        );
        if (!result.changes) throw new Error('Choose one of your custom categories.');
      }
    });
  }

  async archiveCategory(id: string, replacementId?: string): Promise<void> {
    await withWriteTransaction(this.db, async transaction => {
      const now = new Date().toISOString();
      const result = await transaction.runAsync(
        `UPDATE categories SET archived = 1, updated_at = ?, sync_status = 'pending'
         WHERE id = ? AND owner_id IS ? AND is_default = 0 AND archived = 0`,
        now, id, this.owner,
      );
      if (!result.changes) throw new Error('Choose one of your custom categories.');

      // Paused schedules may resume later. Only change the template, never
      // occurrences that have already been recorded.
      const affected = 'category_id = ? AND owner_id IS ? AND deleted_at IS NULL';
      const schedule = await transaction.getFirstAsync(
        `SELECT id FROM recurring_schedules WHERE ${affected} LIMIT 1`, id, this.owner,
      );
      if (!schedule) return;
      if (!replacementId) throw new Error('Choose a replacement for recurring expenses.');
      await this.requireAvailableCategory(transaction, replacementId);
      await transaction.runAsync(
        `UPDATE recurring_schedules SET category_id = ?, updated_at = ?, sync_status = 'pending' WHERE ${affected}`,
        replacementId, now, id, this.owner,
      );
    });
  }

  async addGroup(input: AddGroupInput): Promise<void> {
    const now = new Date().toISOString();
    if (!input.name.trim() || input.name.trim().length > 60) throw new Error('Use a group name of 1–60 characters.');
    await serializeWrite(this.db, () => this.db.runAsync(
      `INSERT INTO expense_groups
        (id, name, color, member_count, created_at, updated_at, owner_id, sync_status)
       VALUES (?, ?, ?, 1, ?, ?, ?, 'pending')`,
      createId('group'),
      input.name.trim(),
      input.color,
      now,
      now,
      this.owner,
    ));
  }

  async setSchedulePaused(id: string, paused: boolean, today = toDateKey(new Date())): Promise<void> {
    await withWriteTransaction(this.db, async transaction => {
      const schedule = await transaction.getFirstAsync<RecurringRow>(
        'SELECT * FROM recurring_schedules WHERE id = ? AND deleted_at IS NULL AND owner_id IS ?',
        id, this.owner,
      );
      if (!schedule) throw new Error('Only the owner can change this record.');
      // Skip dates that passed during the pause, keeping the original anchor.
      let next = schedule.next_occurrence;
      if (schedule.paused && !paused) {
        while (next < today) {
          next = nextOccurrence(next, schedule.frequency, schedule.interval_count, schedule.start_date);
        }
      }
      await transaction.runAsync(
        `UPDATE recurring_schedules SET paused = ?, next_occurrence = ?, updated_at = ?,
         sync_status = 'pending' WHERE id = ? AND owner_id IS ?`,
        paused ? 1 : 0, next, new Date().toISOString(), id, this.owner,
      );
    });
  }

  async deleteExpense(id: string): Promise<void> {
    const now = new Date().toISOString();
    const result = await serializeWrite(this.db, () => this.db.runAsync(
      `UPDATE expenses SET deleted_at = ?, updated_at = ?, sync_status = 'pending' WHERE id = ? AND deleted_at IS NULL AND owner_id IS ?`,
      now,
      now,
      id,
      this.owner,
    ));
    if (!result.changes) throw new Error('Only the owner can change this record.');
  }

  async materializeDueRecurring(today = toDateKey(new Date())): Promise<number> {
    let created = 0;
    await withWriteTransaction(this.db, async (transaction) => {
      const dueRows = await transaction.getAllAsync<RecurringRow>(
        `SELECT * FROM recurring_schedules
         WHERE owner_id IS ? AND paused = 0 AND deleted_at IS NULL AND next_occurrence <= ?
           AND (end_date IS NULL OR next_occurrence <= end_date)
         ORDER BY next_occurrence`,
        this.owner, today,
      );
      for (const schedule of dueRows) {
        let occurrence = schedule.next_occurrence;
        let processedForSchedule = 0;
        while (
          occurrence <= today &&
          (!schedule.end_date || occurrence <= schedule.end_date) &&
          processedForSchedule < 366
        ) {
          const now = new Date().toISOString();
          const result = await transaction.runAsync(
            `INSERT INTO expenses
              (id, amount_minor, currency, title, category_id, group_id, expense_date,
               recurring_schedule_id, recurrence_occurrence_date, created_at, updated_at, owner_id, sync_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
             ON CONFLICT(recurring_schedule_id, recurrence_occurrence_date) DO NOTHING`,
            `recurring:${schedule.id}:${occurrence}`,
            schedule.amount_minor,
            schedule.currency,
            schedule.title,
            schedule.category_id,
            schedule.group_id,
            occurrence,
            schedule.id,
            occurrence,
            now,
            now,
            this.owner,
          );
          created += result.changes;
          processedForSchedule += 1;
          occurrence = nextOccurrence(
            occurrence,
            schedule.frequency,
            schedule.interval_count,
            schedule.start_date,
          );
        }

        await transaction.runAsync(
          `UPDATE recurring_schedules
           SET next_occurrence = ?, updated_at = ?, sync_status = 'pending'
           WHERE id = ?`,
          occurrence,
          new Date().toISOString(),
          schedule.id,
        );
      }
    });

    return created;
  }

  async hasGuestData(): Promise<boolean> {
    const row = await this.db.getFirstAsync<{ present: number }>(
      `SELECT
        EXISTS(SELECT 1 FROM categories WHERE owner_id IS NULL AND is_default = 0 AND archived = 0) OR
        EXISTS(SELECT 1 FROM expense_groups WHERE owner_id IS NULL AND deleted_at IS NULL) OR
        EXISTS(SELECT 1 FROM expenses WHERE owner_id IS NULL AND deleted_at IS NULL) OR
        EXISTS(SELECT 1 FROM recurring_schedules WHERE owner_id IS NULL AND deleted_at IS NULL)
        AS present`,
    );
    return !!row?.present;
  }

  async claimLocalData(userId: string): Promise<void> {
    await withWriteTransaction(this.db, async (transaction) => {
      await transaction.runAsync(
        `UPDATE categories SET owner_id = ?, sync_status = 'pending' WHERE owner_id IS NULL AND is_default = 0`,
        userId,
      );
      await transaction.runAsync(
        `UPDATE expense_groups SET owner_id = ?, sync_status = 'pending' WHERE owner_id IS NULL`,
        userId,
      );
      await transaction.runAsync(
        `UPDATE recurring_schedules SET owner_id = ?, sync_status = 'pending' WHERE owner_id IS NULL`,
        userId,
      );
      await transaction.runAsync(
        `UPDATE expenses SET owner_id = ?, sync_status = 'pending' WHERE owner_id IS NULL AND deleted_at IS NULL`,
        userId,
      );
    });
  }

  async getPendingRecords(table: SyncTable, userId: string): Promise<SyncRecord[]> {
    if (table === 'categories') {
      const rows = await this.db.getAllAsync<SyncRecord>(
        `SELECT owner_id, id, name, icon, color, is_default, archived,
                created_at, updated_at
         FROM categories WHERE owner_id = ? AND sync_status = 'pending'`,
        userId,
      );
      return rows.map((row) => ({
        ...row,
        is_default: row.is_default === 1,
        archived: row.archived === 1,
        deleted_at: row.archived === 1 ? row.updated_at : null,
      }));
    }

    if (table === 'expense_groups') {
      return this.db.getAllAsync<SyncRecord>(
        `SELECT owner_id, id, name, color, created_at, updated_at, deleted_at
         FROM expense_groups WHERE owner_id = ? AND sync_status = 'pending'`,
        userId,
      );
    }

    if (table === 'recurring_schedules') {
      const rows = await this.db.getAllAsync<SyncRecord>(
        `SELECT owner_id, id, amount_minor, currency, title, category_id, group_id,
                frequency, interval_count, start_date, next_occurrence, end_date,
                paused, created_at, updated_at, deleted_at
         FROM recurring_schedules WHERE owner_id = ? AND sync_status = 'pending'`,
        userId,
      );
      return rows.map((row) => ({ ...row, paused: row.paused === 1 }));
    }

    if (table === 'expenses') {
      return this.db.getAllAsync<SyncRecord>(
        `SELECT owner_id, id, amount_minor, currency, title, category_id, group_id,
                expense_date, recurring_schedule_id, recurrence_occurrence_date,
                created_at, updated_at, deleted_at
         FROM expenses WHERE owner_id = ? AND sync_status = 'pending'`,
        userId,
      );
    }

    return [];
  }

  async markRecordsSynced(table: SyncTable, records: SyncRecord[]): Promise<void> {
    if (table === 'group_memberships' || records.length === 0) return;
    await withWriteTransaction(this.db, async (transaction) => {
      for (const record of records) {
        // A second local edit can share the same millisecond as the upload.
        const version = table === 'expenses'
          ? { sql: 'AND deleted_at IS ?', args: [record.deleted_at] }
          : table === 'recurring_schedules'
            ? { sql: 'AND paused = ? AND next_occurrence = ? AND category_id = ?',
                args: [record.paused ? 1 : 0, record.next_occurrence, record.category_id] }
            : table === 'categories'
              ? { sql: 'AND name = ? AND icon = ? AND color = ? AND archived = ?',
                  args: [record.name, record.icon, record.color, record.archived ? 1 : 0] }
              : { sql: '', args: [] };
        await transaction.runAsync(
          `UPDATE ${table} SET sync_status = 'synced' WHERE id = ? AND updated_at = ? AND owner_id = ? ${version.sql}`,
          String(record.id),
          String(record.updated_at),
          String(record.owner_id),
          ...version.args,
        );
      }
    });
  }

  async getSyncCursor(userId: string, table: SyncTable): Promise<string> {
    const row = await this.db.getFirstAsync<{ value: string }>(
      'SELECT value FROM sync_state WHERE key = ?',
      `cursor:${userId}:${table}`,
    );
    return row?.value ?? '1970-01-01T00:00:00.000Z';
  }

  async setSyncCursor(userId: string, table: SyncTable, value: string): Promise<void> {
    await serializeWrite(this.db, () => this.db.runAsync(
      `INSERT INTO sync_state (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      `cursor:${userId}:${table}`,
      value,
    ));
  }

  async applyRemoteRecords(table: SyncTable, records: SyncRecord[], userId?: string): Promise<void> {
    if (records.length === 0 && table !== 'group_memberships') return;
    await withWriteTransaction(this.db, async (transaction) => {
      if (table === 'group_memberships' && userId) {
        // This table is a full, RLS-filtered snapshot. Joining a group grants
        // access to older history, so reset *both* dependent cursors durably
        // before a failed pull or app restart can lose that history.
        const accessKey = `access:${userId}`;
        const groupIds = records.filter(row => row.user_id === userId).map(row => String(row.group_id)).sort();
        const access = JSON.stringify(groupIds);
        const last = await transaction.getFirstAsync<{ value: string }>(
          'SELECT value FROM sync_state WHERE key = ?', accessKey,
        );
        if (last?.value !== access) {
          await transaction.runAsync(
            'DELETE FROM sync_state WHERE key IN (?, ?)',
            `cursor:${userId}:expenses`, `cursor:${userId}:recurring_schedules`,
          );
          await transaction.runAsync('INSERT OR REPLACE INTO sync_state (key, value) VALUES (?, ?)', accessKey, access);
        }
        await transaction.runAsync('DELETE FROM group_memberships WHERE user_id = ?', userId);
        for (const id of groupIds) {
          await transaction.runAsync('DELETE FROM group_memberships WHERE group_id = ?', id);
        }
      }
      for (const row of records) {
        if (table === 'categories') {
          await transaction.runAsync(
            `INSERT INTO categories
              (owner_id, id, name, icon, color, is_default, archived, created_at, updated_at, sync_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')
             ON CONFLICT(id) DO UPDATE SET
               owner_id = excluded.owner_id, name = excluded.name, icon = excluded.icon,
               color = excluded.color, is_default = excluded.is_default,
               archived = excluded.archived, updated_at = excluded.updated_at, sync_status = 'synced'
             WHERE categories.owner_id = excluded.owner_id AND categories.sync_status = 'synced'
               AND julianday(excluded.updated_at) >= julianday(categories.updated_at)`,
            row.owner_id,
            row.id,
            row.name,
            row.icon,
            row.color,
            0,
            row.deleted_at || row.archived ? 1 : 0,
            row.created_at,
            row.updated_at,
          );
        } else if (table === 'expense_groups') {
          await transaction.runAsync(
            `INSERT INTO expense_groups
              (owner_id, id, name, color, member_count, created_at, updated_at, deleted_at, sync_status)
             VALUES (?, ?, ?, ?, 1, ?, ?, ?, 'synced')
             ON CONFLICT(id) DO UPDATE SET
               owner_id = excluded.owner_id, name = excluded.name, color = excluded.color,
               updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, sync_status = 'synced'
             WHERE expense_groups.owner_id = excluded.owner_id AND expense_groups.sync_status = 'synced'
               AND julianday(excluded.updated_at) >= julianday(expense_groups.updated_at)`,
            row.owner_id,
            row.id,
            row.name,
            row.color,
            row.created_at,
            row.updated_at,
            row.deleted_at,
          );
        } else if (table === 'group_memberships') {
          await transaction.runAsync(
            `INSERT INTO group_memberships
              (group_id, user_id, role, display_name, joined_at, updated_at, sync_status)
             VALUES (?, ?, ?, ?, ?, ?, 'synced')
             ON CONFLICT(group_id, user_id) DO UPDATE SET
               role = excluded.role, display_name = excluded.display_name,
               updated_at = excluded.updated_at, sync_status = 'synced'
             WHERE excluded.updated_at >= group_memberships.updated_at`,
            row.group_id,
            row.user_id,
            row.role,
            row.display_name,
            row.joined_at,
            row.updated_at,
          );
        } else if (table === 'recurring_schedules') {
          await transaction.runAsync(
            `INSERT INTO recurring_schedules
              (owner_id, id, amount_minor, currency, title, category_id, group_id, frequency,
               interval_count, start_date, next_occurrence, end_date, paused, created_at,
               updated_at, deleted_at, sync_status)
             VALUES (?, ?, ?, ?, ?, ${REMOTE_CATEGORY}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')
             ON CONFLICT(id) DO UPDATE SET
               owner_id = excluded.owner_id, amount_minor = excluded.amount_minor,
               currency = excluded.currency, title = excluded.title, category_id = excluded.category_id,
               group_id = excluded.group_id, frequency = excluded.frequency,
               interval_count = excluded.interval_count, start_date = excluded.start_date,
               next_occurrence = excluded.next_occurrence, end_date = excluded.end_date,
               paused = excluded.paused, updated_at = excluded.updated_at,
               deleted_at = excluded.deleted_at, sync_status = 'synced'
             WHERE recurring_schedules.owner_id = excluded.owner_id AND recurring_schedules.sync_status = 'synced'
               AND julianday(excluded.updated_at) >= julianday(recurring_schedules.updated_at)`,
            row.owner_id,
            row.id,
            row.amount_minor,
            row.currency,
            row.title,
            row.category_id,
            row.owner_id,
            row.group_id,
            row.frequency,
            row.interval_count,
            row.start_date,
            row.next_occurrence,
            row.end_date,
            row.paused ? 1 : 0,
            row.created_at,
            row.updated_at,
            row.deleted_at,
          );
        } else if (table === 'expenses') {
          await transaction.runAsync(
            `INSERT INTO expenses
              (owner_id, id, amount_minor, currency, title, category_id, group_id, expense_date,
               recurring_schedule_id, recurrence_occurrence_date, created_at, updated_at,
               deleted_at, sync_status)
             VALUES (?, ?, ?, ?, ?, ${REMOTE_CATEGORY}, ?, ?, ?, ?, ?, ?, ?, 'synced')
             ON CONFLICT DO UPDATE SET
               id = excluded.id, amount_minor = excluded.amount_minor,
               currency = excluded.currency, title = excluded.title, category_id = excluded.category_id,
               group_id = excluded.group_id, expense_date = excluded.expense_date,
               recurring_schedule_id = excluded.recurring_schedule_id,
               recurrence_occurrence_date = excluded.recurrence_occurrence_date,
               updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, sync_status = 'synced'
             WHERE expenses.owner_id = excluded.owner_id AND expenses.sync_status = 'synced'
               AND (excluded.deleted_at IS NOT NULL OR julianday(excluded.updated_at) >= julianday(expenses.updated_at))`,
            row.owner_id,
            row.id,
            row.amount_minor,
            row.currency,
            row.title,
            row.category_id,
            row.owner_id,
            row.group_id,
            row.expense_date,
            row.recurring_schedule_id,
            row.recurrence_occurrence_date,
            row.created_at,
            row.updated_at,
            row.deleted_at,
          );
        }
      }

      if (table === 'group_memberships') {
        await transaction.execAsync(`
          UPDATE expense_groups
          SET member_count = MAX(1, (
            SELECT COUNT(*) FROM group_memberships
            WHERE group_memberships.group_id = expense_groups.id
          ));
        `);
      }
    });
  }
}
