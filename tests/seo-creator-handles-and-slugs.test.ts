import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  BRAND_CREATOR_ID,
  creatorPath,
  isReservedCreatorHandle,
  isValidCreatorHandle,
  normalizeCreatorHandle,
  resolveCreatorByParam,
  validateCreatorHandleInput,
} from '../src/lib/creatorHandle'
import { guidePath, guideSlugSegment, isValidStoredSlug } from '../src/lib/guideAddress'
import { canonicalPath, isPrivateRoute, pageMeta, routeParts } from '../src/lib/pageTitle'
import { buyerShareUrl, creatorPostShareUrl, creatorShareUrl, publicShareUrl } from '../src/lib/shareUrl'

describe('#793 creator handles and immutable itinerary slugs', () => {
  it('normalizes and validates handles, enforcing reserved words except for the brand account', () => {
    expect(normalizeCreatorHandle(' @Hasnain ')).toBe('hasnain')
    expect(normalizeCreatorHandle('asha-menon')).toBe('asha-menon')
    expect(normalizeCreatorHandle('ab')).toBeNull()
    expect(normalizeCreatorHandle('bad--dash')).toBeNull()
    expect(normalizeCreatorHandle('-leading')).toBeNull()
    expect(normalizeCreatorHandle('hasnain_ali')).toBeNull()
    expect(isValidCreatorHandle('hasnain')).toBe(true)

    expect(isReservedCreatorHandle('admin')).toBe(true)
    expect(isReservedCreatorHandle('explore')).toBe(true)
    expect(isReservedCreatorHandle('yatraflow')).toBe(true)
    expect(isReservedCreatorHandle('yatraflow', BRAND_CREATOR_ID)).toBe(false)

    expect(validateCreatorHandleInput('explore', 'user-1').ok).toBe(false)
    expect(validateCreatorHandleInput('yatraflow', BRAND_CREATOR_ID)).toEqual({ ok: true, handle: 'yatraflow' })
    expect(validateCreatorHandleInput('Hasnain', 'user-1')).toEqual({ ok: true, handle: 'hasnain' })
  })

  it('builds /creators/<handle> when set, falling back cleanly to /creator/<id>', () => {
    const withHandle = {
      id: '11111111-1111-4111-8111-111111111111',
      profile: { creatorHandle: 'asha-menon' },
    }
    const withoutHandle = {
      id: '22222222-2222-4222-8222-222222222222',
      profile: {},
    }
    expect(creatorPath(withHandle)).toBe('/creators/asha-menon')
    expect(creatorPath(withoutHandle)).toBe('/creator/22222222-2222-4222-8222-222222222222')
    expect(creatorPath('22222222-2222-4222-8222-222222222222', 'ravi')).toBe('/creators/ravi')

    expect(resolveCreatorByParam([withHandle, withoutHandle], 'ASHA-MENON')).toBe(withHandle)
    expect(resolveCreatorByParam([withHandle, withoutHandle], withoutHandle.id)).toBe(withoutHandle)
    expect(resolveCreatorByParam([withHandle, withoutHandle], 'unknown')).toBeUndefined()
  })

  it('uses immutable storedSlug in guidePath and guideSlugSegment while preserving fallback', () => {
    expect(isValidStoredSlug('spiti-valley-circuit')).toBe(true)
    expect(isValidStoredSlug('bad--slug')).toBe(false)
    expect(guideSlugSegment('pub_abc123', 'Renamed Title 2027', 'spiti-valley-circuit'))
      .toBe('spiti-valley-circuit-pub_abc123')
    expect(guidePath('pub_abc123', 'Renamed Title 2027', 'spiti-valley-circuit'))
      .toBe('/trip/spiti-valley-circuit-pub_abc123')
    expect(guidePath('pub_abc123', 'Renamed Title 2027'))
      .toBe('/trip/renamed-title-2027-pub_abc123')
  })

  it('routes share URL helpers through handles and stored slugs with legacy fallbacks', () => {
    expect(creatorShareUrl('uuid-1', 'https://www.yatraflow.in', false, 'hasnain'))
      .toBe('https://www.yatraflow.in/creators/hasnain')
    expect(creatorShareUrl('uuid-1', 'https://www.yatraflow.in', false))
      .toBe('https://www.yatraflow.in/c/uuid-1')
    expect(creatorPostShareUrl('uuid-1', 'post-1', 'https://www.yatraflow.in', false, 'hasnain'))
      .toBe('https://www.yatraflow.in/creators/hasnain?src=post&p=post-1')
    expect(publicShareUrl('pub_abc123', 'https://www.yatraflow.in', false, 'copy', 'New Title', 'old-slug'))
      .toBe('https://www.yatraflow.in/trip/old-slug-pub_abc123?ref=copy')
    expect(buyerShareUrl('pub_abc123', 'ent-1', 'https://www.yatraflow.in', false, 'New Title', 'old-slug'))
      .toBe('https://www.yatraflow.in/trip/old-slug-pub_abc123?buyer=ent-1')
  })

  it('sets public canonicalPath and pageMeta for /creators/<handle> distinct from /creators rankings', () => {
    expect(isPrivateRoute(routeParts('/creators/hasnain'))).toBe(false)
    expect(canonicalPath(routeParts('/creators/Hasnain'))).toBe('/creators/hasnain')
    expect(canonicalPath(routeParts('/creators'))).toBe('/creators')
    expect(canonicalPath(routeParts('/creator/uuid-1'))).toBeNull()

    const handleMeta = pageMeta(routeParts('/creators/hasnain'), 'Hasnain')
    expect(handleMeta.title).toBe('Hasnain · YatraFlow')
    expect(handleMeta.description).toBeNull()

    const rankingsMeta = pageMeta(routeParts('/creators'))
    expect(rankingsMeta.title).toContain('Creator rankings')
    expect(rankingsMeta.description).toBeTruthy()
  })
})

