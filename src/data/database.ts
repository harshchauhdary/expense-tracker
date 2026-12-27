import type { SQLiteDatabase } from 'expo-sqlite';
import { withWriteTransaction } from './transactions';

const DATABASE_VERSION = 3;

const DEFAULT_CATEGORIES = [
  ['category_food', 'Food', '🍜', '#FF8A65'],
  ['category_transport', 'Transport', '🚕', '#5C9DFF'],
  ['category_shopping', 'Shopping', '🛍️', '#B388FF'],
  ['category_bills', 'Bills', '🧾', '#4DB6AC'],
  ['category_entertainment', 'Fun', '🎬', '#F06292'],
  ['category_health', 'Health', '💊', '#66BB6A'],
  ['category_other', 'Other', '✨', '#90A4AE'],
] as const;

export async function migrateDatabase(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const currentVersion = versionRow?.user_version ?? 0;
  if (currentVersion >= DATABASE_VERSION) {
    return;
  }

  if (currentVersion === 0) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        icon TEXT NOT NULL,
        color TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'pending'
      );

      CREATE TABLE IF NOT EXISTS expense_groups (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        member_count INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'pending'
      );

      CREATE TABLE IF NOT EXISTS recurring_schedules (
        id TEXT PRIMARY KEY NOT NULL,
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        currency TEXT NOT NULL,
        title TEXT,
        category_id TEXT NOT NULL REFERENCES categories(id),
        group_id TEXT REFERENCES expense_groups(id),
        frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
        interval_count INTEGER NOT NULL DEFAULT 1 CHECK (interval_count > 0),
        start_date TEXT NOT NULL,
        next_occurrence TEXT NOT NULL,
        end_date TEXT,
        paused INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_status TEXT NOT NULL DEFAULT 'pending'
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY NOT NULL,
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        currency TEXT NOT NULL,
        title TEXT,
        category_id TEXT NOT NULL REFERENCES categories(id),
        group_id TEXT REFERENCES expense_groups(id),
        expense_date TEXT NOT NULL,
        recurring_schedule_id TEXT REFERENCES recurring_schedules(id),
        recurrence_occurrence_date TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_status TEXT NOT NULL DEFAULT 'pending',
        UNIQUE (recurring_schedule_id, recurrence_occurrence_date)
      );

      CREATE INDEX IF NOT EXISTS expenses_date_index ON expenses(expense_date);
      CREATE INDEX IF NOT EXISTS expenses_category_index ON expenses(category_id);
      CREATE INDEX IF NOT EXISTS expenses_group_index ON expenses(group_id);
      CREATE INDEX IF NOT EXISTS recurring_due_index ON recurring_schedules(next_occurrence, paused);
    `);
  }

  if (currentVersion < 2) {
    await withWriteTransaction(db, async (transaction) => {
      await transaction.execAsync(`
        ALTER TABLE categories ADD COLUMN owner_id TEXT;
        ALTER TABLE expense_groups ADD COLUMN owner_id TEXT;
        ALTER TABLE expense_groups ADD COLUMN deleted_at TEXT;
        ALTER TABLE recurring_schedules ADD COLUMN owner_id TEXT;
        ALTER TABLE expenses ADD COLUMN owner_id TEXT;

        CREATE TABLE IF NOT EXISTS group_memberships (
          group_id TEXT NOT NULL REFERENCES expense_groups(id),
          user_id TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
          display_name TEXT,
          joined_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          sync_status TEXT NOT NULL DEFAULT 'synced',
          PRIMARY KEY (group_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS sync_state (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS categories_owner_index ON categories(owner_id);
        CREATE INDEX IF NOT EXISTS groups_owner_index ON expense_groups(owner_id);
        CREATE INDEX IF NOT EXISTS recurring_owner_index ON recurring_schedules(owner_id);
        CREATE INDEX IF NOT EXISTS expenses_owner_index ON expenses(owner_id);
        PRAGMA user_version = 2;
      `);
    });
  }

  // Earlier versions claimed the built-ins for the first account. Restore
  // the bundled values and keep these immutable IDs available to all users.
  await withWriteTransaction(db, async (transaction) => {
    const now = new Date().toISOString();
    await transaction.execAsync('UPDATE categories SET is_default = 0');
    for (const [id, name, icon, color] of DEFAULT_CATEGORIES) {
      await transaction.runAsync(
        `INSERT INTO categories
          (id, name, icon, color, is_default, archived, created_at, updated_at, sync_status)
         VALUES (?, ?, ?, ?, 1, 0, ?, ?, 'synced')
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name, icon = excluded.icon, color = excluded.color,
           is_default = 1, archived = 0, owner_id = NULL, sync_status = 'synced'`,
        id, name, icon, color, now, now,
      );
    }
    // Legacy generated expenses used to be inserted unowned even when
    // the associated schedule was already tied to an account.
    await transaction.execAsync(`
      UPDATE expenses SET owner_id = (
        SELECT owner_id FROM recurring_schedules WHERE id = expenses.recurring_schedule_id
      ) WHERE owner_id IS NULL AND recurring_schedule_id IS NOT NULL;
      PRAGMA user_version = ${DATABASE_VERSION};
    `);
  });
}
