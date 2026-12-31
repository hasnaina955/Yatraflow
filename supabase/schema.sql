-- ============================================================
-- YatraFlow schema for Supabase (Postgres + Auth)
-- Free-tier friendly: JSONB keeps trip internals denormalized so the
-- TS data model (src/data/types.ts) maps 1:1 without a wide schema.
-- Row Level Security is the authorization boundary — review carefully.
-- Run in the Supabase SQL editor, or via `supabase db push`.
-- ============================================================

-- ---------- profiles ----------
-- One row per Supabase auth user, created by the trigger below.
-- `is_disabled` is the masteradmin soft-ban (see 20260909_masteradmin.sql):
-- disabled accounts hit RESTRICTIVE deny policies on every table and the app
-- signs them back out with an explanation. There is deliberately NO is_admin
-- column — the admin role lives in the JWT app_metadata (Option B), so it can
-- never be self-granted through the "profiles update self" policy.
create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text not null,
  name         text not null default 'Traveller',
  avatar_url   text,
  home_city    text,
  languages    jsonb not null default '["en"]'::jsonb,
  travel_styles jsonb not null default '["balanced"]'::jsonb,
  is_creator   boolean not null default false,
  creator_bio  text,
  creator_handle text,
  social_links jsonb,
  is_disabled  boolean not null default false,
  demo_seeded_at timestamptz,
  created_at   bigint not null default extract(epoch from now()) * 1000
);
-- ---------- trips ----------
-- Trip internals (days/stops/expenses/fixedCommitments) live in JSONB to
-- preserve the exact TS shape. `members` is extracted to trip_members.
create table if not exists public.trips (
  id                        uuid primary key default gen_random_uuid(),
  owner_id                  uuid not null references public.profiles (id) on delete cascade,
  name                      text not null,
  start_location            text not null default '',
  start_location_coords     jsonb,
  destinations              jsonb not null default '[]'::jsonb,
  destination_coords        jsonb,
  start_date                text not null default '',
  end_date                  text not null default '',
  travellers                integer not null default 1,
  transport_mode            text not null default 'car',
  drives_part               boolean,
  fuel_economy_km_per_l     numeric,
  fuel_price_per_l          numeric,
  round_trip                boolean,
  budget_per_person_inr     integer not null default 0,
  travel_style              text not null default 'balanced',
  -- 20260914_trip_stay_budget.sql
  stay_style                text,
  -- 20260915_trip_party_prefs.sql — see the migration for the column-by-column semantics
  driver_count              int,
  has_vulnerable            boolean,
  drive_after_dinner_min    int,
  vehicle_profile           jsonb,
  -- 20260928_trip_vehicle_estimates.sql — see the migration for the sanitizers
  tank_l                    numeric,
  rent_per_day_inr          numeric,
  local_train               boolean,
  fixed_commitments         jsonb not null default '[]'::jsonb,
  days                      jsonb not null default '[]'::jsonb,
  expenses                  jsonb not null default '[]'::jsonb,
  cover_emoji               text not null default '🧭',
  cover_image_url           text,
  invite_code               text,
  -- 20260929_pub_events_share_source.sql — how the owner ARRIVED
  ref                       text,
  visibility                text not null default 'private'
                              check (visibility in ('private', 'public')),
  created_at                bigint not null default extract(epoch from now()) * 1000,
  updated_at                bigint not null default extract(epoch from now()) * 1000,
  -- 20260910_trip_trash.sql — the trash flow (server RPC, undo window, hard
  -- delete guards) keys off this stamp; without it a fresh install cannot
  -- join by code or trash a trip.
  deleted_at                timestamptz
);

-- Pre-existing installs: add the fuel/round-trip/cover-image/invite-code
-- columns without touching data (idempotent — safe to re-run).
alter table public.trips add column if not exists fuel_economy_km_per_l numeric;
alter table public.trips add column if not exists fuel_price_per_l numeric;
alter table public.trips add column if not exists round_trip boolean;
alter table public.trips add column if not exists cover_image_url text;
alter table public.trips add column if not exists invite_code text;
alter table public.trips add column if not exists stay_style text;
alter table public.trips add column if not exists driver_count int;
alter table public.trips add column if not exists has_vulnerable boolean;
alter table public.trips add column if not exists drive_after_dinner_min int;
alter table public.trips add column if not exists vehicle_profile jsonb;
alter table public.trips add column if not exists tank_l numeric;
alter table public.trips add column if not exists rent_per_day_inr numeric;
alter table public.trips add column if not exists local_train boolean;
alter table public.trips add column if not exists drives_part boolean;
alter table public.trips add column if not exists ref text;

-- Share attribution: one vocabulary across pub_events.source and trips.ref
-- (mirrors 20261125_calculator_share_source.sql — idempotent, safe to re-run).
alter table public.trips drop constraint if exists trips_ref_check;
alter table public.trips add constraint trips_ref_check
  check (ref is null or ref in ('buyer', 'calculator', 'community', 'copy', 'creator', 'explore', 'purchases', 'wa'));

-- Invite codes are unique when present (app mints one per trip).
create unique index if not exists idx_trips_invite_code
  on public.trips (invite_code) where invite_code is not null;

-- ---------- trip_members ----------
create table if not exists public.trip_members (
  trip_id   uuid not null references public.trips (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  role      text not null default 'editor'
              check (role in ('owner', 'editor', 'commenter', 'viewer')),
  joined_at bigint not null default extract(epoch from now()) * 1000,
  primary key (trip_id, user_id)
);

-- ---------- suggestions ----------
create table if not exists public.suggestions (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references public.trips (id) on delete cascade,
  day_index   integer not null default 0,
  day_id      text,
  place       jsonb,
  accepted_stop_id text,
  proposed_by uuid not null references public.profiles (id) on delete cascade,
  title       text not null default '',
  category    text,
  location_name text,
  lat         double precision,
  lng         double precision,
  description text,
  visit_minutes integer not null default 60,
  estimated_entry_fee_inr integer not null default 0,
  estimated_transport_inr integer not null default 0,
  votes       jsonb not null default '[]'::jsonb,
  comments    jsonb not null default '[]'::jsonb,
  status      text not null default 'open'
                check (status in ('open', 'accepted', 'declined')),
  created_at  bigint not null default extract(epoch from now()) * 1000,
  constraint suggestions_day_id_shape
    check (day_id is null or length(btrim(day_id)) between 1 and 100),
  constraint suggestions_place_identity_shape
    check (
      place is null or (
        jsonb_typeof(place)='object'
        and place ? 'exposure'
        and jsonb_typeof(place->'exposure')='string'
        and place->>'exposure' in ('indoor','outdoor','unknown')
        and (not (place ? 'source') or (jsonb_typeof(place->'source')='string' and place->>'source' in ('google','mappls','open-meteo','wikipedia','osm')))
        and (not (place ? 'placeId') or (jsonb_typeof(place->'placeId')='string' and length(btrim(place->>'placeId')) between 1 and 300))
        and (not (place ? 'eLoc') or (jsonb_typeof(place->'eLoc')='string' and length(btrim(place->>'eLoc')) between 1 and 300))
        and case when jsonb_typeof(place) = 'object' then place - array['source','placeId','eLoc','exposure'] = '{}'::jsonb else false end
      )
    )
);
alter table public.suggestions add column if not exists accepted_stop_id text;

-- ---------- decisions ----------
create table if not exists public.decisions (
  id                 uuid primary key default gen_random_uuid(),
  trip_id            uuid not null references public.trips (id) on delete cascade,
  question           text not null default '',
  context            text,
  options            jsonb not null default '[]'::jsonb,
  votes_by_user_id   jsonb not null default '{}'::jsonb,
  -- 20260920_decision_comments.sql — same shape as suggestions.comments
  comments           jsonb not null default '[]'::jsonb,
  status             text not null default 'open'
                       check (status in ('open', 'resolved')),
  -- #432: TEXT, not uuid — option ids are `o_<uid()>` (store.addDecision) and
  -- `slot:<key>:<placeId>` (the Map rail's slot votes, parsed back by
  -- resolveDecision). As uuid every resolve failed with 22P02 and the
  -- resolution never persisted. 20260925_decision_resolved_option_text.sql.
  resolved_option_id text,
  resolved_stop_id text,
  raised_by          uuid not null references public.profiles (id) on delete cascade,
  created_at         bigint not null default extract(epoch from now()) * 1000,
  resolved_at        bigint,
  -- 20261117_group_input_phase2.sql: optional closing time (epoch ms) and day.
  closes_at          bigint,
  day_id             text,
  constraint decisions_closes_at_check check (closes_at is null or (closes_at > 0 and closes_at <= 4102444800000)),
  constraint decisions_day_id_check check (day_id is null or char_length(btrim(day_id)) between 1 and 100)
);

-- Pre-existing installs: add the comments column without touching data
-- (idempotent — safe to re-run).
alter table public.decisions add column if not exists comments jsonb not null default '[]'::jsonb;
alter table public.decisions add column if not exists resolved_stop_id text;

-- ---------- activity ----------
create table if not exists public.activity (
  id        uuid primary key default gen_random_uuid(),
  trip_id   uuid not null references public.trips (id) on delete cascade,
  actor_id  uuid not null references public.profiles (id) on delete cascade,
  verb      text not null default '',
  target    text,
  at        bigint not null default extract(epoch from now()) * 1000
);

-- ---------- notifications ----------
create table if not exists public.notifications (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null references public.profiles (id) on delete cascade,
  trip_id   uuid references public.trips (id) on delete cascade,
  text      text not null default '',
  read      boolean not null default false,
  at        bigint not null default extract(epoch from now()) * 1000
);

-- ---------- user_dna ----------
-- I-16 — the account half of Trip DNA. One row per user; the PK IS the owner.
-- Client-side cap of 500 events, mirroring the localStorage log. Vocabulary
-- lives in src/data/types.ts, never in a CHECK here. Migration of record:
-- 20260921_user_dna.sql.
create table if not exists public.user_dna (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  log        jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------- published_itineraries ----------
create table if not exists public.published_itineraries (
  id                          text primary key,                       -- slug
  trip_id                     uuid not null references public.trips (id) on delete cascade,
  creator_id                  uuid not null references public.profiles (id) on delete cascade,
  title                       text not null default '',
  tagline                     text,
  cover_image_url             text,
  route_summary               jsonb not null default '[]'::jsonb,
  duration_days               integer not null default 1,
  estimated_budget_per_person_inr integer not null default 0,
  travel_style                text,
  best_season                 text,
  travel_tips                 jsonb not null default '[]'::jsonb,
  warnings_and_assumptions    jsonb not null default '[]'::jsonb,
  free_day_indexes            jsonb not null default '[]'::jsonb,
  premium_price_inr           integer,
  subscriber_cta              text,
  published_at                bigint not null default extract(epoch from now()) * 1000,
  -- v0.37: when the page was last synced with its itinerary (staleness nudge);
  -- see migrations/20260906_published_refreshed_at.sql
  refreshed_at                bigint,
  unpublished_at              bigint,
  slug                        text,
  views                       integer not null default 0,
  copies                      integer not null default 0,
  -- #354: the publish rules, as a DATABASE backstop. The client enforces the
  -- same six in `lib/publishRules.publishValidation` (and `publishItinerary`
  -- calls it), but a rule enforced only by the process that would break is a
  -- suggestion. Each mirrors the migration of the same name
  -- (20260929_published_itineraries_publish_rules.sql), which adds them NOT
  -- VALID so legacy rows are grandfathered — a fresh instance has no legacy, so
  -- here they are plain: every row written is a new one and must satisfy them.
  -- The null cover branch is the same rule's grandfathering, kept so a fresh
  -- schema and a migrated one accept the SAME set of rows.
  constraint published_itineraries_cover_https
    check (cover_image_url is null or (cover_image_url ~ '^https://\S+$')),
  constraint published_itineraries_price_in_range
    check (premium_price_inr is null or (premium_price_inr >= 0 and premium_price_inr <= 100000)),
  -- A priced plan must withhold at least one day, or the Unlock CTA reveals
  -- nothing. `jsonb_typeof` guards the poisoned-scalar column (#352) instead of
  -- trusting the shape.
  constraint published_itineraries_priced_withholds_a_day
    check (
      premium_price_inr is null
      or premium_price_inr = 0
      or (
        free_day_indexes is null
        or jsonb_typeof(free_day_indexes) <> 'array'
        or jsonb_array_length(free_day_indexes) >= 1
      )
    ),
  -- #1116 item 3: PostgREST sends route_summary to anon as stored, so the
  -- column must be a JSON array of strings ('' is the hidden start). The path
  -- is strict, because a lax filter lets [["x"]] pass, and the CASE keeps the
  -- strict path away from a value that is not an array. Mirrors
  -- 20261220_route_summary_array_check.sql, which adds it NOT VALID, repairs
  -- old rows, then validates it. A fresh instance has no old rows, so here it
  -- is plain.
  constraint published_itineraries_route_summary_string_array
    check (
      case
        when jsonb_typeof(route_summary) = 'array'
          then not jsonb_path_exists(route_summary, 'strict $[*] ? (@.type() != "string")')
        else false
      end
    )
);

-- ---------- pub_events (dated funnel steps: see migrations/20260921_pub_funnel_events.sql)
-- One row per view/fork. Written ONLY by bump_published_stats below (the same
-- statement that moves the counter), so the lifetime counters and this log
-- cannot drift. No user id, no IP — a step happened, never who took it.
-- `source` (#230) is the step's route in — the shared link's ref or the in-app
-- surface — vocabulary-checked below; NULL = direct.
create table if not exists public.pub_events (
  id     bigint generated always as identity primary key,
  pub_id text not null references public.published_itineraries (id) on delete cascade,
  kind   text not null,
  at     timestamptz not null default now(),
  source text,
  constraint pub_events_kind_check check (kind in ('view', 'fork'))
);
alter table public.pub_events add column if not exists source text;
alter table public.pub_events drop constraint if exists pub_events_source_check;
alter table public.pub_events add constraint pub_events_source_check
  check (source is null or source in ('buyer', 'calculator', 'community', 'copy', 'creator', 'explore', 'purchases', 'wa'));

create index if not exists pub_events_pub_at_idx on public.pub_events (pub_id, at desc);

-- ---------- create_funnel_events (dated create-funnel steps: see migrations/20260929_create_funnel_events.sql)
-- One row per create-flow step. The dated log is the ONLY source — no lifetime
-- counter columns (the #363 drift lesson); aggregates derive at read. `meta`
-- carries counts, slugs and enums ONLY (PII rule — no free-text column exists
-- in this table). Anonymous inserts carry user_id = null by policy; reads are
-- admin-only; retention prunes at 90 days through a service_role-only function.
create table if not exists public.create_funnel_events (
  id         uuid primary key default gen_random_uuid(),
  at         timestamptz not null default now(),
  session_id text not null,
  user_id    uuid references public.profiles (id) on delete set null,
  event      text not null,
  phase      text,
  trip_id    uuid references public.trips (id) on delete set null,
  meta       jsonb,
  constraint create_funnel_events_event_check check (event in (
    'started', 'template_picked', 'readiness_complete', 'draft_resumed',
    'draft_discarded', 'crew_added', 'submitted', 'moment_invite_sent', 'abandoned'
  ))
);

create index if not exists create_funnel_events_at_idx on public.create_funnel_events (at desc);
create index if not exists create_funnel_events_event_at_idx on public.create_funnel_events (event, at);
create index if not exists create_funnel_events_session_idx on public.create_funnel_events (session_id);

-- ---------- admin_audit (append-only log of every admin action) ----------
create table if not exists public.admin_audit (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid not null references public.profiles (id) on delete cascade,
  action      text not null,
  target_type text,
  target_id   text,
  detail      jsonb not null default '{}'::jsonb,
  at          bigint not null default (extract(epoch from now()) * 1000)::bigint
);

-- ============================================================
-- Indexes (cheap, help the membership lookups in RLS)
-- ============================================================
create index if not exists idx_trip_members_user on public.trip_members (user_id);
create index if not exists idx_suggestions_trip on public.suggestions (trip_id);
create index if not exists idx_decisions_trip on public.decisions (trip_id);
create index if not exists idx_activity_trip on public.activity (trip_id);
create index if not exists idx_notifications_user on public.notifications (user_id);

-- ---------------------------------------------------------------- B2: touch trigger
-- Keep trips.updated_at on the DATABASE clock. The realtime stale-update guard
-- orders remote rows by this column; a client-set timestamp can be stale,
-- skewed, or simply absent, so the row itself maintains it. Fire BEFORE UPDATE
-- (BEFORE INSERT keeps creation time, not a fake "modified"), unconditionally,
-- for every writer. Mirrored for existing installs by
-- supabase/migrations/20260919_trip_touch_updated_at.sql.
create or replace function public.touch_trip_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := (extract(epoch from now()) * 1000)::bigint;
  return new;
end;
$$;

drop trigger if exists trips_touch_updated_at on public.trips;
create trigger trips_touch_updated_at
  before update on public.trips
  for each row
  execute function public.touch_trip_updated_at();
create index if not exists idx_published_creator on public.published_itineraries (creator_id);

-- ------------------------------------------------- #799: owner_id is immutable
-- A policy cannot express this: WITH CHECK sees only the NEW row, and Postgres
-- never exposes OLD to a policy. A column-level grant was rejected because the
-- client sends the whole row on every write (tripToRow always includes
-- owner_id), so revoking UPDATE(owner_id) would fail every editor save rather
-- than only an ownership change. So a BEFORE UPDATE OF owner_id trigger.
--
-- Fails closed. The comparison is `is distinct from`, so a null on either side
-- counts as a change instead of slipping past a null = null test. Allowed: the
-- current owner, a masteradmin, and a caller with no JWT subject that is not anon
-- or authenticated (service role / SQL editor / migration). An editor matches none
-- of them and is refused with 42501. Mirrored for existing installs by
-- supabase/migrations/20261020_trip_owner_and_delete_guards.sql, then
-- supabase/migrations/20261124a_member_consent_boundary.sql.
-- Trips with publications cannot change owner.
create or replace function public.trips_owner_id_immutable()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- Unchanged owner: every ordinary content update takes this branch, including
  -- the tombstone UPDATE that sets deleted_at, which is how trash works.
  if new.owner_id is not distinct from old.owner_id then
    return new;
  end if;

  if public.trip_has_publication_money(old.id) then
    raise exception 'A trip with a published guide cannot change owner.' using errcode = '42501';
  end if;

  -- No JWT subject, and not the anon or authenticated role: the service role,
  -- the SQL editor, or a migration. An anon or authenticated caller falls
  -- through to the checks below.
  if auth.uid() is null and current_user not in ('anon','authenticated') then
    return new;
  end if;

  -- The current owner may hand the trip over.
  if old.owner_id = auth.uid() then
    return new;
  end if;

  -- The admin console may correct ownership.
  if public.is_admin() then
    return new;
  end if;

  -- Fail closed: an editor, a viewer, an outsider, or any shape not named above.
  raise exception
    'trip ownership cannot be changed by this caller (trip %, caller %)',
    old.id, auth.uid()
    using errcode = '42501';
end;
$$;

drop trigger if exists trips_owner_id_immutable on public.trips;
create trigger trips_owner_id_immutable
  before update of owner_id on public.trips
  for each row
  execute function public.trips_owner_id_immutable();

-- ============================================================
-- Helper: is the current user a member (any role) of a trip?
-- SECURITY DEFINER runs as the table owner, bypassing RLS during its own
-- execution — this is what prevents the classic policy self-recursion
-- (42P17) that happens when a policy queries its own table directly.
-- ============================================================
create or replace function public.is_member(trip uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = trip and m.user_id = auth.uid()
  )
$$;

-- Helper: is the current user an editor/owner of a trip?
-- Used by RLS so collaborators can update shared trips.
-- ============================================================
create or replace function public.is_editor(trip uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = trip and m.user_id = auth.uid()
      and m.role in ('owner', 'editor')
  )
$$;

-- ============================================================
-- New-user trigger: every auth signup gets a profiles row.
-- ============================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, avatar_url, home_city, languages, travel_styles)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, ''), '@', 1), 'Traveller'),
    new.raw_user_meta_data ->> 'avatar_url',
    new.raw_user_meta_data ->> 'home_city',
    coalesce(new.raw_user_meta_data -> 'languages', '["en"]'::jsonb),
    coalesce(new.raw_user_meta_data -> 'travel_styles', '["balanced"]'::jsonb)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- A trigger function is not API surface: EXECUTE is checked only when the
-- trigger is created, so no API role needs it (20261201_trigger_fn_grant_lockdown.sql).
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- Masteradmin (v0.45.0) — full-control console for two humans.
-- Role lives in the JWT app_metadata (Option B): no is_admin column exists
-- on purpose (it would be self-grantable via "profiles update self").
-- Grant: update auth.users set raw_app_meta_data =
--   raw_app_meta_data || '{"role":"masteradmin"}'::jsonb
--   where email in ('hasnaina955@gmail.com', 'shabtab@outlook.com');
-- (Auth lowercases emails: match 'shabtab@outlook.com'. Sign out/in after.)
-- Full migration (policies + RPCs + audit): migrations/20260909_masteradmin.sql
-- ============================================================
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'masteradmin', false);
$$;

create or replace function public.is_disabled()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.is_disabled
  );
$$;

-- Helper: may the current user comment on and vote in a trip (#935)?
-- True for the trip owner, an enabled admin, or a member with role
-- owner, editor or commenter. A viewer gets false. Used by
-- submit_collab_command for the four comment and ballot kinds only.
create or replace function public.can_comment(trip uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (
    exists (
      select 1 from public.trips t
      where t.id = trip and t.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.trip_members m
      where m.trip_id = trip and m.user_id = auth.uid()
        and m.role in ('owner', 'editor', 'commenter')
    )
    or public.is_admin()
  ) and not public.is_disabled()
$$;

-- anon must be named: revoke from public alone does not revoke from anon on Supabase.
revoke all on function public.can_comment(uuid) from public, anon;
grant execute on function public.can_comment(uuid) to authenticated;

-- ============================================================
-- Row Level Security — the real authorization boundary.
-- ============================================================
alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.suggestions enable row level security;
alter table public.decisions enable row level security;
alter table public.activity enable row level security;
alter table public.notifications enable row level security;
alter table public.published_itineraries enable row level security;
alter table public.pub_events enable row level security;
alter table public.create_funnel_events enable row level security;
alter table public.user_dna enable row level security;
alter table public.admin_audit enable row level security;

-- ---------- admin deny (RESTRICTIVE — the only policies that take access
-- AWAY; disabled accounts read/write nothing until re-enabled) ----------
create policy "deny disabled" on public.profiles as restrictive for all to authenticated using (not public.is_disabled());
create policy "deny disabled" on public.trips as restrictive for all to authenticated using (not public.is_disabled());
create policy "deny disabled" on public.trip_members as restrictive for all to authenticated using (not public.is_disabled());
create policy "deny disabled" on public.suggestions as restrictive for all to authenticated using (not public.is_disabled());
create policy "deny disabled" on public.decisions as restrictive for all to authenticated using (not public.is_disabled());
create policy "deny disabled" on public.activity as restrictive for all to authenticated using (not public.is_disabled());
create policy "deny disabled" on public.notifications as restrictive for all to authenticated using (not public.is_disabled());
create policy "deny disabled" on public.user_dna as restrictive for all to authenticated using (not public.is_disabled());
create policy "deny disabled" on public.published_itineraries as restrictive for all to authenticated using (not public.is_disabled());
create policy "deny disabled" on public.pub_events as restrictive for all to authenticated using (not public.is_disabled());
create policy "deny disabled" on public.create_funnel_events as restrictive for all to authenticated using (not public.is_disabled());

-- ---------- admin read bypass (SELECT everywhere) ----------
create policy "admin read" on public.profiles for select to authenticated using (public.is_admin());
create policy "admin read" on public.trips for select to authenticated using (public.is_admin());
create policy "admin read" on public.trip_members for select to authenticated using (public.is_admin());
create policy "admin read" on public.suggestions for select to authenticated using (public.is_admin());
create policy "admin read" on public.decisions for select to authenticated using (public.is_admin());
create policy "admin read" on public.activity for select to authenticated using (public.is_admin());
create policy "admin read" on public.notifications for select to authenticated using (public.is_admin());
create policy "admin read" on public.published_itineraries for select to authenticated using (public.is_admin());
create policy "admin read" on public.user_dna for select to authenticated using (public.is_admin());
create policy "admin audit read" on public.admin_audit for select to authenticated using (public.is_admin());

-- ---------- admin write bypass (escape hatch for the workspace UI; the
-- console buttons use the audited RPCs in migrations/20260909_masteradmin.sql
-- §5 instead). Covers every app table EXCEPT notifications (recipient-scoped
-- inbox) and admin_audit (append-only via RPCs, no direct writes at all).
create policy "admin write" on public.profiles for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin write" on public.trips for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin write" on public.suggestions for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin write" on public.decisions for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin write" on public.activity for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin write" on public.published_itineraries for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- profiles ----------
-- #800: `profiles read` was `for select using (true)`, which defaults to the
-- `public` role — so `anon` matched it, and RLS limits rows rather than columns.
-- Every column of every row, `email` included, was readable by anyone. The
-- private table is now self-plus-admin, and the public read moves to
-- `get_public_profile_cards` over `public.profile_cards` further down.
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read self" on public.profiles
  for select to authenticated using (auth.uid() = id);

create policy "profiles update self" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- ---------- trips ----------
-- v0.59 (Sep 18 2026): direct reads are crew-or-admin, authenticated only.
-- The public page reads through the security-definer get_public_trip RPC
-- (paywall + premium day stubbing), so no anon/public branch remains.
-- Migration of record: 20260918_payments_security.sql.
create policy "trips read" on public.trips
  for select to authenticated using (
    auth.uid() = owner_id
    or public.is_member(trips.id)
    or public.is_admin()
  );

-- v0.47 trip trash: tombstoned trips vanish from normal reads, but the
-- tombstone WRITE must stay permitted — the trash UPDATE supplies a new row
-- whose deleted_at is set, so any SELECT policy evaluated against it must
-- accept it, or the UPDATE fails with 42501 and delete silently no-ops
-- (reproduced on the live project, Sep 14 2026: the production policy
-- lacked the added-row clause).
--
-- v0.59 (Sep 18 2026): RESTRICTIVE is load-bearing. The Sep-14 repair had
-- dropped the flag and left `deleted_at is null` as a bare OR-clause —
-- permissive policies OR-combine, so every authenticated user could read
-- every live trip (found live by the integration harness). Restored:
-- restrictive (ANDs with "trips read") with the added-row clauses the
-- tombstone UPDATE needs, so live rows pass as before while tombstones
-- reach only the owner team plus the admin console.
-- Migration of record: 20260917_pin_trashed_read.sql.
create policy "trips read hide trashed" on public.trips
  as restrictive for select to authenticated using (
    deleted_at is null
    or auth.uid() = owner_id
    or public.is_editor(trips.id)
    or public.is_admin()
  );

create policy "trips insert" on public.trips
  for insert with check (auth.uid() = owner_id);

create policy "trips update" on public.trips
  for update using (public.is_editor(trips.id)) with check (public.is_editor(trips.id));

-- #807: a direct DELETE must not erase a publication and the purchases behind
-- it. RESTRICTIVE is load-bearing here for the same reason as the trashed-read
-- policy above: a permissive policy would OR with the editor gate below and
-- change nothing. A restrictive policy on a DELETE is evaluated against the row
-- being deleted, so USING is the only clause available and the added-row
-- concern that applies to UPDATE does not apply here.
--
-- The owner (or a masteradmin) may delete a trip with no publication, no order
-- and no entitlement -- the same condition purge_trashed_trip applies, so the
-- direct path and the RPC path now agree. A non-owner editor may not delete a
-- trip at all: the product has no such flow, and crew removal goes through
-- trip_members. Mirrored by
-- supabase/migrations/20261020_trip_owner_and_delete_guards.sql.
--
-- The money check is a SECURITY DEFINER helper because purchase_orders and
-- entitlements are buyer-only under RLS: a policy expression runs as the caller,
-- so an inline subquery would see no rows for the owner and fail OPEN.
--
-- This copy is plpgsql, and it guards the payments tables with to_regclass.
-- Reason: a `language sql` body is validated at CREATE time, and this file
-- creates neither purchase_orders nor entitlements (the payments rail lives in
-- migrations/20260918_payments_rail.sql). A sql copy would fail the whole
-- schema.sql build with "relation does not exist". plpgsql resolves relations
-- when the statement is reached, so the guard keeps a schema-only build valid.
--
-- What it answers when the payments tables are ABSENT: still TRUE for a trip
-- that has a publication row, because the publication check runs first and is
-- independent of them. That is the fail-closed answer. With no publication row
-- the answer is FALSE, and that is safe rather than optimistic: purchase_orders
-- and entitlements both reference published_itineraries(id), so a trip with no
-- publication row cannot own an order or an entitlement. The guard can only
-- skip a check that the foreign keys already make impossible.
create or replace function public.trip_has_publication_money(p_trip uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  -- Fail closed on an unknown shape: a null id cannot be deleted safely.
  if p_trip is null then
    return true;
  end if;

  -- A publication row alone blocks the delete, and it keeps buyers whole.
  if exists (
    select 1 from public.published_itineraries p where p.trip_id = p_trip
  ) then
    return true;
  end if;

  -- The payments tables exist only after the payments-rail migration. Each
  -- statement below is planned when it is reached, so the guard is what keeps
  -- a schema-only database valid.
  if to_regclass('public.purchase_orders') is not null then
    if exists (
      select 1 from public.purchase_orders o
      where o.pub_id in (select p.id from public.published_itineraries p where p.trip_id = p_trip)
    ) then
      return true;
    end if;
  end if;

  if to_regclass('public.entitlements') is not null then
    if exists (
      select 1 from public.entitlements e
      where e.pub_id in (select p.id from public.published_itineraries p where p.trip_id = p_trip)
    ) then
      return true;
    end if;
  end if;

  return false;
end;
$$;

revoke all on function public.trip_has_publication_money(uuid) from public, anon, authenticated;
grant execute on function public.trip_has_publication_money(uuid) to authenticated, service_role;

create policy "trips delete guard" on public.trips
  as restrictive for delete to authenticated using (
    (
      auth.uid() = owner_id
      or public.is_admin()
    )
    and not public.trip_has_publication_money(trips.id)
  );

create policy "trips delete" on public.trips
  for delete using (public.is_editor(trips.id));

-- ---------- trip_members ----------
-- NOTE: use the security-definer is_member() here — a direct subquery on
-- trip_members inside its own policy causes infinite recursion (42P17).
create policy "members read" on public.trip_members
  for select using (
    user_id = auth.uid()
    or public.is_member(trip_members.trip_id)
  );

-- No write policy on trip_members (#936, 20261124a). Membership rows change only
-- through join_trip(), change_trip_access() and move_trip_access_owner(), which
-- are security definer functions.

-- ---------- suggestions ----------
create policy "suggestions read" on public.suggestions
  for select using (public.is_editor(trip_id) or exists (
    select 1 from public.trips t where t.id = trip_id and t.visibility = 'public'
  ));

create policy "suggestions write" on public.suggestions
  for all using (public.is_editor(trip_id)) with check (public.is_editor(trip_id));

-- ---------- decisions ----------
create policy "decisions read" on public.decisions
  for select using (public.is_editor(trip_id) or exists (
    select 1 from public.trips t where t.id = trip_id and t.visibility = 'public'
  ));

create policy "decisions write" on public.decisions
  for all using (public.is_editor(trip_id)) with check (public.is_editor(trip_id));

-- ---------- activity ----------
create policy "activity read" on public.activity
  for select using (public.is_editor(trip_id) or exists (
    select 1 from public.trips t where t.id = trip_id and t.visibility = 'public'
  ));

create policy "activity write" on public.activity
  for all using (public.is_editor(trip_id)) with check (public.is_editor(trip_id));

-- ---------- notifications ----------
-- Recipients + actors on the same trip may write (pushNotification targets
-- other members); only the recipient reads their own inbox.
create policy "notifications read" on public.notifications
  for select using (auth.uid() = user_id);

create policy "notifications write" on public.notifications
  for all using (auth.uid() = user_id or public.is_editor(trip_id))
  with check (auth.uid() = user_id or public.is_editor(trip_id));

-- ---------- published_itineraries ----------
-- "published read" is created below after public.can_read_publication.

create policy "published write" on public.published_itineraries
  for all using (auth.uid() = creator_id) with check (auth.uid() = creator_id);

-- These checks AND with the existing creator and admin policies.
drop policy if exists "published insert owns trip" on public.published_itineraries;
create policy "published insert owns trip" on public.published_itineraries
  as restrictive for insert to authenticated with check (
    trip_id is null or public.is_admin() or exists (
      select 1 from public.trips t
      where t.id = published_itineraries.trip_id and t.owner_id = auth.uid()
    )
  );

drop policy if exists "published update owns trip" on public.published_itineraries;
create policy "published update owns trip" on public.published_itineraries
  as restrictive for update to authenticated
  using (
    trip_id is null or public.is_admin() or exists (
      select 1 from public.trips t
      where t.id = published_itineraries.trip_id and t.owner_id = auth.uid()
    )
  )
  with check (
    trip_id is null or public.is_admin() or exists (
      select 1 from public.trips t
      where t.id = published_itineraries.trip_id and t.owner_id = auth.uid()
    )
  );

-- Preserve publications for buyers. Unpublish with the timestamp.
revoke delete on public.published_itineraries from public, anon, authenticated;
drop policy if exists "published delete owns trip" on public.published_itineraries;
drop policy if exists "published owner delete" on public.published_itineraries;

-- The payments rail creates these tables outside the base schema.
alter table if exists public.purchase_orders
  drop constraint if exists purchase_orders_pub_id_fkey,
  add constraint purchase_orders_pub_id_fkey
    foreign key (pub_id) references public.published_itineraries (id) on delete restrict;

-- #1143: a deleted account keeps its order rows. The payments rail creates
-- purchase_orders outside this file, so guard the whole shape. A schema-only
-- build skips it. A build after the rail has run gets the same nullable buyer
-- link and ON DELETE SET NULL foreign key as the migration.
do $retain_purchase_orders_schema$
declare
  v_constraint text;
begin
  if to_regclass('public.purchase_orders') is not null then
    for v_constraint in
      select c.conname
      from pg_constraint c
      join pg_attribute a
        on a.attrelid = c.conrelid
       and a.attname = 'user_id'
      where c.conrelid = 'public.purchase_orders'::regclass
        and c.contype = 'f'
        and c.confrelid = 'public.profiles'::regclass
        and cardinality(c.conkey) = 1
        and c.conkey[1] = a.attnum
    loop
      execute format('alter table public.purchase_orders drop constraint %I', v_constraint);
    end loop;
    execute 'alter table public.purchase_orders alter column user_id drop not null';
    execute 'alter table public.purchase_orders add constraint purchase_orders_user_id_fkey '
      || 'foreign key (user_id) references public.profiles (id) on delete set null';
  end if;
end;
$retain_purchase_orders_schema$;

alter table if exists public.entitlements
  drop constraint if exists entitlements_pub_id_fkey,
  add constraint entitlements_pub_id_fkey
    foreign key (pub_id) references public.published_itineraries (id) on delete restrict;

create or replace function public.guard_publication_link()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  if tg_op = 'UPDATE' then
    if new.trip_id is distinct from old.trip_id then
      raise exception 'A publication cannot move to another trip.' using errcode = '23514';
    end if;
    if new.creator_id is distinct from old.creator_id then
      raise exception 'A publication cannot change its creator.' using errcode = '23514';
    end if;
  end if;
  if new.trip_id is not null then
    select t.owner_id into v_owner from public.trips t where t.id = new.trip_id;
    if new.creator_id is distinct from v_owner then
      raise exception 'Only the trip owner can publish this trip.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_publication_link() from public, anon, authenticated;

drop trigger if exists publication_link_guard on public.published_itineraries;
create trigger publication_link_guard
  before insert or update on public.published_itineraries
  for each row execute function public.guard_publication_link();

drop trigger if exists publication_unpublished_at_guard on public.published_itineraries;
drop function if exists public.guard_publication_unpublished_at();
create or replace function public.guard_publication_unpublished_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.unpublished_at is not null then
    if old.unpublished_at is null then
      new.unpublished_at := (extract(epoch from clock_timestamp()) * 1000)::bigint;
    else
      new.unpublished_at := old.unpublished_at;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_publication_unpublished_at() from public, anon, authenticated;

create trigger publication_unpublished_at_guard
  before update on public.published_itineraries
  for each row execute function public.guard_publication_unpublished_at();

-- ---------- pub_events ----------
-- Read your own publications' funnel. NO write policy for anon/authenticated:
-- rows are written only by bump_published_stats below (the definer function),
-- exactly like the counters it maintains.
create policy "pub_events read own publications" on public.pub_events
  for select to authenticated
  using (exists (
    select 1 from public.published_itineraries p
    where p.id = pub_id and p.creator_id = auth.uid()
  ));
-- ---------- create_funnel_events ----------
-- Insert own (authenticated) / anon-insert with no user attachment / admin-only
-- read — see the migration for the abuse-bound reasoning. Append-only to every
-- client role: the retention pruner (service_role) is the only deleter.
create policy "create_funnel_events insert own" on public.create_funnel_events
  for insert to authenticated
  with check (user_id = auth.uid());

create policy "create_funnel_events insert anon" on public.create_funnel_events
  for insert to anon
  with check (user_id is null);

create policy "create_funnel_events admin read" on public.create_funnel_events
  for select to authenticated
  using (public.is_admin());

-- ---------- user_dna ----------
-- Owner-only on all four verbs: the DNA log is behavioural (what this person
-- accepted and declined), never crew-visible, so there is no member/editor
-- branch to reason about the way trips has one.
create policy "user_dna read" on public.user_dna
  for select using (auth.uid() = user_id);

create policy "user_dna insert" on public.user_dna
  for insert with check (auth.uid() = user_id);

create policy "user_dna update" on public.user_dna
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "user_dna delete" on public.user_dna
  for delete using (auth.uid() = user_id);

-- ============================================================
-- Realtime (Phase 4): broadcast row changes for live multi-editor sync.
-- ============================================================
alter publication supabase_realtime add table public.trips;
alter publication supabase_realtime add table public.trip_members;
alter publication supabase_realtime add table public.suggestions;
alter publication supabase_realtime add table public.decisions;
alter publication supabase_realtime add table public.activity;
alter publication supabase_realtime add table public.notifications;
alter publication supabase_realtime add table public.published_itineraries;
-- `public.profile_cards` is added to the publication in the #800 section at the
-- end of this file, AFTER the table is created. Publishing it here — ahead of its
-- own definition — raises 42P01 when these statements run in source order.
alter publication supabase_realtime add table public.admin_audit;  -- masteradmin console Audit tab reads live

-- ============================================================
-- RPC for published itinerary stats (bypasses RLS)
-- ============================================================
-- p_id is TEXT: published ids are client-minted slugs ("pub_xxx"), and the
-- original uuid typing made every call fail the cast (see
-- migrations/20260906_bump_published_stats_text.sql).
--
-- This is the ONE write path for views/forks: each bump also records a dated
-- row in pub_events (migrations/20260921_pub_funnel_events.sql), so the
-- lifetime counter and the funnel log cannot drift. The `not found` guard
-- keeps an event from describing a step whose counter did not move, and keeps
-- the anon-callable RPC from stuffing the log with arbitrary ids.
-- #230: p_source is the step's route in (see migrations/20260929_pub_events_
-- share_source.sql). The two-argument overload drops first, or a two-argument
-- call matches both and Postgres answers "function is not unique".
drop function if exists public.bump_published_stats(text, text);

-- The current counter definition is in the growth-attribution section below.

-- ============================================================
-- Creator funnel read (see migrations/20260921_pub_funnel_events.sql)
-- ============================================================
-- Daily buckets for the logged-in creator's OWN publications: the client owns
-- the window control, so switching it costs no round trip. Scoped by
-- auth.uid() inside a definer function (the get_creator_sales precedent) so a
-- caller cannot read another creator's funnel, and a half-applied migration
-- surfaces as an error rather than a silent zero. Authenticated only:
-- revoking from `public` does not revoke from anon on Supabase, so the roles
-- are named.
create or replace function public.get_creator_funnel(p_days integer default 180)
returns table (pub_id text, day date, views bigint, forks bigint)
language sql
security definer
set search_path = public
stable
as $$
  select
    e.pub_id,
    (e.at at time zone 'utc')::date as day,
    count(*) filter (where e.kind = 'view') as views,
    count(*) filter (where e.kind = 'fork') as forks
  from public.pub_events e
  where e.pub_id in (
      select p.id from public.published_itineraries p
      where p.creator_id = auth.uid()
    )
    and e.at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 180), 730)))
  group by e.pub_id, day
  order by day desc;
