-- Atomic Google Maps quota reservation and pre-dispatch compensation.
--
-- Keeps per-user daily limits and account-wide monthly SKU caps in one transaction:
-- a refused monthly cap never consumes a user's daily quota, and a daily limit
-- refusal never consumes shared monthly capacity.
--
-- Pre-dispatch release compensates only the exact reserved day and month buckets
-- when a request cancels before Google upstream dispatch. Never call release
-- after an upstream request starts.
--
-- Additive and re-runnable. The proxy falls back to the legacy two-RPC flow
-- on 404 PGRST202 until this migration is applied.
begin;

drop function if exists public.reserve_google_maps_quota(uuid, integer, text);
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

drop function if exists public.release_google_maps_quota(uuid, text, boolean, boolean);
drop function if exists public.release_google_maps_quota(uuid, text, date, date, boolean, boolean);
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

commit;
