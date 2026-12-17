// All app tables, parents before children (safe order for inserts and backups).
// The table definitions themselves live in migrations.ts.
export const TABLES = [
  "exercises",
  "routines",
  "routine_exercises",
  "routine_sets",
  "workouts",
  "workout_exercises",
  "workout_sets",
  "body_weight_entries",
  "body_weight_phases",
  "app_settings",
  "foods",
  "food_entries",
  "water_days",
  "recurring_tasks",
  "day_tasks",
  "agenda_events",
] as const;

export type TableName = (typeof TABLES)[number];

// Column that identifies a row of each table (its primary key). The cloud copy
// uses it, with the user, as its key too.
export const ROW_KEYS: Record<TableName, string> = {
  exercises: "id",
  routines: "id",
  routine_exercises: "id",
  routine_sets: "id",
  workouts: "id",
  workout_exercises: "id",
  workout_sets: "id",
  body_weight_entries: "id",
  body_weight_phases: "id",
  app_settings: "key",
  foods: "id",
  food_entries: "id",
  water_days: "date",
  recurring_tasks: "id",
  day_tasks: "id",
  agenda_events: "id",
};