$$;

revoke all on function public.get_creator_funnel(integer) from public, anon;
grant execute on function public.get_creator_funnel(integer) to authenticated;

-- ---------- pub_events retention (see migrations/20260922_pub_events_retention.sql)
-- The log prunes itself: nothing reads a step older than the reader's own
-- 730-day horizon (`get_creator_funnel` clamps there), so a row past it is
-- pure storage cost. The horizon lives in ONE place — the reader's clamp —
-- and the pruner clamps its own argument to the same number, so pruning can
-- never manufacture a "recording began" date the log never had.
create or replace function public.prune_pub_events(p_keep_days integer default 730)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_keep_days integer;
  v_horizon timestamptz;
  v_deleted integer;
begin
  -- Same clamp the reader uses: a caller cannot prune beyond the reader's
  -- own horizon, and a smaller call prunes less, never more.
  v_keep_days := greatest(1, least(coalesce(p_keep_days, 730), 730));
  v_horizon := now() - make_interval(days => v_keep_days);

  delete from public.pub_events
  where at < v_horizon;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.prune_pub_events(integer) from public, anon, authenticated;
grant execute on function public.prune_pub_events(integer) to service_role;
-- Operator-only (#356, migrations/20260927_prune_pub_events_lockdown.sql): the
-- predicate is purely `at < horizon`, so an `authenticated` grant was a
-- whole-tenant bulk delete available to any signup. Nothing in the app calls
-- it — the SQL editor runs as the owner and pg_cron as the definer, so both
-- documented paths still work.
-- Scheduling is optional and plan-gated (pg_cron): the same stance as
-- migrations/20260910_schedule_purge.sql. Apply manually if pg_cron is off:
--   select public.prune_pub_events();

-- ---------- create_funnel_events retention (mirror migrations/20260929_create_funnel_events.sql)
-- Funnel rows age fast, so the pruner keeps 90 days by default. Only service_role
-- can run it. A definer delete granted to every signup would let anyone erase the history.
create or replace function public.prune_create_funnel_events(p_keep_days integer default 90)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted integer;
begin
  delete from public.create_funnel_events
  where at < now() - make_interval(days => least(greatest(p_keep_days, 1), 365));
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

revoke all on function public.prune_create_funnel_events(integer) from public, anon, authenticated;

-- ---------- scheduled prune jobs (mirror migrations/20261209_schedule_prune_create_funnel_events.sql and migrations/20261209e_schedule_prune_pub_events.sql)
-- Both jobs need pg_cron. Without pg_cron the blocks do nothing.
-- Undo: select cron.unschedule('yatraflow-prune-create-funnel-events');
-- Undo: select cron.unschedule('yatraflow-prune-pub-events');
-- The create_funnel_events job runs daily at 04:45 UTC and keeps 90 days.
do $$
declare
  v_job bigint;
begin
  if to_regnamespace('cron') is not null then
    for v_job in execute 'select jobid from cron.job where jobname = ''yatraflow-prune-create-funnel-events''' loop
      execute 'select cron.unschedule($1)' using v_job;
    end loop;
    execute $schedule$select cron.schedule('yatraflow-prune-create-funnel-events','45 4 * * *','select public.prune_create_funnel_events(90)')$schedule$;
  end if;
end;
$$;

-- The pub_events job runs daily at 04:30 UTC. It deletes every row older than 730 days.
do $$
declare
  v_job bigint;
begin
  if to_regnamespace('cron') is not null then
    for v_job in execute 'select jobid from cron.job where jobname = ''yatraflow-prune-pub-events''' loop
      execute 'select cron.unschedule($1)' using v_job;
    end loop;
    execute $schedule$select cron.schedule('yatraflow-prune-pub-events','30 4 * * *','select public.prune_pub_events(730)')$schedule$;
  end if;
end;
$$;

-- ============================================================
-- Invite previews (mirror migrations/20261126b_paywall_visibility_authorship.sql).
-- ============================================================
-- Only the invite definers call this check. A schema-only install has no buyers.
create or replace function public.trip_has_priced_publication(p_trip_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.published_itineraries p
    where p.trip_id = p_trip_id and p.premium_price_inr is not null
  );
$$;
revoke all on function public.trip_has_priced_publication(uuid) from public, anon, authenticated;

create or replace function public.trip_access_level(p_trip_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_deleted timestamptz;
  v_buyer boolean := false;
begin
  if public.is_disabled() then
    return 'none';
  end if;

  select t.owner_id, t.deleted_at
    into v_owner, v_deleted
    from public.trips t
    where t.id = p_trip_id;
  if not found then
    return 'none';
  end if;

  if v_owner = auth.uid() or public.is_admin() then
    return 'crew';
  end if;
  -- 20261126d: a trashed trip is hidden from members who are not editors.
  if public.is_editor(p_trip_id) then
    return 'crew';
  end if;
  if v_deleted is null and public.is_member(p_trip_id) then
    return 'crew';
  end if;

  -- The payments tables come from a separate migration. A schema-only install
  -- has neither, so the buyer branch is skipped until they exist. The query
  -- sits inside the guard, so plpgsql never plans it against a missing table.
  if auth.uid() is not null
    and to_regclass('public.entitlements') is not null
    and to_regclass('public.purchase_orders') is not null then
    select exists (
      select 1
      from public.entitlements e
      join public.published_itineraries p on p.id = e.pub_id and p.trip_id = p_trip_id
      join public.purchase_orders o on o.id = e.order_id
      where e.user_id = auth.uid()
        and o.status = 'paid'
        and o.refunded_paise < o.amount_inr * 100
    ) into v_buyer;
    if v_buyer then
      return 'buyer';
    end if;
  end if;

  return 'outsider';
end;
$$;

revoke all on function public.trip_access_level(uuid) from public, anon, authenticated;

create or replace function public.publication_is_listed(p_pub_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.published_itineraries p
    join public.trips t on t.id = p.trip_id
    where p.id = p_pub_id
      and p.unpublished_at is null
      and t.visibility = 'public'
      and t.deleted_at is null
      and p.creator_id = t.owner_id
  )
$$;

revoke all on function public.publication_is_listed(text) from public, anon, authenticated;

drop policy if exists "published read" on public.published_itineraries;
drop function if exists public.can_read_publication(text);
create or replace function public.can_read_publication(p_pub_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_pub public.published_itineraries;
begin
  if p_pub_id is null or btrim(p_pub_id) = '' then
    return false;
  end if;

  if public.is_disabled() then
    return false;
  end if;

  select p.* into v_pub
  from public.published_itineraries p
  where p.id = p_pub_id;
  if not found then
    return false;
  end if;

  if public.publication_is_listed(v_pub.id) then
    return true;
  end if;

  if auth.uid() is null then
    return false;
  end if;

  if v_pub.creator_id = auth.uid() or public.is_admin() then
    return true;
  end if;

  if v_pub.trip_id is null then
    return false;
  end if;

  return public.trip_access_level(v_pub.trip_id) in ('crew', 'buyer');
end;
$$;

revoke all on function public.can_read_publication(text) from public, anon, authenticated;
grant execute on function public.can_read_publication(text) to anon, authenticated;

create policy "published read" on public.published_itineraries
  for select using (public.can_read_publication(id));

-- A trip ID identifies a live trip. It grants no access to it.
create or replace function public.get_invite_trip(p_trip_id uuid)
returns setof public.trips
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_trip public.trips;
begin
  if auth.uid() is null
    or public.trip_access_level(p_trip_id) is distinct from 'crew' then
    return;
  end if;

  select t.* into v_trip
  from public.trips t
  where t.id = p_trip_id
    and t.deleted_at is null;
  if not found then
    return;
  end if;

  v_trip.invite_code := null;
  return next v_trip;
end;
$$;

revoke all on function public.get_invite_trip(uuid) from public, anon;
grant execute on function public.get_invite_trip(uuid) to authenticated;

create or replace function public.coarsen_public_place(p_place text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_seg text;
  v_last text := '';
  v_known_places constant text[] := array[
    'agartala', 'agatti', 'ahmedabad', 'aizawl', 'ajmer', 'amritsar',
    'andaman and nicobar islands', 'andhra pradesh', 'arunachal pradesh', 'assam', 'aurangabad', 'belagavi',
    'bengaluru', 'bhavnagar', 'bhopal', 'bhubaneswar', 'bhuj', 'bihar',
    'bikaner', 'chandigarh', 'chennai', 'chhattisgarh', 'chipi', 'coimbatore',
    'cooch behar', 'dadra and nagar haveli and daman and diu', 'darbhanga', 'dehradun', 'delhi', 'deoghar',
    'dharamshala', 'dibrugarh', 'dimapur', 'diu', 'durgapur', 'gaya',
    'goa', 'gujarat', 'guwahati', 'gwalior', 'haryana', 'himachal pradesh',
    'hubballi', 'hyderabad', 'imphal', 'indore', 'jabalpur', 'jaipur',
    'jaisalmer', 'jalgaon', 'jammu', 'jammu and kashmir', 'jamnagar', 'jamshedpur',
    'jharkhand', 'jharsuguda', 'jodhpur', 'jorhat', 'kadapa', 'kalaburagi',
    'kandla', 'kannur', 'karnataka', 'kerala', 'khajuraho', 'kochi',
    'kolhapur', 'kolkata', 'kozhikode', 'kullu', 'kurnool', 'ladakh',
    'lakshadweep', 'leh', 'ludhiana', 'madhya pradesh', 'madurai', 'maharashtra',
    'mangaluru', 'manipur', 'meghalaya', 'mizoram', 'mopa', 'mumbai',
    'mysuru', 'nagaland', 'nagpur', 'nashik', 'odisha', 'pantnagar',
    'pasighat', 'patna', 'porbandar', 'port blair', 'puducherry', 'pune',
    'punjab', 'puttaparthi', 'raipur', 'rajahmundry', 'rajasthan', 'rajkot',
    'ranchi', 'salem', 'shillong', 'shimla', 'shirdi', 'sikkim',
    'silchar', 'siliguri', 'srinagar', 'surat', 'tamil nadu', 'telangana',
    'tezu', 'thiruvananthapuram', 'thoothukudi', 'tiruchirappalli', 'tirupati', 'tripura',
    'udaipur', 'uttar pradesh', 'uttarakhand', 'vadodara', 'vasco da gama', 'vijayawada',
    'visakhapatnam', 'west bengal'
  ];
begin
  if p_place is null then
    return '';
  end if;
  for v_seg in
    select pg_catalog.btrim(pg_catalog.regexp_replace(s, '\m\d{6}\M', '', 'g'))
    from pg_catalog.unnest(pg_catalog.string_to_array(p_place, ',')) as s
  loop
    v_seg := pg_catalog.btrim(pg_catalog.regexp_replace(v_seg, '\s+', ' ', 'g'));
    continue when v_seg = '';
    continue when pg_catalog.lower(v_seg) = 'india';
    continue when v_seg ~* '^(\#|no\.?\s*\d|[0-9])';
    continue when v_seg ~* '\m(flat|apt|apartment|house|plot|door|floor|building|bldg|tower|wing|suite|road|rd|street|st|lane|ln|avenue|ave|marg|cross|main|sector|block|phase|colony|enclave|layout|extn|pin|pincode|home)\M';
    v_last := v_seg;
  end loop;
  if v_last <> '' and pg_catalog.lower(v_last) = any (v_known_places) then
    return v_last;
  end if;
  return '';
end;
$$;
revoke all on function public.coarsen_public_place(text) from public, anon, authenticated;
grant execute on function public.coarsen_public_place(text) to service_role;

-- #1109 follow-up: enforce the start-slot rule on every publication write, so a
-- previous-version client or an undo cannot store a raw start in slot 0.
-- The rule assumes slot 0 IS the start, which the share form always writes
-- ('' when hidden). A summary with no start slot, such as ["Munnar"], loses its
-- first entry to this rule. That shape comes only from a very old client or a
-- manual write, and the readers already treat slot 0 as the start.
create or replace function public.coarsen_public_route_summary()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if jsonb_typeof(new.route_summary) = 'array'
     and jsonb_array_length(new.route_summary) > 0
     and jsonb_typeof(new.route_summary -> 0) = 'string'
     and nullif(btrim(new.route_summary ->> 0), '') is not null then
    new.route_summary := jsonb_set(
      new.route_summary, '{0}',
      to_jsonb(public.coarsen_public_place(new.route_summary ->> 0))
    );
  end if;
  return new;
end;
$$;
revoke all on function public.coarsen_public_route_summary() from public, anon, authenticated;

drop trigger if exists published_itineraries_coarsen_start on public.published_itineraries;
create trigger published_itineraries_coarsen_start
  before insert or update of route_summary on public.published_itineraries
  for each row
  execute function public.coarsen_public_route_summary();

-- #1116 item 3: 20261220_route_summary_array_check.sql copies each old row
-- that breaks the array-of-strings rule here before it repairs the row. A
-- fresh instance has no such rows, but the table is kept so both build paths
-- give the same schema. A route can hold a raw address, so the table is not
-- API surface: RLS is on, it has no policy, and the API roles have no grant.
create table if not exists public.published_itineraries_route_summary_quarantine (
  pub_id         text not null,
  route_summary  jsonb not null,
  quarantined_at timestamptz not null default now(),
  primary key (pub_id, quarantined_at)
);
alter table public.published_itineraries_route_summary_quarantine enable row level security;
revoke all on table public.published_itineraries_route_summary_quarantine from public, anon, authenticated;

-- ---------------------------------------------- legacy anchor backfill
-- A trip created before this release has an unmarked start anchor. If the owner
-- later edited the start, the old text/pin match misses it and the old address
-- stays readable. Tag the first auto stop of day 0 as the start anchor. The
-- conditions are narrow on purpose: an auto stop, in day 0, at position 0, with
-- no role yet. A user's own stop is never auto, so it is never tagged.
update public.trips t
   set days = jsonb_set(
         t.days, '{0,stops,0}',
         (t.days -> 0 -> 'stops' -> 0) || '{"autoRole":"start"}'::jsonb
       )
 where jsonb_typeof(t.days -> 0 -> 'stops') = 'array'
   and jsonb_array_length(t.days -> 0 -> 'stops') > 0
   and (t.days -> 0 -> 'stops' -> 0 ->> 'auto') = 'true'
   and (t.days -> 0 -> 'stops' -> 0 ->> 'autoRole') is null;

create or replace function public.get_public_trip(p_pub_id text)
returns setof public.trips
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_pub public.published_itineraries;
  v_trip public.trips;
  v_level text;
  v_priced boolean;
  v_keep_notes boolean;
  v_free int[];
  v_raw_start text;
  v_raw_start_coords jsonb;
  v_days jsonb;
  v_day jsonb;
  v_stops jsonb;
  v_stop jsonb;
  v_open_stops jsonb;
  v_safe_stop jsonb;
  v_locked_days jsonb;
  v_categories jsonb;
  v_category text;
  v_day_idx int;
  v_day_open boolean;
  v_stop_count int;
  v_known_categories constant text[] := array[
    'sightseeing', 'food', 'nature', 'beach', 'temple', 'adventure',
    'shopping', 'museum', 'travel', 'hotel', 'rest', 'event', 'transport-hub'
  ];
begin
  select * into v_pub from public.published_itineraries
    where id = p_pub_id limit 1;
  if not found or v_pub.trip_id is null then
    return;
  end if;

  select projected.*
  into v_trip
  from public.trips t
  cross join lateral jsonb_populate_record(
    null::public.trips,
    jsonb_build_object(
      'id', t.id,
      'owner_id', t.owner_id,
      'name', t.name,
      'start_location', t.start_location,
      'destinations', t.destinations,
      'start_date', t.start_date,
      'end_date', t.end_date,
      'travellers', t.travellers,
      'transport_mode', t.transport_mode,
      'budget_per_person_inr', t.budget_per_person_inr,
      'travel_style', t.travel_style,
      'fixed_commitments', t.fixed_commitments,
      'days', t.days,
      'expenses', t.expenses,
      'cover_emoji', t.cover_emoji,
      'visibility', t.visibility,
      'created_at', t.created_at,
      'updated_at', t.updated_at,
      'start_location_coords', t.start_location_coords,
      'destination_coords', t.destination_coords,
      'fuel_economy_km_per_l', t.fuel_economy_km_per_l,
      'fuel_price_per_l', t.fuel_price_per_l,
      'round_trip', t.round_trip,
      'invite_code', null::text,
      'deleted_at', t.deleted_at,
      'driver_count', t.driver_count,
      'has_vulnerable', t.has_vulnerable,
      'drive_after_dinner_min', t.drive_after_dinner_min,
      'vehicle_profile', t.vehicle_profile,
      'cover_image_url', t.cover_image_url,
      'stay_style', t.stay_style,
      'drives_part', t.drives_part
    )
  ) as projected
  where t.id = v_pub.trip_id;
  if not found then
    return;
  end if;

  v_level := public.trip_access_level(v_trip.id);
  if v_level = 'none' then
    return;
  end if;

  if v_level = 'crew' then
    return next v_trip;
    return;
  end if;

  -- A guide that is not listed serves no outsider. A buyer keeps reading (D1).
  if v_level = 'outsider' and not public.publication_is_listed(v_pub.id) then
    return;
  end if;

  v_priced := public.trip_has_priced_publication(v_trip.id);
  v_keep_notes := (v_level = 'buyer' and v_priced);

  -- #1015 / #1109: coarsen the owner's start location to only its last place
  -- segment and drop exact start coordinates for every non-crew reader.
  v_raw_start := coalesce(v_trip.start_location, '');
  v_raw_start_coords := to_jsonb(v_trip.start_location_coords);
  v_trip.start_location := public.coarsen_public_place(v_raw_start);
  v_trip.start_location_coords := null;

  -- The crew ledger never leaves. Fixed commitments keep only the fields that
  -- a buyer needs to plan the day; notes and references are dropped.
  v_trip.expenses := '[]'::jsonb;
  if v_level = 'buyer' or not v_priced then
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', e.elem -> 'id',
        'title', e.elem -> 'title',
        'type', e.elem -> 'type',
        'dayIndex', e.elem -> 'dayIndex',
        'time', e.elem -> 'time',
        'boardingTime', e.elem -> 'boardingTime',
        'stopId', e.elem -> 'stopId'
      ))), '[]'::jsonb)
    into v_trip.fixed_commitments
    from jsonb_array_elements(
      case when jsonb_typeof(v_trip.fixed_commitments) = 'array'
        then v_trip.fixed_commitments else '[]'::jsonb end
    ) as e(elem)
    where jsonb_typeof(e.elem) = 'object';
  else
    v_trip.fixed_commitments := '[]'::jsonb;
  end if;

  v_free := '{}';
  if v_pub.premium_price_inr is not null and jsonb_typeof(v_pub.free_day_indexes) = 'array' then
    select coalesce(array_agg(value::int), '{}') into v_free
      from jsonb_array_elements_text(v_pub.free_day_indexes) as value
      where value ~ '^[0-9]+$'
        and length(value) <= 4;
  end if;

  v_days := to_jsonb(v_trip.days);

  if v_days is null or jsonb_typeof(v_days) <> 'array' then
    v_trip.days := '[]'::jsonb;
    return next v_trip;
    return;
  end if;

  v_locked_days := '[]'::jsonb;
  for v_pos in 0 .. jsonb_array_length(v_days) - 1 loop
    v_day := v_days -> v_pos;

    -- A day that is not an object cannot be read. It is dropped whole.
    continue when jsonb_typeof(v_day) is distinct from 'object';

    v_day_idx := case
      when jsonb_typeof(v_day -> 'index') = 'number'
        and (v_day ->> 'index') ~ '^[0-9]{1,4}$'
        then (v_day ->> 'index')::int
      else null end;

    v_day_open := (v_level = 'buyer')
      or (not v_priced)
      or (v_day_idx is not null and v_day_idx = any (v_free));

    if v_day_open then
      v_open_stops := '[]'::jsonb;
      v_stops := v_day -> 'stops';
      if jsonb_typeof(v_stops) = 'array' then
        for v_stop_pos in 0 .. jsonb_array_length(v_stops) - 1 loop
          v_stop := v_stops -> v_stop_pos;
          continue when jsonb_typeof(v_stop) is distinct from 'object';
          -- Drop any day-0 auto start anchor. The role marker is the durable
          -- identity: an owner who edits the start text or clears the pin leaves
          -- the ORIGINAL anchor in day 0 still holding the old home address and
          -- coordinates, so a match against the CURRENT start misses it. Trips
          -- created before the marker fall back to the text/pin match.
          if (v_stop -> 'auto') = 'true'::jsonb
             and coalesce(v_day_idx, v_pos) = 0
             and (
               (v_stop ->> 'autoRole') = 'start'
               or (
                 (v_stop ->> 'autoRole') is null
                 and (
                   (nullif(btrim(v_raw_start), '') is not null
                    and (v_stop ->> 'locationName' = v_raw_start or v_stop ->> 'title' = v_raw_start))
                   or (v_raw_start_coords is not null
                       and jsonb_typeof(v_raw_start_coords) = 'object'
                       and (v_stop ->> 'lat') = (v_raw_start_coords ->> 'lat')
                       and (v_stop ->> 'lng') = (v_raw_start_coords ->> 'lng'))
                 )
               )
             ) then
            continue;
          end if;
          v_safe_stop := jsonb_strip_nulls(jsonb_build_object(
            'id', v_stop -> 'id',
            'title', v_stop -> 'title',
            'category', v_stop -> 'category',
            'locationName', v_stop -> 'locationName',
            'placeId', v_stop -> 'placeId',
            'eLoc', v_stop -> 'eLoc',
            'placeSource', v_stop -> 'placeSource',
            'exposure', v_stop -> 'exposure',
            'lat', v_stop -> 'lat',
            'lng', v_stop -> 'lng',
            'description', v_stop -> 'description',
            'visitMinutes', v_stop -> 'visitMinutes',
            'openTime', v_stop -> 'openTime',
            'closeTime', v_stop -> 'closeTime',
            'entryFeeInrPerPerson', v_stop -> 'entryFeeInrPerPerson',
            'transportCostInrTotal', v_stop -> 'transportCostInrTotal',
            'priority', v_stop -> 'priority',
            'notes', case when v_keep_notes then v_stop -> 'notes' else null end,
            'slotKey', v_stop -> 'slotKey',
            'sourceUrl', v_stop -> 'sourceUrl',
            'status', v_stop -> 'status',
            'orderInDay', v_stop -> 'orderInDay',
            'auto', v_stop -> 'auto',
            'weatherSensitive', v_stop -> 'weatherSensitive',
            'departTime', v_stop -> 'departTime',
            'arrivalTime', v_stop -> 'arrivalTime',
            'legDistanceKm', v_stop -> 'legDistanceKm',
            'legTravelMinutes', v_stop -> 'legTravelMinutes',
            'drive', case when jsonb_typeof(v_stop -> 'drive' -> 'km') = 'number'
              and jsonb_typeof(v_stop -> 'drive' -> 'minutes') = 'number'
              and jsonb_typeof(v_stop -> 'drive' -> 'straightKm') = 'number'
            then jsonb_build_object(
              'km', round((v_stop -> 'drive' ->> 'km')::numeric),
              'minutes', round((v_stop -> 'drive' ->> 'minutes')::numeric),
              'straightKm', round((v_stop -> 'drive' ->> 'straightKm')::numeric)
            ) else null end
          ));
          v_open_stops := v_open_stops || jsonb_build_array(v_safe_stop);
        end loop;
      end if;

      v_locked_days := v_locked_days || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'id', v_day -> 'id',
        'index', v_day -> 'index',
        'title', v_day -> 'title',
        'startTime', v_day -> 'startTime',
        'coverImageUrl', v_day -> 'coverImageUrl',
        'stops', v_open_stops
      )));
      continue;
    end if;

    -- A locked day. Count, and copy nothing.
    v_stop_count := 0;
    v_categories := '{}'::jsonb;
    v_stops := v_day -> 'stops';
    if jsonb_typeof(v_stops) = 'array' then
      for v_stop_pos in 0 .. jsonb_array_length(v_stops) - 1 loop
        v_stop := v_stops -> v_stop_pos;
        continue when jsonb_typeof(v_stop) is distinct from 'object';
        continue when (v_stop ->> 'status') = 'rejected';
        v_stop_count := v_stop_count + 1;
        continue when (v_stop -> 'auto') = 'true'::jsonb;
        v_category := v_stop ->> 'category';
        if v_category is null or not (v_category = any (v_known_categories)) then
          v_category := 'other';
        end if;
        v_categories := jsonb_set(
          v_categories,
          array[v_category],
          to_jsonb(coalesce((v_categories ->> v_category)::int, 0) + 1),
          true
        );
      end loop;
    end if;

    v_locked_days := v_locked_days || jsonb_build_array(jsonb_build_object(
      'id', 'locked-day-' || v_pos::text,
      'index', coalesce(v_day_idx, v_pos),
      'locked', true,
      'stops', '[]'::jsonb,
      'lockedPreview', jsonb_build_object(
        'stopCount', v_stop_count,
        'categories', v_categories
      )
    ));
  end loop;

  v_trip.days := v_locked_days;
  return next v_trip;
end;
$$;
revoke execute on function public.get_public_trip(text) from public, anon;
grant execute on function public.get_public_trip(text) to anon, authenticated;

