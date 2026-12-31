-- Add the Ola Maps routes SKU cap for /api/ola-routes (#791).
-- Safe to run twice; preserves a lower operator cap.
begin;

insert into public.provider_quota_caps (sku, monthly_cap)
values ('ola_routes', 90000)
on conflict (sku) do update
set monthly_cap = least(provider_quota_caps.monthly_cap, excluded.monthly_cap);

commit;
