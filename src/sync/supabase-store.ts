import type { SupabaseClient } from "@supabase/supabase-js";

import { ROW_KEYS, type TableName } from "@/db/schema";
import type { BackupRow } from "@/lib/backup";

import type { CloudStore } from "./cloud-store";

// The cloud copy in Supabase (tables made by supabase/001_cloud_copy.sql).
// Every table is keyed by (user_id, its key); Row Level Security only lets
// the signed-in user reach their own rows, user_id filters are extra care.

// PostgREST returns at most 1000 rows per request.
const PAGE = 1000;
// Keys per delete request (they go in the URL).
const DELETE_CHUNK = 100;

function check(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export function createSupabaseStore(
  client: SupabaseClient,
  userId: string,
): CloudStore {
  return {
    async upsert(table: TableName, rows: BackupRow[]) {
      if (rows.length === 0) return;
      const { error } = await client
        .from(table)
        .upsert(
          rows.map((row) => ({ ...row, user_id: userId })),
          { onConflict: `user_id,${ROW_KEYS[table]}` },
        );
      check(error);
    },

    async remove(table: TableName, keys: string[]) {
      for (let i = 0; i < keys.length; i += DELETE_CHUNK) {
        const { error } = await client
          .from(table)
          .delete()
          .eq("user_id", userId)
          .in(ROW_KEYS[table], keys.slice(i, i + DELETE_CHUNK));
        check(error);
      }
    },

    async fetchAll(table: TableName) {
      const rows: BackupRow[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await client
          .from(table)
          .select("*")
          .eq("user_id", userId)
          .order(ROW_KEYS[table])
          .range(from, from + PAGE - 1);
        check(error);
        const page = (data ?? []) as Record<string, string | number | null>[];
        for (const { user_id: _user, ...row } of page) rows.push(row);
        if (page.length < PAGE) return rows;
      }
    },

    async fetchKeys(table: TableName) {
      const column = ROW_KEYS[table];
      const keys: string[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await client
          .from(table)
          .select(column)
          .eq("user_id", userId)
          .order(column)
          .range(from, from + PAGE - 1);
        check(error);
        const page = (data ?? []) as unknown as Record<string, string>[];
        for (const row of page) keys.push(String(row[column]));
        if (page.length < PAGE) return keys;
      }
    },

    async count(table: TableName) {
      const { count, error } = await client
        .from(table)
        .select("*", { count: "exact", head: true })
        .eq("user_id", userId);
      check(error);
      if (count === null) throw new Error("Sem contagem");
      return count;
    },
  };
}
