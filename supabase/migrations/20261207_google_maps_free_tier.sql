-- Only the server may reserve a call. Keep the legacy Routes counter separate.
begin;
insert into public.provider_quota_caps (sku, monthly_cap)
values
  ('maps_autocomplete', 56000),
  ('maps_details_essentials', 56000),
  ('maps_text_pro', 28000),
  ('maps_nearby_pro', 28000),
  ('maps_routes', 8000)
on conflict (sku) do update
set monthly_cap = least(provider_quota_caps.monthly_cap, excluded.monthly_cap);

-- Match Google's free-tier reset (midnight US Pacific, including DST).
-- One conditional upsert preserves the cap under concurrent requests.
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
commit;
