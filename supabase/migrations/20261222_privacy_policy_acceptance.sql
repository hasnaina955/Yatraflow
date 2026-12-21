-- #1197: explicit privacy-policy acceptance for existing accounts.
--
-- record_privacy_consent() stays the path for new accounts: the signup trigger
-- and the first profile read record it once, inside 15 minutes of signup.
-- Existing accounts with no recorded version accept through this function, so
-- the user's own action is the record. The guard trigger refuses a direct write
-- of the two columns; this function sets the same transaction flag to write
-- them, and the server stamps the time.
--
-- The version must be an ISO date from 2026-12-14 up to the server date in
-- Asia/Kolkata. A write moves the recorded version forward only.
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
  if p_version is null or p_version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'invalid privacy policy version' using errcode = '22023';
  end if;
  if p_version::date > (now() at time zone 'Asia/Kolkata')::date or p_version::date < date '2026-12-14' then
    raise exception 'invalid privacy policy version' using errcode = '22023';
  end if;
  perform set_config('yatraflow.privacy_consent_write', 'on', true);
  update public.profiles
     set privacy_policy_version = p_version,
         privacy_consented_at = now()
   where id = auth.uid()
     and (privacy_policy_version is null or privacy_policy_version < p_version);
  perform set_config('yatraflow.privacy_consent_write', 'off', true);
end;
$$;
revoke all on function public.accept_privacy_policy(text) from public, anon;
grant execute on function public.accept_privacy_policy(text) to authenticated;
