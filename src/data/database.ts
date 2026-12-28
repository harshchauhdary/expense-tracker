import type { SQLiteDatabase } from 'expo-sqlite';
import { withWriteTransaction } from './transactions';

const DATABASE_VERSION = 1;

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

  await withWriteTransaction(db, async transaction => {
    await transaction.execAsync(`
      CREATE TABLE categories (
        id TEXT PRIMARY KEY NOT NULL,
        owner_id TEXT,
        name TEXT NOT NULL,
        icon TEXT NOT NULL,
        color TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'pending'
      );

      CREATE TABLE recurring_schedules (
        id TEXT PRIMARY KEY NOT NULL,
        owner_id TEXT,
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        currency TEXT NOT NULL,
        title TEXT,
        category_id TEXT NOT NULL REFERENCES categories(id),
        shared_with_family INTEGER NOT NULL DEFAULT 0 CHECK (shared_with_family IN (0, 1)),
        family_membership_id TEXT CHECK (shared_with_family = (family_membership_id IS NOT NULL)
          AND (shared_with_family = 0 OR owner_id IS NOT NULL)),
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

      CREATE TABLE expenses (
        id TEXT PRIMARY KEY NOT NULL,
        owner_id TEXT,
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        currency TEXT NOT NULL,
        title TEXT,
        category_id TEXT NOT NULL REFERENCES categories(id),
        shared_with_family INTEGER NOT NULL DEFAULT 0 CHECK (shared_with_family IN (0, 1)),
        family_membership_id TEXT CHECK (shared_with_family = (family_membership_id IS NOT NULL)
          AND (shared_with_family = 0 OR owner_id IS NOT NULL)),
        expense_date TEXT NOT NULL,
        recurring_schedule_id TEXT REFERENCES recurring_schedules(id),
        recurrence_occurrence_date TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_status TEXT NOT NULL DEFAULT 'pending',
        UNIQUE (recurring_schedule_id, recurrence_occurrence_date)
      );

      CREATE TABLE sync_state (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );

      CREATE INDEX categories_owner_index ON categories(owner_id);
      CREATE INDEX expenses_date_index ON expenses(owner_id, expense_date);
      CREATE INDEX recurring_due_index ON recurring_schedules(owner_id, paused, next_occurrence);
    `);

    const now = new Date().toISOString();
    for (const [id, name, icon, color] of DEFAULT_CATEGORIES) {
      await transaction.runAsync(
        `INSERT INTO categories
          (id, name, icon, color, is_default, archived, created_at, updated_at, sync_status)
         VALUES (?, ?, ?, ?, 1, 0, ?, ?, 'synced')`,
        id, name, icon, color, now, now,
      );
    }
    await transaction.execAsync(`PRAGMA user_version = ${DATABASE_VERSION}`);
  });
}
