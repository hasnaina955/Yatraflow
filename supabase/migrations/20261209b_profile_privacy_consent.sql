-- #1145: record which privacy policy a user accepted, and when.
--
-- The version is the policy's "Last updated" date. It has one source:
-- PRIVACY_POLICY_VERSION in src/lib/privacyContent.ts. Email signup sends it as
-- auth metadata, so the new-user trigger copies it with the server time. Google
-- sign-in cannot carry metadata, so the app records it after sign-in through
-- record_privacy_consent(). The guard trigger refuses a direct write of the two
-- columns, so a user cannot claim a consent time of their own choosing.
--
-- Safe to re-run (idempotent DDL, guarded triggers and function replaces).
-- Also mirrored into supabase/schema.sql for fresh bootstrap parity.

-- ---------- 1. The two columns ----------

alter table public.profiles add column if not exists privacy_policy_version text;
alter table public.profiles add column if not exists privacy_consented_at timestamptz;

-- ---------- 2. The signup trigger records the metadata version ----------

-- The latest definition (supabase/schema.sql) with the two consent columns only.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v text := new.raw_user_meta_data ->> 'privacy_policy_version';
begin
  insert into public.profiles (id, email, name, avatar_url, home_city, languages, travel_styles, privacy_policy_version, privacy_consented_at)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, ''), '@', 1), 'Traveller'),
    new.raw_user_meta_data ->> 'avatar_url',
    new.raw_user_meta_data ->> 'home_city',
    coalesce(new.raw_user_meta_data -> 'languages', '["en"]'::jsonb),
    coalesce(new.raw_user_meta_data -> 'travel_styles', '["balanced"]'::jsonb),
    case when v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then v end,
    case when v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then now() end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- A trigger function is not API surface (20261201_trigger_fn_grant_lockdown.sql).
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ---------- 3. Guard: only the RPC below may write the two columns ----------

create or replace function public.guard_profile_privacy_consent()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.privacy_policy_version is distinct from old.privacy_policy_version
      or new.privacy_consented_at is distinct from old.privacy_consented_at)
     and coalesce(current_setting('yatraflow.privacy_consent_write', true), '') <> 'on' then
    raise exception 'privacy consent is recorded by record_privacy_consent'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_privacy_consent() from public, anon, authenticated;

drop trigger if exists profiles_privacy_consent_guard on public.profiles;
create trigger profiles_privacy_consent_guard
  before update of privacy_policy_version, privacy_consented_at on public.profiles
  for each row execute function public.guard_profile_privacy_consent();

-- ---------- 4. The one write path: the server stamps the time ----------

create or replace function public.record_privacy_consent(p_version text)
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
  perform set_config('yatraflow.privacy_consent_write', 'on', true);
  -- Only a brand-new account (created in the last 15 minutes) gets a record, once. Existing users stay null.
  update public.profiles
     set privacy_policy_version = p_version,
         privacy_consented_at = now()
   where id = auth.uid()
     and privacy_policy_version is null
     and exists (select 1 from auth.users u where u.id = auth.uid() and u.created_at >= now() - interval '15 minutes');
  perform set_config('yatraflow.privacy_consent_write', 'off', true);
end;
$$;
revoke all on function public.record_privacy_consent(text) from public, anon;
grant execute on function public.record_privacy_consent(text) to authenticated;
