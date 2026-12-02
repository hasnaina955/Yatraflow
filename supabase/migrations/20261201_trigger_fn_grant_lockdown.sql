-- Trigger functions are not API surface.
--
-- Supabase's security advisor (lint 0028) lists 16 SECURITY DEFINER functions
-- that a signed-out caller can reach through /rest/v1/rpc. Fourteen of them
-- are meant to be public and stay as they are: the public read RPCs guard
-- themselves, the view counters are signed-out by design, the share card and
-- the shared Routes quota are called with the anon key, and the RLS helpers
-- (is_member, is_editor, is_admin, is_disabled, can_read_publication) appear
-- in policies written for the public role, so anon must keep EXECUTE on them.
--
-- The other two are trigger functions. handle_new_user fires on auth.users and
-- rls_auto_enable is the event trigger Supabase installs for new tables.
-- Postgres checks EXECUTE only when a trigger is created, never when it fires,
-- so taking EXECUTE away from every API role changes nothing for signups or
-- new tables. It only closes the RPC door that should never have been open.
--
-- Grants-only: no function body changes, so this file is safe to run alone.
begin;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- rls_auto_enable is created by the Supabase dashboard, not by schema.sql, so a
-- fresh install may not have it.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$$;

commit;
