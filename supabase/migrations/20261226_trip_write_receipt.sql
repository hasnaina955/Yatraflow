-- A retry can identify its own last accepted edit without comparing trip data.
-- This token is a receipt only. RLS and write_version still govern each write.
begin;
alter table public.trips add column if not exists client_write_revision text;
alter table public.trips add column if not exists cover_emoji_chosen boolean not null default false;

create or replace function public.advance_trip_write_version()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and public.trip_access_only_change(to_jsonb(old),to_jsonb(new)) then
    new.write_version := old.write_version;
  else
    new.write_version := pg_catalog.nextval('public.trip_write_version_seq'::regclass);
    -- An older client or a server RPC can edit the row without a new token.
    -- Its edit must not inherit the previous writer's receipt.
    if tg_op='INSERT' or new.client_write_revision is not distinct from old.client_write_revision then
      new.client_write_revision := null;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.advance_trip_write_version() from public,anon,authenticated,service_role;
commit;
