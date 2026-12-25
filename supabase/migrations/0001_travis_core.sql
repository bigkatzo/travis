-- Travis core schema (Auth + Universal Trips + Payments + AI Visuals + Agent Memory)
-- Idempotent. Apply when Supabase/Postgres is connected.
-- Domain contracts: src/lib/travis-schema.ts
-- Architecture: docs/architecture-schema.md
--
-- Guest mutations are server-validated via httpOnly cookie + service role.
-- RLS below covers authenticated owner/member access; anon direct writes are denied.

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
-- Membership helpers (SECURITY DEFINER for RLS)
-- ---------------------------------------------------------------------------
create or replace function public.is_trip_member(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = p_trip_id
      and m.user_id = auth.uid()
  ) or exists (
    select 1 from public.trips t
    where t.id = p_trip_id and t.owner_id = auth.uid()
  );
$$;

create or replace function public.is_trip_owner(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.trips t
    where t.id = p_trip_id and t.owner_id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------------------
-- profiles (auth-linked; PFP lives here and carries across trips)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  avatar_url text,
  avatar_source text not null default 'oauth'
    check (avatar_source in ('oauth', 'upload', 'ai_generated')),
  avatar_prompt text,
  email text,
  phone text,
  home_currency text not null default 'USD'
    check (char_length(home_currency) = 3),
  locale text default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- trips
-- ---------------------------------------------------------------------------
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete restrict,
  share_code text not null,
  name text not null,
  destination text,
  occasion text,
  vibe text,
  currency text not null default 'USD'
    check (char_length(currency) = 3),
  status text not null default 'draft'
    check (status in ('draft', 'planning', 'booking', 'active', 'archived')),
  start_date date,
  end_date date,
  cover_image_url text,
  cover_source text not null default 'default'
    check (cover_source in ('default', 'ai_generated', 'upload')),
  cover_status text not null default 'idle'
    check (cover_status in ('idle', 'generating', 'ready', 'failed')),
  cover_prompt text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trips_share_code_format check (
    share_code ~ '^[a-z0-9]+(-[a-z0-9]+)?$'
  )
);

create unique index if not exists trips_share_code_lower_uidx
  on public.trips (lower(share_code));

create index if not exists trips_owner_idx on public.trips (owner_id);
create index if not exists trips_status_idx on public.trips (status);

drop trigger if exists trips_set_updated_at on public.trips;
create trigger trips_set_updated_at
  before update on public.trips
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- trip_members
-- ---------------------------------------------------------------------------
create table if not exists public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  slot_label text,
  display_name text not null,
  party_size int not null default 1 check (party_size >= 1 and party_size <= 50),
  role text not null default 'member'
    check (role in ('captain', 'member', 'guest')),
  is_captain boolean not null default false,
  photo_url text,
  avatar_source text
    check (
      avatar_source is null
      or avatar_source in ('oauth', 'upload', 'ai_generated')
    ),
  avatar_prompt text,
  phone text,
  email text,
  color text,
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- trip_id-first composites for per-trip isolation at 100k+ concurrency
create index if not exists trip_members_trip_idx on public.trip_members (trip_id);
create index if not exists trip_members_trip_joined_idx
  on public.trip_members (trip_id, joined_at desc);
create index if not exists trip_members_trip_role_idx
  on public.trip_members (trip_id, role);
create index if not exists trip_members_user_idx on public.trip_members (user_id);
create unique index if not exists trip_members_trip_user_uidx
  on public.trip_members (trip_id, user_id)
  where user_id is not null;
create unique index if not exists trip_members_trip_slot_uidx
  on public.trip_members (trip_id, slot_label)
  where slot_label is not null;

