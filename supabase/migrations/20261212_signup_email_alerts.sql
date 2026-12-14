-- Email the owner once for each new sign-up.
--
-- A pg_cron job runs every 5 minutes. It finds accounts made 3 minutes to 2 days
-- ago that have no alert yet, and sends one plain-text email for each through the
-- Brevo transactional API (pg_net). The 3-minute wait gives the app time to call
-- claim_first_touch, so the email can name the UTM source.
--
-- Setup (Supabase Dashboard > Project Settings > Vault, or SQL), once:
--   select vault.create_secret('<Brevo API key>', 'signup_alert_brevo_key');
--   select vault.create_secret('<owner email>', 'signup_alert_email');
-- The email address must be a verified Brevo sender. It is the sender and the
-- recipient. With either secret absent, the job sends nothing and records nothing.
--
-- Accounts that exist when this migration runs get no alert (backfill below).
-- An email that Brevo refuses is sent again, three tries at most.
--
-- Undo: select cron.unschedule('yatraflow-signup-alerts');
--       drop function public.send_signup_alerts(); drop table public.signup_alerts;

create extension if not exists pg_net with schema extensions;

create table if not exists public.signup_alerts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tried_at timestamptz not null default now(),
  attempts smallint not null default 0 check (attempts between 0 and 3),
  request_id bigint,
  status_code integer,
  delivered boolean
);
alter table public.signup_alerts enable row level security;
revoke all on public.signup_alerts from public, anon, authenticated;
grant select on public.signup_alerts to service_role;

-- Existing accounts are already known to the owner.
insert into public.signup_alerts (user_id, delivered)
select u.id, true from auth.users u
on conflict (user_id) do nothing;

drop function if exists public.send_signup_alerts();
create function public.send_signup_alerts()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_key text;
  v_to text;
  v_total bigint;
  v_sent integer := 0;
  v_user record;
  v_name text;
  v_method text;
  v_source text;
  v_body text;
  v_request bigint;
begin
  -- One run at a time, so two runs never send the same alert.
  if not pg_catalog.pg_try_advisory_xact_lock(11500002) then return 0; end if;

  select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'signup_alert_brevo_key' limit 1;
  select s.decrypted_secret into v_to from vault.decrypted_secrets s where s.name = 'signup_alert_email' limit 1;
  if coalesce(btrim(v_key), '') = '' or coalesce(btrim(v_to), '') = '' then return 0; end if;

  -- Record what Brevo answered to earlier sends.
  update public.signup_alerts a
     set status_code = r.status_code,
         delivered = (r.status_code between 200 and 299)
    from net._http_response r
   where r.id = a.request_id and a.delivered is null;
  -- A send with no answer after 30 minutes counts as failed.
  update public.signup_alerts a set delivered = false
   where a.delivered is null and a.request_id is not null and a.tried_at < now() - interval '30 minutes'
     and not exists (select 1 from net._http_response r where r.id = a.request_id);

  select count(*) into v_total from auth.users u where u.deleted_at is null;

  for v_user in
    select u.id, u.email, u.created_at, u.email_confirmed_at, u.raw_app_meta_data, u.raw_user_meta_data
      from auth.users u
      left join public.signup_alerts a on a.user_id = u.id
     where u.deleted_at is null
       and u.created_at between now() - interval '2 days' and now() - interval '3 minutes'
       and (a.user_id is null or (a.delivered = false and a.attempts < 3))
     order by u.created_at
     limit 10
  loop
    v_name := nullif(btrim(left(coalesce(v_user.raw_user_meta_data->>'full_name', v_user.raw_user_meta_data->>'name', ''), 80)), '');
    v_method := case coalesce(v_user.raw_app_meta_data->>'provider', '')
      when 'google' then 'Google'
      when 'email' then case when v_user.email_confirmed_at is null then 'Email (not confirmed yet)' else 'Email' end
      else coalesce(nullif(v_user.raw_app_meta_data->>'provider', ''), 'Not known') end;
    select concat_ws(' / ', p.utm_source, p.utm_campaign, p.utm_content) into v_source
      from public.profile_attribution p where p.user_id = v_user.id;
    v_source := coalesce(nullif(v_source, ''), 'Not known (no UTM link)');

    v_body := concat_ws(E'\n',
      'Someone new signed up to YatraFlow.',
      '',
      'Name: ' || coalesce(v_name, 'Not given'),
      'Email: ' || coalesce(v_user.email, 'Not given'),
      'Signed up: ' || to_char(v_user.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') || ' IST',
      'Method: ' || v_method,
      'Came from: ' || v_source,
      '',
      'Total users now: ' || v_total);

    select net.http_post(
      url := 'https://api.brevo.com/v3/smtp/email',
      headers := jsonb_build_object('api-key', v_key, 'content-type', 'application/json', 'accept', 'application/json'),
      body := jsonb_build_object(
        'sender', jsonb_build_object('name', 'YatraFlow alerts', 'email', v_to),
        'to', jsonb_build_array(jsonb_build_object('email', v_to)),
        'subject', left('New YatraFlow signup: ' || coalesce(v_name, v_user.email, 'new user'), 120),
        'textContent', v_body,
        'tags', jsonb_build_array('signup-alert')),
      timeout_milliseconds := 10000
    ) into v_request;

    insert into public.signup_alerts as a (user_id, attempts, request_id, delivered, tried_at)
    values (v_user.id, 1, v_request, null, now())
    on conflict (user_id) do update
      set attempts = a.attempts + 1, request_id = excluded.request_id, delivered = null,
          status_code = null, tried_at = now();
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end $$;
revoke all on function public.send_signup_alerts() from public, anon, authenticated;

do $$
declare
  v_job bigint;
begin
  if to_regnamespace('cron') is not null then
    for v_job in execute 'select jobid from cron.job where jobname = ''yatraflow-signup-alerts''' loop
      execute 'select cron.unschedule($1)' using v_job;
    end loop;
    execute $schedule$select cron.schedule('yatraflow-signup-alerts','*/5 * * * *','select public.send_signup_alerts()')$schedule$;
  end if;
end;
$$;
