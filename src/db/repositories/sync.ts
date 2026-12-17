import type { SQLiteDatabase } from "expo-sqlite";

import { ROW_KEYS, TABLES, type TableName } from "@/db/schema";
import type { BackupRow } from "@/lib/backup";

// Rows changed since the last sync (sync_outbox, filled by the triggers of
// migration v21). Table and column names cannot be bound as parameters: they
// only ever come from TABLES and ROW_KEYS, never from stored data.

export type OutboxEntry = {
  seq: number;
  table: TableName;
  key: string;
};

const KNOWN = new Set<string>(TABLES);

export async function getPendingCount(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM sync_outbox",
  );
  return row?.n ?? 0;
}

// The oldest changes first, only of tables this version knows.
export async function getPendingChanges(
  db: SQLiteDatabase,
  limit: number,
): Promise<OutboxEntry[]> {
  const rows = await db.getAllAsync<{
    seq: number;
    table_name: string;
    row_key: string;
  }>(
    `SELECT seq, table_name, row_key FROM sync_outbox
     WHERE table_name IN (${TABLES.map(() => "?").join(", ")})
     ORDER BY seq LIMIT ?`,
    ...TABLES,
    limit,
  );
  return rows
    .filter((row) => KNOWN.has(row.table_name))
    .map((row) => ({
      seq: row.seq,
      table: row.table_name as TableName,
      key: String(row.row_key),
    }));
}

// Highest seq noted so far (0 if none).
export async function getLastSeq(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ seq: number | null }>(
    "SELECT MAX(seq) AS seq FROM sync_outbox",
  );
  return row?.seq ?? 0;
}

// Forgets every entry up to the given seq (after the whole cloud copy was
// made equal to the phone).
export async function removeChangesUpTo(
  db: SQLiteDatabase,
  seq: number,
): Promise<void> {
  await db.runAsync("DELETE FROM sync_outbox WHERE seq <= ?", seq);
}

// Every row of one table (to make the cloud copy equal to the phone).
export async function getAllRows(
  db: SQLiteDatabase,
  table: TableName,
): Promise<BackupRow[]> {
  return db.getAllAsync<BackupRow>(`SELECT * FROM ${table}`);
}

// The rows that still exist among the given keys of one table.
export async function getRowsByKey(
  db: SQLiteDatabase,
  table: TableName,
  keys: string[],
): Promise<BackupRow[]> {
  if (keys.length === 0) return [];
  const column = ROW_KEYS[table];
  return db.getAllAsync<BackupRow>(
    `SELECT * FROM ${table} WHERE ${column} IN (${keys.map(() => "?").join(", ")})`,
    ...keys,
  );
}

// Forgets entries already sent. An entry changed again meanwhile has a new
// seq, so it stays and is sent next time.
export async function removeSentChanges(
  db: SQLiteDatabase,
  seqs: number[],
): Promise<void> {
  if (seqs.length === 0) return;
  await db.runAsync(
    `DELETE FROM sync_outbox WHERE seq IN (${seqs.map(() => "?").join(", ")})`,
    ...seqs,
  );
}

export async function getLocalCounts(
  db: SQLiteDatabase,
): Promise<Record<TableName, number>> {
  const counts = {} as Record<TableName, number>;
  for (const table of TABLES) {
    const row = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM ${table}`,
    );
    counts[table] = row?.n ?? 0;
  }
  return counts;
}

// last_sync_at: ISO time of the last successful sync. linked_user: the cloud
// user this phone sends to (set once its copy was started or restored).
export type SyncStateKey = "last_sync_at" | "linked_user";

export async function getSyncState(
  db: SQLiteDatabase,
  key: SyncStateKey,
): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM sync_state WHERE key = ?",
    key,
  );
  return row?.value ?? null;
}

export async function setSyncState(
  db: SQLiteDatabase,
  key: SyncStateKey,
  value: string | null,
): Promise<void> {
  if (value === null) {
    await db.runAsync("DELETE FROM sync_state WHERE key = ?", key);
    return;
  }
  await db.runAsync(
    `INSERT INTO sync_state (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    key,
    value,
  );
}
