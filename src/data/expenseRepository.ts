import type { SQLiteDatabase } from 'expo-sqlite';
import { fromDateKey, nextOccurrence, toDateKey } from '../domain/date';
import { serializeWrite, withWriteTransaction } from './transactions';
import type {
  AddCategoryInput,
  AddExpenseInput,
  AddRecurringScheduleInput,
  Category,
  Expense,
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
}

interface ExpenseRow {
  id: string;
  amount_minor: number;
  currency: string;
  title: string | null;
  category_id: string;
  shared_with_family: number;
  family_membership_id: string | null;
  expense_date: string;
  recurring_schedule_id: string | null;
  created_at: string;
  sync_status: SyncStatus;
}

export type SyncTable = 'categories' | 'recurring_schedules' | 'expenses';
export type SyncRecord = Record<string, string | number | boolean | null>;

// Never resolve a category ID against another account's private data.
const REMOTE_CATEGORY = `COALESCE((
  SELECT id FROM categories WHERE id = ? AND (is_default = 1 OR owner_id = ?)
), 'category_other')`;

interface RecurringRow {
  id: string;
  amount_minor: number;
  currency: string;
  title: string | null;
  category_id: string;
  shared_with_family: number;
  family_membership_id: string | null;
  frequency: RecurrenceFrequency;
  interval_count: number;
  start_date: string;
  next_occurrence: string;
  end_date: string | null;
  paused: number;
  sync_status: SyncStatus;
}

