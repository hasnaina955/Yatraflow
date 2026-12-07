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
