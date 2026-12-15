-- Collect the caller's visible IDs once per catalogue read. Keep the same
-- access rules as the profile_cards policies and shares_trip_with (#781).
-- To undo, restore the reader from 20261209c_profile_cards_visibility.sql
-- and drop the idx_profile_cards_creators index.
begin;

create index if not exists idx_profile_cards_creators on public.profile_cards (id) where is_creator;

create or replace function public.get_public_profile_cards(p_ids uuid[] default null)
returns setof public.profile_cards
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_me uuid;
begin
  if coalesce(public.is_disabled(), false) then
    return;
  end if;
  v_me := auth.uid();
  if v_me is null then
    return query
      select c.*
      from public.profile_cards c
      where c.is_creator
        and (p_ids is null or c.id = any(p_ids));
    return;
  end if;

  -- A named read already has candidate IDs. Check only these cards so a
  -- single missing name does not need a scan of the caller's history.
  if p_ids is not null then
    return query
      select c.*
      from public.profile_cards c
      where c.id = any(p_ids)
        and (c.id = v_me or c.is_creator or public.shares_trip_with(c.id));
    return;
  end if;

  return query
    with mine as (
      select m.trip_id from public.trip_members m where m.user_id = v_me
    ), owned as (
      select t.id as trip_id from public.trips t where t.owner_id = v_me
    ), history_ids as (
      -- Only members can read history. Ownership alone does not qualify.
      select h.id
      from mine
      join public.suggestions s using (trip_id)
      cross join lateral (
        select s.proposed_by::text as id
        union all
        select v ->> 'userId' from jsonb_array_elements(
          case when jsonb_typeof(s.votes) = 'array' then s.votes else '[]'::jsonb end) v
        union all
        select c ->> 'authorId' from jsonb_array_elements(
          case when jsonb_typeof(s.comments) = 'array' then s.comments else '[]'::jsonb end) c
      ) h
      union all
      select h.id
      from mine
      join public.decisions d using (trip_id)
      cross join lateral (
        select d.raised_by::text as id
        union all
        select jsonb_object_keys(
          case when jsonb_typeof(d.votes_by_user_id) = 'object' then d.votes_by_user_id else '{}'::jsonb end)
        union all
        select c ->> 'authorId' from jsonb_array_elements(
          case when jsonb_typeof(d.comments) = 'array' then d.comments else '[]'::jsonb end) c
      ) h
    )
    select c.*
    from public.profile_cards c
    where c.id = any(array(
      select v_me
      union
      select p.id from public.profile_cards p where p.is_creator
      union
      select m.user_id from public.trip_members m
      join (select trip_id from mine union select trip_id from owned) crew using (trip_id)
      union
      select t.owner_id from mine join public.trips t on t.id = mine.trip_id
      union
      select r.user_id from owned join public.trip_join_requests r using (trip_id)
      where r.status = 'pending'
      union
      select a.user_id from owned join public.trip_member_access a using (trip_id)
      where a.state = 'removed'
      union
      select a.actor_id from mine join public.activity a using (trip_id)
      union
      -- shares_trip_with compares JSON text to uuid::text. Reject malformed
      -- or noncanonical forms before the cast, including uppercase IDs.
      select case when h.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then h.id::uuid end
      from history_ids h
    ));
end;
$$;

revoke all on function public.get_public_profile_cards(uuid[]) from public;
grant execute on function public.get_public_profile_cards(uuid[]) to anon, authenticated;

commit;