function createId(prefix: string): string {
  const randomUUID = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  return randomUUID ? randomUUID() : `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

function mapCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    color: row.color,
    isDefault: row.is_default === 1,
    archived: row.archived === 1,
    syncStatus: row.sync_status,
  };
}

function mapExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    amountMinor: row.amount_minor,
    currency: row.currency,
    title: row.title,
    categoryId: row.category_id,
    sharedWithFamily: row.shared_with_family === 1,
    familyMembershipId: row.family_membership_id,
    expenseDate: row.expense_date,
    recurringScheduleId: row.recurring_schedule_id,
    createdAt: row.created_at,
    syncStatus: row.sync_status,
  };
}

function mapRecurring(row: RecurringRow): RecurringSchedule {
  return {
    id: row.id,
    amountMinor: row.amount_minor,
    currency: row.currency,
    title: row.title,
    categoryId: row.category_id,
    sharedWithFamily: row.shared_with_family === 1,
    familyMembershipId: row.family_membership_id,
    frequency: row.frequency,
    intervalCount: row.interval_count,
    startDate: row.start_date,
    nextOccurrence: row.next_occurrence,
    endDate: row.end_date,
    paused: row.paused === 1,
    syncStatus: row.sync_status,
  };
}

export class ExpenseRepository {
  constructor(private readonly db: SQLiteDatabase, private readonly owner: string | null = null) {}

  async getSnapshot(): Promise<ExpenseSnapshot> {
    const [categories, expenses, recurringSchedules] = await Promise.all([
      this.db.getAllAsync<CategoryRow>(
        'SELECT * FROM categories WHERE is_default = 1 OR owner_id IS ? ORDER BY is_default DESC, name',
        this.owner,
      ),
      this.db.getAllAsync<ExpenseRow>(
        'SELECT * FROM expenses WHERE owner_id IS ? AND deleted_at IS NULL ORDER BY expense_date DESC, created_at DESC',
        this.owner,
      ),
      this.db.getAllAsync<RecurringRow>(
        'SELECT * FROM recurring_schedules WHERE owner_id IS ? AND deleted_at IS NULL ORDER BY next_occurrence, created_at DESC',
        this.owner,
      ),
    ]);

    return {
      categories: categories.map(mapCategory),
      expenses: expenses.map(mapExpense),
      recurringSchedules: recurringSchedules.map(mapRecurring),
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
  }

  async addExpense(input: AddExpenseInput): Promise<void> {
    const now = new Date().toISOString();
    await withWriteTransaction(this.db, async transaction => {
      await this.validateExpense(transaction, input);
      const membershipId = this.sharingMembership(input.sharedWithFamily, input.familyMembershipId);
      await transaction.runAsync(
        `INSERT INTO expenses
          (id, amount_minor, currency, title, category_id, shared_with_family, family_membership_id, expense_date,
           recurring_schedule_id, recurrence_occurrence_date, created_at, updated_at, owner_id, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, 'pending')`,
        createId('expense'),
        input.amountMinor,
        input.currency,
        input.title?.trim() || null,
        input.categoryId,
        membershipId ? 1 : 0,
        membershipId,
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
      const membershipId = this.sharingMembership(input.sharedWithFamily, input.familyMembershipId);
      await transaction.runAsync(
        `INSERT INTO recurring_schedules
          (id, amount_minor, currency, title, category_id, shared_with_family, family_membership_id, frequency, interval_count,
           start_date, next_occurrence, end_date, paused, created_at, updated_at, owner_id, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'pending')`,
        id,
        input.amountMinor,
        input.currency,
        input.title?.trim() || null,
        input.categoryId,
        membershipId ? 1 : 0,
        membershipId,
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

  // Bind opt-in to the current membership, never to a future family.
  private sharingMembership(shared?: boolean, membershipId?: string | null): string | null {
    if (!this.owner || shared !== true) return null;
    if (!membershipId?.trim()) throw new Error('Join a family before sharing.');
    return membershipId;
  }

  async setExpenseShared(id: string, shared: boolean, membershipId?: string | null): Promise<void> {
    await this.setShared('expenses', id, shared, membershipId);
  }

  async setScheduleShared(id: string, shared: boolean, membershipId?: string | null): Promise<void> {
    await this.setShared('recurring_schedules', id, shared, membershipId);
  }

  private async setShared(
    table: 'expenses' | 'recurring_schedules',
    id: string,
    shared: boolean,
    membershipId?: string | null,
  ): Promise<void> {
    if (!this.owner) throw new Error('Sign in to share with family.');
    const target = this.sharingMembership(shared, membershipId);
    // A generated occurrence has created_at === updated_at. Advance even
    // same-millisecond edits so the server recognizes an explicit choice.
    const result = await serializeWrite(this.db, () => this.db.runAsync(
      `UPDATE ${table} SET shared_with_family = ?, family_membership_id = ?,
         updated_at = MAX(?, strftime('%Y-%m-%dT%H:%M:%fZ', updated_at, '+0.001 seconds')), sync_status = 'pending'
       WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      target ? 1 : 0, target, new Date().toISOString(), id, this.owner,
    ));
    if (!result.changes) throw new Error('Only the owner can change this record.');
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
              (id, amount_minor, currency, title, category_id, shared_with_family, family_membership_id, expense_date,
               recurring_schedule_id, recurrence_occurrence_date, created_at, updated_at, owner_id, sync_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
             ON CONFLICT(recurring_schedule_id, recurrence_occurrence_date) DO NOTHING`,
            `recurring:${schedule.id}:${occurrence}`,
            schedule.amount_minor,
            schedule.currency,
            schedule.title,
            schedule.category_id,
            schedule.shared_with_family,
            schedule.family_membership_id,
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

        // Advancing the cursor is not a template edit. A stale device must
        // not present its old sharing preference as a new user decision.
        await transaction.runAsync(
          `UPDATE recurring_schedules SET next_occurrence = ?, sync_status = 'pending'
           WHERE id = ? AND owner_id IS ?`,
          occurrence, schedule.id, this.owner,
        );
      }
    });

    return created;
  }

  async hasGuestData(): Promise<boolean> {
    const row = await this.db.getFirstAsync<{ present: number }>(
      `SELECT
        EXISTS(SELECT 1 FROM categories WHERE owner_id IS NULL AND is_default = 0 AND archived = 0) OR
        EXISTS(SELECT 1 FROM expenses WHERE owner_id IS NULL AND deleted_at IS NULL) OR
        EXISTS(SELECT 1 FROM recurring_schedules WHERE owner_id IS NULL AND deleted_at IS NULL)
        AS present`,
    );
    return !!row?.present;
  }

  async claimLocalData(userId: string): Promise<void> {
    if (!userId || userId !== this.owner) throw new Error('Sign in to import guest data.');
    await withWriteTransaction(this.db, async (transaction) => {
      await transaction.runAsync(
        `UPDATE categories SET owner_id = ?, sync_status = 'pending' WHERE owner_id IS NULL AND is_default = 0`,
        userId,
      );

      await transaction.runAsync(
        `UPDATE recurring_schedules SET owner_id = ?, shared_with_family = 0, family_membership_id = NULL, sync_status = 'pending' WHERE owner_id IS NULL`,
        userId,
      );
      await transaction.runAsync(
        `UPDATE expenses SET owner_id = ?, shared_with_family = 0, family_membership_id = NULL, sync_status = 'pending'
         WHERE owner_id IS NULL AND deleted_at IS NULL`,
        userId,
      );
    });
  }

  async getPendingRecords(table: SyncTable, userId: string): Promise<SyncRecord[]> {
    if (!userId || userId !== this.owner) throw new Error('The active account has changed.');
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

    if (table === 'recurring_schedules') {
      const rows = await this.db.getAllAsync<SyncRecord>(
        `SELECT owner_id, id, amount_minor, currency, title, category_id, shared_with_family, family_membership_id,
                frequency, interval_count, start_date, next_occurrence, end_date,
                paused, created_at, updated_at, deleted_at
         FROM recurring_schedules WHERE owner_id = ? AND sync_status = 'pending'`,
        userId,
      );
      return rows.map((row) => ({ ...row, paused: row.paused === 1, shared_with_family: row.shared_with_family === 1 }));
    }

    const rows = await this.db.getAllAsync<SyncRecord>(
      `SELECT owner_id, id, amount_minor, currency, title, category_id, shared_with_family, family_membership_id,
              expense_date, recurring_schedule_id, recurrence_occurrence_date, created_at, updated_at, deleted_at
       FROM expenses WHERE owner_id = ? AND sync_status = 'pending'`,
      userId,
    );
    return rows.map(row => ({ ...row, shared_with_family: row.shared_with_family === 1 }));
  }

  async markRecordsSynced(table: SyncTable, records: SyncRecord[]): Promise<void> {
    if (records.length === 0) return;
    await withWriteTransaction(this.db, async (transaction) => {
      for (const record of records) {
        if (record.owner_id !== this.owner || !this.owner) throw new Error('The active account has changed.');
        // A second local edit can share the same millisecond as the upload.
        const version = table === 'expenses'
          ? { sql: 'AND deleted_at IS ? AND family_membership_id IS ?', args: [record.deleted_at, record.family_membership_id] }
          : table === 'recurring_schedules'
            ? { sql: 'AND paused = ? AND next_occurrence = ? AND category_id = ? AND family_membership_id IS ?',
                args: [record.paused ? 1 : 0, record.next_occurrence, record.category_id, record.family_membership_id] }
            : { sql: 'AND name = ? AND icon = ? AND color = ? AND archived = ?',
                  args: [record.name, record.icon, record.color, record.archived ? 1 : 0] };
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

  async applyRemoteRecords(table: SyncTable, records: SyncRecord[], userId = this.owner): Promise<void> {
    if (!userId || userId !== this.owner) throw new Error('The active account has changed.');
    if (!records.length) return;
    // The cloud may have forced a stale membership back to private, even if
    // this device's clock runs ahead. Honor that result unless edited locally.
    await withWriteTransaction(this.db, async transaction => {
      for (const row of records) {
        if (row.owner_id !== userId) throw new Error('Unexpected owner in personal sync.');
        if (table === 'categories') {
          await transaction.runAsync(
            `INSERT INTO categories
              (owner_id, id, name, icon, color, is_default, archived, created_at, updated_at, sync_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')
             ON CONFLICT(id) DO UPDATE SET
               owner_id = excluded.owner_id, name = excluded.name, icon = excluded.icon,
               color = excluded.color, is_default = excluded.is_default,
               archived = excluded.archived, updated_at = excluded.updated_at, sync_status = 'synced'
             WHERE categories.owner_id = excluded.owner_id AND categories.sync_status = 'synced'`,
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
        } else if (table === 'recurring_schedules') {
          await transaction.runAsync(
            `INSERT INTO recurring_schedules
              (owner_id, id, amount_minor, currency, title, category_id, shared_with_family, family_membership_id, frequency,
               interval_count, start_date, next_occurrence, end_date, paused, created_at,
               updated_at, deleted_at, sync_status)
             VALUES (?, ?, ?, ?, ?, ${REMOTE_CATEGORY}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')
             ON CONFLICT(id) DO UPDATE SET
               owner_id = excluded.owner_id, amount_minor = excluded.amount_minor,
               currency = excluded.currency, title = excluded.title, category_id = excluded.category_id,
               shared_with_family = excluded.shared_with_family, family_membership_id = excluded.family_membership_id, frequency = excluded.frequency,
               interval_count = excluded.interval_count, start_date = excluded.start_date,
               next_occurrence = excluded.next_occurrence, end_date = excluded.end_date,
               paused = excluded.paused, updated_at = excluded.updated_at,
               deleted_at = excluded.deleted_at, sync_status = 'synced'
             WHERE recurring_schedules.owner_id = excluded.owner_id AND recurring_schedules.sync_status = 'synced'`,
            row.owner_id,
            row.id,
            row.amount_minor,
            row.currency,
            row.title,
            row.category_id,
            row.owner_id,
            row.shared_with_family === true ? 1 : 0,
            row.family_membership_id ?? null,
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
          if (row.recurring_schedule_id != null) {
            const schedule = await transaction.getFirstAsync(
              'SELECT id FROM recurring_schedules WHERE id = ? AND owner_id = ?',
              row.recurring_schedule_id, userId,
            );
            if (!schedule) throw new Error('Missing personal schedule.');
          }
          await transaction.runAsync(
            `INSERT INTO expenses
              (owner_id, id, amount_minor, currency, title, category_id, shared_with_family, family_membership_id, expense_date,
               recurring_schedule_id, recurrence_occurrence_date, created_at, updated_at,
               deleted_at, sync_status)
             VALUES (?, ?, ?, ?, ?, ${REMOTE_CATEGORY}, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')
             ON CONFLICT DO UPDATE SET
               id = excluded.id, amount_minor = excluded.amount_minor,
               currency = excluded.currency, title = excluded.title, category_id = excluded.category_id,
               shared_with_family = excluded.shared_with_family, family_membership_id = excluded.family_membership_id, expense_date = excluded.expense_date,
               recurring_schedule_id = excluded.recurring_schedule_id,
               recurrence_occurrence_date = excluded.recurrence_occurrence_date,
               updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, sync_status = 'synced'
             WHERE expenses.owner_id = excluded.owner_id AND expenses.sync_status = 'synced'`,
            row.owner_id,
            row.id,
            row.amount_minor,
            row.currency,
            row.title,
            row.category_id,
            row.owner_id,
            row.shared_with_family === true ? 1 : 0,
            row.family_membership_id ?? null,
            row.expense_date,
            row.recurring_schedule_id,
            row.recurrence_occurrence_date,
            row.created_at,
            row.updated_at,
            row.deleted_at,
          );
        }
      }
    });
  }
}
