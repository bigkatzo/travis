-- Travis schema for Supabase (Postgres)
-- Apply when a Supabase project is connected. Demo mode does not need this.
-- Companion RLS policies: supabase/rls.sql

create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  avatar_url text,
  email text,
  phone text,
  home_currency text not null default 'USD',
  locale text default 'en',
  created_at timestamptz not null default now()
);

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  destination text not null,
  occasion text,
  honoree text,
  start_date date,
  end_date date,
  date_flexibility text,
  group_size int not null default 2,
  budget_level text,
  vibe text,
  currency text not null default 'USD',
  status text not null default 'draft'
    check (status in ('draft', 'planning', 'locked', 'archived')),
  cover_image_url text,
  intake_raw_text text,
  extracted_json jsonb,
  invite_pin_hash text,
  invite_pin_enabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  slot_label text not null,
  display_name text not null,
  lore_description text,
  role text,
  photo_url text,
  ig_handle text,
  phone text,
  email text,
  is_leader boolean not null default false,
  color text,
  joined_at timestamptz,
  unique (trip_id, slot_label)
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  token text not null unique,
  created_by uuid not null references public.profiles (id),
  expires_at timestamptz,
  max_uses int,
  uses int not null default 0,
  active boolean not null default true,
  channel text,
  created_at timestamptz not null default now()
);

create table if not exists public.intake_questions (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  question text not null,
  options_json jsonb not null default '[]',
  allow_free_text boolean not null default true,
  answer_json jsonb
);

create table if not exists public.preferences (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  kind text not null check (kind in ('must', 'preference', 'dealbreaker')),
  category text not null,
  value_json jsonb not null,
  strength text not null check (strength in ('hard', 'soft')),
  visibility text not null check (visibility in ('group', 'anonymous_group', 'private')),
  source text not null check (source in ('quiz', 'assistant', 'manual')),
  created_at timestamptz not null default now()
);

create table if not exists public.assistant_threads (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  unique (trip_id, member_id)
);

create table if not exists public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.assistant_threads (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  tool_calls_json jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.options (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  type text not null check (type in ('flight', 'stay', 'restaurant', 'activity', 'place')),
  provider text,
  provider_ref text,
  title text not null,
  price_amount numeric,
  price_currency text,
  price_per_person boolean default false,
  url text,
  data_json jsonb,
  fetched_at timestamptz,
  added_by uuid references public.trip_members (id)
);

create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  target_type text not null,
  target_id uuid not null,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  value text not null check (value in ('yes', 'maybe', 'no')),
  comment text,
  updated_at timestamptz not null default now(),
  unique (target_type, target_id, member_id)
);

create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  target_type text not null,
  target_id uuid not null,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  description text not null,
  category text not null,
  amount_minor bigint not null,
  currency text not null,
  fx_rate_to_trip_currency numeric not null default 1,
  fx_date date,
  trip_amount_minor bigint not null,
  expense_date date not null,
  split_method text not null check (split_method in ('equal', 'exact', 'percent', 'shares')),
  receipt_url text,
  created_by uuid not null references public.trip_members (id),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.expense_payers (
  expense_id uuid not null references public.expenses (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  paid_minor bigint not null,
  primary key (expense_id, member_id)
);

create table if not exists public.expense_splits (
  expense_id uuid not null references public.expenses (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  owed_minor bigint not null,
  weight numeric,
  primary key (expense_id, member_id)
);

create table if not exists public.settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  from_member_id uuid not null references public.trip_members (id),
  to_member_id uuid not null references public.trip_members (id),
  amount_minor bigint not null,
  currency text not null,
  fx_rate numeric default 1,
  settled_at timestamptz not null default now(),
  recorded_by uuid not null references public.trip_members (id),
  payment_ref text
);

create table if not exists public.missions (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  type text not null,
  label text not null,
  status text not null check (status in ('open', 'done')),
  points int not null default 0
);

create table if not exists public.activity_events (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  actor_member_id uuid references public.trip_members (id),
  type text not null,
  payload jsonb not null default '{}',
  source text not null check (source in ('user', 'assistant', 'system')),
  created_at timestamptz not null default now()
);

create index if not exists trips_owner_idx on public.trips (owner_id);
create index if not exists trip_members_trip_idx on public.trip_members (trip_id);
create index if not exists trip_members_user_idx on public.trip_members (user_id);
create index if not exists invites_token_idx on public.invites (token);
create index if not exists votes_target_idx on public.votes (target_type, target_id);
create index if not exists expenses_trip_idx on public.expenses (trip_id);
