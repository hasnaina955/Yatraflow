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

  -- Lock the profile first, so two calls at once serialise.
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
    array['public.entitlements', 'user_id'],
    array['public.creator_profile_claims', 'created_by']
  ] loop
    v_table := v_pair[1];
    if to_regclass(v_table) is not null then
      execute format('update %s set %I = null where %I = $1', v_table, v_pair[2], v_pair[2])
        using p_user_id;
    end if;
  end loop;

  -- A claim row holds a name, bio, avatar, city and links. Delete the rows
  -- the user claimed or stands in for. The rows they only created stay.
  if to_regclass('public.creator_profile_claims') is not null then
    delete from public.creator_profile_claims c
      where c.claimed_by = p_user_id or c.shadow_profile_id = p_user_id;
  end if;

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
