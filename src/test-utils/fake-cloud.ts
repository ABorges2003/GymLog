// Test helper: an in-memory cloud copy, with ways to make requests fail.
import { ROW_KEYS, TABLES, type TableName } from "@/db/schema";
import type { BackupRow } from "@/lib/backup";
import type { CloudStore } from "@/sync/cloud-store";

export type CloudCall = {
  method: "upsert" | "remove" | "fetchAll" | "fetchKeys" | "count";
  table: TableName;
};

export class FakeCloud implements CloudStore {
  tables = new Map<TableName, Map<string, BackupRow>>(
    TABLES.map((table) => [table, new Map()]),
  );
  calls: CloudCall[] = [];
  // No network at all: every request fails.
  offline = false;
  // Makes one request fail (e.g. the third): return true to fail it.
  failWhen: ((call: CloudCall, index: number) => boolean) | null = null;
  // Runs before a request is answered (e.g. to change the phone meanwhile).
  beforeAnswer: ((call: CloudCall) => Promise<void>) | null = null;

  private async request(call: CloudCall): Promise<void> {
    const index = this.calls.length;
    this.calls.push(call);
    if (this.offline) throw new Error("Network request failed");
    if (this.failWhen?.(call, index)) throw new Error("Network request failed");
    await this.beforeAnswer?.(call);
  }

  private table(table: TableName): Map<string, BackupRow> {
    return this.tables.get(table) as Map<string, BackupRow>;
  }

  async upsert(table: TableName, rows: BackupRow[]): Promise<void> {
    await this.request({ method: "upsert", table });
    for (const row of rows) {
      this.table(table).set(String(row[ROW_KEYS[table]]), { ...row });
    }
  }

  async remove(table: TableName, keys: string[]): Promise<void> {
    await this.request({ method: "remove", table });
    for (const key of keys) this.table(table).delete(key);
  }

  async fetchAll(table: TableName): Promise<BackupRow[]> {
    await this.request({ method: "fetchAll", table });
    return [...this.table(table).values()].map((row) => ({ ...row }));
  }

  async fetchKeys(table: TableName): Promise<string[]> {
    await this.request({ method: "fetchKeys", table });
    return [...this.table(table).keys()];
  }

  async count(table: TableName): Promise<number> {
    await this.request({ method: "count", table });
    return this.table(table).size;
  }

  // Rows of a table sorted by key, to compare with the phone.
  rows(table: TableName): BackupRow[] {
    return [...this.table(table).entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, row]) => row);
  }
}
