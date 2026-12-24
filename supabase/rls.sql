-- Travis Row Level Security
-- Trips are private to owner + joined members. Invites readable/writable by owner only.
-- Invite token validation should happen in a SECURITY DEFINER function or Edge Function.

alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.invites enable row level security;
alter table public.intake_questions enable row level security;
alter table public.preferences enable row level security;
alter table public.assistant_threads enable row level security;
alter table public.assistant_messages enable row level security;
alter table public.options enable row level security;
alter table public.votes enable row level security;
alter table public.notes enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_payers enable row level security;
alter table public.expense_splits enable row level security;
alter table public.settlements enable row level security;
alter table public.missions enable row level security;
alter table public.activity_events enable row level security;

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

-- Profiles
create policy profiles_select_self on public.profiles
  for select using (id = auth.uid());
create policy profiles_update_self on public.profiles
  for update using (id = auth.uid());
create policy profiles_insert_self on public.profiles
  for insert with check (id = auth.uid());

-- Trips: members only
create policy trips_select_members on public.trips
  for select using (public.is_trip_member(id));
create policy trips_insert_owner on public.trips
  for insert with check (owner_id = auth.uid());
create policy trips_update_owner on public.trips
  for update using (owner_id = auth.uid());
create policy trips_delete_owner on public.trips
  for delete using (owner_id = auth.uid());

-- Trip members
create policy trip_members_select on public.trip_members
  for select using (public.is_trip_member(trip_id));
create policy trip_members_insert_owner on public.trip_members
  for insert with check (public.is_trip_owner(trip_id));
create policy trip_members_update_owner_or_self on public.trip_members
  for update using (
    public.is_trip_owner(trip_id) or user_id = auth.uid()
  );

-- Invites: owner only (join validates token server-side)
create policy invites_select_owner on public.invites
  for select using (public.is_trip_owner(trip_id));
create policy invites_write_owner on public.invites
  for all using (public.is_trip_owner(trip_id))
  with check (public.is_trip_owner(trip_id));

-- Shared trip resources
create policy options_member on public.options
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id));

create policy votes_member on public.votes
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id));

create policy notes_member on public.notes
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id));

create policy expenses_member on public.expenses
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id));

create policy settlements_member on public.settlements
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id));

create policy missions_member on public.missions
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id));

create policy activity_member on public.activity_events
  for select using (public.is_trip_member(trip_id));
create policy activity_insert_member on public.activity_events
  for insert with check (public.is_trip_member(trip_id));

-- Preferences: private rows only for owning member
create policy preferences_select on public.preferences
  for select using (
    public.is_trip_member(trip_id)
    and (
      visibility in ('group', 'anonymous_group')
      or member_id in (
        select m.id from public.trip_members m
        where m.user_id = auth.uid()
      )
    )
  );
create policy preferences_write_own on public.preferences
  for all using (
    member_id in (
      select m.id from public.trip_members m where m.user_id = auth.uid()
    )
  )
  with check (
    member_id in (
      select m.id from public.trip_members m where m.user_id = auth.uid()
    )
  );

-- Assistant threads/messages: owner member only
create policy assistant_threads_own on public.assistant_threads
  for all using (
    member_id in (
      select m.id from public.trip_members m where m.user_id = auth.uid()
    )
  )
  with check (
    member_id in (
      select m.id from public.trip_members m where m.user_id = auth.uid()
    )
  );

create policy assistant_messages_own on public.assistant_messages
  for all using (
    thread_id in (
      select t.id from public.assistant_threads t
      join public.trip_members m on m.id = t.member_id
      where m.user_id = auth.uid()
    )
  )
  with check (
    thread_id in (
      select t.id from public.assistant_threads t
      join public.trip_members m on m.id = t.member_id
      where m.user_id = auth.uid()
    )
  );

-- Expense child tables: via parent trip membership
create policy expense_payers_member on public.expense_payers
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

create policy intake_questions_member on public.intake_questions
  for all using (public.is_trip_member(trip_id))
  with check (public.is_trip_owner(trip_id));
