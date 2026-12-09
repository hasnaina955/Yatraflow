-- ============================================================================
-- #781 - profile cards are no longer world-readable.
--
-- Before: `profile_cards read` was `using (true)` for every role, so anyone,
-- signed in or not, could read every traveller's name, photo, bio and links.
-- After:
--   * anon reads a card only when its owner is a creator (`is_creator`),
--     because a creator card IS the public page /c/<handle>;
--   * authenticated reads its own card, any creator card, and the card of a
--     person it shares a trip with (`shares_trip_with`).
-- The RESTRICTIVE `deny disabled` policy is untouched.
--
-- `get_public_profile_cards` is SECURITY DEFINER, so row level security does
-- not filter it. Its body applies the same rule, or the one public read path
-- would keep returning every card.
--
-- `shares_trip_with` is SECURITY DEFINER because a direct subquery on
-- trip_members inside a policy cannot see another user's membership row:
-- `members read` hides it. It is written in plpgsql because schema.sql defines
-- it before `trip_join_requests`; plpgsql resolves table names at run time.
--
-- UNDO (restores the old boundary):
--   drop policy if exists "profile_cards anon read" on public.profile_cards;
--   drop policy if exists "profile_cards authenticated read" on public.profile_cards;
--   drop policy if exists "profile_cards read" on public.profile_cards;
--   create policy "profile_cards read" on public.profile_cards
--     for select using (true);
--   -- Restore the previous reader body from supabase/schema.sql as of the
--   -- commit before this migration (it returned every card), then:
--   drop function if exists public.shares_trip_with(uuid);
--   drop index if exists public.idx_trips_owner;
-- ============================================================================

-- The owner branch of shares_trip_with looks up trips by owner.
create index if not exists idx_trips_owner on public.trips (owner_id);

-- The relationship test behind the read rule: two accounts are tied by a trip
-- when they are current crew, when one owns a trip the other asked to join, or
-- when the card owner is already named in a shared trip's history.
create or replace function public.shares_trip_with(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if p_user is null or v_me is null or p_user = v_me then
    return false;
  end if;

  -- 1. Current crew. Both membership rows in one trip, or an owner column
  --    beside the other account's membership (the owner row is normally in
  --    trip_members too, but the owner column is the authority).
  if exists (
    select 1
    from public.trip_members mine
    join public.trip_members theirs on theirs.trip_id = mine.trip_id
    where mine.user_id = v_me and theirs.user_id = p_user
  ) then
    return true;
  end if;
  if exists (
    select 1 from public.trips t
    where (t.owner_id = v_me and exists (
             select 1 from public.trip_members m
             where m.trip_id = t.id and m.user_id = p_user))
       or (t.owner_id = p_user and exists (
             select 1 from public.trip_members m
             where m.trip_id = t.id and m.user_id = v_me))
  ) then
    return true;
  end if;

  -- 2. A pending join request. The trip owner decides it and must see who is
  --    asking, before any membership row exists.
  if exists (
    select 1
    from public.trip_join_requests r
    join public.trips t on t.id = r.trip_id
    where r.user_id = p_user and r.status = 'pending' and t.owner_id = v_me
  ) then
    return true;
  end if;

  -- 2b. The owner's removed-member list. The access record survives the
  --     membership row, and Restore access shows the person by name.
  if exists (
    select 1
    from public.trip_member_access a
    join public.trips t on t.id = a.trip_id
    where a.user_id = p_user and a.state = 'removed' and t.owner_id = v_me
  ) then
    return true;
  end if;

  -- 3. Trip history. The caller can already read these rows as a member, and
  --    they name p_user. A person who left the trip keeps a name in the feed,
  --    in proposals, decisions, votes and comments.
  if exists (
    select 1
    from public.activity a
    join public.trip_members m on m.trip_id = a.trip_id
    where a.actor_id = p_user and m.user_id = v_me
  ) then
    return true;
  end if;
  if exists (
    select 1
    from public.suggestions s
    join public.trip_members m on m.trip_id = s.trip_id
    where m.user_id = v_me
      and (
        s.proposed_by = p_user
        or exists (
          select 1
          from jsonb_array_elements(
            case when jsonb_typeof(s.votes) = 'array' then s.votes else '[]'::jsonb end) v
          where v ->> 'userId' = p_user::text)
        or exists (
          select 1
          from jsonb_array_elements(
            case when jsonb_typeof(s.comments) = 'array' then s.comments else '[]'::jsonb end) c
          where c ->> 'authorId' = p_user::text)
      )
  ) then
    return true;
  end if;
  if exists (
    select 1
    from public.decisions d
    join public.trip_members m on m.trip_id = d.trip_id
    where m.user_id = v_me
      and (
        d.raised_by = p_user
        or (jsonb_typeof(d.votes_by_user_id) = 'object' and d.votes_by_user_id ? p_user::text)
        or exists (
          select 1
          from jsonb_array_elements(
            case when jsonb_typeof(d.comments) = 'array' then d.comments else '[]'::jsonb end) c
          where c ->> 'authorId' = p_user::text)
      )
  ) then
    return true;
  end if;

  return false;
end;
$$;

-- A helper that answers "who do I share a trip with" is not anonymous API.
revoke all on function public.shares_trip_with(uuid) from public, anon;
grant execute on function public.shares_trip_with(uuid) to authenticated;

-- The world-readable policy goes. The two replacements are split by role so
-- each audience's rule is readable on its own. The new policies are dropped
-- first so a re-run is safe.
drop policy if exists "profile_cards read" on public.profile_cards;
drop policy if exists "profile_cards anon read" on public.profile_cards;
drop policy if exists "profile_cards authenticated read" on public.profile_cards;

create policy "profile_cards anon read" on public.profile_cards
  for select to anon using (is_creator);

create policy "profile_cards authenticated read" on public.profile_cards
  for select to authenticated using (
    id = auth.uid()
    or is_creator
    or public.shares_trip_with(id)
  );

-- The definer reader repeats the rule, because RLS cannot reach it. An anon
-- caller gets creator cards only; a signed-in caller gets own, creator and
-- shared-trip cards. The disabled guard stays first.
create or replace function public.get_public_profile_cards(p_ids uuid[] default null)
returns setof public.profile_cards
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if coalesce(public.is_disabled(), false) then
    return;
  end if;
  if auth.uid() is null then
    return query
      select c.*
      from public.profile_cards c
      where c.is_creator
        and (p_ids is null or c.id = any(p_ids));
    return;
  end if;
  return query
    select c.*
    from public.profile_cards c
    where (c.id = auth.uid() or c.is_creator or public.shares_trip_with(c.id))
      and (p_ids is null or c.id = any(p_ids));
end;
$$;
