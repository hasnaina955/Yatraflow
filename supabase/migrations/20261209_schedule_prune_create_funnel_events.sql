-- #1144: schedule the 90-day prune for create_funnel_events.
-- public.prune_create_funnel_events(p_keep_days integer default 90) exists
-- (20260929_create_funnel_events.sql), but no cron job called it.
-- Runs daily at 04:45 UTC, after yatraflow-prune-pub-events (04:30).
--
-- Undo the schedule: select cron.unschedule('yatraflow-prune-create-funnel-events');

do $$
declare
  v_job bigint;
begin
  if to_regnamespace('cron') is not null then
    for v_job in execute 'select jobid from cron.job where jobname = ''yatraflow-prune-create-funnel-events''' loop
      execute 'select cron.unschedule($1)' using v_job;
    end loop;
    execute $schedule$select cron.schedule('yatraflow-prune-create-funnel-events','45 4 * * *','select public.prune_create_funnel_events(90)')$schedule$;
  end if;
end;
$$;
