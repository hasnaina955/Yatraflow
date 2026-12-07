begin;

-- Admin campaign attribution. One row per UTM group in a fixed window.
-- The metrics come from admin_utm_report, so the two admin views agree.
-- A row joins a creator link only on an exact campaign, source and content
-- match. Unmatched rows keep the raw tags and get null names.
create or replace function public.admin_campaign_attribution(p_days integer)
returns table (
  utm_source text,
  utm_campaign text,
  utm_content text,
  visits bigint,
  unique_visitors bigint,
  signups bigint,
  creator_name text,
  link_label text,
  total_groups bigint
)
language plpgsql security definer set search_path = '' as $$
declare
  v_from timestamptz;
begin
  if coalesce(public.is_disabled(), true) or not coalesce(public.is_admin(), false) then raise exception 'Admin access required'; end if;
  if p_days is null or p_days not in (7, 30, 90) then raise exception 'invalid_report_window' using errcode = '22023'; end if;
  v_from := now() - (p_days * interval '1 day');

  return query
  with grouped as (
    select r.* from public.admin_utm_report(v_from, now()) r
  ),
  resolved as (
    select g.utm_source, g.utm_campaign, g.utm_content,
      g.visits, g.unique_visitors, g.signups,
      p.name as creator_name,
      l.label as link_label,
      count(*) over () as total_groups
    from grouped g
    -- Text equality only: an arbitrary campaign string never reaches a UUID cast.
    left join public.creator_referral_links l
      on g.utm_campaign = 'creator_' || l.id::text
     and g.utm_source = l.utm_source
     and g.utm_content = l.utm_content
    left join public.profiles p on p.id = l.creator_id
  )
  select r.utm_source, r.utm_campaign, r.utm_content,
    r.visits, r.unique_visitors, r.signups,
    r.creator_name, r.link_label, r.total_groups
  from resolved r
  order by r.signups desc, r.visits desc,
    coalesce(r.utm_source, '') asc,
    coalesce(r.utm_campaign, '') asc,
    coalesce(r.utm_content, '') asc
  limit 200;
end $$;
revoke all on function public.admin_campaign_attribution(integer) from public, anon, authenticated;
grant execute on function public.admin_campaign_attribution(integer) to authenticated;

commit;