-- #1103: the seller flag for the public page. Same body as
-- migrations/20261201a_public_trip_seller_flag.sql, in plpgsql. The seller allowlist from
-- 20261201_yatraflow_only_seller.sql is not mirrored in this file yet. plpgsql resolves
-- seller_is_approved when the function runs, so this file still loads.
drop function if exists public.get_public_seller_approved(text);
create or replace function public.get_public_seller_approved(p_pub_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_pub public.published_itineraries;
begin
  select * into v_pub from public.published_itineraries
    where id = p_pub_id limit 1;
  if not found then
    return null;
  end if;
  if not public.publication_is_listed(v_pub.id) then
    return null;
  end if;
  if coalesce(v_pub.premium_price_inr, 0) < 1 then
    return null;
  end if;
  return public.seller_is_approved(v_pub.creator_id);
end;
$$;
revoke execute on function public.get_public_seller_approved(text) from public, anon;
grant execute on function public.get_public_seller_approved(text) to anon, authenticated;

-- ============================================================
-- join_trip(p_code): the server path for joining a trip.
--
-- p_code is the invite code from a /join/<code> link. Holding the code is the
-- capability. A trip id joins nobody. The function returns the trip id, or
-- null when no live trip has that code.
-- ============================================================
drop function if exists public.join_trip(text);

create or replace function public.join_trip(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid      uuid := auth.uid();
  v_key      text := upper(trim(coalesce(p_code, '')));
  v_trip_id  uuid;
  v_is_owner boolean;
begin
  if v_uid is null then
    raise exception 'sign in to join a trip' using errcode = '42501';
  end if;

  -- The "deny disabled" policy does not run for this definer function.
  if public.is_disabled() then
    raise exception 'this account is disabled' using errcode = '42501';
  end if;

  if v_key = '' then
    return null;
  end if;

  select t.id, t.owner_id = v_uid
    into v_trip_id, v_is_owner
  from public.trips t
  where upper(t.invite_code) = v_key
    and t.deleted_at is null
  limit 1;

  if v_trip_id is null then
    return null;
  end if;

  -- An existing member keeps their role. The trip owner gets the owner role.
  -- Any other new joiner becomes an editor.
  insert into public.trip_members (trip_id, user_id, role, joined_at)
  values (
    v_trip_id,
    v_uid,
    case when v_is_owner then 'owner' else 'editor' end,
    (extract(epoch from clock_timestamp()) * 1000)::bigint
  )
  on conflict (trip_id, user_id) do nothing;

  return v_trip_id;
end;
$$;

revoke all on function public.join_trip(text) from public, anon, authenticated;
grant execute on function public.join_trip(text) to authenticated;

-- Apply before the app update. Re-running preserves existing version values.
begin;

alter table public.trips add column if not exists write_version bigint not null default 0;

create sequence if not exists public.trip_write_version_seq as bigint minvalue 1 start with 1;
revoke all on sequence public.trip_write_version_seq from public, anon, authenticated, service_role;

-- Block writes while the sequence catches up with restored or existing revisions.
lock table public.trips in share row exclusive mode;
select pg_catalog.setval(
  'public.trip_write_version_seq'::regclass,
  greatest(
    (select last_value from public.trip_write_version_seq),
    coalesce((select max(write_version) from public.trips), 0),
    1
  ),
  true
);

create or replace function public.advance_trip_write_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.write_version := pg_catalog.nextval('public.trip_write_version_seq'::regclass);
  return new;
end;
$$;

revoke all on function public.advance_trip_write_version() from public, anon, authenticated, service_role;

drop trigger if exists trips_advance_write_version on public.trips;
create trigger trips_advance_write_version
  before insert or update on public.trips
  for each row execute function public.advance_trip_write_version();

commit;

-- #799: the owner_id guard is invoked by the table, so no client role needs
-- execute on it. Revoked from the API roles by name, because `revoke ... from
-- public` does not revoke from anon or authenticated on Supabase.
revoke all on function public.trips_owner_id_immutable() from public, anon, authenticated, service_role;

-- Apply before the app update. Old two- and three-argument counter calls remain valid.
-- Re-running is safe. No historical trip origin is inferred or rewritten.
begin;

alter table public.trips add column if not exists creation_kind text;
alter table public.trips add column if not exists source_pub_id text;
alter table public.trips add column if not exists campaign_id text;
alter table public.pub_events add column if not exists campaign_id text;

create or replace function public.is_pilot_campaign(p_id text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(p_id in (
    'p_a7c1d9e4b206', 'p_f2b8a064cd19', 'p_9d340e7ab165',
    'p_c6812fa930bd', 'p_4be09c713af8'
  ), false);
$$;

alter table public.trips drop constraint if exists trips_creation_kind_check;
alter table public.trips add constraint trips_creation_kind_check
  check (creation_kind is null or creation_kind in ('created', 'forked', 'copied', 'imported', 'demo'));
alter table public.trips drop constraint if exists trips_campaign_id_check;
alter table public.trips add constraint trips_campaign_id_check
  check (campaign_id is null or public.is_pilot_campaign(campaign_id));
alter table public.pub_events drop constraint if exists pub_events_campaign_id_check;
alter table public.pub_events add constraint pub_events_campaign_id_check
  check (campaign_id is null or public.is_pilot_campaign(campaign_id));

-- Only public publication identifiers and fixed campaign codes enter these fields.
-- Invalid optional attribution is dropped. It must not prevent trip persistence.
create or replace function public.guard_trip_origin()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.creation_kind := old.creation_kind;
    new.source_pub_id := old.source_pub_id;
    new.campaign_id := old.campaign_id;
    return new;
  end if;
  if new.creation_kind is null or new.creation_kind not in ('created', 'forked', 'copied', 'imported', 'demo') then
    new.creation_kind := null;
  end if;
  if new.creation_kind is distinct from 'forked' then
    new.source_pub_id := null;
    new.campaign_id := null;
  else
    if new.source_pub_id is null or new.source_pub_id !~ '^[A-Za-z0-9_-]{1,64}$'
       or not exists (select 1 from public.published_itineraries p where p.id = new.source_pub_id) then
      new.source_pub_id := null;
    end if;
    if new.source_pub_id is null or not public.is_pilot_campaign(new.campaign_id) then
      new.campaign_id := null;
    end if;
  end if;
  return new;
exception when others then
  -- Optional provenance must not turn a valid product write into a failure.
  new.creation_kind := case when tg_op = 'UPDATE' then old.creation_kind else null end;
  new.source_pub_id := case when tg_op = 'UPDATE' then old.source_pub_id else null end;
  new.campaign_id := case when tg_op = 'UPDATE' then old.campaign_id else null end;
  return new;
end;
$$;

drop trigger if exists trips_guard_origin on public.trips;
create trigger trips_guard_origin before insert or update on public.trips
  for each row execute function public.guard_trip_origin();

create index if not exists pub_events_campaign_at_idx on public.pub_events (campaign_id, at);

-- Remove the old defaulted overload before creating the new defaulted signature.
drop function if exists public.bump_published_stats(text, text);
drop function if exists public.bump_published_stats(text, text, text);

create or replace function public.bump_published_stats(p_id text, p_kind text, p_source text default null, p_campaign text default null)
returns void as $$
declare
  v_kind text;
  v_campaign text := case when public.is_pilot_campaign(p_campaign) then p_campaign else null end;
begin
  if p_kind = 'views' then
    update public.published_itineraries set views = views + 1 where id = p_id;
    v_kind := 'view';
  elsif p_kind = 'copies' then
    update public.published_itineraries set copies = copies + 1 where id = p_id;
    v_kind := 'fork';
  else
    return;
  end if;
  if not found then
    return;
  end if;
  insert into public.pub_events (pub_id, kind, source, campaign_id) values (p_id, v_kind, p_source, v_campaign);
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function public.bump_published_stats(text, text, text, text) from public;
grant execute on function public.bump_published_stats(text, text, text, text) to anon, authenticated;
commit;

-- Apply after the app update, before pilot traffic. Re-running is safe.
-- Existing INSERT/SELECT policies stay intact. No UPDATE policy or identity backfill is added.
begin;
create or replace function public.guard_create_funnel_event()
returns trigger language plpgsql set search_path = public as $$
declare
  m jsonb := case when jsonb_typeof(new.meta) = 'object' then new.meta else '{}'::jsonb end;
  v_days integer;
  v_travellers integer;
  v_count integer;
begin
  new.user_id := auth.uid();
  new.at := now();
  new.phase := null;
  if new.session_id is null or new.session_id !~ '^[0-9a-f]{32}$' then
    new.session_id := replace(gen_random_uuid()::text, '-', '');
  end if;

  if new.trip_id is not null and not exists (
    select 1 from public.trips t join public.trip_members tm on tm.trip_id = t.id
    where t.id = new.trip_id and t.owner_id = auth.uid()
      and tm.user_id = t.owner_id and tm.role = 'owner'
  ) then
    new.trip_id := null;
  end if;
  -- A submit acknowledgement cannot describe a failed or unusable trip.
  if new.event = 'submitted' and new.trip_id is null then return null; end if;

  new.meta := null;
  case new.event
    when 'template_picked' then
      if m->>'source' in ('template', 'last', 'demo') then
        new.meta := jsonb_build_object('source', m->>'source');
        if m->>'templateId' in ('kerala-backwaters', 'rajasthan-forts', 'himalayan-loop', 'goa-weekend') then
          new.meta := new.meta || jsonb_build_object('templateId', m->>'templateId');
        end if;
      end if;
    when 'crew_added' then
      if jsonb_typeof(m->'count') = 'number' then
        if (m->>'count')::numeric between 0 and 100 then v_count := floor((m->>'count')::numeric)::integer; end if;
      end if;
      if v_count is not null then new.meta := jsonb_build_object('count', v_count); end if;
    when 'submitted' then
      if jsonb_typeof(m->'days') = 'number' then
        if (m->>'days')::numeric between 1 and 366 then v_days := floor((m->>'days')::numeric)::integer; end if;
      end if;
      if jsonb_typeof(m->'travellers') = 'number' then
        if (m->>'travellers')::numeric between 1 and 100 then v_travellers := floor((m->>'travellers')::numeric)::integer; end if;
      end if;
      if v_days is not null and v_travellers is not null
         and m->>'mode' in ('car', 'rental', 'motorcycle', 'rented-motorcycle', 'train', 'bus', 'flight', 'taxi', 'mixed') then
        new.meta := jsonb_build_object('days', v_days, 'travellers', v_travellers, 'mode', m->>'mode');
        if m->>'calcSlug' in ('ladakh', 'goa', 'rajasthan', 'meghalaya') then
          new.meta := new.meta || jsonb_build_object('calcSlug', m->>'calcSlug');
        end if;
      end if;
    when 'moment_invite_sent' then
      if m->>'channel' in ('whatsapp', 'telegram', 'sms', 'insta', 'share') then
        new.meta := jsonb_build_object('channel', m->>'channel');
      end if;
    when 'abandoned' then
      if m->>'lastStage' in ('where', 'how', 'when', 'who', 'budget', 'review', 'crew', 'name', 'route', 'dates', 'party', 'cover', 'commitments') then
        new.meta := jsonb_build_object('lastStage', m->>'lastStage');
      end if;
    else null;
  end case;
  return new;
end;
$$;

drop trigger if exists create_funnel_guard on public.create_funnel_events;
create trigger create_funnel_guard before insert on public.create_funnel_events
  for each row execute function public.guard_create_funnel_event();
commit;

-- Stage A additive RPC contract for #801/#802. Install before the new client.
begin;

create table if not exists public.collab_commands (
  command_id uuid primary key,
  trip_id uuid not null,
  actor_id uuid not null,
  command_hash text not null,
  receipt jsonb not null default '{}'::jsonb,
  applied_at bigint not null default floor(extract(epoch from clock_timestamp()) * 1000)
);
alter table public.collab_commands enable row level security;
revoke all on public.collab_commands from public, anon, authenticated;

create or replace function public.collab_same_visit_place(p_suggestion jsonb, p_stop jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  v_suggestion_place jsonb := coalesce(p_suggestion->'place','{}'::jsonb);
  v_suggestion_name text := lower(regexp_replace(btrim(coalesce(p_suggestion->>'location_name',p_suggestion->>'title','')), '\s+', ' ', 'g'));
  v_stop_name text := lower(regexp_replace(btrim(coalesce(p_stop->>'locationName',p_stop->>'title','')), '\s+', ' ', 'g'));
  v_suggestion_source text := coalesce(v_suggestion_place->>'source','');
  v_stop_source text := coalesce(p_stop->>'placeSource','');
  v_suggestion_has_key boolean := coalesce(v_suggestion_place->>'placeId','')<>'' or coalesce(v_suggestion_place->>'eLoc','')<>'';
  v_stop_has_key boolean := coalesce(p_stop->>'placeId','')<>'' or coalesce(p_stop->>'eLoc','')<>'';
  v_same_key boolean := false;
  v_suggestion_lat double precision;
  v_suggestion_lng double precision;
  v_stop_lat double precision;
  v_stop_lng double precision;
  v_distance double precision;
begin
  v_same_key :=
    (coalesce(v_suggestion_place->>'placeId','')<>'' and v_suggestion_place->>'placeId'=p_stop->>'placeId'
      and (v_suggestion_source='' or v_stop_source='' or v_suggestion_source=v_stop_source))
    or (coalesce(v_suggestion_place->>'eLoc','')<>'' and v_suggestion_place->>'eLoc'=p_stop->>'eLoc'
      and (v_suggestion_source='' or v_stop_source='' or v_suggestion_source=v_stop_source));
  if v_same_key then return true; end if;
  if v_suggestion_has_key and v_stop_has_key then return false; end if;
  if v_suggestion_name='' or v_suggestion_name<>v_stop_name then return false; end if;
  begin
    v_suggestion_lat := nullif(p_suggestion->>'lat','')::double precision;
    v_suggestion_lng := nullif(p_suggestion->>'lng','')::double precision;
    v_stop_lat := nullif(p_stop->>'lat','')::double precision;
    v_stop_lng := nullif(p_stop->>'lng','')::double precision;
  exception
    when invalid_text_representation or numeric_value_out_of_range then return false;
    when others then return false;
  end;
  if v_suggestion_lat is null or v_suggestion_lng is null or v_stop_lat is null or v_stop_lng is null
    or (v_suggestion_lat=0 and v_suggestion_lng=0) or (v_stop_lat=0 and v_stop_lng=0) then return false; end if;
  v_distance := 6371 * 2 * asin(sqrt(
    sin(radians(v_stop_lat-v_suggestion_lat)/2)^2
    + cos(radians(v_suggestion_lat))*cos(radians(v_stop_lat))*sin(radians(v_stop_lng-v_suggestion_lng)/2)^2
  ));
  return v_distance<=0.5;
end;
$$;
revoke all on function public.collab_same_visit_place(jsonb,jsonb) from public, anon, authenticated;

create or replace function public.collab_valid_place_identity(p_identity jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_typeof(p_identity)='object'
    and (not (p_identity ? 'exposure') or (
      jsonb_typeof(p_identity->'exposure')='string'
      and p_identity->>'exposure' in ('indoor','outdoor','unknown')
    ))
    and (not (p_identity ? 'source') or (
      jsonb_typeof(p_identity->'source')='string'
      and p_identity->>'source' in ('google','mappls','open-meteo','wikipedia','osm')
    ))
    and (not (p_identity ? 'placeId') or (
      jsonb_typeof(p_identity->'placeId')='string'
      and length(btrim(p_identity->>'placeId')) between 1 and 300
    ))
    and (not (p_identity ? 'eLoc') or (
      jsonb_typeof(p_identity->'eLoc')='string'
      and length(btrim(p_identity->>'eLoc')) between 1 and 300
    ))
    and case when jsonb_typeof(p_identity)='object'
      then p_identity - array['source','placeId','eLoc','exposure']='{}'::jsonb
      else false end,
    false
  );
$$;
revoke all on function public.collab_valid_place_identity(jsonb) from public, anon, authenticated;

create or replace function public.collab_valid_decision_place(p_place jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_typeof(p_place)='object'
    and p_place - array['title','category','locationName','lat','lng','description','visitMinutes','openTime','closeTime','dayId','dayIndex','place','slotKey']='{}'::jsonb
    and (not (p_place ? 'place') or public.collab_valid_place_identity(p_place->'place')),
    false
  );
$$;
revoke all on function public.collab_valid_decision_place(jsonb) from public, anon, authenticated;

create or replace function public.submit_collab_command(p_command_id text, p_trip_id text, p_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_command_id uuid;
  v_trip_id uuid;
  v_revision bigint;
  v_old public.collab_commands%rowtype;
  v_kind text;
  v_id uuid;
  v_notification_id uuid;
  v_comment_id text;
  v_activity_id uuid;
  v_payload jsonb;
  v_row jsonb;
  v_trip_row public.trips%rowtype;
  v_days jsonb;
  v_day jsonb;
  v_available jsonb := '[]'::jsonb;
  v_stop jsonb;
  v_stop_id text;
  v_expected_revision bigint;
  v_target_day_id text;
  v_target_day_index integer;
  v_day_matches integer;
  v_option jsonb;
  v_placement_status text;
  v_has_place boolean;
  v_place_identity_valid boolean;
  v_was_open boolean;
  v_votes jsonb;
  v_comments jsonb;
  v_choice text;
  v_recipient uuid;
  v_notifications jsonb := '[]'::jsonb;
  v_result jsonb;
  v_keys text[];
  v_ordered jsonb;
  v_offer_place jsonb;
  v_before_stop_id text;
  v_insert_at integer;
  v_ordered_stops jsonb;
begin
  if v_actor is null or coalesce(public.is_disabled(), true) then
    return jsonb_build_object('status','forbidden','tripRevision',null);
  end if;
  begin
    v_command_id := p_command_id::uuid;
    v_trip_id := p_trip_id::uuid;
  exception when others then
    return jsonb_build_object('status','invalid','tripRevision',null);
  end;
  if v_command_id is null or v_trip_id is null or jsonb_typeof(p_command) is distinct from 'object' then
    return jsonb_build_object('status','invalid','tripRevision',null);
  end if;
  v_kind:=p_command->>'type';
  if not (public.is_editor(v_trip_id) or (coalesce(v_kind in ('suggestion.comment','suggestion.ballot','decision.comment','decision.ballot'), false) and public.can_comment(v_trip_id))) then
    return jsonb_build_object('status','forbidden','tripRevision',null);
  end if;
  if v_kind in ('suggestion.accept','suggestion.decline','decision.resolve') then
    select t.* into v_trip_row from public.trips t where t.id=v_trip_id and t.deleted_at is null for update;
    v_revision:=v_trip_row.write_version;
  else
    select t.write_version into v_revision from public.trips t
      where t.id=v_trip_id and t.deleted_at is null for share;
  end if;
  if not found then return jsonb_build_object('status','forbidden','tripRevision',null); end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_command_id::text,0));
  select * into v_old from public.collab_commands where command_id=v_command_id;
  if found then
    if v_old.trip_id<>v_trip_id or v_old.actor_id<>v_actor or v_old.command_hash<>encode(sha256(convert_to(p_command::text,'UTF8')),'hex') then
      return jsonb_build_object('status','conflict','tripRevision',v_revision);
    end if;
    v_result := v_old.receipt || jsonb_build_object('status','alreadyApplied','tripRevision',v_revision);
    if p_command ? 'suggestionId' then
      select to_jsonb(s) into v_row from public.suggestions s where s.id=(p_command->>'suggestionId')::uuid and s.trip_id=v_trip_id;
      v_result:=v_result||jsonb_build_object('suggestion',v_row);
    elsif p_command ? 'decisionId' then
      select to_jsonb(d) into v_row from public.decisions d where d.id=(p_command->>'decisionId')::uuid and d.trip_id=v_trip_id;
      v_result:=v_result||jsonb_build_object('decision',v_row);
    end if;
    return v_result;
  end if;

  v_keys:=case v_kind
    when 'suggestion.create' then array['type','suggestionId','suggestion']
    when 'suggestion.comment' then array['type','suggestionId','commentId','text']
    when 'suggestion.ballot' then array['type','suggestionId','value']
    when 'suggestion.accept' then array['type','suggestionId','expectedRevision','dayId','dayIndex','allowDuplicate']
    when 'suggestion.decline' then array['type','suggestionId']
    when 'decision.create' then array['type','decisionId','decision']
    when 'decision.comment' then array['type','decisionId','commentId','text']
    when 'decision.ballot' then array['type','decisionId','optionId']
    when 'decision.option.add' then array['type','decisionId','option']
    when 'decision.resolve' then array['type','decisionId','optionId','expectedRevision','dayId','dayIndex','orderedPlacement']
    when 'activity.append' then array['type','activityId','verb','target']
    else null end;
  if v_keys is null or exists(select 1 from jsonb_object_keys(p_command) as x(key) where key<>all(v_keys)) then
    return jsonb_build_object('status','invalid','tripRevision',null);
  end if;

  begin
    if v_kind='suggestion.create' then
      v_id:=(p_command->>'suggestionId')::uuid; v_payload:=p_command->'suggestion';
      if v_id is null or jsonb_typeof(v_payload) is distinct from 'object'
        or jsonb_typeof(v_payload->'dayIndex') is distinct from 'number'
        or jsonb_typeof(v_payload->'title') is distinct from 'string'
        or length(btrim(v_payload->>'title')) not between 1 and 200
        or jsonb_typeof(v_payload->'visitMinutes') is distinct from 'number'
        or jsonb_typeof(v_payload->'estimatedEntryFeeInr') is distinct from 'number'
        or jsonb_typeof(v_payload->'estimatedTransportInr') is distinct from 'number'
        or (v_payload ? 'dayId' and (jsonb_typeof(v_payload->'dayId') is distinct from 'string' or length(btrim(v_payload->>'dayId')) not between 1 and 100))
        or (v_payload ? 'place' and (
          case when jsonb_typeof(v_payload->'place') = 'object' then (
            (v_payload->'place' ? 'exposure' and (
              jsonb_typeof(v_payload->'place'->'exposure') is distinct from 'string'
              or v_payload->'place'->>'exposure' not in ('indoor','outdoor','unknown')
            ))
            or (v_payload->'place' ? 'source' and (jsonb_typeof(v_payload->'place'->'source') is distinct from 'string' or v_payload->'place'->>'source' not in ('google','mappls','open-meteo','wikipedia','osm')))
            or (v_payload->'place' ? 'placeId' and (jsonb_typeof(v_payload->'place'->'placeId') is distinct from 'string' or length(btrim(v_payload->'place'->>'placeId')) not between 1 and 300))
            or (v_payload->'place' ? 'eLoc' and (jsonb_typeof(v_payload->'place'->'eLoc') is distinct from 'string' or length(btrim(v_payload->'place'->>'eLoc')) not between 1 and 300))
            or exists(select 1 from jsonb_object_keys(v_payload->'place') as x(key) where key<>all(array['source','placeId','eLoc','exposure']))
          ) else true end
        ))
        or exists(select 1 from jsonb_object_keys(v_payload) as x(key) where key<>all(array['dayIndex','dayId','place','title','category','locationName','lat','lng','description','visitMinutes','estimatedEntryFeeInr','estimatedTransportInr'])) then
        return jsonb_build_object('status','invalid','tripRevision',null);
      end if;
      if (v_payload->>'dayIndex')::numeric<0 or (v_payload->>'dayIndex')::numeric<>trunc((v_payload->>'dayIndex')::numeric)
        or (v_payload->>'visitMinutes')::numeric not between 1 and 1440
        or (v_payload->>'estimatedEntryFeeInr')::numeric<0 or (v_payload->>'estimatedTransportInr')::numeric<0 then
        return jsonb_build_object('status','invalid','tripRevision',null);
      end if;
      if jsonb_typeof(v_payload->'place')='object' and not (v_payload->'place' ? 'exposure') then
        v_payload:=jsonb_set(v_payload,'{place,exposure}','"unknown"'::jsonb,true);
      end if;
      insert into public.suggestions(id,trip_id,day_index,day_id,place,proposed_by,title,category,location_name,lat,lng,description,visit_minutes,estimated_entry_fee_inr,estimated_transport_inr,votes,comments,status)
      values(v_id,v_trip_id,(v_payload->>'dayIndex')::integer,nullif(btrim(v_payload->>'dayId'),''),v_payload->'place',v_actor,btrim(v_payload->>'title'),v_payload->>'category',v_payload->>'locationName',nullif(v_payload->>'lat','')::double precision,nullif(v_payload->>'lng','')::double precision,v_payload->>'description',(v_payload->>'visitMinutes')::integer,(v_payload->>'estimatedEntryFeeInr')::integer,(v_payload->>'estimatedTransportInr')::integer,'[]','[]','open');
      v_activity_id:=gen_random_uuid();
      insert into public.activity(id,trip_id,actor_id,verb,target) values(v_activity_id,v_trip_id,v_actor,'suggested '||btrim(v_payload->>'title'),'Day '||((v_payload->>'dayIndex')::integer+1));
      for v_recipient in select user_id from public.trip_members where trip_id=v_trip_id and user_id<>v_actor loop
        insert into public.notifications(id,user_id,trip_id,text) values(gen_random_uuid(),v_recipient,v_trip_id,'A crew member suggested “'||btrim(v_payload->>'title')||'”.') returning id into v_notification_id;
        v_notifications:=v_notifications||jsonb_build_array(v_notification_id);
      end loop;
      select to_jsonb(s) into v_row from public.suggestions s where s.id=(p_command->>'suggestionId')::uuid and s.trip_id=v_trip_id;
      v_result:=jsonb_build_object('status','applied','tripRevision',v_revision,'suggestion',v_row);

    elsif v_kind in ('suggestion.comment','suggestion.ballot') then
      v_id:=(p_command->>'suggestionId')::uuid;
      select to_jsonb(s) into v_row from public.suggestions s where s.id=v_id and s.trip_id=v_trip_id for update;
      if v_row is null then return jsonb_build_object('status','invalid','tripRevision',null); end if;
      if jsonb_typeof(v_row->'comments') is distinct from 'array' or jsonb_typeof(v_row->'votes') is distinct from 'array'
        or exists(select 1 from jsonb_array_elements(v_row->'votes') x where jsonb_typeof(x) is distinct from 'object' or coalesce(x->>'userId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or jsonb_typeof(x->'value') is distinct from 'number' or x->>'value' not in ('1','-1'))
        or exists(select 1 from jsonb_array_elements(v_row->'comments') x where jsonb_typeof(x) is distinct from 'object' or coalesce(x->>'id','')='' or coalesce(x->>'authorId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or jsonb_typeof(x->'text') is distinct from 'string') then
        return jsonb_build_object('status','invalid','tripRevision',v_revision);
      end if;
      if v_kind='suggestion.ballot' and v_row->>'status'<>'open' then
        return jsonb_build_object('status','invalid','tripRevision',v_revision,'reason','suggestion is closed');
      end if;
      if v_kind='suggestion.comment' then
        v_comment_id:=p_command->>'commentId';
        if not (p_command?'commentId') or not (p_command?'text') or jsonb_typeof(p_command->'commentId') is distinct from 'string' or jsonb_typeof(p_command->'text') is distinct from 'string' or v_comment_id !~ '^[A-Za-z0-9:_-]{1,80}$' or length(btrim(p_command->>'text')) not between 1 and 2000 then return jsonb_build_object('status','invalid','tripRevision',null); end if;
        v_comments:=v_row->'comments';
        if exists(select 1 from jsonb_array_elements(v_comments) x where x->>'id'=v_comment_id) then return jsonb_build_object('status','conflict','tripRevision',v_revision); end if;
        v_comments:=v_comments||jsonb_build_array(jsonb_build_object('id',v_comment_id,'authorId',v_actor,'text',btrim(p_command->>'text'),'createdAt',floor(extract(epoch from clock_timestamp())*1000)::bigint));
        update public.suggestions set comments=v_comments where id=v_id and trip_id=v_trip_id returning to_jsonb(suggestions.*) into v_row;
        v_activity_id:=gen_random_uuid();
        insert into public.activity(id,trip_id,actor_id,verb,target) values(v_activity_id,v_trip_id,v_actor,'commented on a suggestion',v_row->>'title');
        for v_recipient in select m.user_id from public.trip_members m where m.trip_id=v_trip_id and m.user_id<>v_actor and (m.user_id=(v_row->>'proposed_by')::uuid or exists(select 1 from jsonb_array_elements(v_row->'votes') x where (x->>'userId')::uuid=m.user_id)) loop
          insert into public.notifications(id,user_id,trip_id,text) values(gen_random_uuid(),v_recipient,v_trip_id,'A crew member commented on “'||(v_row->>'title')||'”.') returning id into v_notification_id;
          v_notifications:=v_notifications||jsonb_build_array(v_notification_id);
        end loop;
      else
        if not (p_command?'value') or (p_command->'value'<>'null'::jsonb and (jsonb_typeof(p_command->'value') is distinct from 'number' or p_command->>'value' not in ('1','-1'))) then return jsonb_build_object('status','invalid','tripRevision',null); end if;
        select coalesce(jsonb_agg(x),'[]'::jsonb) into v_votes from jsonb_array_elements(v_row->'votes') x where x->>'userId'<>v_actor::text;
        if p_command->'value'<>'null'::jsonb then v_votes:=v_votes||jsonb_build_array(jsonb_build_object('userId',v_actor,'value',(p_command->>'value')::integer,'createdAt',floor(extract(epoch from clock_timestamp())*1000)::bigint)); end if;
        update public.suggestions set votes=v_votes where id=v_id and trip_id=v_trip_id returning to_jsonb(suggestions.*) into v_row;
        v_activity_id:=gen_random_uuid();
        insert into public.activity(id,trip_id,actor_id,verb,target) values(v_activity_id,v_trip_id,v_actor,case when p_command->'value'='null'::jsonb then 'removed their vote on a suggestion' when p_command->>'value'='1' then 'upvoted a suggestion' else 'downvoted a suggestion' end,v_row->>'title');
      end if;
      v_result:=jsonb_build_object('status','applied','tripRevision',v_revision,'suggestion',v_row);

    elsif v_kind in ('suggestion.accept','suggestion.decline') then
      begin
        v_id:=(p_command->>'suggestionId')::uuid;
      exception when others then
        return jsonb_build_object('status','invalid','tripRevision',null);
      end;
      if v_id is null then return jsonb_build_object('status','invalid','tripRevision',null); end if;
      if v_kind='suggestion.accept' then
        if jsonb_typeof(p_command->'expectedRevision') is distinct from 'number'
          or (p_command->>'expectedRevision') !~ '^[0-9]+$'
          or (p_command ? 'dayId' and (jsonb_typeof(p_command->'dayId') is distinct from 'string' or length(btrim(p_command->>'dayId')) not between 1 and 100))
          or (p_command ? 'dayIndex' and (jsonb_typeof(p_command->'dayIndex') is distinct from 'number' or (p_command->>'dayIndex') !~ '^[0-9]+$'))
          or (p_command ? 'allowDuplicate' and jsonb_typeof(p_command->'allowDuplicate') is distinct from 'boolean') then
          return jsonb_build_object('status','invalid','tripRevision',v_revision);
        end if;
        v_expected_revision:=(p_command->>'expectedRevision')::bigint;
      end if;
      select to_jsonb(s) into v_row from public.suggestions s
        where s.id=v_id and s.trip_id=v_trip_id for update;
      if v_row is null then return jsonb_build_object('status','invalid','tripRevision',v_revision); end if;

      if v_kind='suggestion.decline' then
        if v_row->>'status'='declined' then
          v_result:=jsonb_build_object('status','alreadyApplied','tripRevision',v_revision,'suggestion',v_row);
        elsif v_row->>'status'='accepted' then
          return jsonb_build_object('status','conflict','tripRevision',v_revision);
        else
          v_activity_id:=gen_random_uuid();
          update public.suggestions set status='declined' where id=v_id and trip_id=v_trip_id returning to_jsonb(suggestions.*) into v_row;
          insert into public.activity(id,trip_id,actor_id,verb,target)
            values(v_activity_id,v_trip_id,v_actor,'declined a suggestion',v_row->>'title');
          v_result:=jsonb_build_object('status','applied','tripRevision',v_revision,'suggestion',v_row);
        end if;
      else
        if v_row->>'status'='accepted' then
          v_stop_id:=coalesce(nullif(v_row->>'accepted_stop_id',''),null);
          if v_stop_id is null then
            select stop->>'id' into v_stop_id
              from jsonb_array_elements(v_trip_row.days) day
              cross join lateral jsonb_array_elements(coalesce(day->'stops','[]'::jsonb)) stop
              where public.collab_same_visit_place(v_row,stop) and stop->>'status' is distinct from 'rejected'
              limit 1;
          end if;
          if v_stop_id is not null and jsonb_typeof(v_trip_row.days)='array' and not exists(
            select 1 from jsonb_array_elements(v_trip_row.days) day
            cross join lateral jsonb_array_elements(coalesce(day->'stops','[]'::jsonb)) stop
            where stop->>'id'=v_stop_id and stop->>'status' is distinct from 'rejected'
          ) then
            v_stop_id:=null;
          end if;
          if v_stop_id is null then
            -- The suggestion stays accepted; its stop was removed from the
            -- timeline afterwards, so there is no placement to point at.
            v_result:=jsonb_build_object('status','alreadyApplied','tripRevision',v_revision,'suggestion',v_row);
          else
            v_result:=jsonb_build_object('status','alreadyApplied','tripRevision',v_revision,'suggestion',v_row,'stopId',v_stop_id);
          end if;
        elsif v_row->>'status'<>'open' then
          return jsonb_build_object('status','conflict','tripRevision',v_revision);
        elsif (v_row->>'lat') is null or (v_row->>'lng') is null
          or (v_row->>'lat')::double precision not between -90 and 90
          or (v_row->>'lng')::double precision not between -180 and 180
          or ((v_row->>'lat')::double precision=0 and (v_row->>'lng')::double precision=0)
          or length(btrim(coalesce(v_row->>'title','')))=0
          or length(btrim(coalesce(v_row->>'location_name','')))=0 then
          return jsonb_build_object('status','needsPlace','tripRevision',v_revision);
        elsif jsonb_typeof(v_trip_row.days) is distinct from 'array' then
          return jsonb_build_object('status','unavailable','tripRevision',v_revision);
        else
          v_target_day_id:=coalesce(nullif(p_command->>'dayId',''),nullif(v_row->>'day_id',''));
          v_target_day_index:=coalesce(nullif(p_command->>'dayIndex','')::integer,(v_row->>'day_index')::integer);
          select count(*) into v_day_matches
            from jsonb_array_elements(v_trip_row.days) day
            where case when v_target_day_id is not null then day->>'id'=v_target_day_id
              else (day->>'index') ~ '^[0-9]+$' and (day->>'index')::integer=v_target_day_index end;
          if v_day_matches<>1 then
            select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
              'id',day->>'id','index',nullif(day->>'index','')::integer,'title',day->>'title'
            ))),'[]'::jsonb) into v_available from jsonb_array_elements(v_trip_row.days) day;
            return jsonb_build_object('status','needsDay','tripRevision',v_revision,'availableDays',v_available);
          end if;
          if v_expected_revision<>v_revision then
            return jsonb_build_object('status','conflict','tripRevision',v_revision);
          end if;
          select day into v_day from jsonb_array_elements(v_trip_row.days) day
            where case when v_target_day_id is not null then day->>'id'=v_target_day_id
              else (day->>'index')::integer=v_target_day_index end;
          v_stop_id:=null;
          if coalesce(p_command->>'allowDuplicate','false')<>'true' then
            select stop->>'id' into v_stop_id
              from jsonb_array_elements(coalesce(v_day->'stops','[]'::jsonb)) stop
              where stop->>'status' is distinct from 'rejected'
                and public.collab_same_visit_place(v_row,stop)
              limit 1;
          end if;
          if v_stop_id is not null then
            -- The promised repeat-confirmation contract: a same-place same-day
            -- visit is refused, not absorbed into the existing stop. The day
            -- identity is echoed from the resolved day, so the client can ask
            -- "Add another visit?" for the day the write actually targeted.
            -- Like needsDay, this returns before the receipt insert, so a
            -- refusal is never replayed as alreadyApplied.
            return jsonb_build_object('status','needsDuplicate','tripRevision',v_revision,
              'dayId',coalesce(v_day->>'id',''),
              'dayIndex',coalesce(nullif(v_day->>'index','')::integer,v_target_day_index));
          end if;
          if v_stop_id is null then
            v_stop_id:='st_'||gen_random_uuid()::text;
            select jsonb_build_object(
              'id',v_stop_id,
              'orderInDay',coalesce(max(case when (stop->>'orderInDay') ~ '^[0-9]+$' then (stop->>'orderInDay')::integer end),-1)+1,
              'title',v_row->>'title','category',v_row->>'category','locationName',v_row->>'location_name',
              'lat',(v_row->>'lat')::double precision,'lng',(v_row->>'lng')::double precision,
              'description',v_row->>'description','visitMinutes',coalesce((v_row->>'visit_minutes')::integer,60),
              'entryFeeInrPerPerson',coalesce((v_row->>'estimated_entry_fee_inr')::integer,0),
              'transportCostInrTotal',coalesce((v_row->>'estimated_transport_inr')::integer,0),
              'priority','nice-to-have','status','confirmed'
            ) into v_stop from jsonb_array_elements(coalesce(v_day->'stops','[]'::jsonb)) stop;
            if jsonb_typeof(v_row->'place')='object' then
              v_stop:=v_stop||jsonb_strip_nulls(jsonb_build_object(
                'placeId',v_row->'place'->>'placeId','eLoc',v_row->'place'->>'eLoc',
                'placeSource',v_row->'place'->>'source','exposure',v_row->'place'->>'exposure'
              ));
            end if;
            select jsonb_agg(case when case when v_target_day_id is not null then day->>'id'=v_target_day_id
              else (day->>'index')::integer=v_target_day_index end
              then jsonb_set(day,'{stops}',coalesce(day->'stops','[]'::jsonb)||jsonb_build_array(v_stop),true)
              else day end order by ordinality)
              into v_days from jsonb_array_elements(v_trip_row.days) with ordinality as days(day,ordinality);
            update public.trips set days=v_days where id=v_trip_id returning write_version into v_revision;
          end if;
          v_activity_id:=gen_random_uuid();
          update public.suggestions set status='accepted',accepted_stop_id=v_stop_id
            where id=v_id and trip_id=v_trip_id returning to_jsonb(suggestions.*) into v_row;
          insert into public.activity(id,trip_id,actor_id,verb,target)
            values(v_activity_id,v_trip_id,v_actor,'accepted suggestion into timeline',v_row->>'title');
          v_result:=jsonb_build_object('status','applied','tripRevision',v_revision,'suggestion',v_row,'stopId',v_stop_id);
        end if;
      end if;

    elsif v_kind='decision.create' then
      v_id:=(p_command->>'decisionId')::uuid; v_payload:=p_command->'decision'; v_row:=v_payload->'options';
      if v_id is null or jsonb_typeof(v_payload) is distinct from 'object' or jsonb_typeof(v_payload->'question') is distinct from 'string'
        or length(btrim(v_payload->>'question')) not between 1 and 300 or jsonb_typeof(v_row) is distinct from 'array'
        or jsonb_array_length(v_row) not between 2 and 20
        or (v_payload ? 'closesAt' and not coalesce(case when jsonb_typeof(v_payload->'closesAt')='number' and (v_payload->>'closesAt') ~ '^[0-9]{1,13}$'
          then (v_payload->>'closesAt')::bigint > floor(extract(epoch from clock_timestamp())*1000)::bigint
            and (v_payload->>'closesAt')::bigint <= 4102444800000
          else false end,false))
        or (v_payload ? 'dayId' and (jsonb_typeof(v_payload->'dayId') is distinct from 'string' or length(btrim(v_payload->>'dayId')) not between 1 and 100))
        or exists(select 1 from jsonb_object_keys(v_payload) as x(key) where key<>all(array['question','context','options','closesAt','dayId']))
        or exists(select 1 from jsonb_array_elements(v_row) o where jsonb_typeof(o) is distinct from 'object' or jsonb_typeof(o->'id') is distinct from 'string' or length(o->>'id') not between 1 and 200 or jsonb_typeof(o->'label') is distinct from 'string' or length(btrim(o->>'label')) not between 1 and 200 or exists(select 1 from jsonb_object_keys(o) as x(key) where key<>all(array['id','label','costImpactInr','timeImpactMin','place'])))
        or (select count(distinct o->>'id') from jsonb_array_elements(v_row) o)<>jsonb_array_length(v_row)
        or exists(select 1 from jsonb_array_elements(v_row) o
          where o ? 'place' and not public.collab_valid_decision_place(o->'place')) then return jsonb_build_object('status','invalid','tripRevision',null); end if;
      select coalesce(jsonb_agg(
        case when (o->'place') ? 'place'
          and jsonb_typeof(o->'place'->'place')='object'
          and not ((o->'place'->'place') ? 'exposure')
          then jsonb_set(o,'{place,place,exposure}','"unknown"'::jsonb,true)
          else o end order by ordinality
      ),'[]'::jsonb) into v_row
      from jsonb_array_elements(v_row) with ordinality as option_rows(o,ordinality);
      insert into public.decisions(id,trip_id,question,context,options,votes_by_user_id,comments,status,raised_by,closes_at,day_id)
      values(v_id,v_trip_id,btrim(v_payload->>'question'),v_payload->>'context',v_row,'{}','[]','open',v_actor,
        case when v_payload ? 'closesAt' then (v_payload->>'closesAt')::bigint end,nullif(btrim(v_payload->>'dayId'),''));
      v_activity_id:=gen_random_uuid();
      insert into public.activity(id,trip_id,actor_id,verb,target) values(v_activity_id,v_trip_id,v_actor,'raised decision “'||btrim(v_payload->>'question')||'”','Decisions');
      for v_recipient in select user_id from public.trip_members where trip_id=v_trip_id and user_id<>v_actor loop
        insert into public.notifications(id,user_id,trip_id,text) values(gen_random_uuid(),v_recipient,v_trip_id,'A crew member raised a decision: “'||btrim(v_payload->>'question')||'”.') returning id into v_notification_id;
        v_notifications:=v_notifications||jsonb_build_array(v_notification_id);
      end loop;
      select to_jsonb(d) into v_row from public.decisions d where d.id=(p_command->>'decisionId')::uuid and d.trip_id=v_trip_id;
      v_result:=jsonb_build_object('status','applied','tripRevision',v_revision,'decision',v_row);

    elsif v_kind in ('decision.comment','decision.ballot') then
      v_id:=(p_command->>'decisionId')::uuid;
      select to_jsonb(d) into v_row from public.decisions d where d.id=v_id and d.trip_id=v_trip_id for update;
      if v_row is null then return jsonb_build_object('status','invalid','tripRevision',null); end if;
      if jsonb_typeof(v_row->'comments') is distinct from 'array' or jsonb_typeof(v_row->'votes_by_user_id') is distinct from 'object'
        or jsonb_typeof(v_row->'options') is distinct from 'array'
        or exists(select 1 from jsonb_array_elements(v_row->'options') o where jsonb_typeof(o) is distinct from 'object' or jsonb_typeof(o->'id') is distinct from 'string' or jsonb_typeof(o->'label') is distinct from 'string')
        or (select count(distinct o->>'id') from jsonb_array_elements(v_row->'options') o)<>jsonb_array_length(v_row->'options')
        or exists(select 1 from jsonb_each(v_row->'votes_by_user_id') x where coalesce(x.key,'') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or jsonb_typeof(x.value) is distinct from 'string' or not exists(select 1 from jsonb_array_elements(v_row->'options') o where o->>'id'=x.value#>>'{}'))
        or exists(select 1 from jsonb_array_elements(v_row->'comments') x where jsonb_typeof(x) is distinct from 'object' or coalesce(x->>'id','')='' or coalesce(x->>'authorId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or jsonb_typeof(x->'text') is distinct from 'string') then return jsonb_build_object('status','invalid','tripRevision',v_revision); end if;
      if v_kind='decision.comment' then
        v_comment_id:=p_command->>'commentId';
        if not (p_command?'commentId') or not (p_command?'text') or jsonb_typeof(p_command->'commentId') is distinct from 'string' or jsonb_typeof(p_command->'text') is distinct from 'string' or v_comment_id !~ '^[A-Za-z0-9:_-]{1,80}$' or length(btrim(p_command->>'text')) not between 1 and 2000 then return jsonb_build_object('status','invalid','tripRevision',null); end if;
        if exists(select 1 from jsonb_array_elements(v_row->'comments') x where x->>'id'=v_comment_id) then return jsonb_build_object('status','conflict','tripRevision',v_revision); end if;
        v_comments:=(v_row->'comments')||jsonb_build_array(jsonb_build_object('id',v_comment_id,'authorId',v_actor,'text',btrim(p_command->>'text'),'createdAt',floor(extract(epoch from clock_timestamp())*1000)::bigint));
        update public.decisions set comments=v_comments where id=v_id and trip_id=v_trip_id returning to_jsonb(decisions.*) into v_row;
        v_activity_id:=gen_random_uuid();
        insert into public.activity(id,trip_id,actor_id,verb,target) values(v_activity_id,v_trip_id,v_actor,'commented on a decision',v_row->>'question');
        for v_recipient in select m.user_id from public.trip_members m where m.trip_id=v_trip_id and m.user_id<>v_actor and (m.user_id=(v_row->>'raised_by')::uuid or (v_row->'votes_by_user_id') ? m.user_id::text) loop
          insert into public.notifications(id,user_id,trip_id,text) values(gen_random_uuid(),v_recipient,v_trip_id,'A crew member commented on “'||(v_row->>'question')||'”.') returning id into v_notification_id;
          v_notifications:=v_notifications||jsonb_build_array(v_notification_id);
        end loop;
      else
        if not (p_command?'optionId') then return jsonb_build_object('status','invalid','tripRevision',null); end if;
        v_choice:=nullif(p_command->>'optionId','');
        if p_command->'optionId'<>'null'::jsonb and (jsonb_typeof(p_command->'optionId') is distinct from 'string' or v_choice is null or length(v_choice) not between 1 and 200) then return jsonb_build_object('status','invalid','tripRevision',null); end if;
        if v_row->>'status'<>'open' or (v_choice is not null and not exists(select 1 from jsonb_array_elements(v_row->'options') o where o->>'id'=v_choice)) then return jsonb_build_object('status','invalid','tripRevision',null); end if;
        -- The closing time locks the vote for new ballots, changes and removals.
        -- closes_at is a bigint column, so a stored closing time is always a number.
        if coalesce(jsonb_typeof(v_row->'closes_at'),'null')<>'null' then
          if (v_row->>'closes_at')::numeric <= floor(extract(epoch from clock_timestamp())*1000) then
            return jsonb_build_object('status','invalid','tripRevision',v_revision,'reason','voting is closed');
          end if;
        end if;
        v_votes:=(v_row->'votes_by_user_id')-v_actor::text;
        if v_choice is not null then v_votes:=v_votes||jsonb_build_object(v_actor::text,v_choice); end if;
        update public.decisions set votes_by_user_id=v_votes where id=v_id and trip_id=v_trip_id returning to_jsonb(decisions.*) into v_row;
        v_activity_id:=gen_random_uuid();
        insert into public.activity(id,trip_id,actor_id,verb,target) values(v_activity_id,v_trip_id,v_actor,case when v_choice is null then 'removed their vote on a decision' else 'voted on a decision' end,v_row->>'question');
      end if;
      v_result:=jsonb_build_object('status','applied','tripRevision',v_revision,'decision',v_row);

    elsif v_kind='decision.option.add' then
      v_id:=(p_command->>'decisionId')::uuid;
      v_option:=p_command->'option';
      if v_id is null or jsonb_typeof(v_option) is distinct from 'object'
        or exists(select 1 from jsonb_object_keys(v_option) as x(key) where key<>all(array['id','label','costImpactInr','timeImpactMin']))
        or jsonb_typeof(v_option->'id') is distinct from 'string'
        or coalesce(v_option->>'id','') !~ '^[A-Za-z0-9_-]{1,100}$'
        or jsonb_typeof(v_option->'label') is distinct from 'string'
        or length(btrim(v_option->>'label')) not between 1 and 200
        or (v_option ? 'costImpactInr' and jsonb_typeof(v_option->'costImpactInr') is distinct from 'number')
        or (v_option ? 'timeImpactMin' and jsonb_typeof(v_option->'timeImpactMin') is distinct from 'number') then
        return jsonb_build_object('status','invalid','tripRevision',null);
      end if;
      select to_jsonb(d) into v_row from public.decisions d where d.id=v_id and d.trip_id=v_trip_id for update;
      if v_row is null then return jsonb_build_object('status','invalid','tripRevision',null); end if;
      if jsonb_typeof(v_row->'options') is distinct from 'array'
        or exists(select 1 from jsonb_array_elements(v_row->'options') o where jsonb_typeof(o) is distinct from 'object' or jsonb_typeof(o->'id') is distinct from 'string' or jsonb_typeof(o->'label') is distinct from 'string')
        or (select count(distinct o->>'id') from jsonb_array_elements(v_row->'options') o)<>jsonb_array_length(v_row->'options') then
        return jsonb_build_object('status','invalid','tripRevision',v_revision);
      end if;
      if v_row->>'status'<>'open' then
        return jsonb_build_object('status','invalid','tripRevision',v_revision,'reason','decision is not open');
      end if;
      if coalesce(jsonb_typeof(v_row->'closes_at'),'null')<>'null' then
        if (v_row->>'closes_at')::numeric <= floor(extract(epoch from clock_timestamp())*1000) then
          return jsonb_build_object('status','invalid','tripRevision',v_revision,'reason','voting is closed');
        end if;
      end if;
      if jsonb_array_length(v_row->'options')>=20 then
        return jsonb_build_object('status','invalid','tripRevision',v_revision,'reason','too many options');
      end if;
      if exists(select 1 from jsonb_array_elements(v_row->'options') o where o->>'id'=v_option->>'id') then
        return jsonb_build_object('status','invalid','tripRevision',v_revision,'reason','duplicate option id');
      end if;
      if exists(select 1 from jsonb_array_elements(v_row->'options') o where lower(btrim(o->>'label'))=lower(btrim(v_option->>'label'))) then
        return jsonb_build_object('status','invalid','tripRevision',v_revision,'reason','duplicate option');
      end if;
      v_option:=jsonb_build_object('id',v_option->>'id','label',btrim(v_option->>'label'))
        ||case when v_option ? 'costImpactInr' then jsonb_build_object('costImpactInr',v_option->'costImpactInr') else '{}'::jsonb end
        ||case when v_option ? 'timeImpactMin' then jsonb_build_object('timeImpactMin',v_option->'timeImpactMin') else '{}'::jsonb end
        ||jsonb_build_object('addedBy',v_actor);
      update public.decisions set options=(v_row->'options')||jsonb_build_array(v_option)
        where id=v_id and trip_id=v_trip_id returning to_jsonb(decisions.*) into v_row;
      v_activity_id:=gen_random_uuid();
      insert into public.activity(id,trip_id,actor_id,verb,target) values(v_activity_id,v_trip_id,v_actor,'added an option to a decision',v_row->>'question');
      v_result:=jsonb_build_object('status','applied','tripRevision',v_revision,'decision',v_row);

    elsif v_kind='decision.resolve' then
      v_id:=(p_command->>'decisionId')::uuid;
      v_choice:=p_command->>'optionId';
      if v_id is null or jsonb_typeof(p_command->'optionId') is distinct from 'string'
        or length(v_choice) not between 1 and 200
        or jsonb_typeof(p_command->'expectedRevision') is distinct from 'number'
        or (p_command->>'expectedRevision') !~ '^[0-9]+$'
        or (p_command ? 'dayId' and (jsonb_typeof(p_command->'dayId') is distinct from 'string' or length(btrim(p_command->>'dayId')) not between 1 and 100))
        or (p_command ? 'dayIndex' and (jsonb_typeof(p_command->'dayIndex') is distinct from 'number' or (p_command->>'dayIndex') !~ '^[0-9]+$'))
        or (p_command ? 'orderedPlacement' and (
          jsonb_typeof(p_command->'orderedPlacement') is distinct from 'object'
          or (p_command->'orderedPlacement') - array['dayId','beforeStopId'] <> '{}'::jsonb
          or jsonb_typeof(p_command->'orderedPlacement'->'dayId') is distinct from 'string'
          or length(btrim(p_command->'orderedPlacement'->>'dayId')) not between 1 and 100
          or not (p_command->'orderedPlacement' ? 'beforeStopId')
          or (jsonb_typeof(p_command->'orderedPlacement'->'beforeStopId') not in ('string','null'))
          or (jsonb_typeof(p_command->'orderedPlacement'->'beforeStopId')='string'
            and length(btrim(p_command->'orderedPlacement'->>'beforeStopId')) not between 1 and 100)
        )) then
        return jsonb_build_object('status','invalid','tripRevision',v_revision);
      end if;
      v_expected_revision:=(p_command->>'expectedRevision')::bigint;
      select to_jsonb(d) into v_row from public.decisions d
        where d.id=v_id and d.trip_id=v_trip_id for update;
      if v_row is null or jsonb_typeof(v_row->'options') is distinct from 'array'
        or not exists(select 1 from jsonb_array_elements(v_row->'options') o where o->>'id'=v_choice) then
        return jsonb_build_object('status','invalid','tripRevision',v_revision);
      end if;
      if v_row->>'status'='resolved' and v_row->>'resolved_option_id'<>v_choice then
        return jsonb_build_object('status','conflict','tripRevision',v_revision);
      end if;
      v_was_open:=v_row->>'status'='open';
      select o into v_option from jsonb_array_elements(v_row->'options') o where o->>'id'=v_choice;
      v_ordered:=p_command->'orderedPlacement';
      if v_ordered is not null then
        v_offer_place:=v_option->'place';
        if (p_command ? 'dayId' and p_command->>'dayId' is distinct from v_ordered->>'dayId')
          or (p_command ? 'dayIndex' and (v_offer_place->>'dayIndex') !~ '^[0-9]+$'
            or (v_offer_place->>'dayIndex')::integer<>(p_command->>'dayIndex')::integer)
          or (v_offer_place ? 'dayId' and v_offer_place->>'dayId' is distinct from v_ordered->>'dayId')
          or (v_offer_place ? 'dayIndex' and (v_offer_place->>'dayIndex') !~ '^[0-9]+$') then
          return jsonb_build_object('status','invalid','tripRevision',v_revision); end if;
        v_target_day_id:=v_ordered->>'dayId';
        v_before_stop_id:=nullif(v_ordered->>'beforeStopId','');
      end if;
      v_stop_id:=nullif(v_row->>'resolved_stop_id','');
      if v_stop_id is not null then
        v_result:=jsonb_build_object('status','alreadyApplied','tripRevision',v_revision,
          'decision',v_row,'winnerId',v_choice,'placementStatus','alreadyApplied','stopId',v_stop_id);
      else
        v_has_place:=v_option ? 'place';
        v_place_identity_valid:=not v_has_place or public.collab_valid_decision_place(v_option->'place');
        v_placement_status:=case when v_has_place then 'needsDay' else 'notRequired' end;
        v_target_day_id:=coalesce(v_ordered->>'dayId',nullif(p_command->>'dayId',''),nullif(v_option->'place'->>'dayId',''));
        v_target_day_index:=case when v_ordered is not null then null
          else coalesce(nullif(p_command->>'dayIndex','')::integer,nullif(v_option->'place'->>'dayIndex','')::integer) end;
        if v_has_place and v_place_identity_valid
          and jsonb_typeof(v_option->'place'->'lat')='number'
          and jsonb_typeof(v_option->'place'->'lng')='number'
          and (v_option->'place'->>'lat')::double precision between -90 and 90
          and (v_option->'place'->>'lng')::double precision between -180 and 180
          and not ((v_option->'place'->>'lat')::double precision=0 and (v_option->'place'->>'lng')::double precision=0)
          and length(btrim(coalesce(v_option->'place'->>'title','')))>0
          and length(btrim(coalesce(v_option->'place'->>'locationName','')))>0 then
          select count(*) into v_day_matches from jsonb_array_elements(v_trip_row.days) day
            where case when v_target_day_id is not null then day->>'id'=v_target_day_id
              else v_target_day_index is not null and (day->>'index') ~ '^[0-9]+$'
                and (day->>'index')::integer=v_target_day_index end;
          if v_ordered is not null and v_expected_revision<>v_revision then
            return jsonb_build_object('status','conflict','tripRevision',v_revision); end if;
          if v_day_matches=1 and v_expected_revision=v_revision then
            select day into v_day from jsonb_array_elements(v_trip_row.days) day
              where case when v_target_day_id is not null then day->>'id'=v_target_day_id
                else (day->>'index')::integer=v_target_day_index end;
            if v_ordered is not null and v_before_stop_id is not null then
              select count(*) into v_day_matches from jsonb_array_elements(coalesce(v_day->'stops','[]'::jsonb)) stop
                where stop->>'id'=v_before_stop_id and stop->>'status' is distinct from 'rejected';
              if v_day_matches<>1 then
                return jsonb_build_object('status','invalid','tripRevision',v_revision); end if;
              select count(*) into v_day_matches from jsonb_array_elements(v_trip_row.days) day
                cross join lateral jsonb_array_elements(coalesce(day->'stops','[]'::jsonb)) stop
                where stop->>'id'=v_before_stop_id and day->>'id' is distinct from v_ordered->>'dayId';
              if v_day_matches>0 then
                return jsonb_build_object('status','invalid','tripRevision',v_revision); end if;
            end if;
            select stop->>'id' into v_stop_id
              from jsonb_array_elements(coalesce(v_day->'stops','[]'::jsonb)) stop
              where stop->>'status' is distinct from 'rejected'
                and public.collab_same_visit_place(v_option->'place',stop)
              limit 1;
            if v_stop_id is not null then
              -- Intentional asymmetry with suggestion.accept: a vote answers
              -- "the plan already has it" (alreadyApplied), while an accept
              -- expresses "add this" and must ask before repeating.
              v_placement_status:='alreadyApplied';
            else
              v_stop_id:='st_'||gen_random_uuid()::text;
              v_insert_at:=coalesce(jsonb_array_length(coalesce(v_day->'stops','[]'::jsonb)),0)+1;
              if v_ordered is null then
                select coalesce(max(case when (stop->>'orderInDay') ~ '^[0-9]+$' then (stop->>'orderInDay')::integer end),-1)+1
                  into v_insert_at
                  from jsonb_array_elements(coalesce(v_day->'stops','[]'::jsonb)) stop;
              elsif v_ordered is not null and v_before_stop_id is not null then
                select min(ordinality)::integer into v_insert_at
                  from jsonb_array_elements(coalesce(v_day->'stops','[]'::jsonb)) with ordinality as stops(stop,ordinality)
                  where stop->>'id'=v_before_stop_id;
              end if;
              select jsonb_build_object(
                'id',v_stop_id,
                'orderInDay',v_insert_at,
                'title',v_option->'place'->>'title','category',coalesce(v_option->'place'->>'category','sightseeing'),
                'locationName',v_option->'place'->>'locationName','lat',(v_option->'place'->>'lat')::double precision,
                'lng',(v_option->'place'->>'lng')::double precision,'description',v_option->'place'->>'description',
                'visitMinutes',coalesce(nullif(v_option->'place'->>'visitMinutes','')::integer,60),
                'openTime',v_option->'place'->>'openTime','closeTime',v_option->'place'->>'closeTime',
                'entryFeeInrPerPerson',0,'transportCostInrTotal',0,'priority','nice-to-have',
                'notes','Chosen by group vote — “'||(v_row->>'question')||'”','status','confirmed'
              ) into v_stop;
              if jsonb_typeof(v_option->'place'->'place')='object' then
                v_stop:=v_stop||jsonb_strip_nulls(jsonb_build_object(
                  'placeId',v_option->'place'->'place'->>'placeId','eLoc',v_option->'place'->'place'->>'eLoc',
                  'placeSource',v_option->'place'->'place'->>'source','exposure',coalesce(v_option->'place'->'place'->>'exposure','unknown')
                ));
              end if;
              v_target_day_index:=coalesce(nullif(v_day->>'index','')::integer,v_target_day_index);
              if v_target_day_index is null then
                v_placement_status:='needsDay'; v_stop_id:=null;
                select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                  'id',day->>'id','index',nullif(day->>'index','')::integer,'title',day->>'title'
                ))),'[]'::jsonb) into v_available from jsonb_array_elements(v_trip_row.days) day;
              else
                v_stop:=v_stop||jsonb_build_object('slotKey',nullif(substring(v_choice from '^slot:([a-z]+):'),'') );
                v_stop:=v_stop- case when substring(v_choice from '^slot:([a-z]+):') is null then 'slotKey' else '__none__' end;
                if v_ordered is null then
                  v_ordered_stops:=coalesce(v_day->'stops','[]'::jsonb)||jsonb_build_array(v_stop);
                else
                  select coalesce(jsonb_agg(case when ordinality=v_insert_at then jsonb_build_array(v_stop,stop)
                    else jsonb_build_array(stop) end order by ordinality),'[]'::jsonb) into v_ordered_stops
                    from jsonb_array_elements(coalesce(v_day->'stops','[]'::jsonb)) with ordinality as stops(stop,ordinality);
                  if v_before_stop_id is null then
                    v_ordered_stops:=v_ordered_stops||jsonb_build_array(jsonb_build_array(v_stop));
                  end if;
                  select coalesce(jsonb_agg(jsonb_set(stop,'{orderInDay}',to_jsonb(ordinality),true) order by ordinality),'[]'::jsonb)
                    into v_ordered_stops
                    from (select element as stop, row_number() over (order by nested_ordinality, position)::integer as ordinality
                      from jsonb_array_elements(v_ordered_stops) with ordinality as nested(row,nested_ordinality)
                      cross join lateral jsonb_array_elements(row) with ordinality as elements(element,position)) expanded;
                end if;
                select jsonb_agg(case when case when v_target_day_id is not null then day->>'id'=v_target_day_id
                  else (day->>'index')::integer=v_target_day_index end
                  then jsonb_set(day,'{stops}',v_ordered_stops,true)
                  else day end order by ordinality)
                  into v_days from jsonb_array_elements(v_trip_row.days) with ordinality as days(day,ordinality);
                update public.trips set days=v_days where id=v_trip_id returning write_version into v_revision;
                v_placement_status:='applied';
              end if;
            end if;
          elsif v_day_matches=1 then
            return jsonb_build_object('status','conflict','tripRevision',v_revision);
          else
            select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
              'id',day->>'id','index',nullif(day->>'index','')::integer,'title',day->>'title'
            ))),'[]'::jsonb) into v_available from jsonb_array_elements(v_trip_row.days) day;
            v_placement_status:='needsDay';
          end if;
        elsif v_has_place then
          v_placement_status:='needsPlace';
        end if;

        v_activity_id:=null;
        if v_was_open then
          v_activity_id:=gen_random_uuid();
          insert into public.activity(id,trip_id,actor_id,verb,target)
            values(v_activity_id,v_trip_id,v_actor,'resolved a decision',v_row->>'question');
          for v_recipient in select user_id from public.trip_members where trip_id=v_trip_id and user_id<>v_actor loop
            insert into public.notifications(id,user_id,trip_id,text)
              values(gen_random_uuid(),v_recipient,v_trip_id,'A crew member resolved “'||(v_row->>'question')||'”.') returning id into v_notification_id;
            v_notifications:=v_notifications||jsonb_build_array(v_notification_id);
          end loop;
        end if;
        update public.decisions set status='resolved',resolved_option_id=v_choice,
          resolved_at=coalesce(resolved_at,floor(extract(epoch from clock_timestamp())*1000)::bigint),
          resolved_stop_id=coalesce(resolved_stop_id,v_stop_id)
          where id=v_id and trip_id=v_trip_id returning to_jsonb(decisions.*) into v_row;
        v_result:=jsonb_build_object('status',case when v_was_open then 'applied' else 'alreadyApplied' end,
          'tripRevision',v_revision,'decision',v_row,'winnerId',v_choice,'placementStatus',v_placement_status);
        if v_stop_id is not null then v_result:=v_result||jsonb_build_object('stopId',v_stop_id); end if;
        if v_placement_status='needsDay' then v_result:=v_result||jsonb_build_object('availableDays',coalesce(v_available,'[]'::jsonb)); end if;
      end if;

    else
      v_activity_id:=(p_command->>'activityId')::uuid;
      if v_activity_id is null or jsonb_typeof(p_command->'verb') is distinct from 'string' or length(btrim(p_command->>'verb')) not between 1 and 300 or (p_command ? 'target' and jsonb_typeof(p_command->'target') is distinct from 'string') then return jsonb_build_object('status','invalid','tripRevision',null); end if;
      insert into public.activity(id,trip_id,actor_id,verb,target) values(v_activity_id,v_trip_id,v_actor,btrim(p_command->>'verb'),p_command->>'target');
      v_result:=jsonb_build_object('status','applied','tripRevision',v_revision);
    end if;
    v_result:=v_result||jsonb_build_object('activityId',v_activity_id,'notificationIds',v_notifications);
    insert into public.collab_commands(command_id,trip_id,actor_id,command_hash,receipt) values(v_command_id,v_trip_id,v_actor,encode(sha256(convert_to(p_command::text,'UTF8')),'hex'),v_result-'suggestion'-'decision');
    return v_result;
  exception
    when unique_violation then return jsonb_build_object('status','conflict','tripRevision',v_revision);
    when sqlstate '22P02' or sqlstate '22003' or sqlstate '22023' then return jsonb_build_object('status','invalid','tripRevision',null);
    when others then return jsonb_build_object('status','unavailable','tripRevision',v_revision);
  end;
