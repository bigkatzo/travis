-- Travis PM audit additions (additive on top of 0001_travis_core.sql)
-- Idempotent. Domain contracts: src/lib/travis-schema.ts
-- Architecture: docs/architecture-schema.md
--
-- Adds: votes.proposed_time, itinerary_items, expenses.split_mode, expense_splits.share_weight.
-- Does not rewrite 0001; apply 0001 first, then this file.

-- ---------------------------------------------------------------------------
-- votes.proposed_time (optional clock / ISO slot attached to a yes vote)
-- ---------------------------------------------------------------------------
alter table public.votes
  add column if not exists proposed_time text;

comment on column public.votes.proposed_time is
  'Optional proposed clock label or ISO datetime for this ballot (e.g. activity yes + time). Cleared on unvote.';

-- Unvoting: DELETE the votes row for (item_id, member_id). Do not store a null/empty value.

-- ---------------------------------------------------------------------------
-- itinerary_items (locked / ordered plan slots)
-- ---------------------------------------------------------------------------
create table if not exists public.itinerary_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  option_id uuid references public.trip_items (id) on delete set null,
  day_date date not null,
  slot_label text,
  sort_order int not null default 0,
  locked boolean not null default false,
  created_by uuid references public.trip_members (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists itinerary_items_trip_idx
  on public.itinerary_items (trip_id);
create index if not exists itinerary_items_trip_day_idx
  on public.itinerary_items (trip_id, day_date, sort_order);
create index if not exists itinerary_items_trip_option_idx
  on public.itinerary_items (trip_id, option_id)
  where option_id is not null;
create index if not exists itinerary_items_option_idx
  on public.itinerary_items (option_id)
  where option_id is not null;

comment on table public.itinerary_items is
  'Ordered day slots for a trip plan. locked=true means the slot stays put (wedding anchors, round-2 majority locks).';
comment on column public.itinerary_items.locked is
  'When true, members cannot move or remove this slot. Wedding / booked anchors and round-2 majority locks set this.';

alter table public.itinerary_items enable row level security;

drop policy if exists itinerary_items_member on public.itinerary_items;
create policy itinerary_items_member on public.itinerary_items
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id));

-- ---------------------------------------------------------------------------
-- expenses.split_mode (PM name for equal|exact|shares|percent)
-- split_method remains the 0001 column and still allows party_size.
-- split_mode mirrors the four PM values; party_size maps to shares.
-- ---------------------------------------------------------------------------
alter table public.expenses
  add column if not exists split_mode text;

update public.expenses
set split_mode = case
  when split_method in ('equal', 'exact', 'shares', 'percent') then split_method
  when split_method = 'party_size' then 'shares'
  else 'equal'
end
where split_mode is null;

alter table public.expenses
  alter column split_mode set default 'equal';

alter table public.expenses
  alter column split_mode set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'expenses_split_mode_check'
      and conrelid = 'public.expenses'::regclass
  ) then
    alter table public.expenses
      add constraint expenses_split_mode_check
      check (split_mode in ('equal', 'exact', 'shares', 'percent'));
  end if;
end $$;

comment on column public.expenses.split_mode is
  'PM split mode: equal|exact|shares|percent. Mirrors split_method; party_size is stored as shares (weights from trip_members.party_size).';
comment on column public.expenses.split_method is
  '0001 split method. Includes party_size. Prefer split_mode for equal|exact|shares|percent; keep writing both columns in sync.';

create index if not exists expenses_trip_split_mode_idx
  on public.expenses (trip_id, split_mode)
  where deleted_at is null;

-- ---------------------------------------------------------------------------
-- expense_splits.share_weight (PM name; weight remains for 0001 compatibility)
-- ---------------------------------------------------------------------------
alter table public.expense_splits
  add column if not exists share_weight numeric;

update public.expense_splits
set share_weight = weight
where share_weight is null and weight is not null;

comment on column public.expense_splits.share_weight is
  'Share / percent / party-size weight for this member on the expense. Mirrors weight when both are set.';
comment on column public.expense_splits.weight is
  '0001 weight column. Prefer share_weight; keep both in sync when writing splits.';
