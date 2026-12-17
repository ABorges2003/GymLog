-- GymLog: cloud copy of the phone's SQLite database (Supabase, free plan).
--
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- It can be run again safely (it only creates what is missing).
--
-- One table per app table (src/db/schema.ts), with the same columns plus
-- user_id. Values are kept as the phone stores them (dates as text, numbers
-- as double precision, 0/1 for yes/no), so a restore gives back exactly the
-- same rows. There are no foreign keys between tables on purpose: the phone
-- checks them, and a sync stopped halfway can never be blocked by them.
--
-- Security: Row Level Security on every table. A signed-in user can only
-- read and write their own rows; without signing in (anon key alone) nothing
-- can be read or written. New tables in the app need a new file here too.

create table if not exists public.exercises (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  muscle_group text not null,
  equipment text,
  is_custom double precision not null,
  is_archived double precision not null,
  is_favorite double precision not null,
  primary key (user_id, id)
);

create table if not exists public.routines (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  created_at text not null,
  primary key (user_id, id)
);

create table if not exists public.routine_exercises (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  routine_id text not null,
  exercise_id text not null,
  position double precision not null,
  target_sets double precision,
  target_reps double precision,
  progression text,
  primary key (user_id, id)
);

create table if not exists public.routine_sets (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  routine_exercise_id text not null,
  position double precision not null,
  set_type text not null,
  reps double precision,
  weight_kg double precision,
  to_failure double precision not null,
  assisted_reps double precision,
  primary key (user_id, id)
);

create table if not exists public.workouts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  started_at text not null,
  finished_at text,
  notes text,
  routine_id text,
  primary key (user_id, id)
);

create table if not exists public.workout_exercises (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  workout_id text not null,
  exercise_id text not null,
  position double precision not null,
  primary key (user_id, id)
);

create table if not exists public.workout_sets (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  workout_exercise_id text not null,
  position double precision not null,
  set_type text not null,
  reps double precision,
  weight_kg double precision,
  planned_reps double precision,
  planned_weight_kg double precision,
  assisted_reps double precision,
  to_failure double precision not null,
  primary key (user_id, id)
);

create table if not exists public.body_weight_entries (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  date text not null,
  weight_kg double precision not null,
  primary key (user_id, id)
);

create table if not exists public.body_weight_phases (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  start_date text not null,
  end_date text,
  created_at text not null,
  primary key (user_id, id)
);

create table if not exists public.app_settings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null,
  value text not null,
  primary key (user_id, key)
);

create table if not exists public.foods (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  basis text not null,
  basis_amount double precision not null,
  kcal double precision not null,
  protein_g double precision not null,
  carbs_g double precision not null,
  fat_g double precision not null,
  is_archived double precision not null,
  measure text not null,
  primary key (user_id, id)
);

create table if not exists public.food_entries (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  date text not null,
  meal text not null,
  food_id text not null,
  amount double precision not null,
  kcal double precision not null,
  protein_g double precision not null,
  carbs_g double precision not null,
  fat_g double precision not null,
  created_at text not null,
  primary key (user_id, id)
);

create table if not exists public.water_days (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date text not null,
  ml double precision not null,
  primary key (user_id, date)
);

create table if not exists public.recurring_tasks (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  title text not null,
  weekdays double precision not null,
  start_date text not null,
  end_date text,
  created_at text not null,
  primary key (user_id, id)
);

create table if not exists public.day_tasks (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  date text not null,
  title text not null,
  done double precision not null,
  created_at text not null,
  recurring_id text,
  skipped double precision not null,
  primary key (user_id, id)
);

create table if not exists public.agenda_events (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  date text not null,
  time text not null,
  title text not null,
  notes text,
  remind_minutes double precision,
  created_at text not null,
  primary key (user_id, id)
);

do $$
declare
  t text;
begin
  foreach t in array array[
    'exercises', 'routines', 'routine_exercises', 'routine_sets',
    'workouts', 'workout_exercises', 'workout_sets',
    'body_weight_entries', 'body_weight_phases', 'app_settings',
    'foods', 'food_entries', 'water_days',
    'recurring_tasks', 'day_tasks', 'agenda_events'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    -- Nothing for visitors without a session; only the four row operations
    -- for signed-in users (and RLS limits them to their own rows).
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format(
      'grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('drop policy if exists "Own rows only" on public.%I', t);
    execute format(
      'create policy "Own rows only" on public.%I for all to authenticated '
      'using ((select auth.uid()) = user_id) '
      'with check ((select auth.uid()) = user_id)', t);
  end loop;
end
$$;
