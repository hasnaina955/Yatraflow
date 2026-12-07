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
begin
  if new.creator_handle is not null then
    new.creator_handle := nullif(lower(btrim(new.creator_handle)), '');
  end if;

  if tg_op = 'INSERT' or new.creator_handle is distinct from old.creator_handle then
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
