-- ============================================================
-- 20261224_null_validation_guards.sql
-- #1313 — close three NULL-handling gaps in SQL validation guards.
--
-- 1. decide_trip_join: reject NULL p_approve before any decision branch or
--    row lock. Before this change, `if not p_approve` evaluated to NULL and fell
--    through to approval for a pending request.
-- 2. admin_set_trip_visibility: reject NULL p_visibility explicitly so the
--    caller receives 'visibility must be private or public' without writing
--    an audit row or hitting the column NOT NULL constraint.
-- 3. admin_delete_user: treat NULL p_force as false via coalesce(p_force, false)
--    in both the published-itinerary guard and the admin_audit payload.
--
-- Idempotent: uses create or replace function and explicit revoke/grant.
-- Preserves the authenticated-only grants from 20260929_admin_rpc_grant_lockdown.sql
-- and 20261210_account_deletion.sql.
-- Mirrors decide_trip_join in supabase/schema.sql.
-- ============================================================

begin;

-- 1. decide_trip_join (replaces 20261210_account_deletion.sql) ---------------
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

-- 2. admin_set_trip_visibility (replaces 20260909_masteradmin.sql) -----------
create or replace function public.admin_set_trip_visibility(p_trip_id uuid, p_visibility text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only';
  end if;
  if p_visibility is null or p_visibility not in ('private', 'public') then
    raise exception 'visibility must be private or public';
  end if;
  insert into public.admin_audit (actor_id, action, target_type, target_id, detail)
    values (auth.uid(), 'trip.set_visibility', 'trip', p_trip_id::text,
      jsonb_build_object('visibility', p_visibility));
  update public.trips
    set visibility = p_visibility,
        updated_at = (extract(epoch from now()) * 1000)::bigint
    where id = p_trip_id;
end;
$$;
revoke all on function public.admin_set_trip_visibility(uuid, text) from public, anon;
grant execute on function public.admin_set_trip_visibility(uuid, text) to authenticated;

-- 3. admin_delete_user (replaces 20260916_admin_delete_user.sql) --------------
create or replace function public.admin_delete_user(p_user_id uuid, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_trips int;
  v_pubs int;
  v_admin_count int;
begin
  if not public.is_admin() then
    raise exception 'admin only';
  end if;
  -- Never delete yourself (mirrors admin_set_disabled's self-harm guard).
  if p_user_id = auth.uid() then
    raise exception 'cannot delete your own admin account';
  end if;
  -- Never strand the app with zero admins.
  if exists (
    select 1 from auth.users
    where id = p_user_id and raw_app_meta_data ->> 'role' = 'masteradmin'
  ) then
    select count(*) into v_admin_count from auth.users
      where raw_app_meta_data ->> 'role' = 'masteradmin'
        and id <> p_user_id;
    if v_admin_count = 0 then
      raise exception 'cannot delete the last admin account';
    end if;
  end if;
  -- Target must exist (and its email rides the audit row — the profile is
  -- about to vanish, so this row is the only remaining record of it).
  select email into v_email from public.profiles where id = p_user_id;
  if not found then
    raise exception 'user not found';
  end if;
  select count(*) into v_trips from public.trips where owner_id = p_user_id;
  select count(*) into v_pubs from public.published_itineraries where creator_id = p_user_id;
  -- PUBLISHED-ITINERARY PROTECTION: Explore listings are public surface; the
  -- console must opt in explicitly (p_force) to destroy them. Treat NULL as false.
  if v_pubs > 0 and not coalesce(p_force, false) then
    raise exception 'user has % published itinerary(ies) — confirm force to delete them too', v_pubs;
  end if;
  insert into public.admin_audit (actor_id, action, target_type, target_id, detail)
    values (auth.uid(), 'user.delete', 'user', p_user_id::text,
      jsonb_build_object(
        'email', v_email,
        'trips_owned', v_trips,
        'published', v_pubs,
        'force', coalesce(p_force, false)));
  delete from auth.users where id = p_user_id;
  if not found then
    raise exception 'user not found';
  end if;
end;
$$;
revoke all on function public.admin_delete_user(uuid, boolean) from public, anon;
grant execute on function public.admin_delete_user(uuid, boolean) to authenticated;

commit;
