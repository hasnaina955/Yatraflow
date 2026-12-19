-- Creator claim admin hardening: the database accepts the same trip count as the API.
-- The API allows 1 to 20 trip files. The function allowed 1 to 50 (Astra review, batch A).
-- Only the trip count check changes. Owner, search_path and grants stay as they were.
-- Re-runnable: create or replace. Needs a Gate pass before it runs on a live database.
begin;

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

commit;
