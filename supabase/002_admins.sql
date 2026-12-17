-- GymLog: who can create accounts for other people from the app.
--
-- Run once in the SQL Editor, after 001_cloud_copy.sql. Then add yourself as
-- admin (only possible here, never from the app):
--
--   insert into public.app_admins (user_id)
--   select id from auth.users where email = 'YOUR-EMAIL';
--
-- The app reads this table only to show the "Gerir contas" screen; the
-- create-user function (supabase/functions/create-user) checks it again on
-- every request, so hiding the screen is not what protects it.

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

alter table public.app_admins enable row level security;
revoke all on table public.app_admins from anon, authenticated;
-- Signed-in users may only check whether they themselves are admins.
grant select on table public.app_admins to authenticated;
drop policy if exists "See own admin row" on public.app_admins;
create policy "See own admin row" on public.app_admins for select to authenticated
  using ((select auth.uid()) = user_id);
