-- Schedule the daily 730-day prune for pub_events.
-- public.prune_pub_events(p_keep_days integer default 730) exists
-- (20260922_pub_events_retention.sql), but no cron job called it.
-- The 730-day retention is the function's own default.
-- The function clamps larger requests to 730, so the job passes 730.
-- This job deletes data: every pub_events row older than 730 days is removed.
-- Runs daily at 04:30 UTC.
--
-- Undo the schedule: select cron.unschedule('yatraflow-prune-pub-events');

do $$
declare
  v_job bigint;
begin
  if to_regnamespace('cron') is not null then
    for v_job in execute 'select jobid from cron.job where jobname = ''yatraflow-prune-pub-events''' loop
      execute 'select cron.unschedule($1)' using v_job;
    end loop;
    execute $schedule$select cron.schedule('yatraflow-prune-pub-events','30 4 * * *','select public.prune_pub_events(730)')$schedule$;
  end if;
end;
$$;
