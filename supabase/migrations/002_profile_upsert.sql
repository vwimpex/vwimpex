-- Run in Supabase -> SQL Editor (safe to run more than once).
-- Fixes "/account fields empty after refresh": users who signed up before the signup trigger existed have NO profiles row,
-- and an UPDATE on a missing row silently changes nothing. The site now saves with an upsert (insert-or-update), which needs an INSERT policy.

-- 1. column used by the Get Quote form
alter table public.profiles add column if not exists company_registration_number text;

-- 2. let a user create / update ONLY their own profile row
grant insert on public.profiles to authenticated;
drop policy if exists "profiles insert own" on public.profiles;
create policy "profiles insert own" on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));

-- 3. back-fill the missing profile rows for existing users
insert into public.profiles (id, first_name, last_name)
select u.id, left(u.raw_user_meta_data->>'first_name', 100), left(u.raw_user_meta_data->>'last_name', 100)
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);
