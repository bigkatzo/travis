-- Travis Step 1 core schema
-- Better Auth identity + trip_id-first multiplayer tables.
-- Domain contracts (broader product types): src/lib/travis-schema.ts
-- Drizzle mirror: src/db/schema.ts
--
-- Server routes talk to Postgres via Drizzle (service / pooled DATABASE_URL).
-- RLS is enabled on every public table with no permissive policies so direct
-- anon/authenticated PostgREST table dumps are denied until explicit policies
-- are added later.

-- ---------------------------------------------------------------------------
-- Extensions (postgis + vector live in the extensions schema)
-- ---------------------------------------------------------------------------
create schema if not exists extensions;

create extension if not exists "pgcrypto" with schema extensions;
create extension if not exists "vector" with schema extensions;
create extension if not exists "postgis" with schema extensions;

-- Keep public search_path usable for gen_random_uuid when needed.
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- updated_at helper
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Better Auth: user / session / account / verification
-- ---------------------------------------------------------------------------
create table if not exists public."user" (
  id text primary key,
  name text not null,
  email text not null unique,
  email_verified boolean not null default false,
  image text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists user_set_updated_at on public."user";
create trigger user_set_updated_at
  before update on public."user"
  for each row execute function public.set_updated_at();

create table if not exists public.session (
  id text primary key,
  expires_at timestamptz not null,
  token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ip_address text,
  user_agent text,
  user_id text not null references public."user" (id) on delete cascade
);

create index if not exists session_user_id_idx on public.session (user_id);

drop trigger if exists session_set_updated_at on public.session;
create trigger session_set_updated_at
  before update on public.session
  for each row execute function public.set_updated_at();

create table if not exists public.account (
  id text primary key,
  account_id text not null,
  provider_id text not null,
  user_id text not null references public."user" (id) on delete cascade,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists account_user_id_idx on public.account (user_id);

drop trigger if exists account_set_updated_at on public.account;
create trigger account_set_updated_at
  before update on public.account
  for each row execute function public.set_updated_at();

create table if not exists public.verification (
  id text primary key,
  identifier text not null,
  value text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists verification_identifier_idx
  on public.verification (identifier);

drop trigger if exists verification_set_updated_at on public.verification;
create trigger verification_set_updated_at
  before update on public.verification
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- trips
-- ---------------------------------------------------------------------------
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  title text not null,
  destination text,
  start_date date,
  end_date date,
  currency text not null default 'USD'
    check (char_length(currency) = 3),
  owner_user_id text references public."user" (id) on delete restrict,
  status text not null default 'draft'
    check (status in ('draft', 'planning', 'booking', 'active', 'archived')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trips_slug_format check (
    slug ~ '^[a-z0-9]+(-[a-z0-9]+)?$'
  )
);

create unique index if not exists trips_slug_lower_uidx
  on public.trips (lower(slug));
create index if not exists trips_owner_user_id_idx on public.trips (owner_user_id);
create index if not exists trips_status_idx on public.trips (status);

drop trigger if exists trips_set_updated_at on public.trips;
create trigger trips_set_updated_at
  before update on public.trips
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- trip_members (user_id nullable for zero-wall guest join)
-- ---------------------------------------------------------------------------
create table if not exists public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id text references public."user" (id) on delete set null,
  guest_token_hash text,
  display_name text not null,
  avatar_url text,
  role text not null default 'guest'
    check (role in ('captain', 'member', 'guest')),
  party_size int not null default 1
    check (party_size >= 1 and party_size <= 50),
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists trip_members_trip_id_idx
  on public.trip_members (trip_id);
create index if not exists trip_members_trip_role_idx
  on public.trip_members (trip_id, role);
create index if not exists trip_members_user_id_idx
  on public.trip_members (user_id);
create unique index if not exists trip_members_trip_user_uidx
  on public.trip_members (trip_id, user_id)
  where user_id is not null;
create index if not exists trip_members_guest_token_hash_idx
  on public.trip_members (guest_token_hash)
  where guest_token_hash is not null;

drop trigger if exists trip_members_set_updated_at on public.trip_members;
create trigger trip_members_set_updated_at
  before update on public.trip_members
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- explore_items
-- ---------------------------------------------------------------------------
create table if not exists public.explore_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  category text not null
    check (category in ('flight', 'stay', 'activity', 'food')),
  provider text,
  external_id text,
  title text not null,
  price_minor bigint check (price_minor is null or price_minor >= 0),
  currency text check (currency is null or char_length(currency) = 3),
  cancellation_policy jsonb,
  location jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_by_member_id uuid references public.trip_members (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists explore_items_trip_id_idx
  on public.explore_items (trip_id);
create index if not exists explore_items_trip_category_idx
  on public.explore_items (trip_id, category);
create index if not exists explore_items_trip_created_idx
  on public.explore_items (trip_id, created_at desc);

drop trigger if exists explore_items_set_updated_at on public.explore_items;
create trigger explore_items_set_updated_at
  before update on public.explore_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- votes (unique per explore item + member)
-- ---------------------------------------------------------------------------
create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  explore_item_id uuid not null references public.explore_items (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  value text not null check (value in ('yes', 'maybe', 'no')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (explore_item_id, member_id)
);

create index if not exists votes_trip_id_idx on public.votes (trip_id);
create index if not exists votes_trip_item_idx
  on public.votes (trip_id, explore_item_id);
create index if not exists votes_trip_member_idx
  on public.votes (trip_id, member_id);

drop trigger if exists votes_set_updated_at on public.votes;
create trigger votes_set_updated_at
  before update on public.votes
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- plan_items
-- ---------------------------------------------------------------------------
create table if not exists public.plan_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  day_index int not null default 0,
  starts_at timestamptz,
  ends_at timestamptz,
  title text not null,
  venue_name text,
  lat double precision,
  lng double precision,
  explore_item_id uuid references public.explore_items (id) on delete set null,
  booking_status text not null default 'none',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists plan_items_trip_id_idx on public.plan_items (trip_id);
create index if not exists plan_items_trip_day_idx
  on public.plan_items (trip_id, day_index, starts_at);
create index if not exists plan_items_trip_explore_idx
  on public.plan_items (trip_id, explore_item_id)
  where explore_item_id is not null;

drop trigger if exists plan_items_set_updated_at on public.plan_items;
create trigger plan_items_set_updated_at
  before update on public.plan_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- tab_entries (cent-exact ledger; amount_minor integers)
-- ---------------------------------------------------------------------------
create table if not exists public.tab_entries (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  payer_member_id uuid references public.trip_members (id) on delete set null,
  amount_minor bigint not null,
  currency text not null check (char_length(currency) = 3),
  split_json jsonb not null default '{}'::jsonb,
  kind text not null default 'expense'
    check (kind in ('expense', 'settlement', 'refund', 'fee', 'trip_pot_deposit')),
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists tab_entries_idempotency_uidx
  on public.tab_entries (idempotency_key);
create index if not exists tab_entries_trip_id_idx on public.tab_entries (trip_id);
create index if not exists tab_entries_trip_created_idx
  on public.tab_entries (trip_id, created_at desc);
create index if not exists tab_entries_trip_kind_idx
  on public.tab_entries (trip_id, kind);

drop trigger if exists tab_entries_set_updated_at on public.tab_entries;
create trigger tab_entries_set_updated_at
  before update on public.tab_entries
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- agent_memories (optional pgvector embedding)
-- ---------------------------------------------------------------------------
create table if not exists public.agent_memories (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references public.trips (id) on delete cascade,
  user_id text references public."user" (id) on delete cascade,
  scope text not null check (scope in ('trip', 'user', 'member')),
  key text not null,
  value_json jsonb not null default '{}'::jsonb,
  content_text text,
  embedding extensions.vector(1536),
  superseded_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agent_memories_scope_refs check (
    (scope = 'trip' and trip_id is not null)
    or (scope = 'user' and user_id is not null)
    or (scope = 'member' and trip_id is not null)
  )
);

create index if not exists agent_memories_trip_id_idx
  on public.agent_memories (trip_id);
create index if not exists agent_memories_trip_scope_idx
  on public.agent_memories (trip_id, scope);
create index if not exists agent_memories_user_id_idx
  on public.agent_memories (user_id);
create index if not exists agent_memories_scope_key_idx
  on public.agent_memories (scope, key);

drop trigger if exists agent_memories_set_updated_at on public.agent_memories;
create trigger agent_memories_set_updated_at
  before update on public.agent_memories
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- support_cases
-- ---------------------------------------------------------------------------
create table if not exists public.support_cases (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  booking_ref text,
  provider text,
  category text,
  status text not null default 'detected'
    check (status in (
      'detected',
      'evidence_collected',
      'api_attempted',
      'negotiating',
      'awaiting_user_approval',
      'resolved_recovered',
      'escalated_human',
      'closed'
    )),
  requested_minor bigint,
  recovered_minor bigint,
  currency text check (currency is null or char_length(currency) = 3),
  case_email text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists support_cases_trip_id_idx
  on public.support_cases (trip_id);
create index if not exists support_cases_trip_status_idx
  on public.support_cases (trip_id, status);
create index if not exists support_cases_status_idx
  on public.support_cases (status);

drop trigger if exists support_cases_set_updated_at on public.support_cases;
create trigger support_cases_set_updated_at
  before update on public.support_cases
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: enable on EVERY public table.
-- No permissive policies here. Direct PostgREST access is denied by default.
-- App/server routes use the pooled service connection (bypasses RLS).
-- ---------------------------------------------------------------------------
alter table public."user" enable row level security;
alter table public.session enable row level security;
alter table public.account enable row level security;
alter table public.verification enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.explore_items enable row level security;
alter table public.votes enable row level security;
alter table public.plan_items enable row level security;
alter table public.tab_entries enable row level security;
alter table public.agent_memories enable row level security;
alter table public.support_cases enable row level security;

-- No CREATE POLICY statements on purpose: with RLS enabled and zero policies,
-- anon/authenticated PostgREST roles cannot SELECT/INSERT/UPDATE/DELETE.
-- Explicit member policies land in a later migration once product rules are wired.
