-- ============================================================================
-- #1109 follow-up — enforce the start-slot rule on EVERY publication write.
--
-- The candidate Share form coarsens slot 0 before it publishes, but the
-- database had no equivalent guard. Two paths still wrote a raw start:
--
--   1. A client running the previous app version (v0.92.1 and older) writes
--      the raw `start_location` into slot 0. That client stays live for as long
--      as a browser holds the old bundle.
--   2. An undo restores `route_summary` from its snapshot, which was captured
--      from whatever the row held at the time.
--
-- Readers trust the stored string: the public page, the route captions and the
-- share metadata all read slot 0. The one-time backfill in 20261201b only
-- fixes a slot that still equals the linked trip's CURRENT start, so a publish
-- followed by a private start edit leaves a stale address that even a rerun
-- skips.
--
-- This trigger coarsens slot 0 on INSERT and UPDATE, so the stored row can only
-- ever hold a coarse place. It is the write-side twin of the backfill and needs
-- no application change. `coarsen_public_place` is immutable and cheap; the
-- guard keeps a slot that is already coarse unchanged, so it is idempotent.
-- ============================================================================
begin;

-- The rule assumes slot 0 IS the start, which the share form always writes
-- ('' when hidden). A summary with no start slot, such as ["Munnar"], loses its
-- first entry to this rule. That shape comes only from a very old client or a
-- manual write, and the readers already treat slot 0 as the start.
create or replace function public.coarsen_public_route_summary()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Only touch a JSON array whose slot 0 is a non-empty string. A row with no
  -- summary, or one that is not an array, is left exactly as it arrived: the
  -- readers already drop a non-array, and rewriting it here would hide a bad
  -- write from the audit query instead of letting it surface.
  if jsonb_typeof(new.route_summary) = 'array'
     and jsonb_array_length(new.route_summary) > 0
     and jsonb_typeof(new.route_summary -> 0) = 'string'
     and nullif(btrim(new.route_summary ->> 0), '') is not null then
    new.route_summary := jsonb_set(
      new.route_summary, '{0}',
      to_jsonb(public.coarsen_public_place(new.route_summary ->> 0))
    );
  end if;
  return new;
end;
$$;

-- Not API surface. A trigger function never needs EXECUTE for a caller, and
-- Postgres does not check it when the trigger fires.
revoke all on function public.coarsen_public_route_summary() from public, anon, authenticated;

drop trigger if exists published_itineraries_coarsen_start on public.published_itineraries;
create trigger published_itineraries_coarsen_start
  before insert or update of route_summary on public.published_itineraries
  for each row
  execute function public.coarsen_public_route_summary();

-- ------------------------------------------- stale published-row backfill
-- The trigger only guards new writes, and the 20261201b backfill only fixes a
-- slot 0 that still equals the trip's CURRENT start. A row published with a raw
-- address before a start edit keeps that address. A self-assignment of
-- route_summary fires the trigger above, so it coarsens those rows in place.
-- The guard skips a slot that is already coarse, so a rerun changes nothing.
update public.published_itineraries
   set route_summary = route_summary
 where case
         -- SQL does not evaluate AND from left to right, so a CASE keeps
         -- jsonb_array_length away from a row that is not an array.
         when jsonb_typeof(route_summary) is distinct from 'array' then false
         when jsonb_typeof(route_summary -> 0) is distinct from 'string' then false
         when nullif(btrim(route_summary ->> 0), '') is null then false
         else (route_summary ->> 0) is distinct from public.coarsen_public_place(route_summary ->> 0)
       end;


-- ---------------------------------------------- legacy anchor backfill
-- A trip created before this release has an unmarked start anchor. If the owner
-- later edited the start, the old text/pin match misses it and the old address
-- stays readable. Tag the first auto stop of day 0 as the start anchor. The
-- conditions are narrow on purpose: an auto stop, in day 0, at position 0, with
-- no role yet. A user's own stop is never auto, so it is never tagged.
update public.trips t
   set days = jsonb_set(
         t.days, '{0,stops,0}',
         (t.days -> 0 -> 'stops' -> 0) || '{"autoRole":"start"}'::jsonb
       )
 where jsonb_typeof(t.days -> 0 -> 'stops') = 'array'
   and jsonb_array_length(t.days -> 0 -> 'stops') > 0
   and (t.days -> 0 -> 'stops' -> 0 ->> 'auto') = 'true'
   and (t.days -> 0 -> 'stops' -> 0 ->> 'autoRole') is null;

commit;
