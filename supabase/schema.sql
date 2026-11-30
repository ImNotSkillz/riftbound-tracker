-- Riftbound Tracker schema. Paste into Supabase → SQL Editor → Run.
-- Every row belongs to the logged-in user; Row Level Security makes other users' rows invisible.

create table if not exists collection (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  card_id bigint not null,
  qty int not null default 0 check (qty >= 0),
  qty_foil int not null default 0 check (qty_foil >= 0),
  primary key (user_id, card_id)
);

create table if not exists binders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 100),
  created_at timestamptz not null default now()
);

create table if not exists binder_cards (
  binder_id uuid not null references binders on delete cascade,
  card_id bigint not null,
  foil boolean not null default false,
  qty int not null check (qty >= 1),
  primary key (binder_id, card_id, foil)
);

create table if not exists cm_override (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  card_id bigint not null,
  cm_id bigint not null,
  primary key (user_id, card_id)
);

alter table collection enable row level security;
alter table binders enable row level security;
alter table binder_cards enable row level security;
alter table cm_override enable row level security;

drop policy if exists own_collection on collection;
create policy own_collection on collection for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_binders on binders;
create policy own_binders on binders for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_binder_cards on binder_cards;
create policy own_binder_cards on binder_cards for all to authenticated
  using (exists (select 1 from binders b where b.id = binder_id and b.user_id = auth.uid()))
  with check (exists (select 1 from binders b where b.id = binder_id and b.user_id = auth.uid()));

drop policy if exists own_override on cm_override;
create policy own_override on cm_override for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- New Supabase projects grant nothing on new tables: the logged-in user needs these, RLS still limits rows to their own.
grant select, insert, update, delete on collection, binders, binder_cards, cm_override to authenticated;
-- The daily GitHub job pings binders with the public key to keep the free project awake; RLS returns no rows to anon.
grant select on binders to anon;

-- Wishlist: cards the user wants (not necessarily owned).
create table if not exists wishlist (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  card_id bigint not null,
  added_at timestamptz not null default now(),
  primary key (user_id, card_id)
);
alter table wishlist enable row level security;
drop policy if exists own_wishlist on wishlist;
create policy own_wishlist on wishlist for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on wishlist to authenticated;
