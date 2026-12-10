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
