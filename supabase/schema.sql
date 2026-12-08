-- VW Impex customer accounts (Supabase). Run once in Supabase -> SQL Editor. Reference copy only: Hugo does not read this file.
-- Customers live ONLY in Supabase Auth. Netlify Identity / Git Gateway (CMS editors) is a separate system.

-- ===== tables =====
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  first_name  text, last_name text, phone text, company text,
  company_registration_number text,
  address     text, city text, postal_code text, country text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.quotes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  product    text not null check (char_length(product) between 1 and 300),
  qty        integer not null check (qty > 0 and qty <= 10000000),
  message    text check (char_length(message) <= 4000),
  status     text not null default 'New',
  created_at timestamptz not null default now()
);
create index quotes_user_created_idx on public.quotes (user_id, created_at desc);

-- ===== create the profile row when a user signs up (works before email verification) =====
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, first_name, last_name)
  values (new.id, left(new.raw_user_meta_data->>'first_name', 100),
                  left(new.raw_user_meta_data->>'last_name', 100));
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- ===== privileges: nothing for anonymous visitors =====
revoke all on public.profiles, public.quotes from anon;
revoke all on public.profiles, public.quotes from authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert on public.quotes   to authenticated;   -- no update/delete: status is changed by admins only (service role)

-- ===== Row Level Security =====
alter table public.profiles enable row level security;
alter table public.quotes   enable row level security;

create policy "profiles read own"   on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "profiles insert own" on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
create policy "profiles update own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "quotes read own"     on public.quotes for select to authenticated
  using (user_id = (select auth.uid()));
create policy "quotes insert own"   on public.quotes for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'New');
