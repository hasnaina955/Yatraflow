-- Pin the search path on the two helpers added in 20261206b.
--
-- Supabase's security advisor (lint 0011, function_search_path_mutable) flags
-- public.is_reserved_creator_handle and public.slugify_itinerary_title: neither
-- sets search_path, so each resolves names against whatever path its caller
-- has. Both bodies use only built-ins (lower, btrim, coalesce, regexp_replace,
-- substr, strpos, reverse, char_length, nullif), which live in pg_catalog and
-- are found with an empty path, so an empty path changes no result.
--
-- ALTER only: the bodies, volatility (immutable) and grants stay exactly as
-- they are. Their three callers (guard_profile_creator_handle,
-- guard_publication_slug, set_creator_handle) already call them schema-
-- qualified, and no index, constraint, policy or column default uses them.
begin;

alter function public.is_reserved_creator_handle(text) set search_path = '';
alter function public.slugify_itinerary_title(text) set search_path = '';

commit;
