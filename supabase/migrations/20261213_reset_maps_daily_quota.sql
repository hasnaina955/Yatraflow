-- One-time reset of per-user daily Google Maps usage for 2026-12-13 UTC (#1238).
begin;
delete from public.google_maps_user_daily_usage
where day = date '2026-12-13';
commit;
