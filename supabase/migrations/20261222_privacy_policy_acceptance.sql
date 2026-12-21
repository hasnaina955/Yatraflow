-- #1197: explicit privacy-policy acceptance for existing accounts.
--
-- record_privacy_consent() stays the path for new accounts: the signup trigger
-- and the first profile read record it once, inside 15 minutes of signup.
-- Existing accounts with no recorded version accept through this function, so
-- the user's own action is the record. The guard trigger refuses a direct write
-- of the two columns; this function sets the same transaction flag to write
-- them, and the server stamps the time.
--
-- The version must equal the one published policy version below. A policy
-- change ships a new migration that replaces this function.
--
-- Safe to re-run (function replace and grants only).
-- Also mirrored into supabase/schema.sql for fresh bootstrap parity.

create or replace function public.accept_privacy_policy(p_version text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(public.is_disabled(), false) then
    raise exception 'account disabled' using errcode = 'insufficient_privilege';
  end if;
  -- This literal is the one published policy version. It must equal
  -- PRIVACY_POLICY_VERSION in src/lib/privacyConsent.ts. A policy change ships
  -- a new migration that replaces this function. A test pins the two together.
  if p_version is distinct from '2026-12-14' then
    raise exception 'invalid privacy policy version' using errcode = '22023';
  end if;
  perform set_config('yatraflow.privacy_consent_write', 'on', true);
  update public.profiles
     set privacy_policy_version = p_version,
         privacy_consented_at = now()
   where id = auth.uid()
     and not is_disabled
     and (privacy_policy_version is null or privacy_policy_version < p_version);
  perform set_config('yatraflow.privacy_consent_write', 'off', true);
  if not exists (select 1 from public.profiles where id = auth.uid() and privacy_policy_version >= p_version) then
    raise exception 'privacy consent not recorded' using errcode = 'insufficient_privilege';
  end if;
end;
$$;
revoke all on function public.accept_privacy_policy(text) from public, anon, authenticated, service_role;
grant execute on function public.accept_privacy_policy(text) to authenticated;
