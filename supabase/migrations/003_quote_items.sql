-- VW Impex: quote list ("cart") items. Run once in Supabase -> SQL Editor. Safe to run again.
-- One quote can have many products. Until this is run, quotes still save (items are skipped with a console warning).

create table if not exists public.quote_items (
  id        uuid primary key default gen_random_uuid(),
  quote_id  uuid not null references public.quotes(id) on delete cascade,
  part_no   text not null check (char_length(part_no) between 1 and 300),
  brand     text check (char_length(brand) <= 200),
  url       text check (char_length(url) <= 500),
  quantity  integer not null check (quantity > 0 and quantity <= 10000000),
  position  integer not null default 0
);
create index if not exists quote_items_quote_idx on public.quote_items (quote_id, position);

-- privileges: nothing for anonymous visitors; customers can read and add items, never change or delete them
revoke all on public.quote_items from anon;
revoke all on public.quote_items from authenticated;
grant select, insert on public.quote_items to authenticated;

alter table public.quote_items enable row level security;

drop policy if exists "quote_items read own" on public.quote_items;
create policy "quote_items read own" on public.quote_items for select to authenticated
  using (exists (select 1 from public.quotes q where q.id = quote_id and q.user_id = (select auth.uid())));

drop policy if exists "quote_items insert own" on public.quote_items;
create policy "quote_items insert own" on public.quote_items for insert to authenticated
  with check (exists (select 1 from public.quotes q where q.id = quote_id and q.user_id = (select auth.uid())));
