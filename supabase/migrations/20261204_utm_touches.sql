create table if not exists public.utm_touches (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  anon_id uuid not null, landing_path text not null check (length(landing_path) between 1 and 300 and landing_path like '/%' and landing_path !~ '[?#]'),
  referrer_host text check (referrer_host is null or (length(referrer_host) between 1 and 100 and referrer_host ~ '^[a-z0-9.:-]+$')),
  utm_source text check (utm_source is null or length(utm_source) between 1 and 100),
  utm_medium text check (utm_medium is null or length(utm_medium) between 1 and 100),
  utm_campaign text check (utm_campaign is null or length(utm_campaign) between 1 and 100),
  utm_content text check (utm_content is null or length(utm_content) between 1 and 100),
  utm_term text check (utm_term is null or length(utm_term) between 1 and 100),
  is_first_touch boolean not null,
  check (coalesce(utm_source, utm_medium, utm_campaign, utm_content, utm_term) is not null)
);
create index if not exists utm_touches_anon_time_idx on public.utm_touches (anon_id, created_at);
create index if not exists utm_touches_time_idx on public.utm_touches (created_at);
alter table public.utm_touches enable row level security;
revoke all on public.utm_touches from public, anon, authenticated;

create table if not exists public.utm_touch_budget (id smallint primary key check (id = 1), row_count bigint not null check (row_count >= 0));
insert into public.utm_touch_budget (id, row_count) values (1, (select count(*) from public.utm_touches)) on conflict (id) do nothing;
alter table public.utm_touch_budget enable row level security;
revoke all on public.utm_touch_budget from public, anon, authenticated, service_role;
grant select on public.utm_touch_budget to service_role;

create table if not exists public.profile_attribution (
  user_id uuid primary key references auth.users(id) on delete cascade,
  anon_id uuid not null,
  utm_source text check (utm_source is null or length(utm_source) between 1 and 100),
  utm_campaign text check (utm_campaign is null or length(utm_campaign) between 1 and 100),
  utm_content text check (utm_content is null or length(utm_content) between 1 and 100),
  created_at timestamptz not null default now()
);
alter table public.profile_attribution enable row level security;
revoke all on public.profile_attribution from public, anon, authenticated;
grant select on public.profile_attribution to authenticated;
grant select on public.utm_touches, public.profile_attribution to service_role;
drop policy if exists profile_attribution_owner_read on public.profile_attribution;
create policy profile_attribution_owner_read on public.profile_attribution for select to authenticated using (user_id = auth.uid());
drop policy if exists profile_attribution_disabled on public.profile_attribution;
create policy profile_attribution_disabled on public.profile_attribution as restrictive for select to authenticated using (not public.is_disabled());

drop function if exists public.record_utm_touch(uuid,text,text,text,text,text,text,text,boolean);
create function public.record_utm_touch(p_anon_id uuid, p_landing_path text, p_referrer_host text, p_source text, p_medium text, p_campaign text, p_content text, p_term text, p_first boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_path text := nullif(btrim(split_part(split_part(p_landing_path, '?', 1), '#', 1)), '');
  v_host text := lower(nullif(btrim(p_referrer_host), ''));
  v_source text := nullif(btrim(p_source), ''); v_medium text := nullif(btrim(p_medium), '');
  v_campaign text := nullif(btrim(p_campaign), ''); v_content text := nullif(btrim(p_content), ''); v_term text := nullif(btrim(p_term), '');
  v_count bigint; v_deleted bigint;
begin
  if p_anon_id is null or p_first is null or v_path is null or length(v_path) > 300 or v_path not like '/%' or v_path ~ '[[:cntrl:]]'
    or (v_host is not null and (length(v_host) > 100 or v_host !~ '^[a-z0-9.:-]+$'))
    or coalesce(v_source, v_medium, v_campaign, v_content, v_term) is null
    or length(coalesce(v_source, '')) > 100 or length(coalesce(v_medium, '')) > 100
    or length(coalesce(v_campaign, '')) > 100 or length(coalesce(v_content, '')) > 100 or length(coalesce(v_term, '')) > 100 then return 'rejected'; end if;
  if v_path not in ('/', '/explore', '/creators', '/for-creators', '/about', '/faq', '/how-it-works', '/updates', '/privacy', '/trip-cost-calculators/', '/goa-trip-cost-calculator/', '/ladakh-trip-cost-calculator/', '/meghalaya-trip-cost-calculator/', '/rajasthan-trip-cost-calculator/') and v_path !~ '^/(trip|pub|creator)/[A-Za-z0-9_-]+$' then
    v_path := '/' || split_part(v_path, '/', 2);
    if v_path !~ '^/[A-Za-z0-9_-]+$' then v_path := '/'; end if;
  end if;
  -- Visit counts can be inflated by a determined caller; the caps bound storage growth.
  perform pg_catalog.pg_advisory_xact_lock(11500001);
  select row_count into v_count from public.utm_touch_budget where id = 1;
  if v_count is null then return 'throttled'; end if;
  if v_count >= 1000000 then
    delete from public.utm_touches where id in (select id from public.utm_touches where created_at < now() - interval '90 days' order by created_at limit 1000);
    get diagnostics v_deleted = row_count;
    update public.utm_touch_budget set row_count = row_count - v_deleted where id = 1 returning row_count into v_count;
    if v_count >= 1000000 then return 'throttled'; end if;
  end if;
  if (select count(*) from public.utm_touches where created_at >= now() - interval '1 hour') >= 3000 then return 'throttled'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_anon_id::text, 0));
  if (select count(*) from public.utm_touches where anon_id = p_anon_id and created_at >= now() - interval '1 hour') >= 20 then return 'throttled'; end if;
  insert into public.utm_touches (anon_id, landing_path, referrer_host, utm_source, utm_medium, utm_campaign, utm_content, utm_term, is_first_touch)
  -- p_first is retained for old clients; only the server decides first touch.
  values (p_anon_id, v_path, v_host, v_source, v_medium, v_campaign, v_content, v_term, not exists (select 1 from public.utm_touches where anon_id = p_anon_id));
  update public.utm_touch_budget set row_count = row_count + 1 where id = 1;
  -- Raw visits expire after 90 days; profile_attribution keeps the copied tags.
  if pg_catalog.random() < 0.01 then
    delete from public.utm_touches where id in (select id from public.utm_touches where created_at < now() - interval '90 days' order by created_at limit 1000);
    get diagnostics v_deleted = row_count;
    update public.utm_touch_budget set row_count = row_count - v_deleted where id = 1;
  end if;
  return 'recorded';