drop trigger if exists trip_members_set_updated_at on public.trip_members;
create trigger trip_members_set_updated_at
  before update on public.trip_members
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- guest_sessions (cookie-backed anonymous membership)
-- ---------------------------------------------------------------------------
create table if not exists public.guest_sessions (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  claimed_at timestamptz,
  claimed_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint guest_sessions_claim_consistency check (
    (claimed_at is null and claimed_user_id is null)
    or (claimed_at is not null and claimed_user_id is not null)
  )
);

create unique index if not exists guest_sessions_token_hash_uidx
  on public.guest_sessions (token_hash);
create index if not exists guest_sessions_trip_member_idx
  on public.guest_sessions (trip_id, member_id);
create index if not exists guest_sessions_expires_idx
  on public.guest_sessions (expires_at)
  where claimed_at is null;

drop trigger if exists guest_sessions_set_updated_at on public.guest_sessions;
create trigger guest_sessions_set_updated_at
  before update on public.guest_sessions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- channel_bindings (WhatsApp / Telegram / iMessage)
-- ---------------------------------------------------------------------------
create table if not exists public.channel_bindings (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  platform text not null
    check (platform in ('whatsapp', 'telegram', 'imessage')),
  external_chat_id text not null,
  bound_by_member_id uuid references public.trip_members (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists channel_bindings_platform_chat_uidx
  on public.channel_bindings (platform, external_chat_id);
create index if not exists channel_bindings_trip_idx
  on public.channel_bindings (trip_id);

drop trigger if exists channel_bindings_set_updated_at on public.channel_bindings;
create trigger channel_bindings_set_updated_at
  before update on public.channel_bindings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- trip_items (product name: trip options; vote / book candidates)
-- ---------------------------------------------------------------------------
create table if not exists public.trip_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  item_type text not null
    check (item_type in ('flight', 'stay', 'restaurant', 'activity', 'place', 'other')),
  title text not null,
  subtitle text,
  provider text,
  provider_ref text,
  url text,
  image_url text,
  amount_minor bigint check (amount_minor is null or amount_minor >= 0),
  currency text check (currency is null or char_length(currency) = 3),
  price_per_person boolean not null default false,
  status text not null default 'proposed'
    check (status in ('proposed', 'shortlisted', 'booked', 'rejected', 'archived')),
  data_json jsonb not null default '{}'::jsonb,
  added_by_member_id uuid references public.trip_members (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists trip_items_trip_idx on public.trip_items (trip_id);
create index if not exists trip_items_trip_type_idx on public.trip_items (trip_id, item_type);
create index if not exists trip_items_trip_status_idx on public.trip_items (trip_id, status);
create index if not exists trip_items_trip_created_idx
  on public.trip_items (trip_id, created_at desc);

drop trigger if exists trip_items_set_updated_at on public.trip_items;
create trigger trip_items_set_updated_at
  before update on public.trip_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- votes
-- ---------------------------------------------------------------------------
create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  item_id uuid not null references public.trip_items (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  value text not null check (value in ('yes', 'maybe', 'no')),
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (item_id, member_id)
);

create index if not exists votes_trip_idx on public.votes (trip_id);
create index if not exists votes_trip_item_idx on public.votes (trip_id, item_id);
create index if not exists votes_trip_member_idx on public.votes (trip_id, member_id);
create index if not exists votes_item_idx on public.votes (item_id);
create index if not exists votes_member_idx on public.votes (member_id);

drop trigger if exists votes_set_updated_at on public.votes;
create trigger votes_set_updated_at
  before update on public.votes
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- item_notes
-- ---------------------------------------------------------------------------
create table if not exists public.item_notes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  item_id uuid not null references public.trip_items (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists item_notes_trip_idx on public.item_notes (trip_id);
create index if not exists item_notes_trip_item_idx on public.item_notes (trip_id, item_id);
create index if not exists item_notes_trip_member_idx
  on public.item_notes (trip_id, member_id, created_at desc);
create index if not exists item_notes_item_idx on public.item_notes (item_id);
create index if not exists item_notes_member_idx on public.item_notes (member_id);

drop trigger if exists item_notes_set_updated_at on public.item_notes;
create trigger item_notes_set_updated_at
  before update on public.item_notes
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- expenses + expense_splits
-- ---------------------------------------------------------------------------
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  description text not null,
  category text not null default 'general',
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null check (char_length(currency) = 3),
  expense_date date not null default (current_date),
  split_method text not null default 'equal'
    check (split_method in ('equal', 'exact', 'percent', 'shares', 'party_size')),
  paid_by_member_id uuid references public.trip_members (id) on delete set null,
  created_by_member_id uuid not null references public.trip_members (id) on delete restrict,
  receipt_url text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists expenses_trip_idx on public.expenses (trip_id);
create index if not exists expenses_trip_date_idx
  on public.expenses (trip_id, expense_date desc);
create index if not exists expenses_trip_active_idx
  on public.expenses (trip_id, created_at desc)
  where deleted_at is null;

drop trigger if exists expenses_set_updated_at on public.expenses;
create trigger expenses_set_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

create table if not exists public.expense_splits (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  expense_id uuid not null references public.expenses (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  owed_minor bigint not null check (owed_minor >= 0),
  weight numeric,
  created_at timestamptz not null default now(),
  unique (expense_id, member_id)
);

create index if not exists expense_splits_trip_idx on public.expense_splits (trip_id);
create index if not exists expense_splits_trip_expense_idx
  on public.expense_splits (trip_id, expense_id);
create index if not exists expense_splits_trip_member_idx
  on public.expense_splits (trip_id, member_id);
create index if not exists expense_splits_expense_idx on public.expense_splits (expense_id);
create index if not exists expense_splits_member_idx on public.expense_splits (member_id);

-- ---------------------------------------------------------------------------
-- spending_pools
-- ---------------------------------------------------------------------------
create table if not exists public.spending_pools (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  name text not null default 'Trip pool',
  currency text not null check (char_length(currency) = 3),
  balance_minor bigint not null default 0,
  status text not null default 'open'
    check (status in ('open', 'frozen', 'closed')),
  created_by_member_id uuid references public.trip_members (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists spending_pools_trip_currency_open_uidx
  on public.spending_pools (trip_id, currency)
  where status = 'open';
create index if not exists spending_pools_trip_idx on public.spending_pools (trip_id);
create index if not exists spending_pools_trip_status_idx
  on public.spending_pools (trip_id, status);

drop trigger if exists spending_pools_set_updated_at on public.spending_pools;
create trigger spending_pools_set_updated_at
  before update on public.spending_pools
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- payment_requests (product name: payment links / Checkout intents)
-- ---------------------------------------------------------------------------
create table if not exists public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  flow_mode text not null
    check (flow_mode in ('per_person_split', 'single_payer', 'pool_topup')),
  status text not null default 'pending'
    check (status in (
      'pending', 'open', 'paid', 'partially_paid', 'expired', 'canceled', 'refunded'
    )),
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null check (char_length(currency) = 3),
  description text,
  -- per_person_split: members in split_plan_json
  -- single_payer: sponsor pays; settlement_kind = iou | gift
  sponsor_member_id uuid references public.trip_members (id) on delete set null,
  settlement_kind text check (
    settlement_kind is null or settlement_kind in ('iou', 'gift')
  ),
  pool_id uuid references public.spending_pools (id) on delete set null,
  item_id uuid references public.trip_items (id) on delete set null,
  expense_id uuid references public.expenses (id) on delete set null,
  split_plan_json jsonb not null default '[]'::jsonb,
  idempotency_key text not null,
  stripe_checkout_session_id text,
  stripe_payment_intent_id text,
  checkout_url text,
  created_by_member_id uuid references public.trip_members (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint payment_requests_single_payer_sponsor check (
    flow_mode <> 'single_payer'
    or sponsor_member_id is not null
  ),
  constraint payment_requests_pool_topup_pool check (
    flow_mode <> 'pool_topup'
    or pool_id is not null
  )
);

create unique index if not exists payment_requests_idempotency_uidx
  on public.payment_requests (idempotency_key);
create unique index if not exists payment_requests_trip_idempotency_uidx
  on public.payment_requests (trip_id, idempotency_key);
create unique index if not exists payment_requests_stripe_session_uidx
  on public.payment_requests (stripe_checkout_session_id)
  where stripe_checkout_session_id is not null;
create index if not exists payment_requests_trip_idx on public.payment_requests (trip_id);
create index if not exists payment_requests_trip_status_idx
  on public.payment_requests (trip_id, status, created_at desc);
create index if not exists payment_requests_status_idx on public.payment_requests (status);
create index if not exists payment_requests_pool_idx on public.payment_requests (pool_id);

drop trigger if exists payment_requests_set_updated_at on public.payment_requests;
create trigger payment_requests_set_updated_at
  before update on public.payment_requests
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- ledger_entries (immutable double-entry)
-- ---------------------------------------------------------------------------
create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  entry_type text not null
    check (entry_type in (
      'payment_credit',
      'payment_debit',
      'pool_credit',
      'pool_debit',
      'settlement',
      'refund',
      'adjustment'
    )),
  amount_minor bigint not null check (amount_minor <> 0),
  currency text not null check (char_length(currency) = 3),
  -- Positive amount_minor with sign encoded by entry_type + account sides:
  -- credit_member receives; debit_member owes/pays out.
  credit_member_id uuid references public.trip_members (id) on delete set null,
  debit_member_id uuid references public.trip_members (id) on delete set null,
  pool_id uuid references public.spending_pools (id) on delete set null,
  payment_request_id uuid references public.payment_requests (id) on delete set null,
  expense_id uuid references public.expenses (id) on delete set null,
  external_ref text,
  idempotency_key text not null,
  memo text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint ledger_entries_has_account check (
    credit_member_id is not null
    or debit_member_id is not null
    or pool_id is not null
  )
);

create unique index if not exists ledger_entries_idempotency_uidx
  on public.ledger_entries (idempotency_key);
create unique index if not exists ledger_entries_trip_idempotency_uidx
  on public.ledger_entries (trip_id, idempotency_key);
create index if not exists ledger_entries_trip_idx on public.ledger_entries (trip_id);
create index if not exists ledger_entries_trip_created_idx
  on public.ledger_entries (trip_id, created_at desc);
create index if not exists ledger_entries_payment_idx on public.ledger_entries (payment_request_id);
create index if not exists ledger_entries_pool_idx on public.ledger_entries (pool_id);
create index if not exists ledger_entries_created_idx on public.ledger_entries (created_at);

-- Prevent updates/deletes on ledger (immutable). Allow service role truncate only via migration.
create or replace function public.forbid_ledger_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'ledger_entries are immutable';
end;
$$;

drop trigger if exists ledger_entries_forbid_update on public.ledger_entries;
create trigger ledger_entries_forbid_update
  before update or delete on public.ledger_entries
  for each row execute function public.forbid_ledger_mutation();

-- ---------------------------------------------------------------------------
-- visual_generation_jobs (async trip covers + profile avatars)
-- ---------------------------------------------------------------------------
create table if not exists public.visual_generation_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null
    check (kind in ('trip_cover', 'profile_avatar')),
  trip_id uuid references public.trips (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  member_id uuid references public.trip_members (id) on delete set null,
  prompt text not null,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed', 'canceled')),
  result_url text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint visual_generation_jobs_trip_cover_trip check (
    kind <> 'trip_cover' or trip_id is not null
  ),
  constraint visual_generation_jobs_avatar_subject check (
    kind <> 'profile_avatar'
    or user_id is not null
    or member_id is not null
  )
);

create index if not exists visual_generation_jobs_trip_idx
  on public.visual_generation_jobs (trip_id)
  where trip_id is not null;
create index if not exists visual_generation_jobs_trip_status_idx
  on public.visual_generation_jobs (trip_id, status, created_at desc)
  where trip_id is not null;
create index if not exists visual_generation_jobs_user_idx
  on public.visual_generation_jobs (user_id)
  where user_id is not null;
create index if not exists visual_generation_jobs_status_idx
  on public.visual_generation_jobs (status);
create index if not exists visual_generation_jobs_kind_created_idx
  on public.visual_generation_jobs (kind, created_at desc);

drop trigger if exists visual_generation_jobs_set_updated_at on public.visual_generation_jobs;
create trigger visual_generation_jobs_set_updated_at
  before update on public.visual_generation_jobs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- agent_memories (Trip Intelligence; vendor-agnostic MemoryProvider storage)
-- ---------------------------------------------------------------------------
create table if not exists public.agent_memories (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('user', 'trip')),
  user_id uuid references auth.users (id) on delete cascade,
  trip_id uuid references public.trips (id) on delete cascade,
  kind text not null
    check (kind in ('preference', 'decision', 'constraint', 'context')),
  content text not null,
  source_channel text not null
    check (source_channel in ('app', 'whatsapp', 'telegram', 'web')),
  confidence numeric not null default 1.0
    check (confidence >= 0 and confidence <= 1),
  superseded_by uuid references public.agent_memories (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agent_memories_scope_user check (
    scope <> 'user' or user_id is not null
  ),
  constraint agent_memories_scope_trip check (
    scope <> 'trip' or trip_id is not null
  ),
  constraint agent_memories_not_self_supersede check (
    superseded_by is null or superseded_by <> id
  )
  -- Optional pgvector slot (Phase 1.5). Enable when extension is installed:
  --   create extension if not exists vector;
  --   alter table public.agent_memories add column if not exists embedding vector(1536);
  --   create index agent_memories_embedding_ivfflat
  --     on public.agent_memories using ivfflat (embedding vector_cosine_ops);
);

create index if not exists agent_memories_user_active_idx
  on public.agent_memories (user_id, kind, created_at desc)
  where scope = 'user' and superseded_by is null;
create index if not exists agent_memories_trip_active_idx
  on public.agent_memories (trip_id, kind, created_at desc)
  where scope = 'trip' and superseded_by is null;
create index if not exists agent_memories_trip_idx
  on public.agent_memories (trip_id, created_at desc)
  where trip_id is not null;
create index if not exists agent_memories_source_channel_idx
  on public.agent_memories (source_channel);
create index if not exists agent_memories_superseded_by_idx
  on public.agent_memories (superseded_by)
  where superseded_by is not null;

drop trigger if exists agent_memories_set_updated_at on public.agent_memories;
create trigger agent_memories_set_updated_at
  before update on public.agent_memories
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- stripe_webhook_events (dedupe; retries never double-charge / double-credit)
-- ---------------------------------------------------------------------------
create table if not exists public.stripe_webhook_events (
  event_id text primary key,
  event_type text not null,
  livemode boolean not null default false,
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz not null default now(),
  payment_request_id uuid references public.payment_requests (id) on delete set null,
  trip_id uuid references public.trips (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists stripe_webhook_events_type_idx
  on public.stripe_webhook_events (event_type, processed_at desc);
create index if not exists stripe_webhook_events_trip_idx
  on public.stripe_webhook_events (trip_id, processed_at desc)
  where trip_id is not null;

-- ---------------------------------------------------------------------------
-- agent_jobs (durable Vercel Workflows / Queues execution)
-- ---------------------------------------------------------------------------
create table if not exists public.agent_jobs (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references public.trips (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  kind text not null
    check (kind in (
      'cover_generate',
      'avatar_generate',
      'guide_import',
      'memory_ingest',
      'payment_sync'
    )),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued'
    check (status in (
      'queued', 'running', 'succeeded', 'failed', 'canceled', 'dead'
    )),
  attempts int not null default 0 check (attempts >= 0),
  idempotency_key text not null,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);

create unique index if not exists agent_jobs_idempotency_uidx
  on public.agent_jobs (idempotency_key);
create index if not exists agent_jobs_trip_idx
  on public.agent_jobs (trip_id, created_at desc)
  where trip_id is not null;
create index if not exists agent_jobs_trip_status_idx
  on public.agent_jobs (trip_id, status, created_at desc)
  where trip_id is not null;
create index if not exists agent_jobs_status_kind_idx
  on public.agent_jobs (status, kind, created_at);
create index if not exists agent_jobs_user_idx
  on public.agent_jobs (user_id, created_at desc)
  where user_id is not null;

drop trigger if exists agent_jobs_set_updated_at on public.agent_jobs;
create trigger agent_jobs_set_updated_at
  before update on public.agent_jobs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- NOTE: Guest join/vote/pay mutations must go through Next.js route handlers
-- that verify the signed guest cookie and use the service role. Anon clients
-- cannot insert/update these tables directly.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.visual_generation_jobs enable row level security;
alter table public.agent_memories enable row level security;
alter table public.stripe_webhook_events enable row level security;
alter table public.agent_jobs enable row level security;
alter table public.guest_sessions enable row level security;
alter table public.channel_bindings enable row level security;
alter table public.trip_items enable row level security;
alter table public.votes enable row level security;
alter table public.item_notes enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.spending_pools enable row level security;
alter table public.payment_requests enable row level security;
alter table public.ledger_entries enable row level security;

-- trips
drop policy if exists trips_select_members on public.trips;
create policy trips_select_members on public.trips
  for select using (public.is_trip_member(id));

drop policy if exists trips_insert_owner on public.trips;
create policy trips_insert_owner on public.trips
  for insert with check (owner_id = auth.uid());

drop policy if exists trips_update_owner on public.trips;
create policy trips_update_owner on public.trips
  for update using (owner_id = auth.uid());

drop policy if exists trips_delete_owner on public.trips;
create policy trips_delete_owner on public.trips
  for delete using (owner_id = auth.uid());

-- trip_members
drop policy if exists trip_members_select on public.trip_members;
create policy trip_members_select on public.trip_members
  for select using (public.is_trip_member(trip_id));

drop policy if exists trip_members_insert_owner on public.trip_members;
create policy trip_members_insert_owner on public.trip_members
  for insert with check (public.is_trip_owner(trip_id));

drop policy if exists trip_members_update_owner_or_self on public.trip_members;
create policy trip_members_update_owner_or_self on public.trip_members
  for update using (
    public.is_trip_owner(trip_id) or user_id = auth.uid()
  );

-- guest_sessions: authenticated members may read their trip's sessions;
-- inserts/claims are server-side only (service role).
drop policy if exists guest_sessions_select_members on public.guest_sessions;
create policy guest_sessions_select_members on public.guest_sessions
  for select using (public.is_trip_member(trip_id));

-- channel_bindings
drop policy if exists channel_bindings_select on public.channel_bindings;
create policy channel_bindings_select on public.channel_bindings
  for select using (public.is_trip_member(trip_id));

drop policy if exists channel_bindings_write_owner on public.channel_bindings;
create policy channel_bindings_write_owner on public.channel_bindings
  for all using (public.is_trip_owner(trip_id))
  with check (public.is_trip_owner(trip_id));

-- trip_items / votes / item_notes
drop policy if exists trip_items_member on public.trip_items;
create policy trip_items_member on public.trip_items
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id));

drop policy if exists votes_member on public.votes;
create policy votes_member on public.votes
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id));

drop policy if exists item_notes_member on public.item_notes;
create policy item_notes_member on public.item_notes
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id));

-- expenses
drop policy if exists expenses_member on public.expenses;
create policy expenses_member on public.expenses
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id));

drop policy if exists expense_splits_member on public.expense_splits;
create policy expense_splits_member on public.expense_splits
  for all using (
    expense_id in (
      select e.id from public.expenses e where public.is_trip_member(e.trip_id)
    )
  )
  with check (
    expense_id in (
      select e.id from public.expenses e where public.is_trip_member(e.trip_id)
    )
  );

-- spending_pools / payment_requests / ledger
drop policy if exists spending_pools_member on public.spending_pools;
create policy spending_pools_member on public.spending_pools
  for select using (public.is_trip_member(trip_id));

drop policy if exists spending_pools_write_members on public.spending_pools;
create policy spending_pools_write_members on public.spending_pools
  for insert with check (public.is_trip_member(trip_id));

drop policy if exists spending_pools_update_members on public.spending_pools;
create policy spending_pools_update_members on public.spending_pools
  for update using (public.is_trip_member(trip_id));

drop policy if exists payment_requests_member on public.payment_requests;
create policy payment_requests_member on public.payment_requests
  for select using (public.is_trip_member(trip_id));

drop policy if exists payment_requests_insert_members on public.payment_requests;
create policy payment_requests_insert_members on public.payment_requests
  for insert with check (public.is_trip_member(trip_id));

drop policy if exists ledger_entries_member_select on public.ledger_entries;
create policy ledger_entries_member_select on public.ledger_entries
  for select using (public.is_trip_member(trip_id));

-- ledger inserts happen from webhook/service role; authenticated members read only.

-- profiles: self read/write
drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles
  for select using (id = auth.uid());

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update using (id = auth.uid());

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles
  for insert with check (id = auth.uid());

-- visual_generation_jobs: own jobs + trip members can see trip_cover jobs
drop policy if exists visual_jobs_select_own_or_trip on public.visual_generation_jobs;
create policy visual_jobs_select_own_or_trip on public.visual_generation_jobs
  for select using (
    user_id = auth.uid()
    or (trip_id is not null and public.is_trip_member(trip_id))
  );

drop policy if exists visual_jobs_insert_self on public.visual_generation_jobs;
create policy visual_jobs_insert_self on public.visual_generation_jobs
  for insert with check (
    user_id = auth.uid()
    or (trip_id is not null and public.is_trip_member(trip_id))
  );

-- agent_memories: own user-scoped rows + trip members for trip-scoped rows
drop policy if exists agent_memories_select on public.agent_memories;
create policy agent_memories_select on public.agent_memories
  for select using (
    (scope = 'user' and user_id = auth.uid())
    or (scope = 'trip' and trip_id is not null and public.is_trip_member(trip_id))
  );

drop policy if exists agent_memories_insert on public.agent_memories;
create policy agent_memories_insert on public.agent_memories
  for insert with check (
    (scope = 'user' and user_id = auth.uid())
    or (scope = 'trip' and trip_id is not null and public.is_trip_member(trip_id))
  );

drop policy if exists agent_memories_update on public.agent_memories;
create policy agent_memories_update on public.agent_memories
  for update using (
    (scope = 'user' and user_id = auth.uid())
    or (scope = 'trip' and trip_id is not null and public.is_trip_member(trip_id))
  );

-- stripe_webhook_events: no client access; service role / webhook handler only
-- (RLS on, zero policies for authenticated/anon)

-- agent_jobs: members can read trip jobs; inserts via server / workflows
drop policy if exists agent_jobs_select on public.agent_jobs;
create policy agent_jobs_select on public.agent_jobs
  for select using (
    user_id = auth.uid()
    or (trip_id is not null and public.is_trip_member(trip_id))
  );

drop policy if exists agent_jobs_insert on public.agent_jobs;
create policy agent_jobs_insert on public.agent_jobs
  for insert with check (
    user_id = auth.uid()
    or (trip_id is not null and public.is_trip_member(trip_id))
  );
