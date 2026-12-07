-- Only the server may reserve a call. Keep the legacy Routes counter separate.
begin;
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
commit;
