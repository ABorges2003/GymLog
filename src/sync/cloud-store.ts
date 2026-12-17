import type { TableName } from "@/db/schema";
import type { BackupRow } from "@/lib/backup";

// What the sync needs from the cloud. The app uses the Supabase one
// (supabase-store.ts); tests use an in-memory one. Every method throws if the
// request fails (no network, server down...): nothing is ever assumed sent.
// Rows never carry the user: the store adds and removes it.
export interface CloudStore {
  // Inserts the rows, or replaces those whose key already exists.
  upsert(table: TableName, rows: BackupRow[]): Promise<void>;
  // Deletes the rows with these keys (missing ones are ignored).
  remove(table: TableName, keys: string[]): Promise<void>;
  // Every row of the table.
  fetchAll(table: TableName): Promise<BackupRow[]>;
  // The keys of every row of the table.
  fetchKeys(table: TableName): Promise<string[]>;
  count(table: TableName): Promise<number>;
}
