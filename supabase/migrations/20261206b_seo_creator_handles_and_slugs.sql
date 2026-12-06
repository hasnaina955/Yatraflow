-- #793: SEO URLs — unique creator handles (/creators/<handle>) and immutable
-- stored itinerary slugs on published_itineraries.
--
-- Safe to re-run (idempotent DDL, guarded triggers and backfill).
-- Also mirrored into supabase/schema.sql for fresh bootstrap parity.

-- ---------- 1. Columns, constraints & uniqueness ----------

alter table public.profiles
  add column if not exists creator_handle text;

alter table public.profile_cards
  add column if not exists creator_handle text;

alter table public.published_itineraries
  add column if not exists slug text;

alter table public.profiles
  drop constraint if exists profiles_creator_handle_format;
alter table public.profiles
  add constraint profiles_creator_handle_format
  check (
    creator_handle is null
    or (char_length(creator_handle) between 3 and 30 and creator_handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
  );

create unique index if not exists idx_profiles_creator_handle_unique
  on public.profiles (lower(creator_handle))
  where creator_handle is not null;

alter table public.profile_cards
  drop constraint if exists profile_cards_creator_handle_format;
alter table public.profile_cards
  add constraint profile_cards_creator_handle_format
  check (
    creator_handle is null
    or (char_length(creator_handle) between 3 and 30 and creator_handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
  );

create unique index if not exists idx_profile_cards_creator_handle_unique
  on public.profile_cards (lower(creator_handle))
  where creator_handle is not null;

alter table public.published_itineraries
  drop constraint if exists published_itineraries_slug_format;
alter table public.published_itineraries
  add constraint published_itineraries_slug_format
  check (
    slug is null
    or (char_length(slug) between 1 and 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
  );

-- ---------- 2. Normalization & reserved-word helpers ----------

create or replace function public.is_reserved_creator_handle(p_handle text)
returns boolean
language sql
immutable
as $$
  select lower(btrim(coalesce(p_handle, ''))) = any (array[
    'admin', 'api', 'app', 'about', 'auth', 'blog', 'c', 'creator',
    'creators', 'created', 'dmca', 'explore', 'faq', 'for-creators',
    'guide', 'guides', 'help', 'how-it-works', 'i', 'index', 'invite',
    'itineraries', 'itinerary', 'join', 'login', 'logout', 'mappls', 'me',
    'mytrips', 'new', 'official', 'privacy', 'profile', 'pub', 'purchases',
    'rankings', 'robots', 'root', 'settings', 'share', 'signup', 'sitemap',
    'staff', 'support', 'system', 'terms', 'trip', 'trips', 'updates',
    'user', 'users', 'www', 'yatraflow'
  ]);
$$;

create or replace function public.slugify_itinerary_title(p_title text)
returns text
language plpgsql
immutable
as $$
declare
  v_raw text;
  v_sliced text;
  v_dash integer;
begin
  v_raw := lower(btrim(coalesce(p_title, '')));
  v_raw := regexp_replace(v_raw, '[''’]+', '', 'g');
  v_raw := regexp_replace(v_raw, '[^a-z0-9]+', '-', 'g');
  v_raw := regexp_replace(v_raw, '^-+|-+$', '', 'g');
  if v_raw = '' then
    return 'guide';
  end if;
  if char_length(v_raw) <= 72 then
    return v_raw;
  end if;
  v_sliced := substr(v_raw, 1, 72);
  v_dash := char_length(v_sliced) - strpos(reverse(v_sliced), '-') + 1;
  if strpos(v_sliced, '-') > 0 and v_dash >= 36 then
    v_sliced := substr(v_sliced, 1, v_dash - 1);
  end if;
  v_sliced := regexp_replace(v_sliced, '-+$', '', 'g');
  return coalesce(nullif(v_sliced, ''), 'guide');
end;
$$;

-- ---------- 3. Guards on profiles.creator_handle & published_itineraries.slug ----------

drop trigger if exists profiles_creator_handle_guard on public.profiles;
create or replace function public.guard_profile_creator_handle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_brand_id constant uuid := '2964a92e-d3cb-41a1-94b6-70459df089b1'::uuid;
begin
  if new.creator_handle is not null then
    new.creator_handle := nullif(lower(btrim(new.creator_handle)), '');
  end if;

  if tg_op = 'INSERT' or new.creator_handle is distinct from old.creator_handle then
    if new.creator_handle is not null then
      if not coalesce(new.is_creator, false) and new.id <> v_brand_id then
        raise exception 'creator_handle needs creator mode' using errcode = 'check_violation';
      end if;
      if char_length(new.creator_handle) < 3 or char_length(new.creator_handle) > 30
         or new.creator_handle !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
        raise exception 'invalid creator_handle format' using errcode = 'check_violation';
      end if;
      if public.is_reserved_creator_handle(new.creator_handle) and new.id <> v_brand_id then
        raise exception 'reserved creator_handle' using errcode = 'check_violation';
      end if;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_profile_creator_handle() from public, anon, authenticated;

create trigger profiles_creator_handle_guard
  before insert or update on public.profiles
  for each row execute function public.guard_profile_creator_handle();

drop trigger if exists publication_slug_guard on public.published_itineraries;
create or replace function public.guard_publication_slug()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and old.slug is not null and btrim(old.slug) <> '' then
    -- Immutable once stored: renaming the itinerary title never changes its canonical slug.
    new.slug := old.slug;
    return new;
  end if;

  new.slug := public.slugify_itinerary_title(
    coalesce(nullif(btrim(new.slug), ''), new.title)
  );
  return new;
end;
$$;

revoke all on function public.guard_publication_slug() from public, anon, authenticated;

create trigger publication_slug_guard
  before insert or update on public.published_itineraries
  for each row execute function public.guard_publication_slug();

-- ---------- 4. Keep public.profile_cards & RPCs synced with creator_handle ----------

create or replace function public.sync_profile_card()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.profile_cards where id = old.id;
    return old;
  end if;
  insert into public.profile_cards
    (id, name, avatar_url, is_creator, creator_bio, social_links, creator_available,
     featured_pub_id, planning_notes, creator_handle)
  values
    (new.id, new.name, new.avatar_url, new.is_creator, new.creator_bio,
     public.safe_social_links(new.social_links), not new.is_disabled,
     (select p.id from public.published_itineraries p where p.id = new.featured_pub_id
       and p.creator_id = new.id and p.unpublished_at is null and new.is_creator and not new.is_disabled),
     case when new.is_creator and not new.is_disabled then new.planning_notes end,
     new.creator_handle)
  on conflict (id) do update set
    name = excluded.name,
    avatar_url = excluded.avatar_url,
    is_creator = excluded.is_creator,
    creator_bio = excluded.creator_bio,
    social_links = excluded.social_links,
    creator_available = excluded.creator_available,
    featured_pub_id = excluded.featured_pub_id,
    planning_notes = excluded.planning_notes,
    creator_handle = excluded.creator_handle;
  return new;
end;
$$;

revoke all on function public.sync_profile_card() from public, anon, authenticated;

create or replace function public.get_public_profile_cards(p_ids uuid[] default null)
returns setof public.profile_cards
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if coalesce(public.is_disabled(), false) then return; end if;
  return query select * from public.profile_cards c
    where p_ids is null or c.id = any(p_ids);
end;
$$;

revoke all on function public.get_public_profile_cards(uuid[]) from public, anon, authenticated;
grant execute on function public.get_public_profile_cards(uuid[]) to anon, authenticated;

create or replace function public.get_public_profile_by_handle(p_handle text)
returns setof public.profile_cards
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(public.is_disabled(), false) then return; end if;
  return query select * from public.profile_cards c
    where c.creator_available = true
      and c.creator_handle is not null
      and lower(c.creator_handle) = lower(btrim(coalesce(p_handle, '')))
    limit 1;
end;
$$;

revoke all on function public.get_public_profile_by_handle(text) from public, anon, authenticated;
grant execute on function public.get_public_profile_by_handle(text) to anon, authenticated;

create or replace function public.set_creator_handle(p_handle text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_brand_id constant uuid := '2964a92e-d3cb-41a1-94b6-70459df089b1'::uuid;
  v_is_creator boolean;
  v_is_disabled boolean;
  v_clean text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Sign in first.');
  end if;

  select p.is_creator, p.is_disabled
    into v_is_creator, v_is_disabled
  from public.profiles p
  where p.id = v_uid;

  if not found or coalesce(v_is_disabled, false) then
    return jsonb_build_object('ok', false, 'error', 'Account is unavailable.');
  end if;

  if not coalesce(v_is_creator, false) and v_uid <> v_brand_id then
    return jsonb_build_object('ok', false, 'error', 'Enable creator mode before claiming a handle.');
  end if;

  v_clean := nullif(lower(btrim(coalesce(p_handle, ''))), '');
  if v_clean is null then
    return jsonb_build_object('ok', false, 'error', 'Enter a handle using 3 to 30 letters, numbers or hyphens.');
  end if;

  if char_length(v_clean) < 3 or char_length(v_clean) > 30
     or v_clean !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    return jsonb_build_object('ok', false, 'error', 'Use 3 to 30 lowercase letters, numbers or single hyphens.');
  end if;

  if public.is_reserved_creator_handle(v_clean) and v_uid <> v_brand_id then
    return jsonb_build_object('ok', false, 'error', 'That handle is reserved.');
  end if;

  begin
    update public.profiles
       set creator_handle = v_clean
     where id = v_uid;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'That handle is already taken.');
  end;

  return jsonb_build_object('ok', true, 'creator_handle', v_clean);
end;
$$;

revoke all on function public.set_creator_handle(text) from public, anon;
grant execute on function public.set_creator_handle(text) to authenticated;

-- ---------- 5. One-time idempotent backfill ----------

-- Backfill immutable slugs on existing published itineraries.
update public.published_itineraries
   set slug = public.slugify_itinerary_title(title)
 where slug is null or btrim(slug) = '';

-- Backfill creator handles deterministically (brand handle first, then creators).
do $$
declare
  v_brand_id constant uuid := '2964a92e-d3cb-41a1-94b6-70459df089b1'::uuid;
  r record;
  v_base text;
  v_candidate text;
  v_n integer;
begin
  if exists (select 1 from public.profiles where id = v_brand_id and creator_handle is null)
     and not exists (select 1 from public.profiles where lower(creator_handle) = 'yatraflow') then
    update public.profiles
       set creator_handle = 'yatraflow'
     where id = v_brand_id;
  end if;

  for r in
    select p.id, p.name
    from public.profiles p
    where p.creator_handle is null
      and (
        p.is_creator = true
        or exists (select 1 from public.published_itineraries pi where pi.creator_id = p.id)
      )
    order by p.created_at asc, p.id asc
  loop
    v_base := lower(btrim(coalesce(r.name, '')));
    v_base := regexp_replace(v_base, '[''’]+', '', 'g');
    v_base := regexp_replace(v_base, '[^a-z0-9]+', '-', 'g');
    v_base := regexp_replace(v_base, '^-+|-+$', '', 'g');
    v_base := substr(v_base, 1, 24);
    v_base := regexp_replace(v_base, '-+$', '', 'g');
    if char_length(coalesce(v_base, '')) < 3 then
      v_base := 'creator-' || substr(replace(r.id::text, '-', ''), 1, 6);
    end if;

    v_candidate := v_base;
    if public.is_reserved_creator_handle(v_candidate)
       or exists (select 1 from public.profiles p2 where lower(p2.creator_handle) = lower(v_candidate)) then
      v_candidate := substr(v_base, 1, 24) || '-' || substr(replace(r.id::text, '-', ''), 1, 4);
      v_n := 2;
      while public.is_reserved_creator_handle(v_candidate)
         or exists (select 1 from public.profiles p2 where lower(p2.creator_handle) = lower(v_candidate)) loop
        v_candidate := substr(v_base, 1, 22) || '-' || v_n::text;
        v_n := v_n + 1;
      end loop;
    end if;

    update public.profiles
       set creator_handle = v_candidate
     where id = r.id and creator_handle is null;
  end loop;
end $$;

-- Sync profile_cards.creator_handle for any already-materialized card rows.
update public.profile_cards c
   set creator_handle = p.creator_handle
  from public.profiles p
 where p.id = c.id
   and c.creator_handle is distinct from p.creator_handle;