end $$;
revoke all on function public.record_utm_touch(uuid,text,text,text,text,text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.record_utm_touch(uuid,text,text,text,text,text,text,text,boolean) to anon, authenticated;

drop function if exists public.claim_first_touch(uuid,text,text,text);
drop function if exists public.claim_first_touch(uuid);
create function public.claim_first_touch(p_anon_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_touch public.utm_touches%rowtype;
begin
  if v_user is null or p_anon_id is null or coalesce(public.is_disabled(), true) then return 'ineligible'; end if;
  if exists (select 1 from public.profile_attribution where user_id = v_user) then return 'exists'; end if;
  if not exists (select 1 from auth.users u where u.id = v_user and u.created_at between now() - interval '7 days' and now()) then return 'not_new'; end if;
  select * into v_touch from public.utm_touches t where t.anon_id = p_anon_id order by t.created_at asc, t.id asc limit 1;
  if not found then return 'no_touch'; end if;
  insert into public.profile_attribution (user_id, anon_id, utm_source, utm_campaign, utm_content) values (v_user, p_anon_id, v_touch.utm_source, v_touch.utm_campaign, v_touch.utm_content) on conflict (user_id) do nothing;
  if found then return 'claimed'; end if;
  return 'exists';
end $$;
revoke all on function public.claim_first_touch(uuid) from public, anon, authenticated;
grant execute on function public.claim_first_touch(uuid) to authenticated;

drop function if exists public.admin_utm_report(timestamptz,timestamptz);
create function public.admin_utm_report(p_from timestamptz, p_to timestamptz)
returns table (utm_source text, utm_campaign text, utm_content text, visits bigint, unique_visitors bigint, signups bigint)
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.is_disabled(), true) or not coalesce(public.is_admin(), false) then raise exception 'Admin access required'; end if;
  return query
    with touches as (select t.utm_source, t.utm_campaign, t.utm_content, count(*) visits, count(distinct t.anon_id) unique_visitors from public.utm_touches t where t.created_at >= p_from and t.created_at < p_to group by 1,2,3),
    profiles as (select a.utm_source, a.utm_campaign, a.utm_content, count(*) signups from public.profile_attribution a join auth.users u on u.id = a.user_id where u.created_at >= p_from and u.created_at < p_to group by 1,2,3)
    select coalesce(t.utm_source, p.utm_source), coalesce(t.utm_campaign, p.utm_campaign), coalesce(t.utm_content, p.utm_content), coalesce(t.visits, 0), coalesce(t.unique_visitors, 0), coalesce(p.signups, 0)
    from touches t full join profiles p on coalesce(t.utm_source, '') = coalesce(p.utm_source, '') and coalesce(t.utm_campaign, '') = coalesce(p.utm_campaign, '') and coalesce(t.utm_content, '') = coalesce(p.utm_content, '');
end $$;
revoke all on function public.admin_utm_report(timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.admin_utm_report(timestamptz,timestamptz) to authenticated;
