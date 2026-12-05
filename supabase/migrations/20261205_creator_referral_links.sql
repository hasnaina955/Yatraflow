begin;

-- A link keeps its attribution identity when its display label changes.
create table if not exists public.creator_referral_links (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  label text not null check (label = btrim(label) and length(label) between 1 and 70),
  destination text not null check (destination in ('home', 'explore', 'profile')),
  utm_source text not null check (utm_source ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  utm_content text not null check (utm_content ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  created_at timestamptz not null default now()
);

create index if not exists creator_referral_links_owner_created_idx
  on public.creator_referral_links (creator_id, created_at desc, id desc);
create index if not exists utm_touches_creator_referral_idx
  on public.utm_touches (utm_campaign, utm_source, utm_content, utm_medium, created_at, landing_path);
create index if not exists profile_attribution_creator_referral_idx
  on public.profile_attribution (utm_campaign, utm_source, utm_content, created_at);

alter table public.creator_referral_links enable row level security;
revoke all on public.creator_referral_links from public, anon, authenticated;

create or replace function public.creator_referral_create(
  p_label text, p_destination text, p_source text, p_content text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_link public.creator_referral_links%rowtype;
  v_label text := btrim(coalesce(p_label, ''), chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || ' ');
  v_source text := lower(btrim(coalesce(p_source, ''), chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || ' '));
  v_content text := lower(btrim(coalesce(p_content, ''), chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || ' '));
begin
  if v_owner is null or coalesce(public.is_disabled(), true) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_owner and p.is_creator and not p.is_disabled) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if length(v_label) not between 1 and 70 or v_label ~ '[[:cntrl:]]'
    or p_destination is null or p_destination not in ('home', 'explore', 'profile')
    or v_source !~ '^[a-z0-9][a-z0-9_-]{0,39}$'
    or v_content !~ '^[a-z0-9][a-z0-9_-]{0,39}$' then
    raise exception 'invalid_referral_link' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text, 11590001));
  if (select count(*) from public.creator_referral_links l where l.creator_id = v_owner) >= 100 then
    raise exception 'referral_link_limit' using errcode = '22023';
  end if;

  insert into public.creator_referral_links (creator_id, label, destination, utm_source, utm_content)
  values (v_owner, v_label, p_destination, v_source, v_content)
  returning * into v_link;
  return pg_catalog.jsonb_build_object(
    'id', v_link.id, 'label', v_link.label, 'destination', v_link.destination,
    'source', v_link.utm_source, 'content', v_link.utm_content, 'created_at', v_link.created_at
  );
end;
$$;
revoke all on function public.creator_referral_create(text, text, text, text) from public, anon, authenticated;
grant execute on function public.creator_referral_create(text, text, text, text) to authenticated;

create or replace function public.creator_referral_rename(p_id uuid, p_label text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_label text := btrim(coalesce(p_label, ''), chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || ' ');
  v_link public.creator_referral_links%rowtype;
begin
  if v_owner is null or coalesce(public.is_disabled(), true) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_owner and p.is_creator and not p.is_disabled) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if length(v_label) not between 1 and 70 or v_label ~ '[[:cntrl:]]' then
    raise exception 'invalid_referral_label' using errcode = '22023';
  end if;

  update public.creator_referral_links l set label = v_label
  where l.id = p_id and l.creator_id = v_owner
  returning * into v_link;
  if not found then raise exception 'referral_link_not_found' using errcode = 'P0002'; end if;
  return pg_catalog.jsonb_build_object(
    'id', v_link.id, 'label', v_link.label, 'destination', v_link.destination,
    'source', v_link.utm_source, 'content', v_link.utm_content, 'created_at', v_link.created_at
  );
end;
$$;
revoke all on function public.creator_referral_rename(uuid, text) from public, anon, authenticated;
grant execute on function public.creator_referral_rename(uuid, text) to authenticated;

create or replace function public.creator_referral_report(p_days integer)
returns table (
  id uuid, label text, destination text, source text, content text, created_at timestamptz,
  visits integer, unique_visitors integer, signups integer
)
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_from timestamptz := now() - (p_days * interval '1 day');
begin
  if v_owner is null or coalesce(public.is_disabled(), true) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_owner and p.is_creator and not p.is_disabled) then
    raise exception 'creator_required' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'invalid_report_window' using errcode = '22023';
  end if;

  return query
  select l.id, l.label, l.destination, l.utm_source, l.utm_content, l.created_at,
    coalesce(t.visits, 0)::integer,
    coalesce(t.unique_visitors, 0)::integer,
    coalesce(a.signups, 0)::integer
  from public.creator_referral_links l
  left join lateral (
    select count(*) as visits, count(distinct u.anon_id) as unique_visitors
    from public.utm_touches u
    where u.created_at >= greatest(v_from, l.created_at)
      and u.created_at < now()
      and u.utm_campaign = 'creator_' || l.id::text
      and u.utm_source = l.utm_source
      and u.utm_content = l.utm_content
      and u.utm_medium = 'creator'
      and u.landing_path = case l.destination
        when 'home' then '/'
        when 'explore' then '/explore'
        when 'profile' then '/creator/' || l.creator_id::text
      end
  ) t on true
  left join lateral (
    select count(*) as signups
    from public.profile_attribution a
    join auth.users u on u.id = a.user_id
    where u.created_at >= greatest(v_from, l.created_at)
      and u.created_at < now()
      and u.id <> l.creator_id
      and a.utm_campaign = 'creator_' || l.id::text
      and a.utm_source = l.utm_source
      and a.utm_content = l.utm_content
  ) a on true
  where l.creator_id = v_owner
  order by l.created_at desc, l.id desc;
end;
$$;
revoke all on function public.creator_referral_report(integer) from public, anon, authenticated;
grant execute on function public.creator_referral_report(integer) to authenticated;

commit;