end;
$$;
revoke all on function public.submit_collab_command(text,text,jsonb) from public, anon, service_role;
grant execute on function public.submit_collab_command(text,text,jsonb) to authenticated;

-- Stage A cutover for #801/#802. Apply only after every active client uses RPCs.

-- Keep server-owned rows for Undo. The client never supplies authors or ballots.
create table if not exists public.trip_contribution_restore_events (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  suggestions jsonb not null,
  decisions jsonb not null,
  activity jsonb not null,
  notifications jsonb not null,
  deleted_at bigint not null default floor(extract(epoch from clock_timestamp()) * 1000),
  restore_until timestamptz not null default clock_timestamp() + interval '10 minutes',
  restored_at bigint
);
alter table public.trip_contribution_restore_events enable row level security;
revoke all on public.trip_contribution_restore_events from public, anon, authenticated;
create index if not exists idx_trip_contribution_restore_expiry
  on public.trip_contribution_restore_events(restore_until);

drop function if exists public.prune_trip_contribution_restore_events();
create function public.prune_trip_contribution_restore_events() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_deleted integer;
begin
  delete from public.trip_contribution_restore_events where restore_until<clock_timestamp();
  get diagnostics v_deleted=row_count;
  return v_deleted;
end;
$$;
revoke all on function public.prune_trip_contribution_restore_events() from public, anon, authenticated;
grant execute on function public.prune_trip_contribution_restore_events() to service_role;

drop trigger if exists profiles_prune_collab_restore on public.profiles;
drop function if exists public.prune_collab_restore_for_profile();
create function public.prune_collab_restore_for_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.trip_contribution_restore_events e where e.owner_id=old.id
    or position(old.id::text in e.suggestions::text)>0
    or position(old.id::text in e.decisions::text)>0
    or position(old.id::text in e.activity::text)>0
    or position(old.id::text in e.notifications::text)>0;
  return old;
end;
$$;
revoke all on function public.prune_collab_restore_for_profile() from public, anon, authenticated;
create trigger profiles_prune_collab_restore before delete on public.profiles
  for each row execute function public.prune_collab_restore_for_profile();

do $$
declare v_job record;
begin
  if to_regnamespace('cron') is not null then
    for v_job in execute 'select jobid from cron.job where jobname = ''yatraflow-prune-collab-restore''' loop
      execute 'select cron.unschedule($1)' using v_job.jobid;
    end loop;
    execute $schedule$select cron.schedule('yatraflow-prune-collab-restore','*/10 * * * *','select public.prune_trip_contribution_restore_events()')$schedule$;
  end if;
end;
$$;

drop trigger if exists trips_record_contribution_delete on public.trips;
drop function if exists public.record_trip_contribution_delete();
create function public.record_trip_contribution_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_cleanup_scheduled boolean := false;
begin
  delete from public.trip_contribution_restore_events where restore_until < clock_timestamp();
  delete from public.trip_contribution_restore_events where trip_id=old.id;
  if to_regnamespace('cron') is not null then
    execute 'select exists(select 1 from cron.job where jobname=$1 and active and database=current_database() and schedule=$2 and command=$3)'
      into v_cleanup_scheduled using 'yatraflow-prune-collab-restore','*/10 * * * *','select public.prune_trip_contribution_restore_events()';
  end if;
  if old.deleted_at is null and auth.uid()=old.owner_id and not coalesce(public.is_disabled(),true)
    and pg_catalog.pg_trigger_depth()=1 then
    if not v_cleanup_scheduled then
      raise exception 'Enable pg_cron before hard delete, or move the trip to Trash.' using errcode='55000';
    end if;
    insert into public.trip_contribution_restore_events(trip_id,owner_id,suggestions,decisions,activity,notifications)
    values(old.id,old.owner_id,
      coalesce((select jsonb_agg(to_jsonb(s)) from public.suggestions s where s.trip_id=old.id),'[]'::jsonb),
      coalesce((select jsonb_agg(to_jsonb(d)) from public.decisions d where d.trip_id=old.id),'[]'::jsonb),
      coalesce((select jsonb_agg(to_jsonb(a)) from public.activity a where a.trip_id=old.id),'[]'::jsonb),
      coalesce((select jsonb_agg(to_jsonb(n)) from public.notifications n where n.trip_id=old.id),'[]'::jsonb));
  end if;
  return old;
end;
$$;
revoke all on function public.record_trip_contribution_delete() from public, anon, authenticated;
create trigger trips_record_contribution_delete before delete on public.trips
for each row execute function public.record_trip_contribution_delete();

-- Remove direct whole-row write paths, including the authenticated admin escape
-- hatch. SELECT remains available to admins. Service-role recovery remains an
-- explicit trusted backend operation.
drop policy if exists "suggestions write" on public.suggestions;
drop policy if exists "suggestions insert" on public.suggestions;
drop policy if exists "suggestions update" on public.suggestions;
drop policy if exists "suggestions delete" on public.suggestions;
drop policy if exists "admin write" on public.suggestions;
drop policy if exists "decisions write" on public.decisions;
drop policy if exists "decisions insert" on public.decisions;
drop policy if exists "decisions update" on public.decisions;
drop policy if exists "decisions delete" on public.decisions;
drop policy if exists "admin write" on public.decisions;
drop policy if exists "activity write" on public.activity;
drop policy if exists "activity insert" on public.activity;
drop policy if exists "activity update" on public.activity;
drop policy if exists "activity delete" on public.activity;
drop policy if exists "admin write" on public.activity;

-- Editors may still change suggestion/decision workflow fields. The trigger
-- blocks direct replacement of ballots, comments, identities, options or scope.
create policy "suggestions update" on public.suggestions for update
  using (public.is_editor(trip_id)) with check (public.is_editor(trip_id));
create policy "suggestions delete" on public.suggestions for delete using (public.is_editor(trip_id) and (proposed_by = auth.uid() or exists (select 1 from public.trips t where t.id = suggestions.trip_id and t.owner_id = auth.uid())));
create policy "decisions update" on public.decisions for update
  using (public.is_editor(trip_id)) with check (public.is_editor(trip_id));
create policy "decisions delete" on public.decisions for delete using (public.is_editor(trip_id) and (raised_by = auth.uid() or exists (select 1 from public.trips t where t.id = decisions.trip_id and t.owner_id = auth.uid())));

drop trigger if exists suggestions_guard_contributions on public.suggestions;
drop trigger if exists decisions_guard_contributions on public.decisions;
create or replace function public.guard_collab_contribution_columns()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Trusted security-definer RPCs own these changes. Direct authenticated
  -- updates remain editor-scoped but cannot split a transition across writes.
  if current_user in ('postgres','service_role') then return new; end if;
  if tg_table_name='suggestions' and (
    (to_jsonb(new)->>'id') is distinct from (to_jsonb(old)->>'id')
    or (to_jsonb(new)->>'trip_id') is distinct from (to_jsonb(old)->>'trip_id')
    or (to_jsonb(new)->>'proposed_by') is distinct from (to_jsonb(old)->>'proposed_by')
    or to_jsonb(new)->'day_id' is distinct from to_jsonb(old)->'day_id'
    or to_jsonb(new)->'place' is distinct from to_jsonb(old)->'place'
    or to_jsonb(new)->'votes' is distinct from to_jsonb(old)->'votes'
    or to_jsonb(new)->'comments' is distinct from to_jsonb(old)->'comments'
    or to_jsonb(new)->'status' is distinct from to_jsonb(old)->'status'
    or to_jsonb(new)->'accepted_stop_id' is distinct from to_jsonb(old)->'accepted_stop_id'
  ) then raise exception 'use submit_collab_command for suggestion transitions and contributions' using errcode='42501'; end if;
  if tg_table_name='decisions' and (
    (to_jsonb(new)->>'id') is distinct from (to_jsonb(old)->>'id')
    or (to_jsonb(new)->>'trip_id') is distinct from (to_jsonb(old)->>'trip_id')
    or (to_jsonb(new)->>'raised_by') is distinct from (to_jsonb(old)->>'raised_by')
    or to_jsonb(new)->'options' is distinct from to_jsonb(old)->'options'
    or to_jsonb(new)->'votes_by_user_id' is distinct from to_jsonb(old)->'votes_by_user_id'
    or to_jsonb(new)->'comments' is distinct from to_jsonb(old)->'comments'
    or to_jsonb(new)->'status' is distinct from to_jsonb(old)->'status'
    or to_jsonb(new)->'resolved_option_id' is distinct from to_jsonb(old)->'resolved_option_id'
    or to_jsonb(new)->'resolved_at' is distinct from to_jsonb(old)->'resolved_at'
    or to_jsonb(new)->'resolved_stop_id' is distinct from to_jsonb(old)->'resolved_stop_id'
    or to_jsonb(new)->'closes_at' is distinct from to_jsonb(old)->'closes_at'
    or to_jsonb(new)->'day_id' is distinct from to_jsonb(old)->'day_id'
  ) then raise exception 'use submit_collab_command for decision transitions and contributions' using errcode='42501'; end if;
  return new;
end;
$$;
revoke all on function public.guard_collab_contribution_columns() from public, anon, authenticated;
create trigger suggestions_guard_contributions before update on public.suggestions
  for each row execute function public.guard_collab_contribution_columns();
create trigger decisions_guard_contributions before update on public.decisions
  for each row execute function public.guard_collab_contribution_columns();

-- Recipients alone can read, update and delete their notifications. Editors
-- may insert only for a current trip member, for legacy non-command notices.
drop policy if exists "notifications write" on public.notifications;
drop policy if exists "admin read" on public.notifications;
drop policy if exists "notifications insert" on public.notifications;
drop policy if exists "notifications update" on public.notifications;
drop policy if exists "notifications delete" on public.notifications;
create policy "notifications insert" on public.notifications for insert with check (
  user_id = auth.uid() or (public.is_editor(trip_id) and exists (
    select 1 from public.trip_members m where m.trip_id=notifications.trip_id and m.user_id=notifications.user_id
  ))
);
create policy "notifications update" on public.notifications for update
  using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy "notifications delete" on public.notifications for delete using (auth.uid()=user_id);

