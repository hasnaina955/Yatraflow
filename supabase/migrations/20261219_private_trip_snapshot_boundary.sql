-- #1261: Limit the live trip reader to signed-in crew.
-- Keep the code invite and public guide readers unchanged.

-- A trip ID identifies a live trip. It grants no access to it.
create or replace function public.get_invite_trip(p_trip_id uuid)
returns setof public.trips
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_trip public.trips;
begin
  if auth.uid() is null
    or public.trip_access_level(p_trip_id) is distinct from 'crew' then
    return;
  end if;

  select t.* into v_trip
  from public.trips t
  where t.id = p_trip_id
    and t.deleted_at is null;
  if not found then
    return;
  end if;

  v_trip.invite_code := null;
  return next v_trip;
end;
$$;

revoke all on function public.get_invite_trip(uuid) from public, anon;
grant execute on function public.get_invite_trip(uuid) to authenticated;
