-- ============================================================================
-- #1116 item 3: route_summary must be a JSON array of strings.
--
-- PostgREST sends `published_itineraries.route_summary` to anon exactly as it
-- is stored. The app readers (rowToPublished, visibleRoutePlaces) and the api/
-- readers (cleanRouteSummary) drop a value that is not an array and drop an
-- item that is not a string. A direct REST read does not do this. The 20261202
-- trigger coarsens slot 0 only when slot 0 is a string, so an object or a
-- number in slot 0, for example {"address": "Flat 3B"}, gets through as raw
-- JSON.
--
-- This file adds a CHECK constraint. The column must be a JSON array, and each
-- item must be a JSON string. An empty array is valid. An empty string is
-- valid, because '' is the hidden start in slot 0. Every app writer already
-- sends string[] (ShareTab, restoreRows, seedCreatorFixture), so a valid write
-- does not change.
--
-- The rule uses a jsonpath, not a helper function. A CHECK cannot contain a
-- subquery, but jsonb_path_exists is an immutable function call, not a
-- subquery. The path is strict, because a lax filter unwraps a nested array
-- and lets [["x"]] pass. A strict path raises on a value that is not an array,
-- and SQL does not evaluate AND from left to right, so a CASE keeps the path
-- away from such a value.
--
-- Rows that already break the rule are repaired, not refused, so the
-- migration cannot fail on them:
--   1. A copy of each bad row goes into
--      `published_itineraries_route_summary_quarantine` first. No value is lost.
--   2. The row gets the value that the readers already show:
--      a value that is not an array becomes []. In an array, a slot 0 that is
--      not a string becomes '', and the other items that are not strings are
--      removed. This is the rowToPublished rule, so no page changes.
--   3. The constraint is added NOT VALID and then validated.
--
-- The repair UPDATE fires the BEFORE UPDATE triggers. If one of them raises,
-- the transaction rolls back and no row changes.
--
-- IDEMPOTENT: a rerun finds no bad rows, so it copies nothing and changes
-- nothing. It drops and adds the constraint again, and validates it again.
-- ============================================================================
begin;

-- ------------------------------------------------------ 1. quarantine copy
-- A route can hold a raw address, so this table is not API surface: RLS is on,
-- it has no policy, and the API roles have no grant. Read it in the SQL editor.
create table if not exists public.published_itineraries_route_summary_quarantine (
  pub_id         text not null,
  route_summary  jsonb not null,
  quarantined_at timestamptz not null default now(),
  primary key (pub_id, quarantined_at)
);
alter table public.published_itineraries_route_summary_quarantine enable row level security;
revoke all on table public.published_itineraries_route_summary_quarantine from public, anon, authenticated;

insert into public.published_itineraries_route_summary_quarantine (pub_id, route_summary)
select p.id, p.route_summary
  from public.published_itineraries p
 where case
         when jsonb_typeof(p.route_summary) = 'array'
           then jsonb_path_exists(p.route_summary, 'strict $[*] ? (@.type() != "string")')
         else true
       end
on conflict do nothing;

-- ------------------------------------------------------------- 2. repair
-- 2a. Not an array (an object, a scalar, or JSON null): the readers show no
-- route, so store [].
update public.published_itineraries
   set route_summary = '[]'::jsonb
 where jsonb_typeof(route_summary) is distinct from 'array';

-- 2b. An array with an item that is not a string. Slot 0 stays as the start
-- slot (''), and the other bad items are removed.
update public.published_itineraries p
   set route_summary = (
         select coalesce(
                  jsonb_agg(
                    case
                      when e.ord = 1 and jsonb_typeof(e.val) <> 'string' then to_jsonb(''::text)
                      else e.val
                    end
                    order by e.ord
                  ) filter (where e.ord = 1 or jsonb_typeof(e.val) = 'string'),
                  '[]'::jsonb
                )
           from jsonb_array_elements(p.route_summary) with ordinality as e(val, ord)
       )
 where case
         when jsonb_typeof(p.route_summary) = 'array'
           then jsonb_path_exists(p.route_summary, 'strict $[*] ? (@.type() != "string")')
         else false
       end;

-- --------------------------------------------------------- 3. constraint
alter table public.published_itineraries
  drop constraint if exists published_itineraries_route_summary_string_array;

alter table public.published_itineraries
  add constraint published_itineraries_route_summary_string_array
  check (
    case
      when jsonb_typeof(route_summary) = 'array'
        then not jsonb_path_exists(route_summary, 'strict $[*] ? (@.type() != "string")')
      else false
    end
  ) not valid;

alter table public.published_itineraries
  validate constraint published_itineraries_route_summary_string_array;

commit;