drop function if exists public.restore_trip_contributions(text,jsonb,jsonb,jsonb,jsonb);
drop function if exists public.restore_trip_contributions(text);
create function public.restore_trip_contributions(p_trip_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_trip uuid;
  v_revision bigint;
  v_event public.trip_contribution_restore_events%rowtype;
  v_row jsonb;
  v_count integer := 0;
begin
  begin v_trip := p_trip_id::uuid; exception when others then return jsonb_build_object('status','invalid'); end;
  if auth.uid() is null or coalesce(public.is_disabled(),true) then return jsonb_build_object('status','forbidden','tripRevision',null); end if;
  select t.write_version into v_revision from public.trips t where t.id=v_trip and t.deleted_at is null for update;
  if not found then return jsonb_build_object('status','forbidden','tripRevision',null); end if;
  perform public.prune_trip_contribution_restore_events();
  select * into v_event from public.trip_contribution_restore_events e where e.trip_id=v_trip
    order by e.deleted_at desc limit 1 for update;
  if not found then return jsonb_build_object('status','forbidden','tripRevision',v_revision); end if;
  if not exists(select 1 from public.trips t where t.id=v_trip and t.owner_id=v_event.owner_id
    and (auth.uid()=v_event.owner_id or public.is_admin())) then return jsonb_build_object('status','forbidden','tripRevision',v_revision); end if;
  if v_event.restore_until<clock_timestamp() then
    delete from public.trip_contribution_restore_events where id=v_event.id;
    return jsonb_build_object('status','forbidden','tripRevision',v_revision);
  end if;
  if v_event.restored_at is not null then return jsonb_build_object('status','alreadyApplied','tripRevision',v_revision); end if;

  for v_row in select value from jsonb_array_elements(v_event.suggestions) loop
    insert into public.suggestions(id,trip_id,day_index,day_id,place,proposed_by,title,category,location_name,lat,lng,description,visit_minutes,estimated_entry_fee_inr,estimated_transport_inr,votes,comments,status,created_at)
    values((v_row->>'id')::uuid,v_trip,(v_row->>'day_index')::integer,nullif(v_row->>'day_id',''),nullif(v_row->'place','null'::jsonb),(v_row->>'proposed_by')::uuid,v_row->>'title',v_row->>'category',v_row->>'location_name',nullif(v_row->>'lat','')::double precision,nullif(v_row->>'lng','')::double precision,v_row->>'description',(v_row->>'visit_minutes')::integer,(v_row->>'estimated_entry_fee_inr')::integer,(v_row->>'estimated_transport_inr')::integer,v_row->'votes',v_row->'comments',v_row->>'status',(v_row->>'created_at')::bigint)
    on conflict(id) do nothing;
    if found then v_count:=v_count+1; end if;
  end loop;
  for v_row in select value from jsonb_array_elements(v_event.decisions) loop
    insert into public.decisions(id,trip_id,question,context,options,votes_by_user_id,comments,status,resolved_option_id,raised_by,created_at,resolved_at,closes_at,day_id)
    values((v_row->>'id')::uuid,v_trip,v_row->>'question',v_row->>'context',v_row->'options',v_row->'votes_by_user_id',v_row->'comments',v_row->>'status',v_row->>'resolved_option_id',(v_row->>'raised_by')::uuid,(v_row->>'created_at')::bigint,nullif(v_row->>'resolved_at','')::bigint,nullif(v_row->>'closes_at','')::bigint,nullif(v_row->>'day_id',''))
    on conflict(id) do nothing;
    if found then v_count:=v_count+1; end if;
  end loop;
  for v_row in select value from jsonb_array_elements(v_event.activity) loop
    insert into public.activity(id,trip_id,actor_id,verb,target,at) values((v_row->>'id')::uuid,v_trip,(v_row->>'actor_id')::uuid,v_row->>'verb',v_row->>'target',(v_row->>'at')::bigint) on conflict(id) do nothing;
    if found then v_count:=v_count+1; end if;
  end loop;
  for v_row in select value from jsonb_array_elements(v_event.notifications) loop
    insert into public.notifications(id,user_id,trip_id,text,read,at) values((v_row->>'id')::uuid,(v_row->>'user_id')::uuid,v_trip,v_row->>'text',coalesce((v_row->>'read')::boolean,false),(v_row->>'at')::bigint) on conflict(id) do nothing;
    if found then v_count:=v_count+1; end if;
  end loop;
  update public.trip_contribution_restore_events set restored_at=floor(extract(epoch from clock_timestamp())*1000)::bigint,
    suggestions='[]',decisions='[]',activity='[]',notifications='[]' where id=v_event.id;
  return jsonb_build_object('status','applied','restoredRows',v_count,'tripRevision',v_revision);
exception when others then
  return jsonb_build_object('status','unavailable','tripRevision',v_revision);
end;
$$;
revoke all on function public.restore_trip_contributions(text) from public, anon;
grant execute on function public.restore_trip_contributions(text) to authenticated;

-- ------------------------------------------------------- 5. crew preferences
-- One row per (trip, member): the interests that member wants on this trip.
-- The interest set is the app's STOP_CATEGORIES list (src/data/types.ts).
-- tests/group-input-phase2-sql-pin.test.ts keeps the two lists equal.
-- A row with an empty list is an answer ("none of these"). No row means the
-- member has not answered.
create table if not exists public.crew_preferences (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  interests text[] not null default '{}',
  updated_at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  primary key (trip_id, user_id)
);

alter table public.crew_preferences drop constraint if exists crew_preferences_interests_check;
alter table public.crew_preferences add constraint crew_preferences_interests_check
  check (
    interests <@ array['sightseeing','food','nature','beach','temple','adventure','shopping','museum','travel','hotel','rest','event','transport-hub']::text[]
    and cardinality(interests) <= 13
  );

alter table public.crew_preferences enable row level security;

-- Members of a trip read every row of that trip. No client policy or grant
-- writes the table: set_my_crew_preferences below writes the caller's own row.
-- (A client upsert needs UPDATE on the key columns, which would let a client
-- rewrite trip_id or user_id.)
drop policy if exists "crew preferences member read" on public.crew_preferences;
create policy "crew preferences member read" on public.crew_preferences
  for select to authenticated using (public.is_member(trip_id));
drop policy if exists "deny disabled" on public.crew_preferences;
create policy "deny disabled" on public.crew_preferences
  as restrictive for all to authenticated
  using (not public.is_disabled()) with check (not public.is_disabled());

revoke all on table public.crew_preferences from public, anon, authenticated;
grant select on public.crew_preferences to authenticated;

drop function if exists public.set_my_crew_preferences(text,jsonb);
create function public.set_my_crew_preferences(p_trip_id text, p_interests jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_trip uuid;
  v_allowed text[] := array['sightseeing','food','nature','beach','temple','adventure','shopping','museum','travel','hotel','rest','event','transport-hub'];
  v_interests text[];
  v_row jsonb;
begin
  if v_actor is null or coalesce(public.is_disabled(), true) then
    return jsonb_build_object('status','forbidden');
  end if;
  begin
    v_trip := p_trip_id::uuid;
  exception when others then
    return jsonb_build_object('status','invalid');
  end;
  -- Fail closed on every shape that is not a short array of known, distinct strings.
  if v_trip is null or jsonb_typeof(p_interests) is distinct from 'array'
    or jsonb_array_length(p_interests) > 13
    or exists(select 1 from jsonb_array_elements(p_interests) x
      where jsonb_typeof(x) is distinct from 'string' or (x#>>'{}') <> all(v_allowed))
    or (select count(distinct x#>>'{}') from jsonb_array_elements(p_interests) x) <> jsonb_array_length(p_interests) then
    return jsonb_build_object('status','invalid');
  end if;
  -- A live trip, and the caller is one of its members (any role).
  perform 1 from public.trips t where t.id=v_trip and t.deleted_at is null for share;
  if not found or not public.is_member(v_trip) then
    return jsonb_build_object('status','forbidden');
  end if;
  select coalesce(array_agg(x#>>'{}' order by x#>>'{}'), '{}'::text[]) into v_interests
    from jsonb_array_elements(p_interests) x;
  insert into public.crew_preferences(trip_id,user_id,interests,updated_at)
    values(v_trip,v_actor,v_interests,floor(extract(epoch from clock_timestamp())*1000)::bigint)
    on conflict(trip_id,user_id) do update
      set interests=excluded.interests, updated_at=excluded.updated_at
    returning to_jsonb(crew_preferences.*) into v_row;
  return jsonb_build_object('status','applied','preference',v_row);
exception
  when sqlstate '22P02' or sqlstate '22003' or sqlstate '22023' then return jsonb_build_object('status','invalid');
  when others then return jsonb_build_object('status','unavailable');
end;
$$;
revoke all on function public.set_my_crew_preferences(text,jsonb) from public, anon;
grant execute on function public.set_my_crew_preferences(text,jsonb) to authenticated;

-- A member's answer leaves with the member. The trip_members row can be
-- deleted by leave, removal or eviction, so one trigger covers every path.
create or replace function public.crew_preferences_on_member_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.crew_preferences where trip_id = old.trip_id and user_id = old.user_id;
  return old;
end;
$$;
revoke all on function public.crew_preferences_on_member_delete() from public, anon, authenticated;

drop trigger if exists crew_preferences_member_delete on public.trip_members;
create trigger crew_preferences_member_delete
  after delete on public.trip_members
  for each row execute function public.crew_preferences_on_member_delete();

-- ---------------------------------------------------------------- 6. realtime
-- Realtime DDL can fail on a read-only role, so it is guarded like the rest of
-- the schema. If it fails, add public.crew_preferences to supabase_realtime in
-- the Dashboard.
do $$
begin
  begin
    alter publication supabase_realtime add table public.crew_preferences;
  exception when duplicate_object then null;
            when others then raise notice 'crew_preferences is not on supabase_realtime: %', sqlerrm;
  end;
end;
$$;

-- ============================================================
-- #800 — the public/private profile boundary.
--
-- `public.profiles` holds the private account fields and is now self-plus-admin
-- only (see the profiles policies above). This section is the PUBLIC half: a
-- projection that carries nothing but the reviewed fields, a trigger that keeps
-- it in step in the same transaction as its profile row, and the one typed RPC
-- that reads it. A public read and a public Realtime event share one
-- allowlist, and neither can drift from the other.
--
-- The full contract, its reasoning and its re-run safety live in
-- supabase/migrations/20261025_profile_public_boundary.sql.
-- ============================================================
create table if not exists public.profile_cards (
  id                uuid primary key references public.profiles (id) on delete cascade,
  name              text not null default 'Traveller',
  avatar_url        text,
  is_creator        boolean not null default false,
  creator_bio       text,
  social_links      jsonb not null default '{}'::jsonb,
  -- The reviewed derived signal that separates retained crew identity from
  -- public creator availability. It is `not is_disabled`, so `is_disabled`
  -- itself never leaves the private table. It deliberately does NOT need
  -- `is_creator`: a plan published by an account that later dropped the creator
  -- badge must not vanish from Explore.
  creator_available boolean not null default true,
  creator_handle    text
);

-- Rebuilds `social_links` from ONLY the reviewed string keys. A return of the
-- stored JSONB object would publish whatever keys a future writer put in it.
create or replace function public.safe_social_links(p_links jsonb)
returns jsonb
language sql
immutable
security definer
set search_path = public
as $$
  select case
    when jsonb_typeof(p_links) <> 'object' then '{}'::jsonb
    else jsonb_strip_nulls(jsonb_build_object(
      'youtube', case when jsonb_typeof(p_links -> 'youtube') = 'string'
        then nullif(btrim(p_links ->> 'youtube'), '') end,
      'instagram', case when jsonb_typeof(p_links -> 'instagram') = 'string'
        then nullif(btrim(p_links ->> 'instagram'), '') end
    ))
  end
$$;

-- AFTER, so the card is written in the SAME transaction as the profile row that
-- produced it: a public read can never see a card older than its profile, and a
-- rolled-back profile edit rolls its card back with it.
create or replace function public.sync_profile_card()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.profile_cards where id = old.id;
    return old;
  end if;
  insert into public.profile_cards
    (id, name, avatar_url, is_creator, creator_bio, social_links, creator_available, creator_handle)
  values
    (new.id, new.name, new.avatar_url, new.is_creator, new.creator_bio,
     public.safe_social_links(new.social_links), not new.is_disabled, new.creator_handle)
  on conflict (id) do update set
    name = excluded.name,
    avatar_url = excluded.avatar_url,
    is_creator = excluded.is_creator,
    creator_bio = excluded.creator_bio,
    social_links = excluded.social_links,
    creator_available = excluded.creator_available,
    creator_handle = excluded.creator_handle;
  return new;
end;
$$;

drop trigger if exists profiles_sync_card on public.profiles;
create trigger profiles_sync_card
  after insert or update or delete on public.profiles
  for each row execute function public.sync_profile_card();

insert into public.profile_cards
  (id, name, avatar_url, is_creator, creator_bio, social_links, creator_available)
select
  p.id, p.name, p.avatar_url, p.is_creator, p.creator_bio,
  public.safe_social_links(p.social_links), not p.is_disabled
from public.profiles p
on conflict (id) do nothing;

-- The ONE public read path. Typed as `setof public.profile_cards`, so the return
-- shape IS the allowlist and a caller cannot ask for a column that is not in it.
-- Security definer so an anonymous caller reads a public card with no grant on
-- the private table; `auth.uid()` decides WHO may read, never WHAT is read.
--
-- The disabled check comes first, and it is not optional: a security-definer
-- function bypasses the table's RLS, so the RESTRICTIVE deny-disabled policy does
-- not protect this function. Without the guard a disabled account reads the whole
-- directory. It answers an empty set rather than raising.
--
-- A null argument means "every card the caller may read" and a named list
-- narrows it. Both shapes return the same columns. Because this function is
-- SECURITY DEFINER, RLS does not filter it, so the body repeats the read rule
-- of the policies below (20261209c_profile_cards_visibility.sql, #781): anon
-- gets creator cards, a signed-in caller gets own, creator and shared-trip
-- cards.
create index if not exists idx_profile_cards_creators on public.profile_cards (id) where is_creator;

create or replace function public.get_public_profile_cards(p_ids uuid[] default null)
returns setof public.profile_cards
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_me uuid;
begin
  if coalesce(public.is_disabled(), false) then
    return;
  end if;
  v_me := auth.uid();
  if v_me is null then
    return query
      select c.*
      from public.profile_cards c
      where c.is_creator
        and (p_ids is null or c.id = any(p_ids));
    return;
  end if;

  -- A named read already has candidate IDs. Check only these cards so a
  -- single missing name does not need a scan of the caller's history.
  if p_ids is not null then
    return query
      select c.*
      from public.profile_cards c
      where c.id = any(p_ids)
        and (c.id = v_me or c.is_creator or public.shares_trip_with(c.id));
    return;
  end if;

  return query
    with mine as (
      select m.trip_id from public.trip_members m where m.user_id = v_me
    ), owned as (
      select t.id as trip_id from public.trips t where t.owner_id = v_me
    ), history_ids as (
      -- Only members can read history. Ownership alone does not qualify.
      select h.id
      from mine
      join public.suggestions s using (trip_id)
      cross join lateral (
        select s.proposed_by::text as id
        union all
        select v ->> 'userId' from jsonb_array_elements(
          case when jsonb_typeof(s.votes) = 'array' then s.votes else '[]'::jsonb end) v
        union all
        select c ->> 'authorId' from jsonb_array_elements(
          case when jsonb_typeof(s.comments) = 'array' then s.comments else '[]'::jsonb end) c
      ) h
      union all
      select h.id
      from mine
      join public.decisions d using (trip_id)
      cross join lateral (
        select d.raised_by::text as id
        union all
        select jsonb_object_keys(
          case when jsonb_typeof(d.votes_by_user_id) = 'object' then d.votes_by_user_id else '{}'::jsonb end)
        union all
        select c ->> 'authorId' from jsonb_array_elements(
          case when jsonb_typeof(d.comments) = 'array' then d.comments else '[]'::jsonb end) c
      ) h
    )
    select c.*
    from public.profile_cards c
    where c.id = any(array(
      select v_me
      union
      select p.id from public.profile_cards p where p.is_creator
      union
      select m.user_id from public.trip_members m
      join (select trip_id from mine union select trip_id from owned) crew using (trip_id)
      union
      select t.owner_id from mine join public.trips t on t.id = mine.trip_id
      union
      select r.user_id from owned join public.trip_join_requests r using (trip_id)
      where r.status = 'pending'
      union
      select a.user_id from owned join public.trip_member_access a using (trip_id)
      where a.state = 'removed'
      union
      select a.actor_id from mine join public.activity a using (trip_id)
      union
      -- shares_trip_with compares JSON text to uuid::text. Reject malformed
      -- or noncanonical forms before the cast, including uppercase IDs.
      select case when h.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then h.id::uuid end
      from history_ids h
    ));
end;
$$;

revoke all on function public.get_public_profile_cards(uuid[]) from public;
grant execute on function public.get_public_profile_cards(uuid[]) to anon, authenticated;
revoke all on function public.safe_social_links(jsonb) from public, anon, authenticated;
revoke all on function public.sync_profile_card() from public, anon, authenticated;

-- The projection's own ACL. Two independent defects were found here.
--
-- (a) The table had RLS DISABLED, so a SELECT grant was an unfiltered read for
--     every grantee and the RESTRICTIVE deny-disabled policy did not reach it.
--     RLS goes on, with a permissive public read plus the RESTRICTIVE denial.
-- (b) The revoke named only INSERT, UPDATE and DELETE. A deployment may run
--     `alter default privileges ... grant all on tables to anon, authenticated`
--     — Supabase does — which grants TRUNCATE, REFERENCES and TRIGGER too, and an
--     authenticated caller could then truncate the whole public directory. So the
--     revoke is `all`, and SELECT is re-granted after it.
revoke all on public.profile_cards from public;
revoke all on public.profile_cards from anon, authenticated;
grant select on public.profile_cards to anon, authenticated;

alter table public.profile_cards enable row level security;

-- The owner branch of shares_trip_with looks up trips by owner.
create index if not exists idx_trips_owner on public.trips (owner_id);

-- The read rule (#781, 20261209c_profile_cards_visibility.sql). Before this,
-- `profile_cards read` was `using (true)` for every role, so the whole
-- directory was public. `shares_trip_with` is SECURITY DEFINER because a
-- direct subquery on trip_members in a policy cannot see another user's
-- membership row (`members read` hides it). It is plpgsql because
-- `trip_join_requests` is defined later in this file; the body is resolved at
-- run time.
create or replace function public.shares_trip_with(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if p_user is null or v_me is null or p_user = v_me then
    return false;
  end if;
  -- 1. Current crew: both membership rows in one trip, or an owner column
  --    beside the other account's membership.
  if exists (
    select 1
    from public.trip_members mine
    join public.trip_members theirs on theirs.trip_id = mine.trip_id
    where mine.user_id = v_me and theirs.user_id = p_user
  ) then
    return true;
  end if;
  if exists (
    select 1 from public.trips t
    where (t.owner_id = v_me and exists (
             select 1 from public.trip_members m
             where m.trip_id = t.id and m.user_id = p_user))
       or (t.owner_id = p_user and exists (
             select 1 from public.trip_members m
             where m.trip_id = t.id and m.user_id = v_me))
  ) then
    return true;
  end if;
  -- 2. A pending join request the caller decides as trip owner.
  if exists (
    select 1
    from public.trip_join_requests r
    join public.trips t on t.id = r.trip_id
    where r.user_id = p_user and r.status = 'pending' and t.owner_id = v_me
  ) then
    return true;
  end if;
  -- 2b. The owner's removed-member list, which survives the membership row.
  if exists (
    select 1
    from public.trip_member_access a
    join public.trips t on t.id = a.trip_id
    where a.user_id = p_user and a.state = 'removed' and t.owner_id = v_me
  ) then
    return true;
  end if;
  -- 3. Trip history already readable by the caller and naming p_user, so a
  --    person who left keeps a name in the feed, proposals and ballots.
  if exists (
    select 1
    from public.activity a
    join public.trip_members m on m.trip_id = a.trip_id
    where a.actor_id = p_user and m.user_id = v_me
  ) then
    return true;
  end if;
  if exists (
    select 1
    from public.suggestions s
    join public.trip_members m on m.trip_id = s.trip_id
    where m.user_id = v_me
      and (
        s.proposed_by = p_user
        or exists (
          select 1
          from jsonb_array_elements(
            case when jsonb_typeof(s.votes) = 'array' then s.votes else '[]'::jsonb end) v
          where v ->> 'userId' = p_user::text)
        or exists (
          select 1
          from jsonb_array_elements(
            case when jsonb_typeof(s.comments) = 'array' then s.comments else '[]'::jsonb end) c
          where c ->> 'authorId' = p_user::text)
      )
  ) then
    return true;
  end if;
  if exists (
    select 1
    from public.decisions d
    join public.trip_members m on m.trip_id = d.trip_id
    where m.user_id = v_me
      and (
        d.raised_by = p_user
        or (jsonb_typeof(d.votes_by_user_id) = 'object' and d.votes_by_user_id ? p_user::text)
        or exists (
          select 1
          from jsonb_array_elements(
            case when jsonb_typeof(d.comments) = 'array' then d.comments else '[]'::jsonb end) c
          where c ->> 'authorId' = p_user::text)
      )
  ) then
    return true;
  end if;
  return false;
end;
$$;

revoke all on function public.shares_trip_with(uuid) from public, anon;
grant execute on function public.shares_trip_with(uuid) to authenticated;

-- Two permissive policies, one per audience: anon sees creator cards only
-- (a creator card is the public /c/<handle> page); a signed-in caller also
-- sees its own card and cards of people on its trips. The RESTRICTIVE
-- `deny disabled` policy below still takes access away from a disabled caller.
drop policy if exists "profile_cards read" on public.profile_cards;
drop policy if exists "profile_cards anon read" on public.profile_cards;
drop policy if exists "profile_cards authenticated read" on public.profile_cards;
create policy "profile_cards anon read" on public.profile_cards
  for select to anon using (is_creator);
create policy "profile_cards authenticated read" on public.profile_cards
  for select to authenticated using (
    id = auth.uid()
    or is_creator
    or public.shares_trip_with(id)
  );

-- The RESTRICTIVE denial, which is the one that takes access AWAY. Scoped to
-- `authenticated` on purpose: `anon` has no session and no disabled account, and
-- the anonymous public read must keep working.
drop policy if exists "deny disabled" on public.profile_cards;
create policy "deny disabled" on public.profile_cards
  as restrictive for all to authenticated using (not public.is_disabled());

-- The publication statement for this table lives here, after its definition.
-- Putting it with the other publications near the top of the file raised 42P01,
-- because it ran before the table existed.
alter publication supabase_realtime add table public.profile_cards;  -- public identity live-updates; the private table is NOT published (#800)

-- The anonymous role loses direct SELECT on the private table. `authenticated`
-- keeps it, because RLS now restricts its rows to self and admin.
revoke select on public.profiles from anon;

-- `admin_audit.detail` carries a deleted user's email, and its read policy
-- checked only `is_admin()`. A masteradmin whose account was later disabled
-- keeps a valid JWT until the app signs them out, so a direct request could read
-- the audit — and the deleted users' addresses — in that window. This is the
-- RESTRICTIVE denial the other eight tables already had; `admin_audit` was the
-- one missing it. The audit rows themselves are untouched.
drop policy if exists "deny disabled" on public.admin_audit;
create policy "deny disabled" on public.admin_audit
  as restrictive for all to authenticated using (not public.is_disabled());

commit;

-- ---------- provider quota: mirror of supabase/migrations/20261118_provider_quota.sql ----------
-- Keep the function text identical to the migration. tests/provider-quota-migration.test.ts pins it.

-- ---------- provider_quota_caps ----------
-- The monthly cap per provider SKU. A cap of 0 turns the SKU off.
create table if not exists public.provider_quota_caps (
  sku          text primary key,
  monthly_cap  integer not null check (monthly_cap >= 0)
);

-- routes: 60,000 calls a month, account-wide. Change the cap with an UPDATE. No release is needed.
insert into public.provider_quota_caps (sku, monthly_cap)
values ('routes', 60000)
on conflict (sku) do nothing;

-- ---------- provider_quota_usage ----------
-- One row per SKU and UTC month. `used` counts the units that were granted.
create table if not exists public.provider_quota_usage (
  sku    text not null,
  month  date not null,
  used   integer not null default 0,
  primary key (sku, month)
);

-- RLS is on and no policy is written. Only consume_provider_quota touches these tables.
-- The revoke also keeps anon and signed-in users out, if a policy is added by mistake later.
alter table public.provider_quota_caps enable row level security;
alter table public.provider_quota_usage enable row level security;
revoke all on public.provider_quota_caps from public, anon, authenticated;
revoke all on public.provider_quota_usage from public, anon, authenticated;


begin;

create table if not exists public.trip_member_access (
  trip_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  state text not null check (state in ('active', 'left', 'removed')),
  role text not null check (role in ('owner', 'editor', 'commenter', 'viewer')),
  joined_at bigint not null,
  revision bigint not null default 1,
  primary key (trip_id, user_id)
);
alter table public.trip_member_access enable row level security;
revoke all on public.trip_member_access from public, anon, authenticated, service_role;

-- History follows its trip (#936 gap C, 20261124a). A hard delete of a trip
-- removes its history rows.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.trip_member_access'::regclass
      and conname = 'trip_member_access_trip_id_fkey'
  ) then
    alter table public.trip_member_access
      add constraint trip_member_access_trip_id_fkey
      foreign key (trip_id) references public.trips(id) on delete cascade;
  end if;
end;
$$;

create table if not exists public.trip_invite_role (
  trip_id uuid primary key references public.trips(id) on delete cascade,
  role text not null check (role in ('editor','viewer')),
  changed_at bigint not null
);
alter table public.trip_invite_role enable row level security;
revoke all on public.trip_invite_role from public, anon, authenticated, service_role;

alter table public.trips add column if not exists access_version bigint not null default 0;

create or replace function public.trip_access_only_change(p_old jsonb,p_new jsonb)
returns boolean language sql immutable set search_path='' as $$
  select (p_old->'invite_code' is distinct from p_new->'invite_code'
      or p_old->'access_version' is distinct from p_new->'access_version')
    and (p_old - array['invite_code','access_version','write_version','updated_at'])
      is not distinct from (p_new - array['invite_code','access_version','write_version','updated_at']);
$$;
revoke all on function public.trip_access_only_change(jsonb,jsonb) from public,anon,authenticated,service_role;

create or replace function public.advance_trip_write_version()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and public.trip_access_only_change(to_jsonb(old),to_jsonb(new)) then
    new.write_version := old.write_version;
  else
    new.write_version := pg_catalog.nextval('public.trip_write_version_seq'::regclass);
  end if;
  return new;
end;
$$;
revoke all on function public.advance_trip_write_version() from public,anon,authenticated,service_role;

create or replace function public.touch_trip_updated_at()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if public.trip_access_only_change(to_jsonb(old),to_jsonb(new)) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := (extract(epoch from now()) * 1000)::bigint;
  end if;
  return new;
end;
$$;
revoke all on function public.touch_trip_updated_at() from public,anon,authenticated,service_role;

create table if not exists public.member_access_cutover (id boolean primary key default true check (id));
revoke all on public.member_access_cutover from public, anon, authenticated, service_role;
alter table public.member_access_cutover enable row level security;

create or replace function public.new_trip_invite()
returns text language plpgsql volatile set search_path = public as $$
declare
  v_bytes bytea;
  v_code text := 'YATRA-';
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRTUVWXY346789';
  v_byte integer;
begin
  while length(v_code) < 14 loop
    v_bytes := uuid_send(gen_random_uuid());
    for i in 0..15 loop
      v_byte := get_byte(v_bytes, i);
      if v_byte < (256 / length(v_alphabet)) * length(v_alphabet) then
        v_code := v_code || substr(v_alphabet, (v_byte % length(v_alphabet)) + 1, 1);
      end if;
      exit when length(v_code) = 14;
    end loop;
  end loop;
  return v_code;
end;
$$;
revoke all on function public.new_trip_invite() from public, anon, authenticated, service_role;

lock table public.trips in share row exclusive mode;
lock table public.trip_members in share row exclusive mode;
insert into public.trip_member_access(trip_id,user_id,owner_id,state,role,joined_at)
select m.trip_id,m.user_id,t.owner_id,'active',m.role,m.joined_at
from public.trip_members m join public.trips t on t.id=m.trip_id
on conflict (trip_id,user_id) do nothing;

do $$
begin
  if not exists (select 1 from public.member_access_cutover where id) then
    update public.trips set invite_code=null, access_version=access_version+1;
    insert into public.member_access_cutover(id) values(true);
  end if;
end;
$$;

create or replace function public.trip_access_state(p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_trip public.trips;
  v_manager boolean;
begin
  if auth.uid() is null or public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode='42501';
  end if;
  select t.* into v_trip from public.trips t where id=p_trip_id for update;
  v_manager := v_trip.owner_id=auth.uid() or public.is_admin();
  if v_trip.id is null or (not v_manager and not public.is_member(p_trip_id)) then
    raise exception 'Trip access refused.' using errcode='42501';
  end if;
  return jsonb_build_object(
    'version',v_trip.access_version,'inviteCode',v_trip.invite_code,
    'inviteRole',coalesce((select r.role from public.trip_invite_role r where r.trip_id=p_trip_id),'editor'),
    'planVersion',to_jsonb(v_trip)->'write_version',
    'members',coalesce((select jsonb_agg(jsonb_build_object('userId',m.user_id,'role',m.role,
      'joinedAt',m.joined_at,'revision',a.revision) order by m.user_id)
      from public.trip_members m join public.trip_member_access a using(trip_id,user_id)
      where m.trip_id=p_trip_id),'[]'::jsonb),
    'removed',case when v_manager then coalesce((select jsonb_agg(jsonb_build_object(
      'userId',a.user_id,'role',a.role,'joinedAt',a.joined_at,'revision',a.revision) order by a.user_id)
      from public.trip_member_access a where a.trip_id=p_trip_id and a.state='removed'),'[]'::jsonb)
      else '[]'::jsonb end);
end;
$$;
revoke all on function public.trip_access_state(uuid) from public, anon, authenticated, service_role;
grant execute on function public.trip_access_state(uuid) to authenticated;

create or replace function public.change_trip_access(
  p_trip_id uuid, p_action text, p_user_id uuid default null,
  p_role text default null, p_expected_revision bigint default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_trip public.trips;
  v_access public.trip_member_access;
  v_actor uuid := auth.uid();
  v_target uuid := coalesce(p_user_id,auth.uid());
  v_manager boolean;
  v_rotate boolean := false;
begin
  if v_actor is null or public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode='42501';
  end if;
  select t.* into v_trip from public.trips t where id=p_trip_id for update;
  if v_trip.id is null or v_trip.deleted_at is not null then
    raise exception 'Trip is unavailable.' using errcode='42501';
  end if;
  v_manager := v_trip.owner_id=v_actor or public.is_admin();
  if exists(select 1 from public.trip_member_access where trip_id=p_trip_id and owner_id<>v_trip.owner_id) then
    raise exception 'Trip history belongs to another owner.' using errcode='42501';
  end if;
  if p_action='bootstrap' then
    if v_actor<>v_trip.owner_id then raise exception 'Owner only.' using errcode='42501'; end if;
    insert into public.trip_member_access(trip_id,user_id,owner_id,state,role,joined_at)
      values(p_trip_id,v_actor,v_actor,'active','owner',floor(extract(epoch from clock_timestamp())*1000))
      on conflict(trip_id,user_id) do nothing;
    insert into public.trip_members(trip_id,user_id,role,joined_at)
      select trip_id,user_id,role,joined_at from public.trip_member_access
      where trip_id=p_trip_id and state='active' order by user_id
      on conflict(trip_id,user_id) do nothing;
  elsif p_action='invite' then
    if not v_manager and not public.is_member(p_trip_id) then
      raise exception 'Member only.' using errcode='42501';
    end if;
    v_rotate := v_trip.invite_code is null;
    if not v_rotate then
      return jsonb_build_object('status','applied','state',public.trip_access_state(p_trip_id));
    end if;
  elsif p_action in ('role','remove','restore','leave') then
    if p_action='restore' and v_trip.owner_id<>v_actor then
      raise exception 'Only the owner can restore access.' using errcode='42501';
    end if;
    if (p_action='leave' and v_target<>v_actor) or (p_action<>'leave' and not v_manager) then
      raise exception 'Member change refused.' using errcode='42501';
    end if;
    if v_target=v_trip.owner_id then raise exception 'The trip owner must stay.' using errcode='42501'; end if;
    select * into v_access from public.trip_member_access
      where trip_id=p_trip_id and user_id=v_target for update;
    if v_access.user_id is null or p_expected_revision is distinct from v_access.revision then
      return jsonb_build_object('status','stale','state',public.trip_access_state(p_trip_id));
    end if;
    if p_action='role' then
      if p_role is null or p_role not in ('editor','commenter','viewer') or v_access.state<>'active' then
        raise exception 'Invalid role change.' using errcode='22023';
      end if;
      if p_role=v_access.role then
        return jsonb_build_object('status','applied','state',public.trip_access_state(p_trip_id));
      end if;
      v_rotate := array_position(array['viewer','commenter','editor','owner'],p_role)
        < array_position(array['viewer','commenter','editor','owner'],v_access.role);
      update public.trip_member_access set role=p_role,revision=revision+1 where trip_id=p_trip_id and user_id=v_target;
      update public.trip_members set role=p_role where trip_id=p_trip_id and user_id=v_target;
    elsif p_action in ('remove','leave') then
      if p_action='leave' and v_access.state<>'active' then
        raise exception 'Not an active member.' using errcode='42501';
      end if;
      if p_action='remove' and v_access.state<>'active' then
        return jsonb_build_object('status','stale','state',public.trip_access_state(p_trip_id));
      end if;
      v_rotate := p_action='remove';
      update public.trip_member_access set state=case when p_action='remove' then 'removed' else 'left' end,
        revision=revision+1 where trip_id=p_trip_id and user_id=v_target;
      delete from public.trip_members where trip_id=p_trip_id and user_id=v_target;
    else
      if v_access.state<>'removed' then
        return jsonb_build_object('status','stale','state',public.trip_access_state(p_trip_id));
      end if;
      update public.trip_member_access set state='active',revision=revision+1 where trip_id=p_trip_id and user_id=v_target;
      insert into public.trip_members(trip_id,user_id,role,joined_at)
        values(p_trip_id,v_target,v_access.role,v_access.joined_at);
    end if;
  elsif p_action in ('invite_role','invite_reset') then
    if not v_manager then
      raise exception 'Only the owner or an admin can change the invite link.' using errcode='42501';
    end if;
    if p_user_id is not null or p_expected_revision is not null then
      raise exception 'Invite change refused.' using errcode='22023';
    end if;
    if p_action='invite_reset' then
      if p_role is not null then
        raise exception 'Invite change refused.' using errcode='22023';
      end if;
      v_rotate := true;
    else
      if p_role is null or p_role not in ('editor','viewer') then
        raise exception 'Invite change refused.' using errcode='22023';
      end if;
      if p_role=coalesce((select r.role from public.trip_invite_role r where r.trip_id=p_trip_id),'editor') then
        return jsonb_build_object('status','applied','state',public.trip_access_state(p_trip_id));
      end if;
      v_rotate := array_position(array['viewer','commenter','editor','owner'],p_role)
        > array_position(array['viewer','commenter','editor','owner'],
            coalesce((select r.role from public.trip_invite_role r where r.trip_id=p_trip_id),'editor'))
        and v_trip.invite_code is not null;
      insert into public.trip_invite_role(trip_id,role,changed_at)
        values(p_trip_id,p_role,floor(extract(epoch from clock_timestamp())*1000))
        on conflict(trip_id) do update set role=excluded.role, changed_at=excluded.changed_at;
    end if;
  else
    raise exception 'Unknown member action.' using errcode='22023';
  end if;
  if v_rotate then
    loop
      begin
        update public.trips set invite_code=public.new_trip_invite() where id=p_trip_id;
        exit;
      exception when unique_violation then null;
      end;
    end loop;
  end if;
  update public.trips set access_version=access_version+1 where id=p_trip_id;
  if p_action='leave' then return jsonb_build_object('status','applied'); end if;
  return jsonb_build_object('status','applied','state',public.trip_access_state(p_trip_id));
end;
$$;
revoke all on function public.change_trip_access(uuid,text,uuid,text,bigint) from public, anon, authenticated, service_role;
grant execute on function public.change_trip_access(uuid,text,uuid,text,bigint) to authenticated;

create or replace function public.join_trip(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_trip public.trips;
  v_access public.trip_member_access;
  v_actor uuid := auth.uid();
  v_code text := upper(trim(p_code));
  v_link text;
  v_role text;
begin
  if v_actor is null or public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode='42501';
  end if;
  select id into v_id from public.trips where invite_code=v_code;
  select t.* into v_trip from public.trips t where id=v_id for update;
  if v_trip.id is null or v_trip.deleted_at is not null or v_trip.invite_code is distinct from v_code then
    raise exception 'Invite is unavailable.' using errcode='42501';
  end if;
  -- Read after the row lock, so a join never pairs an old role with a new code.
  v_link := coalesce((select r.role from public.trip_invite_role r where r.trip_id=v_id),'editor');
  select * into v_access from public.trip_member_access where trip_id=v_id and user_id=v_actor for update;
  if v_access.state='removed' or (v_access.owner_id is not null and v_access.owner_id<>v_trip.owner_id) then
    raise exception 'Ask the owner to restore your access.' using errcode='42501';
  end if;
  if exists(select 1 from public.trip_members where trip_id=v_id and user_id=v_actor) then return v_id; end if;
  -- A new member could read the full row through the trips policy.
  if v_actor <> v_trip.owner_id and coalesce(v_access.state, '') <> 'active'
    and public.trip_has_priced_publication(v_id) then
    raise exception 'Owner approval needed.' using errcode='PT403';
  end if;
  -- The owner stays owner. A new member gets the link role. A repaired active
  -- row keeps its last role. A returning member gets the lower of the last
  -- role and the link role.
  v_role := case
    when v_actor=v_trip.owner_id then 'owner'
    when v_access.user_id is null then v_link
    when v_access.state='active' then v_access.role
    when array_position(array['viewer','commenter','editor','owner'],v_access.role)
      <= array_position(array['viewer','commenter','editor','owner'],v_link) then v_access.role
    else v_link
  end;
  insert into public.trip_member_access(trip_id,user_id,owner_id,state,role,joined_at)
    values(v_id,v_actor,v_trip.owner_id,'active',v_role,
      floor(extract(epoch from clock_timestamp())*1000))
    on conflict(trip_id,user_id) do update set state='active', role=excluded.role,
      revision=public.trip_member_access.revision+1;
  insert into public.trip_members(trip_id,user_id,role,joined_at)
    select trip_id,user_id,role,joined_at from public.trip_member_access where trip_id=v_id and user_id=v_actor
    on conflict(trip_id,user_id) do nothing;
  update public.trips set access_version=access_version+1 where id=v_id;
  return v_id;
end;
$$;
revoke all on function public.join_trip(text) from public, anon, authenticated, service_role;
grant execute on function public.join_trip(text) to authenticated;

-- Invite-code lookup mirrors migrations/20261126c_invite_preview_projection.sql.
-- ------------------------------------------------------- 1. the name normaliser
create or replace function public.invite_first_name(p_name text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select case
    when v.tok is null then null
    when v.tok ~ '[@/:]' then null
    when v.tok ~ '^[0-9 ()+.-]+$' then null
    when v.tok ~* '^[a-z0-9-]+(\.[a-z0-9-]+)+$' then null
    when length(v.tok) > 24 then left(v.tok, 23) || '…'
    else v.tok
  end
  from (
    select nullif(rtrim(left(ltrim(substring(btrim(coalesce(p_name, '')) from '^[^[:space:]]+'), '@'), 120), '.'), '') as tok
  ) as v
$$;

revoke all on function public.invite_first_name(text) from public, anon, authenticated;

-- --------------------------------------------------- 2. the projection's shape
-- A named composite type, so the shape the function returns IS the allowlist
-- and no caller can ask for a column that is not in it. The first 33 members
-- are the trips columns #1020 approved, unchanged and in the same order; the
-- last two are the fields this migration adds.
drop function if exists public.get_trip_by_invite_code(text);
do $migration$
begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'get_trip_by_invite_code'
  ) then
    raise exception 'Unexpected get_trip_by_invite_code overload.';
  end if;
end;
$migration$;
drop type if exists public.trip_invite_preview;

create type public.trip_invite_preview as (
  id uuid,
  owner_id uuid,
  name text,
  start_location text,
  destinations jsonb,
  start_date text,
  end_date text,
  travellers integer,
  transport_mode text,
  budget_per_person_inr integer,
  travel_style text,
  fixed_commitments jsonb,
  days jsonb,
  expenses jsonb,
  cover_emoji text,
  visibility text,
  created_at bigint,
  updated_at bigint,
  start_location_coords jsonb,
  destination_coords jsonb,
  fuel_economy_km_per_l numeric,
  fuel_price_per_l numeric,
  round_trip boolean,
  invite_code text,
  deleted_at timestamptz,
  driver_count integer,
  has_vulnerable boolean,
  drive_after_dinner_min integer,
  vehicle_profile jsonb,
  cover_image_url text,
  stay_style text,
  drives_part boolean,
  write_version bigint,
  owner_first_name text,
  invite_role text
);

-- --------------------------------------------------------------- 3. the read
-- A priced trip needs an entitlement or existing access.
-- The link does not identify who shared it.
create or replace function public.get_trip_by_invite_code(p_code text)
returns setof public.trip_invite_preview
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_row public.trip_invite_preview;
  v_level text;
begin
  for v_row in
    select projected.*
    from public.trips t
    left join public.profile_cards pc on pc.id = t.owner_id
    left join public.trip_invite_role r on r.trip_id = t.id
    cross join lateral jsonb_populate_record(
      null::public.trip_invite_preview,
      jsonb_build_object(
        'id', t.id,
        'owner_id', t.owner_id,
        'name', t.name,
        'start_location', t.start_location,
        'destinations', t.destinations,
        'start_date', t.start_date,
        'end_date', t.end_date,
        'travellers', t.travellers,
        'transport_mode', t.transport_mode,
        'budget_per_person_inr', t.budget_per_person_inr,
        'travel_style', t.travel_style,
        'fixed_commitments', t.fixed_commitments,
        'days', t.days,
        'expenses', t.expenses,
        'cover_emoji', t.cover_emoji,
        'visibility', t.visibility,
        'created_at', t.created_at,
        'updated_at', t.updated_at,
        'start_location_coords', t.start_location_coords,
        'destination_coords', t.destination_coords,
        'fuel_economy_km_per_l', t.fuel_economy_km_per_l,
        'fuel_price_per_l', t.fuel_price_per_l,
        'round_trip', t.round_trip,
        'invite_code', t.invite_code,
        'deleted_at', t.deleted_at,
        'driver_count', t.driver_count,
        'has_vulnerable', t.has_vulnerable,
        'drive_after_dinner_min', t.drive_after_dinner_min,
        'vehicle_profile', t.vehicle_profile,
        'cover_image_url', t.cover_image_url,
        'stay_style', t.stay_style,
        'drives_part', t.drives_part,
        'write_version', t.write_version,
        'owner_first_name', public.invite_first_name(pc.name),
        'invite_role', coalesce(r.role, 'editor')
      )
    ) as projected
    where upper(t.invite_code) = upper(trim(p_code))
      and t.deleted_at is null
  loop
    v_level := public.trip_access_level(v_row.id);
    if v_level = 'none' then
      continue;
    end if;
    -- An active member for the current owner with a missing trip_members row
    -- reaches join_trip to restore their role rather than owner approval.
    if v_level <> 'crew'
      and auth.uid() is not null
      and exists (
        select 1 from public.trip_member_access a
        where a.trip_id = v_row.id
          and a.user_id = auth.uid()
          and a.state = 'active'
          and a.owner_id = v_row.owner_id
      ) then
      v_level := 'crew';
    end if;
    if v_level <> 'crew' and public.trip_has_priced_publication(v_row.id) then
      raise exception 'Owner approval needed.' using errcode = 'PT403';
    end if;
    return next v_row;
  end loop;
  return;
end;
$$;

revoke execute on function public.get_trip_by_invite_code(text) from public, anon;
grant execute on function public.get_trip_by_invite_code(text) to anon, authenticated;


create or replace function public.admin_remove_member(p_trip_id uuid,p_user_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare
  v_revision bigint;
  v_result jsonb;
begin
  if auth.uid() is null or public.is_disabled() or not public.is_admin() then
    raise exception 'Admin only.' using errcode='42501';
  end if;
  perform 1 from public.trips where id=p_trip_id for update;
  select revision into v_revision from public.trip_member_access where trip_id=p_trip_id and user_id=p_user_id;
  v_result := public.change_trip_access(p_trip_id,'remove',p_user_id,null,v_revision);
  if v_result->>'status'<>'applied' then raise exception 'Member change refused.' using errcode='42501'; end if;
  insert into public.admin_audit(actor_id,action,target_type,target_id,detail)
    values(auth.uid(),'trip.remove_member','trip',p_trip_id::text,jsonb_build_object('removed_user_id',p_user_id));
end;
$$;
revoke all on function public.admin_remove_member(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_remove_member(uuid,uuid) to authenticated;

create or replace function public.guard_trip_invite()
returns trigger language plpgsql set search_path=public as $$
begin
  if tg_op='INSERT' then
    new.invite_code := null;
    new.access_version := 0;
    return new;
  end if;
  if (new.invite_code is distinct from old.invite_code or new.access_version is distinct from old.access_version)
    and current_user<>pg_get_userbyid((select proowner from pg_proc where oid='public.change_trip_access(uuid,text,uuid,text,bigint)'::regprocedure)) then
    raise exception 'Use the trip access command.' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_trip_invite() from public, anon, authenticated, service_role;
drop trigger if exists trips_invite_boundary on public.trips;
create trigger trips_invite_boundary before insert or update of invite_code,access_version on public.trips
  for each row execute function public.guard_trip_invite();

create or replace function public.move_trip_access_owner()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if exists(select 1 from public.trip_member_access where trip_id=new.id and user_id=new.owner_id and state='removed') then
    raise exception 'Restore access before transferring ownership.' using errcode='42501';
  end if;
  if auth.uid() is not null and not exists(
    select 1 from public.trip_member_access where trip_id=new.id and user_id=new.owner_id and state='active') then
    raise exception 'The new owner must be a current member.' using errcode='42501';
  end if;
  update public.trip_member_access set owner_id=new.owner_id,
    role=case when user_id=old.owner_id and role='owner' then 'editor' else role end,
    revision=revision+1 where trip_id=new.id;
  update public.trip_members set role='editor' where trip_id=new.id and user_id=old.owner_id and role='owner';
  insert into public.trip_member_access(trip_id,user_id,owner_id,state,role,joined_at)
    values(new.id,new.owner_id,new.owner_id,'active','owner',floor(extract(epoch from clock_timestamp())*1000))
    on conflict(trip_id,user_id) do update set role='owner',state='active',revision=public.trip_member_access.revision+1;
  insert into public.trip_members(trip_id,user_id,role,joined_at)
    select trip_id,user_id,'owner',joined_at from public.trip_member_access where trip_id=new.id and user_id=new.owner_id
    on conflict(trip_id,user_id) do update set role='owner';
  loop
    begin
      update public.trips set invite_code=public.new_trip_invite(),access_version=access_version+1 where id=new.id;
      exit;
    exception when unique_violation then null;
    end;
  end loop;
  return new;
end;
$$;
revoke all on function public.move_trip_access_owner() from public,anon,authenticated,service_role;
drop trigger if exists trips_access_owner on public.trips;
create trigger trips_access_owner after update of owner_id on public.trips
  for each row when (old.owner_id is distinct from new.owner_id) execute function public.move_trip_access_owner();

revoke insert,update,delete,truncate,references,trigger on public.trip_members from public,anon,authenticated,service_role;
commit;

begin;

create or replace function public.guard_trip_settings()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.visibility is not distinct from old.visibility
    and new.deleted_at is not distinct from old.deleted_at then
    return new;
  end if;
  if current_user='service_role' then
    return new;
  end if;
  if auth.uid() is not null and public.is_disabled() then
    raise exception 'This account cannot change trip settings.' using errcode='42501';
  end if;
  if current_user='postgres' then
    return new;
  end if;
  if auth.uid() is not null and not public.is_disabled()
    and (old.owner_id=auth.uid() or public.is_admin()) then
    return new;
  end if;
  raise exception 'Only the trip owner can change these settings.' using errcode='42501';
end;
$$;
revoke all on function public.guard_trip_settings() from public,anon,authenticated,service_role;
drop trigger if exists trips_settings_boundary on public.trips;
create trigger trips_settings_boundary before update of visibility,deleted_at on public.trips
  for each row execute function public.guard_trip_settings();

drop policy if exists "suggestions read" on public.suggestions;
create policy "suggestions read" on public.suggestions
  for select to authenticated using(public.is_member(trip_id) or public.is_admin());
drop policy if exists "decisions read" on public.decisions;
create policy "decisions read" on public.decisions
  for select to authenticated using(public.is_member(trip_id) or public.is_admin());
drop policy if exists "activity read" on public.activity;
create policy "activity read" on public.activity
  for select to authenticated using(public.is_member(trip_id) or public.is_admin());

-- ---------- approve-request flow (D4) ----------
create table if not exists public.trip_join_requests (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('editor', 'viewer')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (trip_id, user_id)
);

alter table public.trip_join_requests enable row level security;

drop policy if exists "join requests read own" on public.trip_join_requests;
create policy "join requests read own" on public.trip_join_requests
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "join requests read owner" on public.trip_join_requests;
create policy "join requests read owner" on public.trip_join_requests
  for select to authenticated using (
    exists (
      select 1 from public.trips t
      where t.id = trip_join_requests.trip_id and t.owner_id = auth.uid()
    )
  );

drop policy if exists "deny disabled" on public.trip_join_requests;
create policy "deny disabled" on public.trip_join_requests
  as restrictive for select to authenticated using (not public.is_disabled());

revoke all on public.trip_join_requests from public, anon, authenticated;
grant select on public.trip_join_requests to authenticated;

create or replace function public.request_trip_join(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_trip public.trips;
  v_access public.trip_member_access;
  v_link text;
  v_id uuid;
begin
  if v_actor is null or public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode = '42501';
  end if;

  -- The same predicate as the invite reader. A trashed trip has no live code.
  select t.* into v_trip
  from public.trips t
  where upper(t.invite_code) = upper(trim(p_code))
    and t.deleted_at is null
  limit 1;
  if v_trip.id is null then
    raise exception 'Invite is unavailable.' using errcode = '42501';
  end if;
  if v_trip.owner_id = v_actor then
    raise exception 'You already own this trip.' using errcode = '42501';
  end if;
  if exists (select 1 from public.trip_members m where m.trip_id = v_trip.id and m.user_id = v_actor) then
    raise exception 'You are already a member of this trip.' using errcode = '42501';
  end if;

  select a.* into v_access
  from public.trip_member_access a
  where a.trip_id = v_trip.id and a.user_id = v_actor;
  if v_access.state = 'removed' or (v_access.owner_id is not null and v_access.owner_id <> v_trip.owner_id) then
    raise exception 'Ask the owner to restore your access.' using errcode = '42501';
  end if;

  -- The role the link gives now. A missing row means editor, as join_trip reads it.
  v_link := coalesce((select r.role from public.trip_invite_role r where r.trip_id = v_trip.id), 'editor');

  -- A pending request stays pending. A declined request, or one whose member has
  -- since left, opens again. The role is the link role at this moment.
  insert into public.trip_join_requests (trip_id, user_id, role, status, decided_at)
    values (v_trip.id, v_actor, v_link, 'pending', null)
  on conflict (trip_id, user_id) do update
    set role = excluded.role, status = 'pending', decided_at = null
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.request_trip_join(text) from public, anon;
grant execute on function public.request_trip_join(text) to authenticated;

create or replace function public.decide_trip_join(p_request uuid, p_approve boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_req public.trip_join_requests;
  v_trip public.trips;
  v_access public.trip_member_access;
  v_link text;
  v_cap text;
  v_role text;
begin
  if v_actor is null or public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode = '42501';
  end if;

  select r.* into v_req
  from public.trip_join_requests r
  where r.id = p_request
  for update;
  if v_req.id is null then
    raise exception 'Request not found.' using errcode = '42501';
  end if;

  select t.* into v_trip
  from public.trips t
  where t.id = v_req.trip_id
  for update;

  -- Only the owner decides. Anyone else gets the answer for a missing row.
  if v_trip.owner_id is distinct from v_actor then
    raise exception 'Request not found.' using errcode = '42501';
  end if;

  -- A decided request does not change. The same decision again is a no-op.
  if v_req.status <> 'pending' then
    if (v_req.status = 'approved') = p_approve then
      return v_req.status;
    end if;
    raise exception 'This request was already decided.' using errcode = '42501';
  end if;

  if not p_approve then
    update public.trip_join_requests
      set status = 'declined', decided_at = now()
      where id = v_req.id;
    return 'declined';
  end if;

  if v_trip.deleted_at is not null then
    raise exception 'Restore the trip before you approve a request.' using errcode = '42501';
  end if;

  -- The member gets the lower of the stored role and the link role now (1124b).
  v_link := coalesce((select r.role from public.trip_invite_role r where r.trip_id = v_trip.id), 'editor');
  v_cap := case when v_req.role = 'viewer' or v_link = 'viewer' then 'viewer' else 'editor' end;

  select a.* into v_access
  from public.trip_member_access a
  where a.trip_id = v_trip.id and a.user_id = v_req.user_id
  for update;

  -- The same refusal as join_trip and request_trip_join. A member that the owner
  -- removed after the request was made is restored only by the restore path.
  if v_access.state = 'removed' or (v_access.owner_id is not null and v_access.owner_id <> v_trip.owner_id) then
    raise exception 'Ask the owner to restore your access.' using errcode = '42501';
  end if;

  v_role := case
    when v_access.user_id is null then v_cap
    when v_access.state = 'active' then v_access.role
    when array_position(array['viewer', 'commenter', 'editor', 'owner'], v_access.role)
      <= array_position(array['viewer', 'commenter', 'editor', 'owner'], v_cap) then v_access.role
    else v_cap
  end;

  -- The same member writes join_trip makes.
  insert into public.trip_member_access (trip_id, user_id, owner_id, state, role, joined_at)
    values (v_trip.id, v_req.user_id, v_trip.owner_id, 'active', v_role,
      floor(extract(epoch from clock_timestamp()) * 1000))
    on conflict (trip_id, user_id) do update
      set state = 'active', role = excluded.role,
          revision = public.trip_member_access.revision + 1;

  insert into public.trip_members (trip_id, user_id, role, joined_at)
    select trip_id, user_id, role, joined_at
    from public.trip_member_access
    where trip_id = v_trip.id and user_id = v_req.user_id
    on conflict (trip_id, user_id) do nothing;

  update public.trips
    set access_version = access_version + 1
    where id = v_trip.id;

  update public.trip_join_requests
    set status = 'approved', decided_at = now()
    where id = v_req.id;

  return 'approved';
end;
$$;

revoke all on function public.decide_trip_join(uuid, boolean) from public, anon;
grant execute on function public.decide_trip_join(uuid, boolean) to authenticated;

commit;

-- Creator profile claim workflow (20261128_creator_profile_claims.sql).
-- Private, single-use creator handoffs.
begin;

-- A schema-only install must also be able to save the full imported trip.
alter table public.trips add column if not exists flights jsonb;

create table if not exists public.creator_profile_claims (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  shadow_profile_id uuid unique references public.profiles(id) on delete set null,
  trip_ids uuid[] not null check (cardinality(trip_ids) > 0),
  target_name text not null,
  target_avatar_url text,
  target_home_city text,
  target_bio text,
  target_social_links jsonb,
  outreach_note text,
  status text not null default 'unclaimed'
    check (status in ('unclaimed', 'claimed', 'revoked', 'expired')),
  created_by uuid references public.profiles(id) on delete set null,
  claimed_by uuid references public.profiles(id) on delete set null,
  claimed_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_creator_profile_claims_status_expires
  on public.creator_profile_claims (status, expires_at);

alter table public.creator_profile_claims enable row level security;
drop policy if exists "creator claims admin read" on public.creator_profile_claims;
create policy "creator claims admin read" on public.creator_profile_claims
  for select to authenticated using (public.is_admin() and not public.is_disabled());
revoke all on public.creator_profile_claims from public, anon, authenticated, service_role;
grant select on public.creator_profile_claims to authenticated, service_role;

-- Only an Auth account with trusted internal metadata and the reserved email
-- format is a shadow. An ordinary account must never be used for a handoff.
create or replace function public.is_creator_claim_shadow(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = p_user_id
      and u.raw_app_meta_data -> 'is_unclaimed_shadow' = 'true'::jsonb
      and u.email ~ '^unclaimed\+[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}@internal\.yatraflow\.invalid$'
  )
$$;
revoke all on function public.is_creator_claim_shadow(uuid) from public, anon, authenticated, service_role;

-- The existing profile card projection includes non-creators. Stop shadow
-- cards before writes reach the projection, including its backfill.
create or replace function public.hide_creator_claim_shadow_card()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if public.is_creator_claim_shadow(new.id) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function public.hide_creator_claim_shadow_card() from public, anon, authenticated, service_role;
drop trigger if exists claim_shadow_card on public.profile_cards;
create trigger claim_shadow_card before insert or update on public.profile_cards
  for each row execute function public.hide_creator_claim_shadow_card();
delete from public.profile_cards c where public.is_creator_claim_shadow(c.id);

create or replace function public.admin_create_creator_claim(
  p_shadow_profile_id uuid,
  p_token_hash text,
  p_target_name text,
  p_target_avatar_url text default null,
  p_target_home_city text default null,
  p_target_bio text default null,
  p_target_social_links jsonb default null,
  p_outreach_note text default null,
  p_expires_days integer default 30,
  p_trips jsonb default '[]'::jsonb
)
returns table (claim_id uuid, trip_ids uuid[])
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin_id uuid := auth.uid();
  v_claim_id uuid;
  v_trip jsonb;
  v_row public.trips;
  v_trip_id uuid;
  v_trip_ids uuid[] := array[]::uuid[];
  v_joined_at bigint := floor(extract(epoch from clock_timestamp()) * 1000);
begin
  if v_admin_id is null or not public.is_admin() or public.is_disabled() then
    raise exception 'masteradmin role needed' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
    or nullif(btrim(p_target_name), '') is null
    or p_trips is null or jsonb_typeof(p_trips) <> 'array' then
    raise exception 'invalid creator claim' using errcode = '22023';
  end if;
  if jsonb_array_length(p_trips) not between 1 and 20 then
    raise exception 'invalid creator claim trip count' using errcode = '22023';
  end if;

  perform 1 from auth.users u where id = p_shadow_profile_id
    and to_jsonb(u) ->> 'email_confirmed_at' is null for update;
  if not found or not public.is_creator_claim_shadow(p_shadow_profile_id) then
    raise exception 'claim_shadow_invalid';
  end if;
  -- The profile lock also guards dependent rows from new foreign keys while
  -- the bundle is created. A shadow account contains no other trips.
  perform 1 from public.profiles p where p.id = p_shadow_profile_id
    and not p.is_creator and not p.is_disabled for update;
  if not found
    or exists (select 1 from public.trips t where t.owner_id = p_shadow_profile_id)
    or exists (select 1 from public.creator_profile_claims c where c.shadow_profile_id = p_shadow_profile_id)
    or exists (select 1 from public.published_itineraries p where p.creator_id = p_shadow_profile_id) then
    raise exception 'claim_shadow_invalid';
  end if;
  delete from public.profile_cards where id = p_shadow_profile_id;

  -- Typed row conversion is paired with an explicit column list. No imported
  -- identity, ownership, invite code, visibility, or publication is copied.
  for v_trip in select value from jsonb_array_elements(p_trips)
  loop
    if jsonb_typeof(v_trip) <> 'object'
      or nullif(btrim(v_trip ->> 'name'), '') is null
      or coalesce(jsonb_typeof(v_trip -> 'days'), '') <> 'array'
      or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(v_trip -> 'days') = 'array' then v_trip -> 'days' else '[]'::jsonb end) d where jsonb_typeof(d) <> 'object')
      or coalesce(jsonb_typeof(v_trip -> 'destinations'), '') <> 'array' then
      raise exception 'invalid seed trip' using errcode = '22023';
    end if;
    v_row := jsonb_populate_record(null::public.trips, v_trip);
    v_trip_id := gen_random_uuid();
    insert into public.trips (
      id, owner_id, name, start_location, start_location_coords, destinations,
      destination_coords, start_date, end_date, travellers, transport_mode,
      budget_per_person_inr, travel_style, stay_style, driver_count, has_vulnerable,
      drive_after_dinner_min, vehicle_profile, fuel_economy_km_per_l, fuel_price_per_l,
      round_trip, tank_l, rent_per_day_inr, local_train, drives_part, flights,
      fixed_commitments, days, expenses, cover_emoji, cover_image_url, visibility, creation_kind
    ) values (
      v_trip_id, p_shadow_profile_id, v_row.name, coalesce(v_row.start_location, ''),
      nullif(v_row.start_location_coords, 'null'::jsonb), v_row.destinations,
      nullif(v_row.destination_coords, 'null'::jsonb), coalesce(v_row.start_date, ''),
      coalesce(v_row.end_date, ''), greatest(1, coalesce(v_row.travellers, 1)),
      coalesce(v_row.transport_mode, 'car'), coalesce(v_row.budget_per_person_inr, 0),
      coalesce(v_row.travel_style, 'balanced'), v_row.stay_style, v_row.driver_count,
      v_row.has_vulnerable, v_row.drive_after_dinner_min, nullif(v_row.vehicle_profile, 'null'::jsonb),
      v_row.fuel_economy_km_per_l, v_row.fuel_price_per_l, v_row.round_trip,
      v_row.tank_l, v_row.rent_per_day_inr, v_row.local_train, v_row.drives_part,
      nullif(v_row.flights, 'null'::jsonb),
      coalesce(nullif(v_row.fixed_commitments, 'null'::jsonb), '[]'::jsonb), v_row.days,
      coalesce(nullif(v_row.expenses, 'null'::jsonb), '[]'::jsonb),
      coalesce(v_row.cover_emoji, '🧭'), v_row.cover_image_url, 'private', 'imported'
    );
    insert into public.trip_member_access(trip_id, user_id, owner_id, state, role, joined_at)
      values (v_trip_id, p_shadow_profile_id, p_shadow_profile_id, 'active', 'owner', v_joined_at);
    insert into public.trip_members(trip_id, user_id, role, joined_at)
      values (v_trip_id, p_shadow_profile_id, 'owner', v_joined_at);
    v_trip_ids := array_append(v_trip_ids, v_trip_id);
  end loop;

  insert into public.creator_profile_claims (
    token_hash, shadow_profile_id, trip_ids, target_name, target_avatar_url,
    target_home_city, target_bio, target_social_links, outreach_note, created_by, expires_at
  ) values (
    p_token_hash, p_shadow_profile_id, v_trip_ids, btrim(p_target_name),
    nullif(btrim(p_target_avatar_url), ''), nullif(btrim(p_target_home_city), ''),
    nullif(btrim(p_target_bio), ''), public.safe_social_links(p_target_social_links),
    p_outreach_note, v_admin_id, now() + make_interval(days => greatest(1, least(coalesce(p_expires_days, 30), 180)))
  ) returning id into v_claim_id;
  insert into public.admin_audit(actor_id, action, target_type, target_id, detail)
    values (v_admin_id, 'creator_claim.create', 'creator_claim', v_claim_id::text,
      jsonb_build_object('trip_count', cardinality(v_trip_ids)));
  return query select v_claim_id, v_trip_ids;
end;
$$;
revoke all on function public.admin_create_creator_claim(uuid,text,text,text,text,text,jsonb,text,integer,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_create_creator_claim(uuid,text,text,text,text,text,jsonb,text,integer,jsonb) to authenticated;

create or replace function public.get_creator_claim_preview(p_token_hash text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_claim public.creator_profile_claims;
  v_trips jsonb;
begin
  select * into v_claim from public.creator_profile_claims where token_hash = p_token_hash;
  if not found then
    return jsonb_build_object('found', false, 'status', 'invalid');
  end if;
  if v_claim.status <> 'unclaimed' then
    return jsonb_build_object('found', true, 'status', v_claim.status);
  end if;
  if v_claim.expires_at <= now() then
    return jsonb_build_object('found', true, 'status', 'expired');
  end if;
  if not public.is_creator_claim_shadow(v_claim.shadow_profile_id) then
    return jsonb_build_object('found', false, 'status', 'invalid');
  end if;

  -- A private preview needs titles and itinerary order, not full stop data.
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'name', t.name, 'destinations', t.destinations,
    'start_date', t.start_date, 'end_date', t.end_date, 'travellers', t.travellers,
    'budget_per_person_inr', t.budget_per_person_inr,
    'days', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'index', d.day -> 'index', 'title', d.day -> 'title',
        'stops', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'title', s.stop -> 'title', 'arrivalTime', s.stop -> 'arrivalTime'
          ) order by s.ord), '[]'::jsonb)
          from jsonb_array_elements(case when jsonb_typeof(d.day -> 'stops') = 'array'
            then d.day -> 'stops' else '[]'::jsonb end) with ordinality s(stop, ord)
        )
      ) order by d.ord), '[]'::jsonb)
      from jsonb_array_elements(case when jsonb_typeof(t.days) = 'array'
        then t.days else '[]'::jsonb end) with ordinality d(day, ord)
    )
  ) order by array_position(v_claim.trip_ids, t.id)), '[]'::jsonb)
  into v_trips from public.trips t
  where t.id = any(v_claim.trip_ids) and t.owner_id = v_claim.shadow_profile_id
    and t.deleted_at is null and t.visibility = 'private';
  if jsonb_array_length(v_trips) <> cardinality(v_claim.trip_ids) then
    return jsonb_build_object('found', false, 'status', 'invalid');
  end if;
  return jsonb_build_object(
    'found', true, 'status', 'unclaimed', 'expires_at', v_claim.expires_at,
    'creator', jsonb_build_object('name', v_claim.target_name, 'avatar_url', v_claim.target_avatar_url,
      'home_city', v_claim.target_home_city, 'creator_bio', v_claim.target_bio, 'social_links', v_claim.target_social_links),
    'trips', v_trips
  );
end;
$$;
revoke all on function public.get_creator_claim_preview(text) from public, anon, authenticated, service_role;
grant execute on function public.get_creator_claim_preview(text) to service_role;

-- Both lifecycle writes lock the claim first. This helper then locks exactly
-- the seeded trips and verifies no other owned trips or publications would be
-- lost in the shadow-account cleanup.
create or replace function public.lock_creator_claim_bundle(p_claim public.creator_profile_claims)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_trip public.trips;
  v_count integer := 0;
begin
  perform 1 from auth.users u where id = p_claim.shadow_profile_id
    and to_jsonb(u) ->> 'email_confirmed_at' is null for update;
  if not found or not public.is_creator_claim_shadow(p_claim.shadow_profile_id) then
    raise exception 'claim_shadow_invalid';
  end if;
  perform 1 from public.profiles where id = p_claim.shadow_profile_id for update;
  if not found then raise exception 'claim_shadow_invalid'; end if;
  for v_trip in select * from public.trips where owner_id = p_claim.shadow_profile_id order by id for update
  loop
    if public.trip_has_publication_money(v_trip.id) then
      raise exception 'paid_publication_requires_manual_review:%', v_trip.id;
    end if;
    if not (v_trip.id = any(p_claim.trip_ids)) or v_trip.deleted_at is not null or v_trip.visibility <> 'private' then
      raise exception 'claim_shadow_invalid';
    end if;
    v_count := v_count + 1;
  end loop;
  if v_count = 0 then raise exception 'claim_has_no_trips'; end if;
  if v_count <> cardinality(p_claim.trip_ids)
     or exists (select 1 from public.published_itineraries where creator_id = p_claim.shadow_profile_id) then
    raise exception 'claim_shadow_invalid';
  end if;
end;
$$;
revoke all on function public.lock_creator_claim_bundle(public.creator_profile_claims) from public, anon, authenticated, service_role;

create or replace function public.redeem_creator_claim(p_token_hash text, p_claimer_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_claim public.creator_profile_claims;
  v_claimer public.profiles;
begin
  select * into v_claim from public.creator_profile_claims where token_hash = p_token_hash for update;
  if not found then raise exception 'claim_not_found' using errcode = 'P0002'; end if;
  if v_claim.status = 'claimed' then raise exception 'claim_already_redeemed'; end if;
  if v_claim.status = 'revoked' then raise exception 'claim_revoked'; end if;
  if v_claim.status = 'expired' or v_claim.expires_at <= now() then raise exception 'claim_expired'; end if;
  if p_claimer_id = v_claim.shadow_profile_id or p_claimer_id = v_claim.created_by or public.is_creator_claim_shadow(p_claimer_id) then
    raise exception 'invalid_claimer';
  end if;
  select * into v_claimer from public.profiles where id = p_claimer_id for update;
  if not found or v_claimer.is_disabled then
    raise exception 'claimer_ineligible' using errcode = '42501';
  end if;
  perform public.lock_creator_claim_bundle(v_claim);

  -- The current owner-transfer trigger updates the access ledger, member
  -- projection, and invite version. The old shadow memberships then cascade.
  update public.trips set owner_id = p_claimer_id where id = any(v_claim.trip_ids);
  update public.suggestions set proposed_by = p_claimer_id
    where trip_id = any(v_claim.trip_ids) and proposed_by = v_claim.shadow_profile_id;
  update public.decisions set raised_by = p_claimer_id
    where trip_id = any(v_claim.trip_ids) and raised_by = v_claim.shadow_profile_id;
  update public.activity set actor_id = p_claimer_id
    where trip_id = any(v_claim.trip_ids) and actor_id = v_claim.shadow_profile_id;
  update public.profiles set
    is_creator = true,
    name = case when nullif(btrim(name), '') is null or btrim(name) = 'Traveller' then v_claim.target_name else name end,
    avatar_url = case when nullif(btrim(avatar_url), '') is null then v_claim.target_avatar_url else avatar_url end,
    home_city = case when nullif(btrim(home_city), '') is null then v_claim.target_home_city else home_city end,
    creator_bio = case when nullif(btrim(creator_bio), '') is null then v_claim.target_bio else creator_bio end,
    social_links = case when public.safe_social_links(social_links) = '{}'::jsonb
      then v_claim.target_social_links else social_links end
  where id = p_claimer_id;
  update public.creator_profile_claims set status = 'claimed', claimed_by = p_claimer_id, claimed_at = now()
    where id = v_claim.id;
  delete from auth.users where id = v_claim.shadow_profile_id;
  return jsonb_build_object('claim_id', v_claim.id, 'claimer_id', p_claimer_id,
    'shadow_profile_id', v_claim.shadow_profile_id, 'moved_trip_ids', v_claim.trip_ids);
end;
$$;
revoke all on function public.redeem_creator_claim(text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.redeem_creator_claim(text,uuid) to service_role;

create or replace function public.admin_revoke_creator_claim(p_claim_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_claim public.creator_profile_claims;
begin
  if auth.uid() is null or not public.is_admin() or public.is_disabled() then
    raise exception 'masteradmin role needed' using errcode = '42501';
  end if;
  select * into v_claim from public.creator_profile_claims where id = p_claim_id for update;
  if not found then raise exception 'claim_not_found' using errcode = 'P0002'; end if;
  if v_claim.status = 'claimed' then raise exception 'claim_already_redeemed'; end if;
  if v_claim.status <> 'revoked' then
    if v_claim.shadow_profile_id is not null then
      perform public.lock_creator_claim_bundle(v_claim);
      delete from auth.users where id = v_claim.shadow_profile_id;
    end if;
    update public.creator_profile_claims set status = 'revoked' where id = p_claim_id;
    insert into public.admin_audit(actor_id, action, target_type, target_id, detail)
      values (auth.uid(), 'creator_claim.revoke', 'creator_claim', p_claim_id::text,
        jsonb_build_object('trip_count', cardinality(v_claim.trip_ids)));
  end if;
  return jsonb_build_object('claim_id', p_claim_id, 'status', 'revoked');
end;
$$;
revoke all on function public.admin_revoke_creator_claim(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_revoke_creator_claim(uuid) to authenticated;

commit;


-- Current UTM attribution and creator referral RPCs.
create table if not exists public.utm_touches (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  anon_id uuid not null, landing_path text not null check (length(landing_path) between 1 and 300 and landing_path like '/%' and landing_path !~ '[?#]'),
  referrer_host text check (referrer_host is null or (length(referrer_host) between 1 and 100 and referrer_host ~ '^[a-z0-9.:-]+$')),
  utm_source text check (utm_source is null or length(utm_source) between 1 and 100),
  utm_medium text check (utm_medium is null or length(utm_medium) between 1 and 100),
  utm_campaign text check (utm_campaign is null or length(utm_campaign) between 1 and 100),
  utm_content text check (utm_content is null or length(utm_content) between 1 and 100),
  utm_term text check (utm_term is null or length(utm_term) between 1 and 100),
  is_first_touch boolean not null,
  check (coalesce(utm_source, utm_medium, utm_campaign, utm_content, utm_term) is not null)
);
create index if not exists utm_touches_anon_time_idx on public.utm_touches (anon_id, created_at);
create index if not exists utm_touches_time_idx on public.utm_touches (created_at);
alter table public.utm_touches enable row level security;
revoke all on public.utm_touches from public, anon, authenticated;

create table if not exists public.utm_touch_budget (id smallint primary key check (id = 1), row_count bigint not null check (row_count >= 0));
insert into public.utm_touch_budget (id, row_count) values (1, (select count(*) from public.utm_touches)) on conflict (id) do nothing;
alter table public.utm_touch_budget enable row level security;
revoke all on public.utm_touch_budget from public, anon, authenticated, service_role;
grant select on public.utm_touch_budget to service_role;

create table if not exists public.profile_attribution (
  user_id uuid primary key references auth.users(id) on delete cascade,
  anon_id uuid not null,
  utm_source text check (utm_source is null or length(utm_source) between 1 and 100),
  utm_campaign text check (utm_campaign is null or length(utm_campaign) between 1 and 100),
  utm_content text check (utm_content is null or length(utm_content) between 1 and 100),
  created_at timestamptz not null default now()
);
alter table public.profile_attribution enable row level security;
revoke all on public.profile_attribution from public, anon, authenticated;
grant select on public.profile_attribution to authenticated;
grant select on public.utm_touches, public.profile_attribution to service_role;
drop policy if exists profile_attribution_owner_read on public.profile_attribution;
create policy profile_attribution_owner_read on public.profile_attribution for select to authenticated using (user_id = auth.uid());
drop policy if exists profile_attribution_disabled on public.profile_attribution;
create policy profile_attribution_disabled on public.profile_attribution as restrictive for select to authenticated using (not public.is_disabled());

drop function if exists public.record_utm_touch(uuid,text,text,text,text,text,text,text,boolean);
create function public.record_utm_touch(p_anon_id uuid, p_landing_path text, p_referrer_host text, p_source text, p_medium text, p_campaign text, p_content text, p_term text, p_first boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_path text := nullif(btrim(split_part(split_part(p_landing_path, '?', 1), '#', 1)), '');
  v_host text := lower(nullif(btrim(p_referrer_host), ''));
  v_source text := nullif(btrim(p_source), ''); v_medium text := nullif(btrim(p_medium), '');
  v_campaign text := nullif(btrim(p_campaign), ''); v_content text := nullif(btrim(p_content), ''); v_term text := nullif(btrim(p_term), '');
  v_count bigint; v_deleted bigint;
begin
  if p_anon_id is null or p_first is null or v_path is null or length(v_path) > 300 or v_path not like '/%' or v_path ~ '[[:cntrl:]]'
    or (v_host is not null and (length(v_host) > 100 or v_host !~ '^[a-z0-9.:-]+$'))
    or coalesce(v_source, v_medium, v_campaign, v_content, v_term) is null
    or length(coalesce(v_source, '')) > 100 or length(coalesce(v_medium, '')) > 100
    or length(coalesce(v_campaign, '')) > 100 or length(coalesce(v_content, '')) > 100 or length(coalesce(v_term, '')) > 100 then return 'rejected'; end if;
  if v_path not in ('/', '/explore', '/creators', '/for-creators', '/about', '/faq', '/how-it-works', '/updates', '/privacy', '/trip-cost-calculators/', '/goa-trip-cost-calculator/', '/ladakh-trip-cost-calculator/', '/meghalaya-trip-cost-calculator/', '/rajasthan-trip-cost-calculator/') and v_path !~ '^/(trip|pub|creator)/[A-Za-z0-9_-]+$' then
    v_path := '/' || split_part(v_path, '/', 2);
    if v_path !~ '^/[A-Za-z0-9_-]+$' then v_path := '/'; end if;
  end if;
  -- Visit counts can be inflated by a determined caller; the caps bound storage growth.
  perform pg_catalog.pg_advisory_xact_lock(11500001);
  select row_count into v_count from public.utm_touch_budget where id = 1;
  if v_count is null then return 'throttled'; end if;
  if v_count >= 1000000 then
    delete from public.utm_touches where id in (select id from public.utm_touches where created_at < now() - interval '90 days' order by created_at limit 1000);
    get diagnostics v_deleted = row_count;
    update public.utm_touch_budget set row_count = row_count - v_deleted where id = 1 returning row_count into v_count;
    if v_count >= 1000000 then return 'throttled'; end if;
  end if;
  if (select count(*) from public.utm_touches where created_at >= now() - interval '1 hour') >= 3000 then return 'throttled'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_anon_id::text, 0));
  if (select count(*) from public.utm_touches where anon_id = p_anon_id and created_at >= now() - interval '1 hour') >= 20 then return 'throttled'; end if;
  insert into public.utm_touches (anon_id, landing_path, referrer_host, utm_source, utm_medium, utm_campaign, utm_content, utm_term, is_first_touch)
  -- p_first is retained for old clients; only the server decides first touch.
  values (p_anon_id, v_path, v_host, v_source, v_medium, v_campaign, v_content, v_term, not exists (select 1 from public.utm_touches where anon_id = p_anon_id));
  update public.utm_touch_budget set row_count = row_count + 1 where id = 1;
  -- Raw visits expire after 90 days; profile_attribution keeps the copied tags.
  if pg_catalog.random() < 0.01 then
    delete from public.utm_touches where id in (select id from public.utm_touches where created_at < now() - interval '90 days' order by created_at limit 1000);
    get diagnostics v_deleted = row_count;
    update public.utm_touch_budget set row_count = row_count - v_deleted where id = 1;
  end if;
  return 'recorded';
end $$;
revoke all on function public.record_utm_touch(uuid,text,text,text,text,text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.record_utm_touch(uuid,text,text,text,text,text,text,text,boolean) to anon, authenticated;

drop function if exists public.claim_first_touch(uuid,text,text,text);
drop function if exists public.claim_first_touch(uuid);
create function public.claim_first_touch(p_anon_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_touch public.utm_touches%rowtype;
begin
  if v_user is null or p_anon_id is null or coalesce(public.is_disabled(), true) then return 'ineligible'; end if;
  if exists (select 1 from public.profile_attribution where user_id = v_user) then return 'exists'; end if;
  if not exists (select 1 from auth.users u where u.id = v_user and u.created_at between now() - interval '7 days' and now()) then return 'not_new'; end if;
  select * into v_touch from public.utm_touches t where t.anon_id = p_anon_id order by t.created_at asc, t.id asc limit 1;
  if not found then return 'no_touch'; end if;
  insert into public.profile_attribution (user_id, anon_id, utm_source, utm_campaign, utm_content) values (v_user, p_anon_id, v_touch.utm_source, v_touch.utm_campaign, v_touch.utm_content) on conflict (user_id) do nothing;
  if found then return 'claimed'; end if;
  return 'exists';
end $$;
revoke all on function public.claim_first_touch(uuid) from public, anon, authenticated;
grant execute on function public.claim_first_touch(uuid) to authenticated;

drop function if exists public.admin_utm_report(timestamptz,timestamptz);
create function public.admin_utm_report(p_from timestamptz, p_to timestamptz)
returns table (utm_source text, utm_campaign text, utm_content text, visits bigint, unique_visitors bigint, signups bigint)
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.is_disabled(), true) or not coalesce(public.is_admin(), false) then raise exception 'Admin access required'; end if;
  return query
    with touches as (select t.utm_source, t.utm_campaign, t.utm_content, count(*) visits, count(distinct t.anon_id) unique_visitors from public.utm_touches t where t.created_at >= p_from and t.created_at < p_to group by 1,2,3),
    profiles as (select a.utm_source, a.utm_campaign, a.utm_content, count(*) signups from public.profile_attribution a join auth.users u on u.id = a.user_id where u.created_at >= p_from and u.created_at < p_to group by 1,2,3)
    select coalesce(t.utm_source, p.utm_source), coalesce(t.utm_campaign, p.utm_campaign), coalesce(t.utm_content, p.utm_content), coalesce(t.visits, 0), coalesce(t.unique_visitors, 0), coalesce(p.signups, 0)
    from touches t full join profiles p on coalesce(t.utm_source, '') = coalesce(p.utm_source, '') and coalesce(t.utm_campaign, '') = coalesce(p.utm_campaign, '') and coalesce(t.utm_content, '') = coalesce(p.utm_content, '');
end $$;
revoke all on function public.admin_utm_report(timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.admin_utm_report(timestamptz,timestamptz) to authenticated;

begin;

-- A link keeps its attribution identity when its display label changes.
create table if not exists public.creator_referral_links (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  label text not null check (label = btrim(label) and length(label) between 1 and 70),
  destination text not null check (destination in ('home', 'explore', 'profile')),
  utm_source text not null check (utm_source ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  utm_content text not null check (utm_content ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  created_at timestamptz not null default now()
);

create index if not exists creator_referral_links_owner_created_idx
  on public.creator_referral_links (creator_id, created_at desc, id desc);
create index if not exists utm_touches_creator_referral_idx
  on public.utm_touches (utm_campaign, utm_source, utm_content, utm_medium, created_at, landing_path);
create index if not exists profile_attribution_creator_referral_idx
  on public.profile_attribution (utm_campaign, utm_source, utm_content, created_at);

alter table public.creator_referral_links enable row level security;
revoke all on public.creator_referral_links from public, anon, authenticated;

create or replace function public.creator_referral_create(
  p_label text, p_destination text, p_source text, p_content text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_link public.creator_referral_links%rowtype;
  v_label text := btrim(coalesce(p_label, ''), chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || ' ');
  v_source text := lower(btrim(coalesce(p_source, ''), chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || ' '));
  v_content text := lower(btrim(coalesce(p_content, ''), chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || ' '));
begin
  if v_owner is null or coalesce(public.is_disabled(), true) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_owner and p.is_creator and not p.is_disabled) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if length(v_label) not between 1 and 70 or v_label ~ '[[:cntrl:]]'
    or p_destination is null or p_destination not in ('home', 'explore', 'profile')
    or v_source !~ '^[a-z0-9][a-z0-9_-]{0,39}$'
    or v_content !~ '^[a-z0-9][a-z0-9_-]{0,39}$' then
    raise exception 'invalid_referral_link' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text, 11590001));
  if (select count(*) from public.creator_referral_links l where l.creator_id = v_owner) >= 100 then
    raise exception 'referral_link_limit' using errcode = '22023';
  end if;

  insert into public.creator_referral_links (creator_id, label, destination, utm_source, utm_content)
  values (v_owner, v_label, p_destination, v_source, v_content)
  returning * into v_link;
  return pg_catalog.jsonb_build_object(
    'id', v_link.id, 'label', v_link.label, 'destination', v_link.destination,
    'source', v_link.utm_source, 'content', v_link.utm_content, 'created_at', v_link.created_at
  );
end;
$$;
revoke all on function public.creator_referral_create(text, text, text, text) from public, anon, authenticated;
grant execute on function public.creator_referral_create(text, text, text, text) to authenticated;

create or replace function public.creator_referral_rename(p_id uuid, p_label text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_label text := btrim(coalesce(p_label, ''), chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || ' ');
  v_link public.creator_referral_links%rowtype;
begin
  if v_owner is null or coalesce(public.is_disabled(), true) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_owner and p.is_creator and not p.is_disabled) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if length(v_label) not between 1 and 70 or v_label ~ '[[:cntrl:]]' then
    raise exception 'invalid_referral_label' using errcode = '22023';
  end if;

  update public.creator_referral_links l set label = v_label
  where l.id = p_id and l.creator_id = v_owner
  returning * into v_link;
  if not found then raise exception 'referral_link_not_found' using errcode = 'P0002'; end if;
  return pg_catalog.jsonb_build_object(
    'id', v_link.id, 'label', v_link.label, 'destination', v_link.destination,
    'source', v_link.utm_source, 'content', v_link.utm_content, 'created_at', v_link.created_at
  );
end;
$$;
revoke all on function public.creator_referral_rename(uuid, text) from public, anon, authenticated;
grant execute on function public.creator_referral_rename(uuid, text) to authenticated;

create or replace function public.creator_referral_report(p_days integer)
returns table (
  id uuid, label text, destination text, source text, content text, created_at timestamptz,
  visits integer, unique_visitors integer, signups integer
)
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_from timestamptz := now() - (p_days * interval '1 day');
begin
  if v_owner is null or coalesce(public.is_disabled(), true) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_owner and p.is_creator and not p.is_disabled) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'invalid_report_window' using errcode = '22023';
  end if;

  return query
  select l.id, l.label, l.destination, l.utm_source, l.utm_content, l.created_at,
    coalesce(t.visits, 0)::integer,
    coalesce(t.unique_visitors, 0)::integer,
    coalesce(a.signups, 0)::integer
  from public.creator_referral_links l
  left join lateral (
    select count(*) as visits, count(distinct u.anon_id) as unique_visitors
    from public.utm_touches u
    where u.created_at >= greatest(v_from, l.created_at)
      and u.created_at < now()
      and u.utm_campaign = 'creator_' || l.id::text
      and u.utm_source = l.utm_source
      and u.utm_content = l.utm_content
      and u.utm_medium = 'creator'
      and u.landing_path = case l.destination
        when 'home' then '/'
        when 'explore' then '/explore'
        when 'profile' then '/creator/' || l.creator_id::text
      end
  ) t on true
  left join lateral (
    select count(*) as signups
    from public.profile_attribution a
    join auth.users u on u.id = a.user_id
    where u.created_at >= greatest(v_from, l.created_at)
      and u.created_at < now()
      and u.id <> l.creator_id
      and a.utm_campaign = 'creator_' || l.id::text
      and a.utm_source = l.utm_source
      and a.utm_content = l.utm_content
  ) a on true
  where l.creator_id = v_owner
  order by l.created_at desc, l.id desc;
end;
$$;
revoke all on function public.creator_referral_report(integer) from public, anon, authenticated;
grant execute on function public.creator_referral_report(integer) to authenticated;

commit;

begin;

-- Admin campaign attribution. One row per UTM group in a fixed window.
-- The metrics come from admin_utm_report, so the two admin views agree.
-- A row joins a creator link only on an exact campaign, source and content
-- match. Unmatched rows keep the raw tags and get null names.
create or replace function public.admin_campaign_attribution(p_days integer)
returns table (
  utm_source text,
  utm_campaign text,
  utm_content text,
  visits bigint,
  unique_visitors bigint,
  signups bigint,
  creator_name text,
  link_label text,
  total_groups bigint
)
language plpgsql security definer set search_path = '' as $$
declare
  v_from timestamptz;
begin
  if coalesce(public.is_disabled(), true) or not coalesce(public.is_admin(), false) then raise exception 'Admin access required'; end if;
  if p_days is null or p_days not in (7, 30, 90) then raise exception 'invalid_report_window' using errcode = '22023'; end if;
  v_from := now() - (p_days * interval '1 day');

  return query
  with grouped as (
    select r.* from public.admin_utm_report(v_from, now()) r
  ),
  resolved as (
    select g.utm_source, g.utm_campaign, g.utm_content,
      g.visits, g.unique_visitors, g.signups,
      p.name as creator_name,
      l.label as link_label,
      count(*) over () as total_groups
    from grouped g
    -- Text equality only: an arbitrary campaign string never reaches a UUID cast.
    left join public.creator_referral_links l
      on g.utm_campaign = 'creator_' || l.id::text
     and g.utm_source = l.utm_source
     and g.utm_content = l.utm_content
    left join public.profiles p on p.id = l.creator_id
  )
  select r.utm_source, r.utm_campaign, r.utm_content,
    r.visits, r.unique_visitors, r.signups,
    r.creator_name, r.link_label, r.total_groups
  from resolved r
  order by r.signups desc, r.visits desc,
    coalesce(r.utm_source, '') asc,
    coalesce(r.utm_campaign, '') asc,
    coalesce(r.utm_content, '') asc
  limit 200;
end $$;
revoke all on function public.admin_campaign_attribution(integer) from public, anon, authenticated;
grant execute on function public.admin_campaign_attribution(integer) to authenticated;

-- ---- #793: creator handles & immutable itinerary slugs ----

alter table public.profiles
  drop constraint if exists profiles_creator_handle_format;
alter table public.profiles
  add constraint profiles_creator_handle_format
  check (
    creator_handle is null
    or (char_length(creator_handle) between 3 and 30 and creator_handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
  );

create unique index if not exists idx_profiles_creator_handle_unique
  on public.profiles (lower(creator_handle))
  where creator_handle is not null;

alter table public.profile_cards
  drop constraint if exists profile_cards_creator_handle_format;
alter table public.profile_cards
  add constraint profile_cards_creator_handle_format
  check (
    creator_handle is null
    or (char_length(creator_handle) between 3 and 30 and creator_handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
  );

create unique index if not exists idx_profile_cards_creator_handle_unique
  on public.profile_cards (lower(creator_handle))
  where creator_handle is not null;

alter table public.published_itineraries
  drop constraint if exists published_itineraries_slug_format;
alter table public.published_itineraries
  add constraint published_itineraries_slug_format
  check (
    slug is null
    or (char_length(slug) between 1 and 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
  );

create or replace function public.is_reserved_creator_handle(p_handle text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(btrim(coalesce(p_handle, ''))) = any (array[
    'admin', 'api', 'app', 'about', 'auth', 'blog', 'c', 'creator',
    'creators', 'created', 'dmca', 'explore', 'faq', 'for-creators',
    'guide', 'guides', 'help', 'how-it-works', 'i', 'index', 'invite',
    'itineraries', 'itinerary', 'join', 'login', 'logout', 'mappls', 'me',
    'mytrips', 'new', 'official', 'privacy', 'profile', 'pub', 'purchases',
    'rankings', 'robots', 'root', 'settings', 'share', 'signup', 'sitemap',
    'staff', 'support', 'system', 'terms', 'trip', 'trips', 'updates',
    'user', 'users', 'www', 'yatraflow'
  ]);
$$;

create or replace function public.slugify_itinerary_title(p_title text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_raw text;
  v_sliced text;
  v_dash integer;
begin
  v_raw := lower(btrim(coalesce(p_title, '')));
  v_raw := regexp_replace(v_raw, '[''’]+', '', 'g');
  v_raw := regexp_replace(v_raw, '[^a-z0-9]+', '-', 'g');
  v_raw := regexp_replace(v_raw, '^-+|-+$', '', 'g');
  if v_raw = '' then
    return 'guide';
  end if;
  if char_length(v_raw) <= 72 then
    return v_raw;
  end if;
  v_sliced := substr(v_raw, 1, 72);
  v_dash := char_length(v_sliced) - strpos(reverse(v_sliced), '-') + 1;
  if strpos(v_sliced, '-') > 0 and v_dash >= 36 then
    v_sliced := substr(v_sliced, 1, v_dash - 1);
  end if;
  v_sliced := regexp_replace(v_sliced, '-+$', '', 'g');
  return coalesce(nullif(v_sliced, ''), 'guide');
end;
$$;

drop trigger if exists profiles_creator_handle_guard on public.profiles;
create or replace function public.guard_profile_creator_handle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_brand_id constant uuid := '2964a92e-d3cb-41a1-94b6-70459df089b1'::uuid;
begin
  if new.creator_handle is not null then
    new.creator_handle := nullif(lower(btrim(new.creator_handle)), '');
  end if;

  if tg_op = 'INSERT' or new.creator_handle is distinct from old.creator_handle then
    if new.creator_handle is not null then
      if not coalesce(new.is_creator, false) and new.id <> v_brand_id then
        raise exception 'creator_handle needs creator mode' using errcode = 'check_violation';
      end if;
      if char_length(new.creator_handle) < 3 or char_length(new.creator_handle) > 30
         or new.creator_handle !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
        raise exception 'invalid creator_handle format' using errcode = 'check_violation';
      end if;
      if public.is_reserved_creator_handle(new.creator_handle) and new.id <> v_brand_id then
        raise exception 'reserved creator_handle' using errcode = 'check_violation';
      end if;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_profile_creator_handle() from public, anon, authenticated;

create trigger profiles_creator_handle_guard
  before insert or update on public.profiles
  for each row execute function public.guard_profile_creator_handle();

drop trigger if exists publication_slug_guard on public.published_itineraries;
create or replace function public.guard_publication_slug()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and old.slug is not null and btrim(old.slug) <> '' then
    new.slug := old.slug;
    return new;
  end if;

  new.slug := public.slugify_itinerary_title(
    coalesce(nullif(btrim(new.slug), ''), new.title)
  );
  return new;
end;
$$;

revoke all on function public.guard_publication_slug() from public, anon, authenticated;

create trigger publication_slug_guard
  before insert or update on public.published_itineraries
  for each row execute function public.guard_publication_slug();

create or replace function public.get_public_profile_by_handle(p_handle text)
returns setof public.profile_cards
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(public.is_disabled(), false) then return; end if;
  return query select * from public.profile_cards c
    where c.creator_available = true
      and c.creator_handle is not null
      and lower(c.creator_handle) = lower(btrim(coalesce(p_handle, '')))
    limit 1;
end;
$$;

revoke all on function public.get_public_profile_by_handle(text) from public, anon, authenticated;
grant execute on function public.get_public_profile_by_handle(text) to anon, authenticated;

create or replace function public.set_creator_handle(p_handle text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_brand_id constant uuid := '2964a92e-d3cb-41a1-94b6-70459df089b1'::uuid;
  v_is_creator boolean;
  v_is_disabled boolean;
  v_clean text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Sign in first.');
  end if;

  select p.is_creator, p.is_disabled
    into v_is_creator, v_is_disabled
  from public.profiles p
  where p.id = v_uid;

  if not found or coalesce(v_is_disabled, false) then
    return jsonb_build_object('ok', false, 'error', 'Account is unavailable.');
  end if;

  if not coalesce(v_is_creator, false) and v_uid <> v_brand_id then
    return jsonb_build_object('ok', false, 'error', 'Enable creator mode before claiming a handle.');
  end if;

  v_clean := nullif(lower(btrim(coalesce(p_handle, ''))), '');
  if v_clean is null then
    return jsonb_build_object('ok', false, 'error', 'Enter a handle using 3 to 30 letters, numbers or hyphens.');
  end if;

  if char_length(v_clean) < 3 or char_length(v_clean) > 30
     or v_clean !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    return jsonb_build_object('ok', false, 'error', 'Use 3 to 30 lowercase letters, numbers or single hyphens.');
  end if;

  if public.is_reserved_creator_handle(v_clean) and v_uid <> v_brand_id then
    return jsonb_build_object('ok', false, 'error', 'That handle is reserved.');
  end if;

  begin
    update public.profiles
       set creator_handle = v_clean
     where id = v_uid;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'That handle is already taken.');
  end;

  return jsonb_build_object('ok', true, 'creator_handle', v_clean);
end;
$$;

revoke all on function public.set_creator_handle(text) from public, anon;
grant execute on function public.set_creator_handle(text) to authenticated;

commit;

-- Creator status is granted by an admin or an approved claim. (#1149)
create or replace function public.guard_profile_is_creator()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_creator is distinct from old.is_creator
     and not coalesce(public.is_admin(), false)
     and not (coalesce(current_setting('yatraflow.allow_creator_grant', true), '') = 'on'
       and coalesce(current_setting('role', true), '') = 'service_role') then
    raise exception 'creator mode is grant-only' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_is_creator() from public, anon, authenticated;

drop trigger if exists profiles_is_creator_guard on public.profiles;
create trigger profiles_is_creator_guard before update on public.profiles
for each row execute function public.guard_profile_is_creator();

create or replace function public.admin_set_creator(p_user_id uuid, p_is_creator boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only';
  end if;
  insert into public.admin_audit (actor_id, action, target_type, target_id, detail)
    values (auth.uid(), 'user.set_creator', 'user', p_user_id::text,
      jsonb_build_object('is_creator', p_is_creator));
  perform set_config('yatraflow.allow_creator_grant', 'on', true);
  update public.profiles set is_creator = p_is_creator where id = p_user_id;
  perform set_config('yatraflow.allow_creator_grant', 'off', true);
end;
$$;
revoke all on function public.admin_set_creator(uuid, boolean) from public, anon;
grant execute on function public.admin_set_creator(uuid, boolean) to authenticated;

create or replace function public.redeem_creator_claim(p_token_hash text, p_claimer_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_claim public.creator_profile_claims;
  v_claimer public.profiles;
begin
  select * into v_claim from public.creator_profile_claims where token_hash = p_token_hash for update;
  if not found then raise exception 'claim_not_found' using errcode = 'P0002'; end if;
  if v_claim.status = 'claimed' then raise exception 'claim_already_redeemed'; end if;
  if v_claim.status = 'revoked' then raise exception 'claim_revoked'; end if;
  if v_claim.status = 'expired' or v_claim.expires_at <= now() then raise exception 'claim_expired'; end if;
  if p_claimer_id = v_claim.shadow_profile_id or p_claimer_id = v_claim.created_by or public.is_creator_claim_shadow(p_claimer_id) then
    raise exception 'invalid_claimer';
  end if;
  select * into v_claimer from public.profiles where id = p_claimer_id for update;
  if not found or v_claimer.is_disabled then
    raise exception 'claimer_ineligible' using errcode = '42501';
  end if;
  perform public.lock_creator_claim_bundle(v_claim);

  -- The current owner-transfer trigger updates the access ledger, member
  -- projection, and invite version. The old shadow memberships then cascade.
  update public.trips set owner_id = p_claimer_id where id = any(v_claim.trip_ids);
  update public.suggestions set proposed_by = p_claimer_id
    where trip_id = any(v_claim.trip_ids) and proposed_by = v_claim.shadow_profile_id;
  update public.decisions set raised_by = p_claimer_id
    where trip_id = any(v_claim.trip_ids) and raised_by = v_claim.shadow_profile_id;
  update public.activity set actor_id = p_claimer_id
    where trip_id = any(v_claim.trip_ids) and actor_id = v_claim.shadow_profile_id;
  perform set_config('yatraflow.allow_creator_grant', 'on', true);
  update public.profiles set
    is_creator = true,
    name = case when nullif(btrim(name), '') is null or btrim(name) = 'Traveller' then v_claim.target_name else name end,
    avatar_url = case when nullif(btrim(avatar_url), '') is null then v_claim.target_avatar_url else avatar_url end,
    home_city = case when nullif(btrim(home_city), '') is null then v_claim.target_home_city else home_city end,
    creator_bio = case when nullif(btrim(creator_bio), '') is null then v_claim.target_bio else creator_bio end,
    social_links = case when public.safe_social_links(social_links) = '{}'::jsonb
      then v_claim.target_social_links else social_links end
  where id = p_claimer_id;
  perform set_config('yatraflow.allow_creator_grant', 'off', true);
  update public.creator_profile_claims set status = 'claimed', claimed_by = p_claimer_id, claimed_at = now()
    where id = v_claim.id;
  delete from auth.users where id = v_claim.shadow_profile_id;
  return jsonb_build_object('claim_id', v_claim.id, 'claimer_id', p_claimer_id,
    'shadow_profile_id', v_claim.shadow_profile_id, 'moved_trip_ids', v_claim.trip_ids);
end;
$$;
revoke all on function public.redeem_creator_claim(text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.redeem_creator_claim(text,uuid) to service_role;

-- Google Maps reservations are server-only.
-- Only the server may reserve a call. Keep the legacy Routes counter separate.
-- These caps are 80% of Google's India monthly free allowance
-- (Pro SKUs 35,000, Essentials SKUs 70,000).
with caps as (select 28000 as pro_cap, 56000 as essentials_cap)
insert into public.provider_quota_caps (sku, monthly_cap)
select sku, cap from caps cross join lateral (values
  ('maps_autocomplete', essentials_cap),
  ('maps_details_essentials', essentials_cap),
  ('maps_text_pro', pro_cap),
  ('maps_nearby_pro', pro_cap),
  ('maps_routes', essentials_cap)
) as limits(sku, cap)
on conflict (sku) do update
set monthly_cap = least(provider_quota_caps.monthly_cap, excluded.monthly_cap);

-- Match Google's free-tier reset (midnight US Pacific, including DST).
-- One conditional upsert preserves the cap under concurrent requests.
drop function if exists public.consume_provider_quota(text);
create or replace function public.consume_provider_quota(p_sku text)
returns boolean
language sql
security definer
set search_path = public
as $$
  with granted as (
    insert into public.provider_quota_usage as u (sku, month, used)
    select c.sku, date_trunc('month', clock_timestamp() at time zone 'America/Los_Angeles')::date, 1
    from public.provider_quota_caps as c
    where c.sku = p_sku and c.monthly_cap > 0
    on conflict (sku, month) do update
      set used = u.used + 1
      where u.used < (select c2.monthly_cap from public.provider_quota_caps as c2 where c2.sku = p_sku)
    returning true as ok
  )
  select coalesce((select ok from granted), false);
$$;

-- A prior app grants anon and authenticated access on the legacy Routes RPC.
-- Restrict it only when the proxy cutover is ready. Old apps fall back to OSRM.
revoke all on function public.consume_provider_quota(text) from public, anon, authenticated;
grant execute on function public.consume_provider_quota(text) to service_role;

-- Per-user reservations limit one account before the shared SKU reservation.
create table if not exists public.google_maps_user_daily_usage (
  user_id uuid not null, day date not null, used integer not null,
  primary key (user_id, day)
);
alter table public.google_maps_user_daily_usage enable row level security;
revoke all on public.google_maps_user_daily_usage from public, anon, authenticated;
drop function if exists public.consume_google_maps_user_quota(uuid, integer);
create or replace function public.consume_google_maps_user_quota(p_user_id uuid, p_limit integer)
returns boolean language sql security definer set search_path = '' as $$
  with granted as (
    insert into public.google_maps_user_daily_usage as u (user_id, day, used)
    select p_user_id, (clock_timestamp() at time zone 'UTC')::date, 1
    where p_user_id is not null and p_limit > 0
    on conflict (user_id, day) do update set used = u.used + 1
      where u.used < p_limit
    returning true as ok
  )
  select coalesce((select ok from granted), false);
$$;
revoke all on function public.consume_google_maps_user_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_google_maps_user_quota(uuid, integer) to service_role;

-- Ola Maps routes SKU cap for /api/ola-routes (#791).
insert into public.provider_quota_caps (sku, monthly_cap)
values ('ola_routes', 90000)
on conflict (sku) do update
set monthly_cap = least(provider_quota_caps.monthly_cap, excluded.monthly_cap);

-- #1175, #1177: a creator handle stays with its owner after a rename or a
-- claim. A released handle is reserved to the profile that released it.
--
-- Safe to re-run (idempotent DDL, guarded triggers and function replaces).
-- Also mirrored into supabase/schema.sql for fresh bootstrap parity.

-- ---------- 1. Released handle reservations ----------

create table if not exists public.released_creator_handles (
  handle text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  released_at timestamptz not null default now()
);

alter table public.released_creator_handles
  drop constraint if exists released_creator_handles_handle_lower;
alter table public.released_creator_handles
  add constraint released_creator_handles_handle_lower
  check (handle = lower(btrim(handle)));

create index if not exists idx_released_creator_handles_user
  on public.released_creator_handles (user_id);

alter table public.released_creator_handles enable row level security;
revoke all on public.released_creator_handles from public, anon, authenticated;

-- ---------- 2. Guard: reserve a released handle to its owner ----------

drop trigger if exists profiles_creator_handle_guard on public.profiles;
create or replace function public.guard_profile_creator_handle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_brand_id constant uuid := '2964a92e-d3cb-41a1-94b6-70459df089b1'::uuid;
  v_released_by uuid;
  v_old_handle text;
  v_new_handle text;
  v_handle text;
  v_handles text[];
begin
  if new.creator_handle is not null then
    new.creator_handle := nullif(lower(btrim(new.creator_handle)), '');
  end if;

  if tg_op = 'INSERT' or new.creator_handle is distinct from old.creator_handle then
    if tg_op = 'UPDATE' then
      v_old_handle := nullif(lower(btrim(old.creator_handle)), '');
    end if;
    v_new_handle := new.creator_handle;

    -- Lock every handle this change touches, in sorted order. A rename locks
    -- its old and new handle; a set locks the target. Two transactions that
    -- touch the same pair always request the locks in the same order, so they
    -- cannot deadlock on the unique index (40P01).
    select array_agg(h order by h) into v_handles
      from (select distinct h from unnest(array[v_old_handle, v_new_handle]) as h
             where h is not null) s;
    foreach v_handle in array coalesce(v_handles, '{}') loop
      perform pg_advisory_xact_lock(hashtext('creator_handle:' || v_handle));
    end loop;

    -- A rename releases the old handle to its owner, who may take it back.
    if tg_op = 'UPDATE' then
      if old.creator_handle is not null then
        insert into public.released_creator_handles (handle, user_id)
        values (lower(btrim(old.creator_handle)), old.id)
        on conflict (handle) do nothing;
      end if;
    end if;

    if new.creator_handle is not null then
      if not coalesce(new.is_creator, false) and new.id <> v_brand_id then
        raise exception 'creator_handle needs creator mode' using errcode = 'check_violation';
      end if;
      if char_length(new.creator_handle) < 3 or char_length(new.creator_handle) > 30
         or new.creator_handle !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
        raise exception 'invalid creator_handle format' using errcode = 'check_violation';
      end if;
      if public.is_reserved_creator_handle(new.creator_handle) and new.id <> v_brand_id then
        raise exception 'reserved creator_handle' using errcode = 'check_violation';
      end if;

      select r.user_id into v_released_by
      from public.released_creator_handles r
      where r.handle = new.creator_handle;

      if found then
        if v_released_by <> new.id then
          raise exception 'creator_handle is reserved after release' using errcode = 'check_violation';
        end if;
        delete from public.released_creator_handles where handle = new.creator_handle;
      end if;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_profile_creator_handle() from public, anon, authenticated;

create trigger profiles_creator_handle_guard
  before insert or update on public.profiles
  for each row execute function public.guard_profile_creator_handle();

-- ---------- 3. Claim moves the shadow handle to the claimer (#1177) ----------

create or replace function public.redeem_creator_claim(p_token_hash text, p_claimer_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_claim public.creator_profile_claims;
  v_claimer public.profiles;
  v_shadow_handle text;
begin
  select * into v_claim from public.creator_profile_claims where token_hash = p_token_hash for update;
  if not found then raise exception 'claim_not_found' using errcode = 'P0002'; end if;
  if v_claim.status = 'claimed' then raise exception 'claim_already_redeemed'; end if;
  if v_claim.status = 'revoked' then raise exception 'claim_revoked'; end if;
  if v_claim.status = 'expired' or v_claim.expires_at <= now() then raise exception 'claim_expired'; end if;
  if p_claimer_id = v_claim.shadow_profile_id or p_claimer_id = v_claim.created_by or public.is_creator_claim_shadow(p_claimer_id) then
    raise exception 'invalid_claimer';
  end if;
  select * into v_claimer from public.profiles where id = p_claimer_id for update;
  if not found or v_claimer.is_disabled then
    raise exception 'claimer_ineligible' using errcode = '42501';
  end if;
  perform public.lock_creator_claim_bundle(v_claim);

  -- The current owner-transfer trigger updates the access ledger, member
  -- projection, and invite version. The old shadow memberships then cascade.
  update public.trips set owner_id = p_claimer_id where id = any(v_claim.trip_ids);
  update public.suggestions set proposed_by = p_claimer_id
    where trip_id = any(v_claim.trip_ids) and proposed_by = v_claim.shadow_profile_id;
  update public.decisions set raised_by = p_claimer_id
    where trip_id = any(v_claim.trip_ids) and raised_by = v_claim.shadow_profile_id;
  update public.activity set actor_id = p_claimer_id
    where trip_id = any(v_claim.trip_ids) and actor_id = v_claim.shadow_profile_id;
  perform set_config('yatraflow.allow_creator_grant', 'on', true);
  update public.profiles set
    is_creator = true,
    name = case when nullif(btrim(name), '') is null or btrim(name) = 'Traveller' then v_claim.target_name else name end,
    avatar_url = case when nullif(btrim(avatar_url), '') is null then v_claim.target_avatar_url else avatar_url end,
    home_city = case when nullif(btrim(home_city), '') is null then v_claim.target_home_city else home_city end,
    creator_bio = case when nullif(btrim(creator_bio), '') is null then v_claim.target_bio else creator_bio end,
    social_links = case when public.safe_social_links(social_links) = '{}'::jsonb
      then v_claim.target_social_links else social_links end
  where id = p_claimer_id;
  perform set_config('yatraflow.allow_creator_grant', 'off', true);
  update public.creator_profile_claims set status = 'claimed', claimed_by = p_claimer_id, claimed_at = now()
    where id = v_claim.id;

  -- Move the handle in this transaction, before the shadow user is deleted,
  -- so the unique index never sees a gap and old /creators/<handle> links keep
  -- their page. The claimer keeps a handle that they already hold.
  select nullif(lower(btrim(p.creator_handle)), '')
    into v_shadow_handle
  from public.profiles p
  where p.id = v_claim.shadow_profile_id
  for update;

  if v_shadow_handle is not null then
    -- Same per-handle lock as the guard, taken before the move, so a racing
    -- set or rename cannot slip in between the read and the writes.
    perform pg_advisory_xact_lock(hashtext('creator_handle:' || v_shadow_handle));
    update public.profiles set creator_handle = null where id = v_claim.shadow_profile_id;
    update public.profile_cards set creator_handle = null where id = v_claim.shadow_profile_id;
  end if;

  -- Released handles of the shadow stay reserved for the claimer.
  update public.released_creator_handles
     set user_id = p_claimer_id
   where user_id = v_claim.shadow_profile_id;

  if v_shadow_handle is not null and v_claimer.creator_handle is null then
    update public.profiles set creator_handle = v_shadow_handle where id = p_claimer_id;
    update public.profile_cards set creator_handle = v_shadow_handle where id = p_claimer_id;
  end if;

  delete from auth.users where id = v_claim.shadow_profile_id;
  return jsonb_build_object('claim_id', v_claim.id, 'claimer_id', p_claimer_id,
    'shadow_profile_id', v_claim.shadow_profile_id, 'moved_trip_ids', v_claim.trip_ids);
end;
$$;
revoke all on function public.redeem_creator_claim(text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.redeem_creator_claim(text,uuid) to service_role;

-- ---------- 4. A released handle reads as taken, not as a retry (#1175) ----------

create or replace function public.set_creator_handle(p_handle text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_brand_id constant uuid := '2964a92e-d3cb-41a1-94b6-70459df089b1'::uuid;
  v_is_creator boolean;
  v_is_disabled boolean;
  v_clean text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Sign in first.');
  end if;

  select p.is_creator, p.is_disabled
    into v_is_creator, v_is_disabled
  from public.profiles p
  where p.id = v_uid;

  if not found or coalesce(v_is_disabled, false) then
    return jsonb_build_object('ok', false, 'error', 'Account is unavailable.');
  end if;

  if not coalesce(v_is_creator, false) and v_uid <> v_brand_id then
    return jsonb_build_object('ok', false, 'error', 'Enable creator mode before claiming a handle.');
  end if;

  v_clean := nullif(lower(btrim(coalesce(p_handle, ''))), '');
  if v_clean is null then
    return jsonb_build_object('ok', false, 'error', 'Enter a handle using 3 to 30 letters, numbers or hyphens.');
  end if;

  if char_length(v_clean) < 3 or char_length(v_clean) > 30
     or v_clean !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    return jsonb_build_object('ok', false, 'error', 'Use 3 to 30 lowercase letters, numbers or single hyphens.');
  end if;

  if public.is_reserved_creator_handle(v_clean) and v_uid <> v_brand_id then
    return jsonb_build_object('ok', false, 'error', 'That handle is reserved.');
  end if;

  begin
    update public.profiles
       set creator_handle = v_clean
     where id = v_uid;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'That handle is already taken.');
    when check_violation then
      if sqlerrm like '%reserved after release%' then
        return jsonb_build_object('ok', false, 'error', 'That handle is already taken.');
      end if;
      raise;
  end;

  return jsonb_build_object('ok', true, 'creator_handle', v_clean);
end;
$$;

revoke all on function public.set_creator_handle(text) from public, anon;
grant execute on function public.set_creator_handle(text) to authenticated;

-- #1145: record which privacy policy a user accepted, and when.
--
-- The version is the policy's "Last updated" date. It has one source:
-- PRIVACY_POLICY_VERSION in src/lib/privacyContent.ts. Email signup sends it as
-- auth metadata, so the new-user trigger copies it with the server time. Google
-- sign-in cannot carry metadata, so the app records it after sign-in through
-- record_privacy_consent(). The guard trigger refuses a direct write of the two
-- columns, so a user cannot claim a consent time of their own choosing.
--
-- Safe to re-run (idempotent DDL, guarded triggers and function replaces).
-- Also mirrored into supabase/schema.sql for fresh bootstrap parity.

-- ---------- 1. The two columns ----------

alter table public.profiles add column if not exists privacy_policy_version text;
alter table public.profiles add column if not exists privacy_consented_at timestamptz;

-- ---------- 2. The signup trigger records the metadata version ----------

-- The latest definition (supabase/schema.sql) with the two consent columns only.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v text := new.raw_user_meta_data ->> 'privacy_policy_version';
begin
  insert into public.profiles (id, email, name, avatar_url, home_city, languages, travel_styles, privacy_policy_version, privacy_consented_at)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, ''), '@', 1), 'Traveller'),
    new.raw_user_meta_data ->> 'avatar_url',
    new.raw_user_meta_data ->> 'home_city',
    coalesce(new.raw_user_meta_data -> 'languages', '["en"]'::jsonb),
    coalesce(new.raw_user_meta_data -> 'travel_styles', '["balanced"]'::jsonb),
    case when v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then v end,
    case when v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then now() end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- A trigger function is not API surface (20261201_trigger_fn_grant_lockdown.sql).
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ---------- 3. Guard: only the RPC below may write the two columns ----------

create or replace function public.guard_profile_privacy_consent()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.privacy_policy_version is distinct from old.privacy_policy_version
      or new.privacy_consented_at is distinct from old.privacy_consented_at)
     and coalesce(current_setting('yatraflow.privacy_consent_write', true), '') <> 'on' then
    raise exception 'privacy consent is recorded by record_privacy_consent'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_privacy_consent() from public, anon, authenticated;

drop trigger if exists profiles_privacy_consent_guard on public.profiles;
create trigger profiles_privacy_consent_guard
  before update of privacy_policy_version, privacy_consented_at on public.profiles
  for each row execute function public.guard_profile_privacy_consent();

-- ---------- 4. The one write path: the server stamps the time ----------

create or replace function public.record_privacy_consent(p_version text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(public.is_disabled(), false) then
    raise exception 'account disabled' using errcode = 'insufficient_privilege';
  end if;
  if p_version is null or p_version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'invalid privacy policy version' using errcode = '22023';
  end if;
  perform set_config('yatraflow.privacy_consent_write', 'on', true);
  -- Only a brand-new account (created in the last 15 minutes) gets a record, once. Existing users stay null.
  update public.profiles
     set privacy_policy_version = p_version,
         privacy_consented_at = now()
   where id = auth.uid()
     and privacy_policy_version is null
     and exists (select 1 from auth.users u where u.id = auth.uid() and u.created_at >= now() - interval '15 minutes');
  perform set_config('yatraflow.privacy_consent_write', 'off', true);
end;
$$;
revoke all on function public.record_privacy_consent(text) from public, anon;
grant execute on function public.record_privacy_consent(text) to authenticated;

-- #1197: explicit privacy-policy acceptance for existing accounts.
--
-- record_privacy_consent() stays the path for new accounts: the signup trigger
-- and the first profile read record it once, inside 15 minutes of signup.
-- Existing accounts with no recorded version accept through this function, so
-- the user's own action is the record. The guard trigger refuses a direct write
-- of the two columns; this function sets the same transaction flag to write
-- them, and the server stamps the time.
--
-- The version must equal the one published policy version below. A policy
-- change ships a new migration that replaces this function.
--
-- Safe to re-run (function replace and grants only).
-- Also mirrored into supabase/schema.sql for fresh bootstrap parity.

create or replace function public.accept_privacy_policy(p_version text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(public.is_disabled(), false) then
    raise exception 'account disabled' using errcode = 'insufficient_privilege';
  end if;
  -- This literal is the one published policy version. It must equal
  -- PRIVACY_POLICY_VERSION in src/lib/privacyConsent.ts. A policy change ships
  -- a new migration that replaces this function. A test pins the two together.
  if p_version is distinct from '2026-12-14' then
    raise exception 'invalid privacy policy version' using errcode = '22023';
  end if;
  perform set_config('yatraflow.privacy_consent_write', 'on', true);
  update public.profiles
     set privacy_policy_version = p_version,
         privacy_consented_at = now()
   where id = auth.uid()
     and not is_disabled
     and (privacy_policy_version is null or privacy_policy_version < p_version);
  perform set_config('yatraflow.privacy_consent_write', 'off', true);
  if not exists (select 1 from public.profiles where id = auth.uid() and privacy_policy_version >= p_version) then
    raise exception 'privacy consent not recorded' using errcode = 'insufficient_privilege';
  end if;
end;
$$;
revoke all on function public.accept_privacy_policy(text) from public, anon, authenticated, service_role;
grant execute on function public.accept_privacy_policy(text) to authenticated;

-- The privacy policy of 26 December 2026 adds product update emails.
--
-- accept_privacy_policy() takes the published version. It also takes the one
-- before it, because an installed Android app still sends that one. A write
-- never moves a newer record back.
--
-- Run this before the app that sends the new version reaches users.
--
-- Safe to re-run (function replace and grants only).
-- Also mirrored into supabase/schema.sql for fresh bootstrap parity.

create or replace function public.accept_privacy_policy(p_version text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(public.is_disabled(), false) then
    raise exception 'account disabled' using errcode = 'insufficient_privilege';
  end if;
  -- The first literal is the published policy version. It must equal
  -- PRIVACY_POLICY_VERSION in src/lib/privacyConsent.ts. A policy change ships
  -- a new migration that replaces this function. A test pins the two together.
  -- "is distinct from" also refuses null, which "not in" would let through.
  if p_version is distinct from '2026-12-26' and p_version is distinct from '2026-12-14' then
    raise exception 'invalid privacy policy version' using errcode = '22023';
  end if;
  perform set_config('yatraflow.privacy_consent_write', 'on', true);
  update public.profiles
     set privacy_policy_version = p_version,
         privacy_consented_at = now()
   where id = auth.uid()
     and not is_disabled
     and (privacy_policy_version is null or privacy_policy_version < p_version);
  perform set_config('yatraflow.privacy_consent_write', 'off', true);
  if not exists (select 1 from public.profiles where id = auth.uid() and privacy_policy_version >= p_version) then
    raise exception 'privacy consent not recorded' using errcode = 'insufficient_privilege';
  end if;
end;
$$;
revoke all on function public.accept_privacy_policy(text) from public, anon, authenticated, service_role;
grant execute on function public.accept_privacy_policy(text) to authenticated;

-- Apply before the app sends the 31 December 2026 policy version.
-- Older clients can still accept their version. Never move a record back.
create or replace function public.accept_privacy_policy(p_version text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(public.is_disabled(), false) then
    raise exception 'account disabled' using errcode = 'insufficient_privilege';
  end if;
  -- The first literal is the published policy version. It must equal
  -- PRIVACY_POLICY_VERSION in src/lib/privacyConsent.ts. A policy change ships
  -- a new migration that replaces this function. A test pins the two together.
  -- "is distinct from" also refuses null, which "not in" would let through.
  if p_version is distinct from '2026-12-31' and p_version is distinct from '2026-12-26' and p_version is distinct from '2026-12-14' then
    raise exception 'invalid privacy policy version' using errcode = '22023';
  end if;
  perform set_config('yatraflow.privacy_consent_write', 'on', true);
  update public.profiles
     set privacy_policy_version = p_version,
         privacy_consented_at = now()
   where id = auth.uid()
     and not is_disabled
     and (privacy_policy_version is null or privacy_policy_version < p_version);
  perform set_config('yatraflow.privacy_consent_write', 'off', true);
  if not exists (select 1 from public.profiles where id = auth.uid() and privacy_policy_version >= p_version) then
    raise exception 'privacy consent not recorded' using errcode = 'insufficient_privilege';
  end if;
end;
$$;
revoke all on function public.accept_privacy_policy(text) from public, anon, authenticated, service_role;
grant execute on function public.accept_privacy_policy(text) to authenticated;

-- ============================================================
-- 20261210_account_deletion.sql
-- Self-serve account deletion, database part (J6, #1142, #1143).
--
-- Option A:
--   No sales: delete the auth user. The cascade removes every owned row.
--     Paid orders survive with a null buyer (#1143).
--   With sales: scrub the profile, delete every other owned row, keep only
--     the sold trips, their sold publications and the order rows.
--
-- This changes no money foreign key and no money guard.
-- purchase_orders.pub_id and entitlements.pub_id stay RESTRICT.
-- trips_owner_id_immutable stays intact.
--
-- The server route verifies the bearer token and the typed confirmation, then
-- calls delete_my_account with the verified user id. Only service_role may
-- call it. For a scrubbed seller the route then bans the auth user and
-- rotates its email. A deleted user has no auth row left to ban.
--
-- Idempotent. Run in the Supabase SQL editor after a Gate review.
-- ============================================================

-- ---------------------------------------------- 1. the deletion record
-- No foreign key to users or profiles: the row must outlive both.
-- It keeps the email, counts and dates the privacy policy promises.
create table if not exists public.account_deletions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique,
  email text not null,
  outcome text not null check (outcome in ('deleted', 'scrubbed')),
  retained boolean not null,
  trips_deleted integer not null default 0,
  trips_kept integer not null default 0,
  publications_deleted integer not null default 0,
  publications_kept integer not null default 0,
  orders_kept integer not null default 0,
  deleted_at timestamptz not null default now(),
  keep_until date not null default ((now() + interval '8 years')::date)
);

alter table public.account_deletions enable row level security;
-- Supabase grants service_role everything on a new table. Take it back, so the
-- route cannot edit or delete a record. The function is security definer.
revoke all on public.account_deletions from public, anon, authenticated, service_role;
grant select on public.account_deletions to service_role;

-- ---------------------------------------------- 2. the RPC
create or replace function public.delete_my_account(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_found boolean;
  v_sold text[];
  v_keep uuid[];
  v_money text := 'false';
  v_trips_total integer := 0;
  v_pubs_total integer := 0;
  v_trips_deleted integer := 0;
  v_pubs_deleted integer := 0;
  v_orders_kept integer := 0;
  v_pair text[];
  v_table text;
begin
  if p_user_id is null then
    return 'not_found';
  end if;

  -- Lock the profile first. Quota and payment grants use the same lock order.
  select p.email into v_email from public.profiles p where p.id = p_user_id for update;
  v_found := found;

  if exists (select 1 from public.account_deletions d where d.user_id = p_user_id) then
    return 'already_deleted';
  end if;
  if not v_found then
    return 'not_found';
  end if;

  if exists (
    select 1 from auth.users u
    where u.id = p_user_id and u.raw_app_meta_data ->> 'role' = 'masteradmin'
  ) then
    return 'refused_admin';
  end if;
  if to_regclass('public.approved_sellers') is not null then
    execute 'select exists (select 1 from public.approved_sellers s where s.user_id = $1)'
      into v_found using p_user_id;
    if v_found then
      return 'refused_approved_seller';
    end if;
  end if;

  -- Lock the user's plans, so none can sell between the check and the delete.
  perform 1 from public.published_itineraries p where p.creator_id = p_user_id for update;

  -- Money check. Any order or grant row blocks a publication delete, whatever
  -- its status, so any such row counts as a sale.
  if to_regclass('public.purchase_orders') is not null then
    v_money := 'exists (select 1 from public.purchase_orders o where o.pub_id = p.id)';
  end if;
  if to_regclass('public.entitlements') is not null then
    v_money := v_money || ' or exists (select 1 from public.entitlements e where e.pub_id = p.id)';
  end if;

  select count(*) into v_trips_total from public.trips t where t.owner_id = p_user_id;
  select count(*) into v_pubs_total from public.published_itineraries p where p.creator_id = p_user_id;

  execute 'select coalesce(array_agg(p.id), ''{}''::text[]) from public.published_itineraries p'
    || ' where p.creator_id = $1 and (' || v_money || ')'
    into v_sold using p_user_id;

  -- Keep a trip when any publication on it holds money, whoever made it. A
  -- trip handed over before it sold can carry a sold plan of another creator.
  execute 'select coalesce(array_agg(t.id), ''{}''::uuid[]) from public.trips t'
    || ' where t.owner_id = $1 and exists ('
    || 'select 1 from public.published_itineraries p where p.trip_id = t.id and (' || v_money || '))'
    into v_keep using p_user_id;

  -- Rows with no foreign key. The cascade cannot reach them.
  -- A table that a build lacks is skipped.
  foreach v_pair slice 1 in array array[
    array['public.google_maps_user_daily_usage', 'user_id'],
    array['public.collab_commands', 'actor_id']
  ] loop
    v_table := v_pair[1];
    if to_regclass(v_table) is not null then
      execute format('delete from %s where %I = $1', v_table, v_pair[2]) using p_user_id;
    end if;
  end loop;

  -- Claim rows contain profile details. Remove rows this user claimed or
  -- represents in both deletion outcomes, and unlink rows they only created.
  if to_regclass('public.creator_profile_claims') is not null then
    delete from public.creator_profile_claims c
      where c.claimed_by = p_user_id or c.shadow_profile_id = p_user_id;
    update public.creator_profile_claims c set created_by = null where c.created_by = p_user_id;
  end if;

  -- ---------------------------------------------- no sales: delete outright
  if coalesce(array_length(v_sold, 1), 0) = 0 and coalesce(array_length(v_keep, 1), 0) = 0 then
    insert into public.account_deletions
      (user_id, email, outcome, retained, trips_deleted, publications_deleted)
    values (p_user_id, v_email, 'deleted', false, v_trips_total, v_pubs_total);

    -- auth.users -> profiles -> every owned row (schema cascade).
    delete from auth.users where id = p_user_id;
    return 'deleted';
  end if;

  -- ---------------------------------------------- with sales: scrub and trim
  -- Unsold publications go first, including those on a kept trip.
  delete from public.published_itineraries p
    where p.creator_id = p_user_id and p.id <> all (v_sold);
  get diagnostics v_pubs_deleted = row_count;

  delete from public.trips t where t.owner_id = p_user_id and t.id <> all (v_keep);
  get diagnostics v_trips_deleted = row_count;

  -- A kept trip has no owner now. Close the door: no invite link, and nobody
  -- else left to edit the plan that buyers paid for. The visibility stays.
  -- The access owner_id stays as it is. The user's own rows go in the loop below.
  perform 1 from public.trips t where t.id = any (v_keep) order by t.id for update;
  update public.trips t set invite_code = null where t.id = any (v_keep) and t.invite_code is not null;
  delete from public.trip_members m where m.trip_id = any (v_keep) and m.user_id <> p_user_id;
  delete from public.trip_member_access a where a.trip_id = any (v_keep) and a.user_id <> p_user_id;
  delete from public.trip_join_requests j where j.trip_id = any (v_keep) and j.user_id <> p_user_id;

  -- Restore snapshots hold copies of the user's rows. The trip delete may
  -- add one, so this runs after it. Same test as the profile delete trigger.
  delete from public.trip_contribution_restore_events e
    where e.owner_id = p_user_id
      or position(p_user_id::text in e.suggestions::text) > 0
      or position(p_user_id::text in e.decisions::text) > 0
      or position(p_user_id::text in e.activity::text) > 0
      or position(p_user_id::text in e.notifications::text) > 0;

  -- Rows the user owns or wrote: delete. Each pair is table, column.
  -- A table that a build lacks is skipped.
  foreach v_pair slice 1 in array array[
    array['public.suggestions', 'proposed_by'],
    array['public.decisions', 'raised_by'],
    array['public.activity', 'actor_id'],
    array['public.notifications', 'user_id'],
    array['public.user_dna', 'user_id'],
    array['public.trip_members', 'user_id'],
    array['public.crew_preferences', 'user_id'],
    array['public.trip_member_access', 'user_id'],
    array['public.admin_audit', 'actor_id'],
    array['public.creator_referral_links', 'creator_id'],
    array['public.creator_page_events', 'creator_id'],
    array['public.creator_follows', 'follower'],
    array['public.creator_follows', 'creator'],
    array['public.creator_posts', 'creator'],
    array['public.trip_join_requests', 'user_id'],
    array['public.profile_attribution', 'user_id']
  ] loop
    v_table := v_pair[1];
    if to_regclass(v_table) is not null then
      execute format('delete from %s where %I = $1', v_table, v_pair[2]) using p_user_id;
    end if;
  end loop;

  -- Rows that only point at the user: unlink. Orders and grants keep their
  -- money facts. A buyer link is not one of them.
  foreach v_pair slice 1 in array array[
    array['public.create_funnel_events', 'user_id'],
    array['public.purchase_orders', 'user_id'],
    array['public.entitlements', 'user_id']
  ] loop
    v_table := v_pair[1];
    if to_regclass(v_table) is not null then
      execute format('update %s set %I = null where %I = $1', v_table, v_pair[2], v_pair[2])
        using p_user_id;
    end if;
  end loop;

  -- Scrub the profile. The profile row stays: the sold publications and the
  -- orders still point at it. The profile card follows by trigger.
  -- The creator flag is grant-only. This is the service role clearing it.
  perform set_config('yatraflow.allow_creator_grant', 'on', true);
  update public.profiles p set
    email = 'deleted-' || p_user_id::text || '@deleted.invalid',
    name = 'Deleted account',
    avatar_url = null,
    home_city = null,
    languages = '["en"]'::jsonb,
    travel_styles = '["balanced"]'::jsonb,
    is_creator = false,
    creator_bio = null,
    creator_handle = null,
    social_links = null,
    is_disabled = true,
    demo_seeded_at = null,
    featured_pub_id = null,
    planning_notes = null
  where p.id = p_user_id;
  perform set_config('yatraflow.allow_creator_grant', 'off', true);

  -- The handle clear reserves the handle to this user. Free it.
  if to_regclass('public.released_creator_handles') is not null then
    delete from public.released_creator_handles r where r.user_id = p_user_id;
  end if;

  if to_regclass('public.purchase_orders') is not null then
    execute 'select count(*) from public.purchase_orders o where o.pub_id = any ($1)'
      into v_orders_kept using v_sold;
  end if;

  insert into public.account_deletions
    (user_id, email, outcome, retained, trips_deleted, trips_kept,
     publications_deleted, publications_kept, orders_kept)
  values (p_user_id, v_email, 'scrubbed', true, v_trips_deleted, coalesce(array_length(v_keep, 1), 0),
    v_pubs_deleted, coalesce(array_length(v_sold, 1), 0), v_orders_kept);

  return 'scrubbed';
end;
$$;

revoke all on function public.delete_my_account(uuid) from public, anon, authenticated;
grant execute on function public.delete_my_account(uuid) to service_role;

-- Lock the buyer profile before the order. Deletion takes the same lock before
-- clearing the buyer link, so an in-flight claim completes or is refused.
create or replace function public.claim_paid_order(p_razorpay_order_id text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_ent uuid;
  v_unpublished bigint;
  v_refused text;
  v_profile uuid;
begin
  select p.id into v_profile from public.profiles p
    where p.id = auth.uid()
    for key share;
  if not found then
    v_refused := 'buyer account is unavailable';
  elsif exists (select 1 from public.account_deletions d where d.user_id = auth.uid()) then
    v_refused := 'buyer account is unavailable';
  end if;

  if v_refused is null then
    select * into v_order from public.purchase_orders
      where razorpay_order_id = p_razorpay_order_id
      for update;

    if not found then
      v_refused := 'no such order';
    elsif v_order.user_id is null then
      v_refused := 'order buyer no longer exists';
    elsif v_order.user_id <> auth.uid() then
      v_refused := 'order belongs to another user';
    elsif v_order.status <> 'paid' then
      v_refused := 'order is not paid (status ' || v_order.status || ')';
    elsif v_order.refunded_paise >= v_order.amount_inr * 100 then
      v_refused := 'order is fully refunded';
    else
      select p.unpublished_at into v_unpublished
        from public.published_itineraries p
        where p.id = v_order.pub_id;
      if v_unpublished is not null
        and (extract(epoch from v_order.created_at) * 1000)::bigint > v_unpublished then
        v_refused := 'publication withdrawn before this order was created';
      end if;
    end if;
  end if;

  if v_refused is not null then
    raise log 'claim_paid_order refused (%, order %): %',
      v_refused, p_razorpay_order_id, coalesce(auth.uid()::text, 'anonymous');
    raise exception 'claim refused';
  end if;

  insert into public.entitlements (user_id, pub_id, order_id, amount_paid_inr)
  values (v_order.user_id, v_order.pub_id, v_order.id, v_order.price_snapshot_inr)
  on conflict (user_id, pub_id) do nothing
  returning id into v_ent;

  return v_ent;
end;
$$;
revoke all on function public.claim_paid_order(text) from public, anon;
grant execute on function public.claim_paid_order(text) to authenticated;

-- The webhook also locks the buyer before it locks an order. A deleted buyer
-- cannot receive an entitlement from a delayed webhook.
create or replace function public.grant_paid_order(p_razorpay_order_id text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
  v_unpublished bigint;
  v_ent uuid;
  v_buyer uuid;
  v_profile_locked boolean := false;
begin
  select o.user_id into v_buyer from public.purchase_orders o
    where o.razorpay_order_id = p_razorpay_order_id;
  if not found then
    return 'unknown-order';
  end if;
  if v_buyer is not null then
    perform 1 from public.profiles p
      where p.id = v_buyer
      for key share;
    v_profile_locked := found;
  end if;
  if not v_profile_locked or exists (
    select 1 from public.account_deletions d where d.user_id = v_buyer
  ) then
    v_profile_locked := false;
  end if;

  select * into v_order from public.purchase_orders
    where razorpay_order_id = p_razorpay_order_id
    for update;
  if not found then
    return 'unknown-order';
  end if;
  if v_order.status <> 'paid'
    or v_order.refunded_paise >= (v_order.amount_inr * 100) then
    return 'not-paid';
  end if;
  if v_order.user_id is null or not v_profile_locked or v_order.user_id <> v_buyer then
    return 'buyer-missing';
  end if;

  select p.unpublished_at into v_unpublished
    from public.published_itineraries p
    where p.id = v_order.pub_id;
  if v_unpublished is not null
    and (extract(epoch from v_order.created_at) * 1000)::bigint > v_unpublished then
    return 'withdrawn';
  end if;

  insert into public.entitlements (user_id, pub_id, order_id, amount_paid_inr)
  values (v_order.user_id, v_order.pub_id, v_order.id, v_order.price_snapshot_inr)
  on conflict (user_id, pub_id) do nothing
  returning id into v_ent;

  if v_ent is null then
    return 'already-granted';
  end if;
  return 'granted';
end;
$$;
revoke all on function public.grant_paid_order(text) from public, anon, authenticated;
grant execute on function public.grant_paid_order(text) to service_role;

-- Serialize invite requests with kept-trip cleanup. After a wait, PostgreSQL
-- rechecks the invite predicate against the locked trip row.
create or replace function public.request_trip_join(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_trip public.trips;
  v_access public.trip_member_access;
  v_link text;
  v_id uuid;
begin
  if v_actor is null or public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode = '42501';
  end if;

  select t.* into v_trip
  from public.trips t
  where upper(t.invite_code) = upper(trim(p_code))
    and t.deleted_at is null
  limit 1
  for update;
  if v_trip.id is null then
    raise exception 'Invite is unavailable.' using errcode = '42501';
  end if;
  if v_trip.owner_id = v_actor then
    raise exception 'You already own this trip.' using errcode = '42501';
  end if;
  if exists (select 1 from public.trip_members m where m.trip_id = v_trip.id and m.user_id = v_actor) then
    raise exception 'You are already a member of this trip.' using errcode = '42501';
  end if;

  select a.* into v_access
  from public.trip_member_access a
  where a.trip_id = v_trip.id and a.user_id = v_actor;
  if v_access.state = 'removed' or (v_access.owner_id is not null and v_access.owner_id <> v_trip.owner_id) then
    raise exception 'Ask the owner to restore your access.' using errcode = '42501';
  end if;

  v_link := coalesce((select r.role from public.trip_invite_role r where r.trip_id = v_trip.id), 'editor');

  insert into public.trip_join_requests (trip_id, user_id, role, status, decided_at)
    values (v_trip.id, v_actor, v_link, 'pending', null)
  on conflict (trip_id, user_id) do update
    set role = excluded.role, status = 'pending', decided_at = null
  returning id into v_id;

  return v_id;
end;
$$;
revoke all on function public.request_trip_join(text) from public, anon;
grant execute on function public.request_trip_join(text) to authenticated;

-- Lock the live profile before incrementing a per-user quota. Deletion holds
-- the same lock before clearing usage, so a stale token cannot recreate a row.
create or replace function public.consume_google_maps_user_quota(p_user_id uuid, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enabled_user uuid;
begin
  if p_user_id is null or p_limit is null or p_limit <= 0 then
    return false;
  end if;

  select p.id into v_enabled_user
  from public.profiles p
  where p.id = p_user_id and not p.is_disabled
  for update;
  if not found then
    return false;
  end if;

  insert into public.google_maps_user_daily_usage as u (user_id, day, used)
  values (v_enabled_user, (clock_timestamp() at time zone 'UTC')::date, 1)
  on conflict (user_id, day) do update set used = u.used + 1
    where u.used < p_limit;
  return found;
end;
$$;
revoke all on function public.consume_google_maps_user_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_google_maps_user_quota(uuid, integer) to service_role;

-- Atomic per-user daily + shared monthly quota reservation and pre-dispatch release.
create or replace function public.reserve_google_maps_quota(
  p_user_id uuid,
  p_limit integer,
  p_sku text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enabled_user uuid;
  v_day date := (clock_timestamp() at time zone 'UTC')::date;
  v_month date := date_trunc('month', clock_timestamp() at time zone 'America/Los_Angeles')::date;
  v_user_used integer;
  v_shared_ok boolean := false;
begin
  if p_user_id is null or p_limit is null or p_limit <= 0 or p_sku is null then
    return jsonb_build_object('status', 'daily_limit');
  end if;

  -- Lock the live profile first (same lock order as account deletion).
  select p.id into v_enabled_user
  from public.profiles p
  where p.id = p_user_id and not p.is_disabled
  for update;
  if not found then
    return jsonb_build_object('status', 'daily_limit');
  end if;

  select u.used into v_user_used
  from public.google_maps_user_daily_usage u
  where u.user_id = v_enabled_user and u.day = v_day
  for update;

  if coalesce(v_user_used, 0) >= p_limit then
    return jsonb_build_object('status', 'daily_limit');
  end if;

  with granted as (
    insert into public.provider_quota_usage as u (sku, month, used)
    select c.sku, v_month, 1
    from public.provider_quota_caps as c
    where c.sku = p_sku and c.monthly_cap > 0
    on conflict (sku, month) do update
      set used = u.used + 1
      where u.used < (select c2.monthly_cap from public.provider_quota_caps as c2 where c2.sku = p_sku)
    returning true as ok
  )
  select coalesce((select ok from granted), false) into v_shared_ok;

  if not v_shared_ok then
    return jsonb_build_object('status', 'shared_limit');
  end if;

  insert into public.google_maps_user_daily_usage as u (user_id, day, used)
  values (v_enabled_user, v_day, 1)
  on conflict (user_id, day) do update
    set used = u.used + 1;

  return jsonb_build_object('status', 'granted', 'day', v_day, 'month', v_month);
end;
$$;

revoke all on function public.reserve_google_maps_quota(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.reserve_google_maps_quota(uuid, integer, text) to service_role;

create or replace function public.release_google_maps_quota(
  p_user_id uuid,
  p_sku text default null,
  p_day date default null,
  p_month date default null,
  p_release_daily boolean default true,
  p_release_shared boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enabled_user uuid;
begin
  if p_release_daily and p_user_id is not null and p_day is not null then
    select p.id into v_enabled_user
    from public.profiles p
    where p.id = p_user_id and not p.is_disabled
    for update;
    if found then
      update public.google_maps_user_daily_usage
      set used = used - 1
      where user_id = v_enabled_user and day = p_day and used > 0;
    end if;
  end if;

  if p_release_shared and p_sku is not null and p_month is not null then
    update public.provider_quota_usage
    set used = used - 1
    where sku = p_sku and month = p_month and used > 0;
  end if;
end;
$$;

revoke all on function public.release_google_maps_quota(uuid, text, date, date, boolean, boolean) from public, anon, authenticated;
grant execute on function public.release_google_maps_quota(uuid, text, date, date, boolean, boolean) to service_role;

-- Invite writes lock the caller profile before the trip. Account deletion takes
-- the same profile lock before removing requests from retained trips.
create or replace function public.request_trip_join(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_live_actor uuid;
  v_trip public.trips;
  v_access public.trip_member_access;
  v_link text;
  v_id uuid;
begin
  if v_actor is null then
    raise exception 'Sign in with an enabled account.' using errcode = '42501';
  end if;
  select p.id into v_live_actor from public.profiles p
    where p.id = v_actor and not p.is_disabled for key share;
  if v_live_actor is null or public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode = '42501';
  end if;

  select t.* into v_trip from public.trips t
  where upper(t.invite_code) = upper(trim(p_code)) and t.deleted_at is null
  limit 1 for update;
  if v_trip.id is null then
    raise exception 'Invite is unavailable.' using errcode = '42501';
  end if;
  if v_trip.owner_id = v_actor then
    raise exception 'You already own this trip.' using errcode = '42501';
  end if;
  if exists (select 1 from public.trip_members m where m.trip_id = v_trip.id and m.user_id = v_actor) then
    raise exception 'You are already a member of this trip.' using errcode = '42501';
  end if;
  select a.* into v_access from public.trip_member_access a
    where a.trip_id = v_trip.id and a.user_id = v_actor;
  if v_access.state = 'removed' or (v_access.owner_id is not null and v_access.owner_id <> v_trip.owner_id) then
    raise exception 'Ask the owner to restore your access.' using errcode = '42501';
  end if;
  v_link := coalesce((select r.role from public.trip_invite_role r where r.trip_id = v_trip.id), 'editor');
  insert into public.trip_join_requests (trip_id, user_id, role, status, decided_at)
    values (v_trip.id, v_actor, v_link, 'pending', null)
  on conflict (trip_id, user_id) do update
    set role = excluded.role, status = 'pending', decided_at = null
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.request_trip_join(text) from public, anon;
grant execute on function public.request_trip_join(text) to authenticated;

-- Approvals lock both FK profiles in UUID order before the trip. The request
-- is re-read after those waits because deletion can remove it while we wait.
create or replace function public.decide_trip_join(p_request uuid, p_approve boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_req public.trip_join_requests;
  v_trip public.trips;
  v_access public.trip_member_access;
  v_profile_id uuid;
  v_profile uuid;
  v_requester uuid;
  v_trip_id uuid;
  v_link text;
  v_cap text;
  v_role text;
begin
  if v_actor is null or public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode = '42501';
  end if;
  if p_approve is null then
    raise exception 'Choose whether to approve or decline the request.' using errcode = '22023';
  end if;
  select r.trip_id, r.user_id into v_trip_id, v_requester
    from public.trip_join_requests r where r.id = p_request;
  if v_trip_id is null then
    raise exception 'Request not found.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.trips t where t.id = v_trip_id and t.owner_id = v_actor) then
    raise exception 'Request not found.' using errcode = '42501';
  end if;

  for v_profile_id in
    select distinct x.id from unnest(array[v_actor, v_requester]) as x(id) order by x.id
  loop
    select p.id into v_profile from public.profiles p where p.id = v_profile_id for key share;
    if v_profile is null then
      raise exception 'Request not found.' using errcode = '42501';
    end if;
    v_profile := null;
  end loop;
  if public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode = '42501';
  end if;

  select t.* into v_trip from public.trips t where t.id = v_trip_id for update;
  if v_trip.owner_id is distinct from v_actor then
    raise exception 'Request not found.' using errcode = '42501';
  end if;
  select r.* into v_req from public.trip_join_requests r
    where r.id = p_request and r.trip_id = v_trip_id and r.user_id = v_requester for update;
  if v_req.id is null then
    raise exception 'Request not found.' using errcode = '42501';
  end if;
  if v_req.status <> 'pending' then
    if (v_req.status = 'approved') = p_approve then return v_req.status; end if;
    raise exception 'This request was already decided.' using errcode = '42501';
  end if;
  if not p_approve then
    update public.trip_join_requests set status = 'declined', decided_at = now() where id = v_req.id;
    return 'declined';
  end if;
  if v_trip.deleted_at is not null then
    raise exception 'Restore the trip before you approve a request.' using errcode = '42501';
  end if;
  v_link := coalesce((select r.role from public.trip_invite_role r where r.trip_id = v_trip.id), 'editor');
  v_cap := case when v_req.role = 'viewer' or v_link = 'viewer' then 'viewer' else 'editor' end;
  select a.* into v_access from public.trip_member_access a
    where a.trip_id = v_trip.id and a.user_id = v_req.user_id for update;
  if v_access.state = 'removed' or (v_access.owner_id is not null and v_access.owner_id <> v_trip.owner_id) then
    raise exception 'Ask the owner to restore your access.' using errcode = '42501';
  end if;
  v_role := case
    when v_access.user_id is null then v_cap
    when v_access.state = 'active' then v_access.role
    when array_position(array['viewer', 'commenter', 'editor', 'owner'], v_access.role)
      <= array_position(array['viewer', 'commenter', 'editor', 'owner'], v_cap) then v_access.role
    else v_cap
  end;
  insert into public.trip_member_access (trip_id, user_id, owner_id, state, role, joined_at)
    values (v_trip.id, v_req.user_id, v_trip.owner_id, 'active', v_role,
      floor(extract(epoch from clock_timestamp()) * 1000))
    on conflict (trip_id, user_id) do update set state = 'active', role = excluded.role,
      revision = public.trip_member_access.revision + 1;
  insert into public.trip_members (trip_id, user_id, role, joined_at)
    select trip_id, user_id, role, joined_at from public.trip_member_access
      where trip_id = v_trip.id and user_id = v_req.user_id on conflict (trip_id, user_id) do nothing;
  update public.trips set access_version = access_version + 1 where id = v_trip.id;
  update public.trip_join_requests set status = 'approved', decided_at = now() where id = v_req.id;
  return 'approved';
end;
$$;
revoke all on function public.decide_trip_join(uuid, boolean) from public, anon;
grant execute on function public.decide_trip_join(uuid, boolean) to authenticated;

-- Direct joins use the same profile-before-trip order as approvals and deletion.
create or replace function public.join_trip(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(p_code));
  v_trip_id uuid;
  v_owner uuid;
  v_profile_id uuid;
  v_profile uuid;
  v_trip public.trips;
  v_access public.trip_member_access;
  v_link text;
  v_role text;
begin
  if v_actor is null or public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode = '42501';
  end if;
  select t.id, t.owner_id into v_trip_id, v_owner from public.trips t
    where t.invite_code = v_code;
  if v_trip_id is null then raise exception 'Invite is unavailable.' using errcode = '42501'; end if;
  for v_profile_id in
    select distinct x.id from unnest(array[v_actor, v_owner]) as x(id) order by x.id
  loop
    select p.id into v_profile from public.profiles p where p.id = v_profile_id for key share;
    if v_profile is null then raise exception 'Invite is unavailable.' using errcode = '42501'; end if;
    v_profile := null;
  end loop;
  if public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode = '42501';
  end if;
  select t.* into v_trip from public.trips t where t.id = v_trip_id for update;
  if v_trip.id is null or v_trip.owner_id is distinct from v_owner
      or v_trip.deleted_at is not null or v_trip.invite_code is distinct from v_code then
    raise exception 'Invite is unavailable.' using errcode = '42501';
  end if;
  v_link := coalesce((select r.role from public.trip_invite_role r where r.trip_id = v_trip.id), 'editor');
  select a.* into v_access from public.trip_member_access a
    where a.trip_id = v_trip.id and a.user_id = v_actor for update;
  if v_access.state = 'removed' or (v_access.owner_id is not null and v_access.owner_id <> v_trip.owner_id) then
    raise exception 'Ask the owner to restore your access.' using errcode = '42501';
  end if;
  if exists (select 1 from public.trip_members where trip_id = v_trip.id and user_id = v_actor) then
    return v_trip.id;
  end if;
  if v_actor <> v_trip.owner_id and coalesce(v_access.state, '') <> 'active'
      and public.trip_has_priced_publication(v_trip.id) then
    raise exception 'Owner approval needed.' using errcode = 'PT403';
  end if;
  v_role := case
    when v_actor = v_trip.owner_id then 'owner'
    when v_access.user_id is null then v_link
    when v_access.state = 'active' then v_access.role
    when array_position(array['viewer','commenter','editor','owner'], v_access.role)
      <= array_position(array['viewer','commenter','editor','owner'], v_link) then v_access.role
    else v_link
  end;
  insert into public.trip_member_access(trip_id,user_id,owner_id,state,role,joined_at)
    values(v_trip.id,v_actor,v_trip.owner_id,'active',v_role,
      floor(extract(epoch from clock_timestamp())*1000))
    on conflict(trip_id,user_id) do update set state='active', role=excluded.role,
      revision=public.trip_member_access.revision+1;
  insert into public.trip_members(trip_id,user_id,role,joined_at)
    select trip_id,user_id,role,joined_at from public.trip_member_access
      where trip_id=v_trip.id and user_id=v_actor on conflict(trip_id,user_id) do nothing;
  update public.trips set access_version=access_version+1 where id=v_trip.id;
  return v_trip.id;
end;
$$;
revoke all on function public.join_trip(text) from public, anon, authenticated, service_role;
grant execute on function public.join_trip(text) to authenticated;

create or replace function public.change_trip_access(
  p_trip_id uuid, p_action text, p_user_id uuid default null,
  p_role text default null, p_expected_revision bigint default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_trip public.trips;
  v_access public.trip_member_access;
  v_actor uuid := auth.uid();
  v_target uuid := coalesce(p_user_id,auth.uid());
  v_manager boolean;
  v_rotate boolean := false;
  v_owner uuid;
  v_profile_id uuid;
  v_locked_profile uuid;
  v_profile_disabled boolean;
  v_restore_target uuid;
  v_restore_profile_locked boolean := false;
begin
  if v_actor is null or public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode='42501';
  end if;
  select t.owner_id into v_owner from public.trips t where t.id=p_trip_id;
  if not found then
    raise exception 'Trip is unavailable.' using errcode='42501';
  end if;
  if p_action='restore' then
    if v_owner = v_actor and p_user_id is not null then
      select a.user_id into v_restore_target from public.trip_member_access a
        where a.trip_id=p_trip_id and a.user_id=p_user_id;
    end if;
  end if;
  for v_profile_id in
    select distinct x.id from unnest(array[v_actor, v_owner, v_restore_target]) as x(id)
      where x.id is not null order by x.id
  loop
    select p.id, p.is_disabled into v_locked_profile, v_profile_disabled
      from public.profiles p where p.id=v_profile_id for key share;
    if v_profile_id=v_actor and (v_locked_profile is null or v_profile_disabled) then
      raise exception 'Sign in with an enabled account.' using errcode='42501';
    end if;
    if v_profile_id=v_owner and v_locked_profile is null then
      raise exception 'Trip is unavailable.' using errcode='42501';
    end if;
    if v_profile_id=v_restore_target and v_locked_profile is not null then
      v_restore_profile_locked := true;
    end if;
    v_locked_profile := null;
    v_profile_disabled := null;
  end loop;
  if public.is_disabled() then
    raise exception 'Sign in with an enabled account.' using errcode='42501';
  end if;
  select t.* into v_trip from public.trips t where id=p_trip_id for update;
  if v_trip.id is null or v_trip.deleted_at is not null or v_trip.owner_id is distinct from v_owner then
    raise exception 'Trip is unavailable.' using errcode='42501';
  end if;
  v_manager := v_trip.owner_id=v_actor or public.is_admin();
  if exists(select 1 from public.trip_member_access where trip_id=p_trip_id and owner_id<>v_trip.owner_id) then
    raise exception 'Trip history belongs to another owner.' using errcode='42501';
  end if;
  if p_action='bootstrap' then
    if v_actor<>v_trip.owner_id then raise exception 'Owner only.' using errcode='42501'; end if;
    insert into public.trip_member_access(trip_id,user_id,owner_id,state,role,joined_at)
      values(p_trip_id,v_actor,v_actor,'active','owner',floor(extract(epoch from clock_timestamp())*1000))
      on conflict(trip_id,user_id) do nothing;
    insert into public.trip_members(trip_id,user_id,role,joined_at)
      select trip_id,user_id,role,joined_at from public.trip_member_access
      where trip_id=p_trip_id and state='active' order by user_id
      on conflict(trip_id,user_id) do nothing;
  elsif p_action='invite' then
    if not v_manager and not public.is_member(p_trip_id) then
      raise exception 'Member only.' using errcode='42501';
    end if;
    v_rotate := v_trip.invite_code is null;
    if not v_rotate then
      return jsonb_build_object('status','applied','state',public.trip_access_state(p_trip_id));
    end if;
  elsif p_action in ('role','remove','restore','leave') then
    if p_action='restore' and v_trip.owner_id<>v_actor then
      raise exception 'Only the owner can restore access.' using errcode='42501';
    end if;
    if (p_action='leave' and v_target<>v_actor) or (p_action<>'leave' and not v_manager) then
      raise exception 'Member change refused.' using errcode='42501';
    end if;
    if v_target=v_trip.owner_id then raise exception 'The trip owner must stay.' using errcode='42501'; end if;
    select * into v_access from public.trip_member_access
      where trip_id=p_trip_id and user_id=v_target for update;
    if v_access.user_id is null or p_expected_revision is distinct from v_access.revision
      or (p_action='restore' and not v_restore_profile_locked) then
      return jsonb_build_object('status','stale','state',public.trip_access_state(p_trip_id));
    end if;
    if p_action='role' then
      if p_role is null or p_role not in ('editor','commenter','viewer') or v_access.state<>'active' then
        raise exception 'Invalid role change.' using errcode='22023';
      end if;
      if p_role=v_access.role then
        return jsonb_build_object('status','applied','state',public.trip_access_state(p_trip_id));
      end if;
      v_rotate := array_position(array['viewer','commenter','editor','owner'],p_role)
        < array_position(array['viewer','commenter','editor','owner'],v_access.role);
      update public.trip_member_access set role=p_role,revision=revision+1 where trip_id=p_trip_id and user_id=v_target;
      update public.trip_members set role=p_role where trip_id=p_trip_id and user_id=v_target;
    elsif p_action in ('remove','leave') then
      if p_action='leave' and v_access.state<>'active' then
        raise exception 'Not an active member.' using errcode='42501';
      end if;
      if p_action='remove' and v_access.state<>'active' then
        return jsonb_build_object('status','stale','state',public.trip_access_state(p_trip_id));
      end if;
      v_rotate := p_action='remove';
      update public.trip_member_access set state=case when p_action='remove' then 'removed' else 'left' end,
        revision=revision+1 where trip_id=p_trip_id and user_id=v_target;
      delete from public.trip_members where trip_id=p_trip_id and user_id=v_target;
    else
      if v_access.state<>'removed' then
        return jsonb_build_object('status','stale','state',public.trip_access_state(p_trip_id));
      end if;
      update public.trip_member_access set state='active',revision=revision+1 where trip_id=p_trip_id and user_id=v_target;
      insert into public.trip_members(trip_id,user_id,role,joined_at)
        values(p_trip_id,v_target,v_access.role,v_access.joined_at);
    end if;
  elsif p_action in ('invite_role','invite_reset') then
    if not v_manager then
      raise exception 'Only the owner or an admin can change the invite link.' using errcode='42501';
    end if;
    if p_user_id is not null or p_expected_revision is not null then
      raise exception 'Invite change refused.' using errcode='22023';
    end if;
    if p_action='invite_reset' then
      if p_role is not null then
        raise exception 'Invite change refused.' using errcode='22023';
      end if;
      v_rotate := true;
    else
      if p_role is null or p_role not in ('editor','viewer') then
        raise exception 'Invite change refused.' using errcode='22023';
      end if;
      if p_role=coalesce((select r.role from public.trip_invite_role r where r.trip_id=p_trip_id),'editor') then
        return jsonb_build_object('status','applied','state',public.trip_access_state(p_trip_id));
      end if;
      v_rotate := array_position(array['viewer','commenter','editor','owner'],p_role)
        > array_position(array['viewer','commenter','editor','owner'],
            coalesce((select r.role from public.trip_invite_role r where r.trip_id=p_trip_id),'editor'))
        and v_trip.invite_code is not null;
      insert into public.trip_invite_role(trip_id,role,changed_at)
        values(p_trip_id,p_role,floor(extract(epoch from clock_timestamp())*1000))
        on conflict(trip_id) do update set role=excluded.role, changed_at=excluded.changed_at;
    end if;
  else
    raise exception 'Unknown member action.' using errcode='22023';
  end if;
  if v_rotate and exists (select 1 from public.account_deletions d where d.user_id=v_trip.owner_id) then
    raise exception 'Trip is unavailable.' using errcode='42501';
  end if;
  if v_rotate then
    loop
      begin
        update public.trips set invite_code=public.new_trip_invite() where id=p_trip_id;
        exit;
      exception when unique_violation then null;
      end;
    end loop;
  end if;
  update public.trips set access_version=access_version+1 where id=p_trip_id;
  if p_action='leave' then return jsonb_build_object('status','applied'); end if;
  return jsonb_build_object('status','applied','state',public.trip_access_state(p_trip_id));
end;
$$;
revoke all on function public.change_trip_access(uuid,text,uuid,text,bigint) from public, anon, authenticated, service_role;
grant execute on function public.change_trip_access(uuid,text,uuid,text,bigint) to authenticated;

-- The admin wrapper also takes profiles before its trip lock, then rechecks
-- the trip and revision before it delegates to change_trip_access.
create or replace function public.admin_remove_member(p_trip_id uuid,p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_owner uuid;
  v_profile_id uuid;
  v_profile uuid;
  v_disabled boolean;
  v_trip public.trips;
  v_revision bigint;
  v_result jsonb;
begin
  if v_actor is null or public.is_disabled() or not public.is_admin() then
    raise exception 'Admin only.' using errcode='42501';
  end if;
  select t.owner_id into v_owner from public.trips t where t.id=p_trip_id;
  if not found then
    raise exception 'Trip is unavailable.' using errcode='42501';
  end if;
  for v_profile_id in
    select distinct x.id from unnest(array[v_actor, v_owner]) as x(id) order by x.id
  loop
    select p.id, p.is_disabled into v_profile, v_disabled
      from public.profiles p where p.id=v_profile_id for key share;
    if v_profile_id=v_actor and (v_profile is null or v_disabled) then
      raise exception 'Admin only.' using errcode='42501';
    end if;
    if v_profile_id=v_owner and v_profile is null then
      raise exception 'Trip is unavailable.' using errcode='42501';
    end if;
    v_profile := null;
    v_disabled := null;
  end loop;
  if public.is_disabled() or not public.is_admin() then
    raise exception 'Admin only.' using errcode='42501';
  end if;
  select t.* into v_trip from public.trips t where t.id=p_trip_id for update;
  if v_trip.id is null or v_trip.deleted_at is not null or v_trip.owner_id is distinct from v_owner then
    raise exception 'Trip is unavailable.' using errcode='42501';
  end if;
  select a.revision into v_revision from public.trip_member_access a
    where a.trip_id=p_trip_id and a.user_id=p_user_id;
  v_result := public.change_trip_access(p_trip_id,'remove',p_user_id,null,v_revision);
  if v_result->>'status'<>'applied' then
    raise exception 'Member change refused.' using errcode='42501';
  end if;
  insert into public.admin_audit(actor_id,action,target_type,target_id,detail)
    values(v_actor,'trip.remove_member','trip',p_trip_id::text,
      jsonb_build_object('removed_user_id',p_user_id));
end;
$$;
revoke all on function public.admin_remove_member(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_remove_member(uuid,uuid) to authenticated;
