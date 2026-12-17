import type { SQLiteDatabase } from "expo-sqlite";

import { getSchemaVersion, replaceData } from "@/db/repositories/backup";
import {
  getAllRows,
  getLastSeq,
  getLocalCounts,
  getPendingChanges,
  getPendingCount,
  getRowsByKey,
  removeChangesUpTo,
  removeSentChanges,
  setSyncState,
  type OutboxEntry,
} from "@/db/repositories/sync";
import { ROW_KEYS, TABLES, type TableName } from "@/db/schema";
import {
  BACKUP_FORMAT_VERSION,
  BACKUP_PARTS,
  type Backup,
  type BackupRow,
} from "@/lib/backup";

import type { CloudStore } from "./cloud-store";

// The phone's SQLite is the app's database; the cloud holds a copy. Changes
// go one way, phone → cloud. The cloud only ever comes back into the phone
// through restoreFromCloud, which the user confirms.

export type PushResult = { sent: number; deleted: number; remaining: number };

const BATCH = 200;
// A push stops after this many batches even if changes keep coming in (a
// screen writing all the time); the rest goes next time.
const MAX_BATCHES = 100;

function groupByTable(entries: OutboxEntry[]): Map<TableName, OutboxEntry[]> {
  const groups = new Map<TableName, OutboxEntry[]>();
  for (const entry of entries) {
    const list = groups.get(entry.table) ?? [];
    list.push(entry);
    groups.set(entry.table, list);
  }
  return groups;
}

// Sends the rows changed since the last push: each one as it is now, or a
// delete if it no longer exists. A table's entries are forgotten only after
// the cloud accepted them, so a failure halfway leaves the rest for next time
// and sending again never duplicates anything (rows are replaced by key).
// Throws if the cloud fails; what was sent before that stays sent.
export async function pushChanges(
  db: SQLiteDatabase,
  cloud: CloudStore,
): Promise<PushResult> {
  let sent = 0;
  let deleted = 0;
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const entries = await getPendingChanges(db, BATCH);
    if (entries.length === 0) break;
    for (const [table, list] of groupByTable(entries)) {
      const keys = [...new Set(list.map((entry) => entry.key))];
      const rows = await getRowsByKey(db, table, keys);
      const present = new Set(rows.map((row) => String(row[ROW_KEYS[table]])));
      const gone = keys.filter((key) => !present.has(key));
      if (rows.length > 0) await cloud.upsert(table, rows);
      if (gone.length > 0) await cloud.remove(table, gone);
      await removeSentChanges(
        db,
        list.map((entry) => entry.seq),
      );
      sent += rows.length;
      deleted += gone.length;
    }
  }
  await setSyncState(db, "last_sync_at", new Date().toISOString());
  return { sent, deleted, remaining: await getPendingCount(db) };
}

// Makes the cloud copy equal to the phone: sends every row and deletes the
// cloud rows the phone does not have. Only reads from the phone.
export async function mirrorToCloud(
  db: SQLiteDatabase,
  cloud: CloudStore,
): Promise<void> {
  // Changes made while mirroring get a higher seq and are pushed later.
  const upTo = await getLastSeq(db);
  for (const table of TABLES) {
    const rows = await getAllRows(db, table);
    for (let i = 0; i < rows.length; i += BATCH) {
      await cloud.upsert(table, rows.slice(i, i + BATCH));
    }
    const local = new Set(rows.map((row) => String(row[ROW_KEYS[table]])));
    const extra = (await cloud.fetchKeys(table)).filter(
      (key) => !local.has(key),
    );
    for (let i = 0; i < extra.length; i += BATCH) {
      await cloud.remove(table, extra.slice(i, i + BATCH));
    }
  }
  await removeChangesUpTo(db, upTo);
  await setSyncState(db, "last_sync_at", new Date().toISOString());
}

export type TableCounts = Record<TableName, number>;

export async function getCloudCounts(cloud: CloudStore): Promise<TableCounts> {
  const counts = {} as TableCounts;
  for (const table of TABLES) counts[table] = await cloud.count(table);
  return counts;
}

export type CountComparison = {
  table: TableName;
  phone: number;
  cloud: number;
}[];

export async function compareCounts(
  db: SQLiteDatabase,
  cloud: CloudStore,
): Promise<CountComparison> {
  const phone = await getLocalCounts(db);
  const remote = await getCloudCounts(cloud);
  return TABLES.map((table) => ({
    table,
    phone: phone[table],
    cloud: remote[table],
  }));
}

export function totalRows(counts: Partial<Record<TableName, number>>): number {
  return Object.values(counts).reduce<number>((sum, n) => sum + (n ?? 0), 0);
}

export type CloudData = Record<TableName, BackupRow[]>;

// Reads the whole cloud copy. Throws if any request fails, so a half
// download is never used.
export async function downloadCloud(cloud: CloudStore): Promise<CloudData> {
  const data = {} as CloudData;
  for (const table of TABLES) data[table] = await cloud.fetchAll(table);
  return data;
}

// Replaces the phone's data with a downloaded cloud copy, through the same
// code as importing a backup (one transaction: if anything fails, nothing
// changes). Refuses an empty copy, so an empty cloud never wipes the phone.
// The theme is not restored, as with backups.
export async function restoreFromCloud(
  db: SQLiteDatabase,
  data: CloudData,
): Promise<void> {
  const counts = {} as TableCounts;
  for (const table of TABLES) counts[table] = data[table].length;
  if (totalRows(counts) === 0) {
    throw new Error("A cópia na nuvem está vazia.");
  }
  const backup: Backup = {
    app: "gymlog",
    version: BACKUP_FORMAT_VERSION,
    schemaVersion: await getSchemaVersion(db),
    exportedAt: new Date().toISOString(),
    parts: BACKUP_PARTS,
    tables: data,
  };
  await replaceData(db, backup, BACKUP_PARTS);
}