describe('#793 PostgreSQL handles and immutable slug migration on PGlite', () => {
  const creatorA = '1250e5c4-7d87-4813-8843-8ee16c45d757'
  const creatorB = '9263c9d6-0000-4000-8000-000000000002'
  const nonCreator = '9263c9d6-0000-4000-8000-000000000003'
  const brand = BRAND_CREATOR_ID
  const tripId = '20000000-0000-4000-8000-000000000001'
  const viewerTripId = '20000000-0000-4000-8000-000000000002'
  const viewerPubId = 'pub_viewer123'
  let db: PGlite

  const setAuthUser = async (uid: string | null) => {
    await db.exec(`
      select set_config('request.jwt.claim.sub', ${uid ? `'${uid}'` : "''"}, false);
      select set_config('request.jwt.claim.role', ${uid ? "'authenticated'" : "'anon'"}, false);
    `)
  }

  beforeAll(async () => {
    db = new PGlite()
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin;
      create schema auth;
      create table auth.users(
        id uuid primary key,
        email text,
        raw_user_meta_data jsonb not null default '{}'::jsonb,
        raw_app_meta_data jsonb not null default '{}'::jsonb,
        created_at timestamptz not null default now()
      );
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
      $$;
      create function auth.role() returns text language sql stable as $$
        select nullif(current_setting('request.jwt.claim.role',true),'')
      $$;
      create function auth.email() returns text language sql stable as $$
        select nullif(current_setting('request.jwt.claim.email',true),'')
      $$;
      create publication supabase_realtime;
    `)
    await db.exec(readFileSync(resolve(process.cwd(), 'supabase/schema.sql'), 'utf8'))
    await db.exec(readFileSync(resolve(process.cwd(), 'supabase/migrations/20261116_creator_publication_facts.sql'), 'utf8'))
    await db.exec(`
      insert into auth.users (id, email) values
        ('${brand}', 'team@yatraflow.in'),
        ('${creatorA}', 'hasnain@example.com'),
        ('${creatorB}', 'maya@example.com'),
        ('${nonCreator}', 'viewer@example.com');
      select set_config('request.jwt.claims', '{"app_metadata":{"role":"masteradmin"}}', false);
      insert into public.profiles (id, email, name, is_creator) values
        ('${brand}', 'team@yatraflow.in', 'YatraFlow', true),
        ('${creatorA}', 'hasnain@example.com', 'Hasnain', true),
        ('${creatorB}', 'maya@example.com', 'Maya', true),
        ('${nonCreator}', 'viewer@example.com', 'Viewer', false)
      on conflict (id) do update set
        email = excluded.email,
        name = excluded.name,
        is_creator = excluded.is_creator;
      select set_config('request.jwt.claims', '{}', false);
      insert into public.trips (id, owner_id, name, start_location, destinations, days)
      values
        ('${tripId}', '${creatorA}', 'Spiti Valley', 'Shimla', '["Kaza"]'::jsonb, '[]'::jsonb),
        ('${viewerTripId}', '${nonCreator}', 'Viewer Route', 'Delhi', '["Jaipur"]'::jsonb, '[]'::jsonb);
      insert into public.published_itineraries
        (id, trip_id, creator_id, title, tagline, duration_days, estimated_budget_per_person_inr)
      values
        ('${viewerPubId}', '${viewerTripId}', '${nonCreator}', 'Viewer Golden Route', 'A route for viewers', 3, 12000);
    `)
    const migration = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261206b_seo_creator_handles_and_slugs.sql'), 'utf8')
    await db.exec(migration)
    // Run the migration a second time to assert idempotency.
    await db.exec(migration)
  })

  afterAll(async () => {
    await db.close()
  })

  it('backfills handles for creator profiles only and leaves a publication-owning non-creator untouched', async () => {
    const profiles = await db.query<{ id: string; is_creator: boolean; creator_handle: string | null }>(`
      select id, is_creator, creator_handle
      from public.profiles
      where id in ('${brand}', '${creatorA}', '${creatorB}', '${nonCreator}')
    `)
    expect(Object.fromEntries(profiles.rows.map((row) => [row.id, row.creator_handle]))).toEqual({
      [brand]: 'yatraflow',
      [creatorA]: 'hasnain',
      [creatorB]: 'maya',
      [nonCreator]: null,
    })
    expect(profiles.rows.find((row) => row.id === nonCreator)).toEqual({
      id: nonCreator,
      is_creator: false,
      creator_handle: null,
    })

    const card = await db.query<{ is_creator: boolean; creator_handle: string | null }>(`
      select is_creator, creator_handle from public.profile_cards where id = '${nonCreator}'
    `)
    expect(card.rows).toEqual([{ is_creator: false, creator_handle: null }])

    const publication = await db.query<{ slug: string }>(`
      select slug from public.published_itineraries where id = '${viewerPubId}'
    `)
    expect(publication.rows[0]?.slug).toBe('viewer-golden-route')
  })

  it('auto-computes published_itineraries.slug on insert and keeps it immutable on title updates', async () => {
    await db.exec(`
      insert into public.published_itineraries (id, trip_id, creator_id, title, tagline, duration_days, estimated_budget_per_person_inr)
      values ('pub_spiti123', '${tripId}', '${creatorA}', 'Spiti Valley — Shimla to Manali', 'Passes', 7, 18000);
    `)
    const inserted = await db.query<{ slug: string }>(`select slug from public.published_itineraries where id = 'pub_spiti123'`)
    expect(inserted.rows[0]?.slug).toBe('spiti-valley-shimla-to-manali')

    await db.exec(`
      update public.published_itineraries set title = 'Updated Spiti Route 2027' where id = 'pub_spiti123';
    `)
    const updated = await db.query<{ title: string; slug: string }>(`select title, slug from public.published_itineraries where id = 'pub_spiti123'`)
    expect(updated.rows[0]?.title).toBe('Updated Spiti Route 2027')
    expect(updated.rows[0]?.slug).toBe('spiti-valley-shimla-to-manali')
  })

  it('enforces uniqueness, creator mode, and reserved handles via set_creator_handle and exposes get_public_profile_by_handle', async () => {
    await setAuthUser(nonCreator)
    const nonCreatorRes = await db.query<{ res: { ok: boolean; error?: string } }>(`select public.set_creator_handle('viewer') as res`)
    expect(nonCreatorRes.rows[0]?.res.ok).toBe(false)

    await setAuthUser(creatorA)
    const reservedRes = await db.query<{ res: { ok: boolean; error?: string } }>(`select public.set_creator_handle('yatraflow') as res`)
    expect(reservedRes.rows[0]?.res.ok).toBe(false)

    const okA = await db.query<{ res: { ok: boolean; creator_handle?: string } }>(`select public.set_creator_handle('Hasnain') as res`)
    expect(okA.rows[0]?.res).toEqual({ ok: true, creator_handle: 'hasnain' })

    await setAuthUser(creatorB)
    const dupRes = await db.query<{ res: { ok: boolean; error?: string } }>(`select public.set_creator_handle('HASNAIN') as res`)
    expect(dupRes.rows[0]?.res.ok).toBe(false)

    await setAuthUser(brand)
    const okBrand = await db.query<{ res: { ok: boolean; creator_handle?: string } }>(`select public.set_creator_handle('yatraflow') as res`)
    expect(okBrand.rows[0]?.res).toEqual({ ok: true, creator_handle: 'yatraflow' })

    await setAuthUser(null)
    const anonCard = await db.query<{ id: string; creator_handle: string }>(`select id, creator_handle from public.get_public_profile_by_handle('HASNAIN')`)
    expect(anonCard.rows).toEqual([{ id: creatorA, creator_handle: 'hasnain' }])
  })
})

const readLf = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')

describe('#1175/#1177 creator handle reservations', () => {
  const migration = readLf('supabase/migrations/20261207a_creator_handle_reservations.sql')
  const schema = readLf('supabase/schema.sql')
  const creatorRoute = readLf('api/_c.js')

  it('keeps the schema mirror identical to the migration', () => {
    expect(schema.trimEnd().endsWith(migration.trimEnd())).toBe(true)
  })

  it('serializes handle changes on sorted advisory locks in both functions', () => {
    const guard = migration.slice(
      migration.indexOf('function public.guard_profile_creator_handle'),
      migration.indexOf('revoke all on function public.guard_profile_creator_handle'),
    )
    const redeem = migration.slice(
      migration.indexOf('function public.redeem_creator_claim'),
      migration.indexOf('revoke all on function public.redeem_creator_claim'),
    )
    expect(guard).toContain('pg_advisory_xact_lock')
    expect(guard).toContain('array_agg(h order by h)')
    expect(redeem).toContain('pg_advisory_xact_lock')
  })

  it('creates a server-only released handle table with RLS', () => {
    expect(migration).toContain('create table if not exists public.released_creator_handles')
    expect(migration).toContain('user_id uuid not null references auth.users(id) on delete cascade')
    expect(migration).toContain('alter table public.released_creator_handles enable row level security')
    expect(migration).toMatch(/revoke all on public\.released_creator_handles from public, anon, authenticated/)
  })

  it('reserves a released handle to its owner in the guard', () => {
    expect(migration).toContain('insert into public.released_creator_handles (handle, user_id)')
    expect(migration).toContain('on conflict (handle) do nothing')
    expect(migration).toContain('creator_handle is reserved after release')
    expect(migration).toContain('delete from public.released_creator_handles where handle = new.creator_handle')
  })

  it('moves the shadow handle to the claimer before the shadow user is deleted', () => {
    const clearCard = migration.indexOf('update public.profile_cards set creator_handle = null where id = v_claim.shadow_profile_id')
    const moveReservations = migration.indexOf('update public.released_creator_handles')
    const moveHandle = migration.indexOf('set creator_handle = v_shadow_handle')
    const deleteShadow = migration.indexOf('delete from auth.users where id = v_claim.shadow_profile_id')
    expect(clearCard).toBeGreaterThan(-1)
    expect(moveReservations).toBeGreaterThan(clearCard)
    expect(moveHandle).toBeGreaterThan(moveReservations)
    expect(deleteShadow).toBeGreaterThan(moveHandle)
  })

  it('sends the legacy ID link to the handle with a short-cache 302', () => {
    expect(creatorRoute).toMatch(
      /res\.setHeader\('location', loc\)\n\s+(\/\/[^\n]*\n\s+)*res\.setHeader\('cache-control', 'public, max-age=300'\)\n\s+res\.status\(302\)/,
    )
  })
})

describe('#1175/#1177 creator handle reservations on PGlite', () => {
  const brand = BRAND_CREATOR_ID
  const ownerA = '1250e5c4-7d87-4813-8843-8ee16c45d757'
  const otherB = '9263c9d6-0000-4000-8000-000000000002'
  const shadowOne = '9263c9d6-0000-4000-8000-000000000010'
  const shadowTwo = '9263c9d6-0000-4000-8000-000000000011'
  const claimerNoHandle = '9263c9d6-0000-4000-8000-000000000012'
  const claimerWithHandle = '9263c9d6-0000-4000-8000-000000000013'
  const claimOneToken = 'a'.repeat(64)
  const claimTwoToken = 'b'.repeat(64)
  let db: PGlite

  const asUser = async (uid: string | null) => {
    await db.exec(`select set_config('request.jwt.claim.sub', ${uid ? `'${uid}'` : "''"}, false)`)
  }
  const setHandle = async (handle: string) =>
    (
      await db.query<{ res: { ok: boolean; error?: string; creator_handle?: string } }>(
        `select public.set_creator_handle('${handle}') as res`,
      )
    ).rows[0]?.res

  beforeAll(async () => {
    db = new PGlite()
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin;
      create schema auth;
      create table auth.users(
        id uuid primary key,
        email text,
        raw_user_meta_data jsonb not null default '{}'::jsonb,
        raw_app_meta_data jsonb not null default '{}'::jsonb,
        created_at timestamptz not null default now()
      );
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
      $$;
      create publication supabase_realtime;
    `)
    await db.exec(readLf('supabase/schema.sql'))
    await db.exec(readLf('supabase/migrations/20261207a_creator_handle_reservations.sql'))
    await db.exec(`
      insert into auth.users (id, email) values
        ('${brand}', 'team@yatraflow.in'),
        ('${ownerA}', 'owner@example.com'),
        ('${otherB}', 'other@example.com'),
        ('${shadowOne}', 'shadow-one@claim.invalid'),
        ('${shadowTwo}', 'shadow-two@claim.invalid'),
        ('${claimerNoHandle}', 'claimer-one@example.com'),
        ('${claimerWithHandle}', 'claimer-two@example.com');
      select set_config('request.jwt.claims', '{"app_metadata":{"role":"masteradmin"}}', false);
      insert into public.profiles (id, email, name, is_creator) values
        ('${brand}', 'team@yatraflow.in', 'YatraFlow', true),
        ('${ownerA}', 'owner@example.com', 'Owner', true),
        ('${otherB}', 'other@example.com', 'Other', true),
        ('${shadowOne}', 'shadow-one@claim.invalid', 'Shadow One', true),
        ('${shadowTwo}', 'shadow-two@claim.invalid', 'Shadow Two', true),
        ('${claimerNoHandle}', 'claimer-one@example.com', 'Claimer One', true),
        ('${claimerWithHandle}', 'claimer-two@example.com', 'Claimer Two', true)
      on conflict (id) do update set
        email = excluded.email,
        name = excluded.name,
        is_creator = excluded.is_creator;
      select set_config('request.jwt.claims', '{}', false);
    `)
  }, 120_000)

  afterAll(async () => {
    await db.close()
  })

  it('reserves a renamed handle to its owner and refuses another user', async () => {
    await asUser(ownerA)
    expect(await setHandle('alpha')).toEqual({ ok: true, creator_handle: 'alpha' })
    expect(await setHandle('alpha-two')).toEqual({ ok: true, creator_handle: 'alpha-two' })

    const released = await db.query<{ handle: string; user_id: string }>(
      `select handle, user_id from public.released_creator_handles order by handle`,
    )
    expect(released.rows).toEqual([{ handle: 'alpha', user_id: ownerA }])

    await asUser(otherB)
    expect(await setHandle('alpha')).toEqual({ ok: false, error: 'That handle is already taken.' })

    await asUser(ownerA)
    expect(await setHandle('alpha')).toEqual({ ok: true, creator_handle: 'alpha' })
    const after = await db.query<{ handle: string }>(`select handle from public.released_creator_handles order by handle`)
    expect(after.rows).toEqual([{ handle: 'alpha-two' }])
  })

  it('moves the shadow handle on claim and keeps a claimer handle', async () => {
    // Isolate the handle move: the bundle lock has its own contract tests.
    await db.exec(`
      create or replace function public.lock_creator_claim_bundle(p_claim public.creator_profile_claims)
      returns void language plpgsql as $$ begin return; end $$;
      update public.profiles set creator_handle = 'shadow-one' where id = '${shadowOne}';
      update public.profiles set creator_handle = 'shadow-two' where id = '${shadowTwo}';
      update public.profiles set creator_handle = 'kept-handle' where id = '${claimerWithHandle}';
      insert into public.creator_profile_claims
        (id, token_hash, shadow_profile_id, trip_ids, target_name, expires_at, created_by)
      values
        ('30000000-0000-4000-8000-000000000001', '${claimOneToken}', '${shadowOne}',
         array['40000000-0000-4000-8000-000000000001']::uuid[], 'Shadow One', now() + interval '1 day', '${brand}'),
        ('30000000-0000-4000-8000-000000000002', '${claimTwoToken}', '${shadowTwo}',
         array['40000000-0000-4000-8000-000000000002']::uuid[], 'Shadow Two', now() + interval '1 day', '${brand}');
    `)

    const first = await db.query<{ result: { claimer_id: string } }>(
      `select public.redeem_creator_claim('${claimOneToken}', '${claimerNoHandle}') as result`,
    )
    expect(first.rows[0]?.result.claimer_id).toBe(claimerNoHandle)
    const moved = await db.query<{ creator_handle: string | null }>(
      `select creator_handle from public.profiles where id = '${claimerNoHandle}'`,
    )
    expect(moved.rows).toEqual([{ creator_handle: 'shadow-one' }])

    await db.query(`select public.redeem_creator_claim('${claimTwoToken}', '${claimerWithHandle}')`)
    const kept = await db.query<{ creator_handle: string | null }>(
      `select creator_handle from public.profiles where id = '${claimerWithHandle}'`,
    )
    expect(kept.rows).toEqual([{ creator_handle: 'kept-handle' }])

    const shadows = await db.query<{ count: number }>(
      `select count(*)::int as count from public.profiles where id in ('${shadowOne}', '${shadowTwo}')`,
    )
    expect(shadows.rows).toEqual([{ count: 0 }])
  }, 60_000)
})
