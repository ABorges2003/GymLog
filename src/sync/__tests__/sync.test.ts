import type { SQLiteDatabase } from "expo-sqlite";

import { migrate } from "@/db/migrations";
import { readAllTables, replaceData } from "@/db/repositories/backup";
import { getPendingCount, getSyncState } from "@/db/repositories/sync";
import { ROW_KEYS, TABLES, type TableName } from "@/db/schema";
import { createBackup } from "@/lib/backup";
import {
  compareCounts,
  downloadCloud,
  mirrorToCloud,
  pushChanges,
  restoreFromCloud,
} from "@/sync/sync";
import { FakeCloud } from "@/test-utils/fake-cloud";
import { createTestDatabase } from "@/test-utils/sqlite";

// Fake sample data in every table (never real exports).
async function addSampleData(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    INSERT INTO exercises (id, name, muscle_group, equipment, is_favorite)
      VALUES ('ex-bench', 'Supino', 'chest', 'barbell', 1),
             ('ex-row', 'Remada', 'back', 'barbell', 0);
    INSERT INTO routines (id, name, created_at)
      VALUES ('r-push', 'Push', '2026-10-01T10:00:00.000Z');
    INSERT INTO routine_exercises (id, routine_id, exercise_id, position, progression)
      VALUES ('re-1', 'r-push', 'ex-bench', 1, 'increase');
    INSERT INTO routine_sets (id, routine_exercise_id, position, set_type, reps, weight_kg, to_failure, assisted_reps)
      VALUES ('rs-1', 're-1', 1, 'warmup', NULL, 40, 0, NULL),
             ('rs-2', 're-1', 2, 'top', 6, 100, 0, 1),
             ('rs-3', 're-1', 3, 'backoff', NULL, 85.5, 1, NULL);
    INSERT INTO workouts (id, started_at, finished_at, notes, routine_id)
      VALUES ('w-1', '2026-10-02T18:00:00.000Z', '2026-10-02T19:00:00.000Z', 'Bom', 'r-push');
    INSERT INTO workout_exercises (id, workout_id, exercise_id, position)
      VALUES ('we-1', 'w-1', 'ex-bench', 1);
    INSERT INTO workout_sets (id, workout_exercise_id, position, set_type, reps, weight_kg, planned_reps, planned_weight_kg, assisted_reps, to_failure)
      VALUES ('ws-1', 'we-1', 1, 'top', 4.5, 100, 6, 100, NULL, 0),
             ('ws-2', 'we-1', 2, 'backoff', NULL, 85, NULL, 85, NULL, 1);
    INSERT INTO body_weight_entries (id, date, weight_kg)
      VALUES ('bw-1', '2026-10-01', 80.2), ('bw-2', '2026-10-02', 80.4);
    INSERT INTO body_weight_phases (id, name, start_date, end_date, created_at)
      VALUES ('ph-1', 'Bulk', '2026-09-01', NULL, '2026-09-01T08:00:00.000Z');
    INSERT INTO app_settings (key, value)
      VALUES ('body_weight_goal_kg', '85'), ('theme', 'dark'),
             ('diet_goals', '{"kcal":2800}'), ('water_goal_ml', '3000');
    INSERT INTO foods (id, name, basis, basis_amount, kcal, protein_g, carbs_g, fat_g, measure)
      VALUES ('f-1', 'Aveia', 'grams', 100, 380, 13, 60, 7, 'g'),
             ('f-2', 'Leite', 'grams', 100, 47, 3.4, 4.9, 1.6, 'ml');
    INSERT INTO food_entries (id, date, meal, food_id, amount, kcal, protein_g, carbs_g, fat_g, created_at)
      VALUES ('fe-1', '2026-10-02', 'breakfast', 'f-1', 80, 304, 10.4, 48, 5.6, '2026-10-02T08:00:00.000Z');
    INSERT INTO water_days (date, ml) VALUES ('2026-10-02', 2500);
    INSERT INTO recurring_tasks (id, title, weekdays, start_date, end_date, created_at)
      VALUES ('rt-1', 'Alongar', 42, '2026-10-01', NULL, '2026-10-01T08:00:00.000Z');
    INSERT INTO day_tasks (id, date, title, done, created_at, recurring_id, skipped)
      VALUES ('dt-1', '2026-10-02', 'Comprar aveia', 1, '2026-10-02T08:00:00.000Z', NULL, 0),
             ('dt-2', '2026-10-02', 'Alongar', 0, '2026-10-02T08:00:00.000Z', 'rt-1', 0);
    INSERT INTO agenda_events (id, date, time, title, notes, remind_minutes, created_at)
      VALUES ('ev-1', '2026-10-05', '09:30', 'Dentista', NULL, 60, '2026-10-01T08:00:00.000Z');
  `);
}

function sortByKey(table: TableName, rows: Record<string, unknown>[]) {
  const key = ROW_KEYS[table];
  return [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key])));
}

// The cloud holds exactly the phone's rows.
async function expectCloudEqualsPhone(db: SQLiteDatabase, cloud: FakeCloud) {
  const phone = await readAllTables(db);
  for (const table of TABLES) {
    expect({ table, rows: cloud.rows(table) }).toEqual({
      table,
      rows: sortByKey(table, phone[table]),
    });
  }
}

async function newPhoneWithData() {
  const db = await createTestDatabase();
  await addSampleData(db);
  return db;
}

describe("migration v21", () => {
  it("notes every existing row, so the first sync sends everything", async () => {
    const db = await createTestDatabase(20);
    await addSampleData(db);
    await migrate(db);

    const total = Object.values(await readAllTables(db)).reduce(
      (sum, rows) => sum + rows.length,
      0,
    );
    expect(total).toBeGreaterThan(0);
    expect(await getPendingCount(db)).toBe(total);
  });

  it("keeps one entry per row however many times it changes", async () => {
    const db = await createTestDatabase();
    await db.execAsync(`
      INSERT INTO body_weight_entries (id, date, weight_kg) VALUES ('bw', '2026-10-01', 80);
      UPDATE body_weight_entries SET weight_kg = 81 WHERE id = 'bw';
      UPDATE body_weight_entries SET weight_kg = 82 WHERE id = 'bw';
    `);
    expect(await getPendingCount(db)).toBe(1);
  });

  it("notes the children deleted by a cascade", async () => {
    const db = await newPhoneWithData();
    await pushChanges(db, new FakeCloud());
    await db.runAsync("DELETE FROM workouts WHERE id = ?", "w-1");
    // The workout, its exercise and its two sets.
    expect(await getPendingCount(db)).toBe(4);
  });
});

describe("pushChanges", () => {
  it("first sync only reads the phone and leaves the cloud equal to it", async () => {
    const db = await newPhoneWithData();
    const before = await readAllTables(db);
    const cloud = new FakeCloud();

    const result = await pushChanges(db, cloud);

    expect(await readAllTables(db)).toEqual(before);
    expect(result.remaining).toBe(0);
    await expectCloudEqualsPhone(db, cloud);
    for (const row of await compareCounts(db, cloud)) {
      expect(row.cloud).toBe(row.phone);
    }
    expect(await getSyncState(db, "last_sync_at")).not.toBeNull();
  });

  it("with no network fails, keeps every change and changes nothing on the phone", async () => {
    const db = await newPhoneWithData();
    const before = await readAllTables(db);
    const pending = await getPendingCount(db);
    const cloud = new FakeCloud();
    cloud.offline = true;

    await expect(pushChanges(db, cloud)).rejects.toThrow();

    expect(await getPendingCount(db)).toBe(pending);
    expect(await readAllTables(db)).toEqual(before);
    expect(await getSyncState(db, "last_sync_at")).toBeNull();
  });

  it("when the network fails halfway, sends the rest next time without duplicates", async () => {
    const db = await newPhoneWithData();
    const cloud = new FakeCloud();
    cloud.failWhen = (_, index) => index === 3;

    await expect(pushChanges(db, cloud)).rejects.toThrow();
    // What was accepted is no longer pending; the rest is.
    expect(cloud.rows("exercises")).toHaveLength(2);
    expect(await getPendingCount(db)).toBeGreaterThan(0);

    cloud.failWhen = null;
    await pushChanges(db, cloud);
    expect(await getPendingCount(db)).toBe(0);
    await expectCloudEqualsPhone(db, cloud);
  });

  it("sending again never duplicates rows and sends the latest values", async () => {
    const db = await newPhoneWithData();
    const cloud = new FakeCloud();
    await pushChanges(db, cloud);
    await pushChanges(db, cloud);
    await db.runAsync(
      "UPDATE body_weight_entries SET weight_kg = ? WHERE id = ?",
      81,
      "bw-1",
    );
    // The same change noted twice (e.g. an import of the same data).
    await db.runAsync(
      "UPDATE body_weight_entries SET weight_kg = ? WHERE id = ?",
      81,
      "bw-1",
    );

    const result = await pushChanges(db, cloud);

    expect(result.sent).toBe(1);
    expect(cloud.rows("body_weight_entries")).toEqual([
      { id: "bw-1", date: "2026-10-01", weight_kg: 81 },
      { id: "bw-2", date: "2026-10-02", weight_kg: 80.4 },
    ]);
    await expectCloudEqualsPhone(db, cloud);
  });

  it("deletes in the cloud what was deleted on the phone, cascades included", async () => {
    const db = await newPhoneWithData();
    const cloud = new FakeCloud();
    await pushChanges(db, cloud);

    await db.runAsync("DELETE FROM workouts WHERE id = ?", "w-1");
    await db.runAsync("DELETE FROM water_days WHERE date = ?", "2026-10-02");
    await db.runAsync("DELETE FROM app_settings WHERE key = ?", "water_goal_ml");
    const result = await pushChanges(db, cloud);

    expect(result.deleted).toBe(6);
    expect(cloud.rows("workouts")).toEqual([]);
    expect(cloud.rows("workout_exercises")).toEqual([]);
    expect(cloud.rows("workout_sets")).toEqual([]);
    expect(cloud.rows("water_days")).toEqual([]);
    await expectCloudEqualsPhone(db, cloud);
  });

  it("a row changed while being sent stays pending and is sent next time", async () => {
    const db = await newPhoneWithData();
    const cloud = new FakeCloud();
    let changed = false;
    cloud.beforeAnswer = async (call) => {
      if (call.table === "body_weight_entries" && !changed) {
        changed = true;
        await db.runAsync(
          "UPDATE body_weight_entries SET weight_kg = ? WHERE id = ?",
          79,
          "bw-1",
        );
      }
    };

    await pushChanges(db, cloud);

    expect(await getPendingCount(db)).toBe(0);
    expect(cloud.rows("body_weight_entries")[0].weight_kg).toBe(79);
    await expectCloudEqualsPhone(db, cloud);
  });

  it("an imported backup ends up in the cloud as it is on the phone", async () => {
    const db = await newPhoneWithData();
    const cloud = new FakeCloud();
    await pushChanges(db, cloud);

    const other = await createTestDatabase();
    await other.execAsync(
      "INSERT INTO body_weight_entries (id, date, weight_kg) VALUES ('bw-x', '2026-11-01', 90)",
    );
    const backup = createBackup(await readAllTables(other), 21, [
      "body_weight",
    ]);
    await replaceData(db, backup, ["body_weight"]);
    await pushChanges(db, cloud);

    expect(cloud.rows("body_weight_entries")).toEqual([
      { id: "bw-x", date: "2026-11-01", weight_kg: 90 },
    ]);
    await expectCloudEqualsPhone(db, cloud);
  });
});

describe("mirrorToCloud", () => {
  it("makes the cloud equal to the phone, removing rows the phone does not have", async () => {
    const db = await newPhoneWithData();
    const cloud = new FakeCloud();
    await cloud.upsert("foods", [
      {
        id: "f-old",
        name: "Antigo",
        basis: "unit",
        basis_amount: 1,
        kcal: 1,
        protein_g: 0,
        carbs_g: 0,
        fat_g: 0,
        is_archived: 0,
        measure: "g",
      },
    ]);
    const before = await readAllTables(db);

    await mirrorToCloud(db, cloud);

    expect(await readAllTables(db)).toEqual(before);
    expect(await getPendingCount(db)).toBe(0);
    await expectCloudEqualsPhone(db, cloud);
  });
});

describe("restoreFromCloud", () => {
  it("restores everything on an empty phone (the theme stays the phone's)", async () => {
    const source = await newPhoneWithData();
    const cloud = new FakeCloud();
    await pushChanges(source, cloud);

    const empty = await createTestDatabase();
    await restoreFromCloud(empty, await downloadCloud(cloud));

    const restored = await readAllTables(empty);
    const original = await readAllTables(source);
    for (const table of TABLES) {
      const expected =
        table === "app_settings"
          ? original[table].filter((row) => row.key !== "theme")
          : original[table];
      expect({ table, rows: sortByKey(table, restored[table]) }).toEqual({
        table,
        rows: sortByKey(table, expected),
      });
    }
  });

  it("refuses an empty cloud and leaves the phone as it was", async () => {
    const db = await newPhoneWithData();
    const before = await readAllTables(db);

    await expect(
      restoreFromCloud(db, await downloadCloud(new FakeCloud())),
    ).rejects.toThrow("vazia");
    expect(await readAllTables(db)).toEqual(before);
  });

  it("a network failure while downloading never touches the phone", async () => {
    const source = await newPhoneWithData();
    const cloud = new FakeCloud();
    await pushChanges(source, cloud);
    cloud.failWhen = (call) => call.table === "food_entries";

    const db = await createTestDatabase();
    await db.execAsync(
      "INSERT INTO body_weight_entries (id, date, weight_kg) VALUES ('mine', '2026-12-01', 70)",
    );
    const before = await readAllTables(db);

    await expect(downloadCloud(cloud)).rejects.toThrow();
    expect(await readAllTables(db)).toEqual(before);
  });
});
