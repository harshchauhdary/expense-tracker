import type { SQLiteDatabase } from 'expo-sqlite';

// React refreshes and cloud pulls can overlap. SQLite allows one writer, and
// on web an unrelated query could silently join an open transaction.
const writes = new WeakMap<SQLiteDatabase, Promise<void>>();

export async function serializeWrite<T>(db: SQLiteDatabase, task: () => Promise<T>): Promise<T> {
  const operation = (writes.get(db) ?? Promise.resolve()).then(task);
  writes.set(db, operation.then(() => {}, () => {}));
  return operation;
}

export async function withWriteTransaction(
  db: SQLiteDatabase,
  task: (transaction: SQLiteDatabase) => Promise<void>,
): Promise<void> {
  await serializeWrite(db, () => typeof document !== 'undefined'
    ? db.withTransactionAsync(() => task(db))
    : db.withExclusiveTransactionAsync(task));
}
