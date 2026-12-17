// Run with: npm run test:e2e (jest.e2e.config.js: plain Node, real fetch;
// jest-expo replaces fetch with a stub).
// Runs against the real Supabase project, with a TEST user and fake data only
// (never the real account). Skipped unless these are set in the shell:
//   EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_KEY,
//   SUPABASE_TEST_EMAIL, SUPABASE_TEST_PASSWORD
// Leaves the test user's cloud copy empty at the end.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { readAllTables } from "@/db/repositories/backup";
import { ROW_KEYS, TABLES, type TableName } from "@/db/schema";
import { createSupabaseStore } from "@/sync/supabase-store";
import {
  compareCounts,
  downloadCloud,
  mirrorToCloud,
  pushChanges,
  restoreFromCloud,
} from "@/sync/sync";
import { createTestDatabase } from "@/test-utils/sqlite";

// Read through a variable: babel-preset-expo rewrites `process.env.EXPO_PUBLIC_*`
// into an Expo module that plain Node does not have.
const { env } = process;
const url = env["EXPO_PUBLIC_SUPABASE_URL"] ?? "";
const key = env["EXPO_PUBLIC_SUPABASE_KEY"] ?? "";
const email = env["SUPABASE_TEST_EMAIL"] ?? "";
const password = env["SUPABASE_TEST_PASSWORD"] ?? "";
const run = url && key && email && password ? describe : describe.skip;

function newClient(): SupabaseClient {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const FAKE = `
  INSERT INTO exercises (id, name, muscle_group) VALUES ('e2e-ex', 'Teste', 'chest');
  INSERT INTO routines (id, name, created_at) VALUES ('e2e-r', 'Teste', '2026-01-01T00:00:00.000Z');
  INSERT INTO routine_exercises (id, routine_id, exercise_id, position) VALUES ('e2e-re', 'e2e-r', 'e2e-ex', 1);
  INSERT INTO routine_sets (id, routine_exercise_id, position, set_type, reps, weight_kg) VALUES ('e2e-rs', 'e2e-re', 1, 'top', 4.5, 52.5);
  INSERT INTO workouts (id, started_at, finished_at, routine_id) VALUES ('e2e-w', '2026-01-02T10:00:00.000Z', NULL, 'e2e-r');
  INSERT INTO workout_exercises (id, workout_id, exercise_id, position) VALUES ('e2e-we', 'e2e-w', 'e2e-ex', 1);
  INSERT INTO workout_sets (id, workout_exercise_id, position, set_type, reps, weight_kg) VALUES ('e2e-ws', 'e2e-we', 1, 'top', 5, 50);
  INSERT INTO body_weight_entries (id, date, weight_kg) VALUES ('e2e-bw', '2026-01-01', 70.5);
  INSERT INTO app_settings (key, value) VALUES ('water_goal_ml', '2000');
  INSERT INTO water_days (date, ml) VALUES ('2026-01-01', 1500);
`;

function sorted(table: TableName, rows: Record<string, unknown>[]) {
  const column = ROW_KEYS[table];
  return [...rows].sort((a, b) =>
    String(a[column]).localeCompare(String(b[column])),
  );
}

run("Supabase (test user, fake data)", () => {
  jest.setTimeout(120_000);

  it("without signing in nothing can be read or written", async () => {
    const anon = newClient();
    for (const table of TABLES) {
      const { data, error } = await anon.from(table).select("*").limit(1);
      // Either refused or empty: never any row.
      expect(error !== null || (data ?? []).length === 0).toBe(true);
    }
    const { error } = await anon.from("exercises").insert({
      user_id: "00000000-0000-0000-0000-000000000000",
      id: "e2e-anon",
      name: "x",
      muscle_group: "chest",
      is_custom: 1,
      is_archived: 0,
      is_favorite: 0,
    });
    expect(error).not.toBeNull();
  });

  it("only admins can create accounts, and nobody can make themselves admin", async () => {
    // Without a session.
    const anon = newClient();
    const anonCall = await anon.functions.invoke("create-user", {
      body: { email: "e2e-nobody@example.com", password: "abcdefgh12" },
    });
    expect(anonCall.error).not.toBeNull();

    // The test user is not an admin.
    const client = newClient();
    const { data, error } = await client.auth.signInWithPassword({
      email,
      password,
    });
    expect(error).toBeNull();
    const userId = data.user?.id ?? "";
    try {
      const call = await client.functions.invoke("create-user", {
        body: { email: "e2e-nobody@example.com", password: "abcdefgh12" },
      });
      expect(call.error).not.toBeNull();
      const context = (call.error as { context?: Response }).context;
      expect(context?.status).toBe(403);

      // Cannot add itself to the admins.
      const insert = await client
        .from("app_admins")
        .insert({ user_id: userId });
      expect(insert.error).not.toBeNull();
      const own = await client
        .from("app_admins")
        .select("user_id")
        .eq("user_id", userId);
      expect(own.data ?? []).toEqual([]);
    } finally {
      await client.auth.signOut();
    }
  });

  it("copies, syncs, deletes and restores with the real cloud", async () => {
    const client = newClient();
    const { data, error } = await client.auth.signInWithPassword({
      email,
      password,
    });
    expect(error).toBeNull();
    const userId = data.user?.id ?? "";
    const store = createSupabaseStore(client, userId);

    // A signed-in user cannot write rows for someone else.
    const other = await client.from("exercises").insert({
      user_id: "00000000-0000-0000-0000-000000000000",
      id: "e2e-other",
      name: "x",
      muscle_group: "chest",
      is_custom: 1,
      is_archived: 0,
      is_favorite: 0,
    });
    expect(other.error).not.toBeNull();

    const phone = await createTestDatabase();
    await phone.execAsync(FAKE);
    try {
      // First copy, then again: no duplicates.
      await mirrorToCloud(phone, store);
      await pushChanges(phone, store);
      for (const row of await compareCounts(phone, store)) {
        expect({ table: row.table, n: row.cloud }).toEqual({
          table: row.table,
          n: row.phone,
        });
      }

      // A change and a cascade delete reach the cloud.
      await phone.runAsync(
        "UPDATE body_weight_entries SET weight_kg = 71 WHERE id = 'e2e-bw'",
      );
      await phone.runAsync("DELETE FROM workouts WHERE id = 'e2e-w'");
      await pushChanges(phone, store);
      expect(await store.count("workout_sets")).toBe(0);
      expect(await store.fetchAll("body_weight_entries")).toEqual([
        { id: "e2e-bw", date: "2026-01-01", weight_kg: 71 },
      ]);

      // Restore on an empty phone gives back the same rows.
      const empty = await createTestDatabase();
      await restoreFromCloud(empty, await downloadCloud(store));
      const restored = await readAllTables(empty);
      const original = await readAllTables(phone);
      for (const table of TABLES) {
        expect({ table, rows: sorted(table, restored[table]) }).toEqual({
          table,
          rows: sorted(table, original[table]),
        });
      }
    } finally {
      // Leave the test user's copy empty.
      await mirrorToCloud(await createTestDatabase(), store);
      for (const table of TABLES) expect(await store.count(table)).toBe(0);
      await client.auth.signOut();
    }
  });
});
