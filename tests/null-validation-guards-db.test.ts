// #1313 — NULL validation guards for decide_trip_join, admin_set_trip_visibility,
// and admin_delete_user, exercised for real on PGlite against the shipped SQL.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8').replace(/\r\n/g, '\n')

const MIGRATION = 'supabase/migrations/20261224_null_validation_guards.sql'
const CHAIN = [
  'supabase/schema.sql',
  'supabase/migrations/20260909_masteradmin.sql',
  'supabase/migrations/20260916_admin_delete_user.sql',
  'supabase/migrations/20260918_payments_rail.sql',
  'supabase/migrations/20260918_payments_security.sql',
  'supabase/migrations/20260921_admin_revenue.sql',
  'supabase/migrations/20260925_publication_soft_unpublish.sql',
  'supabase/migrations/20260929_admin_rpc_grant_lockdown.sql',
  'supabase/migrations/20261210_account_deletion.sql',
]

const id = (n: number) => `13130000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ADMIN = id(1)
const OWNER = id(2)
const JOINER = id(3)
const DISABLED = id(4)
const CREATOR = id(5)
const PLAIN_USER = id(6)
const TRIP = id(11)
const CREATOR_TRIP = id(12)
const PUB = 'pub_1313_creator'

let db: PGlite

async function asUser(userId: string | null, role: 'anon' | 'authenticated' = 'authenticated', isAdmin = false) {
  const claims = userId
    ? JSON.stringify({
        sub: userId,
        role,
        app_metadata: isAdmin ? { role: 'masteradmin' } : {},
      })
    : ''
  await db.exec(`reset role;`)
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId ?? ''])
  await db.query(`select set_config('request.jwt.claim.role', $1, false)`, [role])
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims])
  await db.exec(`set role ${role};`)
}

async function resetDbRole() {
  await db.exec(`reset role; reset request.jwt.claim.sub; reset request.jwt.claim.role; reset request.jwt.claims;`)
}

async function count(sql: string): Promise<number> {
  return (await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0].n
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (
      id uuid primary key,
      email text,
      raw_user_meta_data jsonb not null default '{}'::jsonb,
      raw_app_meta_data jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
    $$;
    create function auth.role() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.role', true), '')
    $$;
    create function auth.email() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.email', true), '')
    $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    create publication supabase_realtime;
  `)

  for (const file of CHAIN) {
    await db.exec(read(file))
  }

  // Run the replacement migration twice to verify idempotency.
  const migration = read(MIGRATION)
  await db.exec(migration)
  await db.exec(migration)

  await db.exec(`
    insert into auth.users (id, email, raw_app_meta_data) values
      ('${ADMIN}', 'admin-1313@example.com', '{"role":"masteradmin"}'),
      ('${OWNER}', 'owner-1313@example.com', '{}'),
      ('${JOINER}', 'joiner-1313@example.com', '{}'),
      ('${DISABLED}', 'disabled-1313@example.com', '{}'),
      ('${CREATOR}', 'creator-1313@example.com', '{}'),
      ('${PLAIN_USER}', 'plain-1313@example.com', '{}');

    update public.profiles set is_disabled = true where id = '${DISABLED}';

    insert into public.trips (id, owner_id, name, visibility, invite_code, days, updated_at) values
      ('${TRIP}', '${OWNER}', 'Null guard trip', 'private', 'NULL1313', '[]'::jsonb, 1000),
      ('${CREATOR_TRIP}', '${CREATOR}', 'Creator published trip', 'public', 'CREA1313', '[]'::jsonb, 1000);
    update public.trips set invite_code = 'NULL1313' where id = '${TRIP}';

    insert into public.trip_members (trip_id, user_id, role, joined_at) values
      ('${TRIP}', '${OWNER}', 'owner', 1000),
      ('${CREATOR_TRIP}', '${CREATOR}', 'owner', 1000)
    on conflict (trip_id, user_id) do nothing;

    insert into public.published_itineraries
      (id, trip_id, creator_id, title, tagline, duration_days,
       estimated_budget_per_person_inr, premium_price_inr, free_day_indexes)
    values
      ('${PUB}', '${CREATOR_TRIP}', '${CREATOR}', 'Published 1313 route', 'Route', 3, 10000, null, '[0]'::jsonb);
  `)
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe('#1313 NULL validation guards (PGlite)', () => {
  it('mirrors decide_trip_join between the migration and supabase/schema.sql', () => {
    const migration = read(MIGRATION)
    const schema = read('supabase/schema.sql')
    const fnStart = migration.indexOf('create or replace function public.decide_trip_join')
    const fnEnd = migration.indexOf('revoke all on function public.decide_trip_join', fnStart)
    const schemaStart = schema.lastIndexOf('create or replace function public.decide_trip_join')
    const schemaEnd = schema.indexOf('revoke all on function public.decide_trip_join', schemaStart)

    expect(fnStart).toBeGreaterThan(-1)
    expect(schemaStart).toBeGreaterThan(-1)
    expect(schema.slice(schemaStart, schemaEnd)).toBe(migration.slice(fnStart, fnEnd))
  })

  it('keeps all three RPCs authenticated-only after two migration runs', async () => {
    await resetDbRole()
    const signatures = [
      'public.decide_trip_join(uuid, boolean)',
      'public.admin_set_trip_visibility(uuid, text)',
      'public.admin_delete_user(uuid, boolean)',
    ]
    for (const sig of signatures) {
      const r = await db.query<{ anon_ok: boolean; auth_ok: boolean }>(
        `select
           has_function_privilege('anon', $1, 'execute') as anon_ok,
           has_function_privilege('authenticated', $1, 'execute') as auth_ok`,
        [sig],
      )
      expect(r.rows[0], sig).toEqual({ anon_ok: false, auth_ok: true })
    }
  })

  it('decide_trip_join rejects NULL p_approve without approving, and enforces auth first', async () => {
    let requestId: string
    await asUser(JOINER)
    try {
      const req = await db.query<{ id: string }>(`select public.request_trip_join('NULL1313') as id`)
      requestId = req.rows[0].id
    } finally {
      await resetDbRole()
    }

    const beforeVersion = (await db.query<{ v: number }>(`select access_version::int as v from public.trips where id = '${TRIP}'`)).rows[0].v

    // Disabled caller still gets 42501 ahead of parameter validation.
    await asUser(DISABLED)
    try {
      await expect(db.query(`select public.decide_trip_join($1, null)`, [requestId]))
        .rejects.toMatchObject({ code: '42501', message: expect.stringMatching(/enabled account/i) })
    } finally {
      await resetDbRole()
    }

    // Owner passing NULL gets explicit 22023 and the request stays pending.
    await asUser(OWNER)
    try {
      await expect(db.query(`select public.decide_trip_join($1, null)`, [requestId]))
        .rejects.toMatchObject({ code: '22023', message: 'Choose whether to approve or decline the request.' })
    } finally {
      await resetDbRole()
    }

    const reqAfterNull = await db.query<{ status: string }>(`select status from public.trip_join_requests where id = $1`, [requestId])
    expect(reqAfterNull.rows[0].status).toBe('pending')
    expect(await count(`public.trip_member_access where trip_id = '${TRIP}' and user_id = '${JOINER}'`)).toBe(0)
    expect(await count(`public.trip_members where trip_id = '${TRIP}' and user_id = '${JOINER}'`)).toBe(0)
    const afterNullVersion = (await db.query<{ v: number }>(`select access_version::int as v from public.trips where id = '${TRIP}'`)).rows[0].v
    expect(afterNullVersion).toBe(beforeVersion)

    // Explicit approval still works, and NULL on an already-decided request also raises 22023.
    await asUser(OWNER)
    try {
      expect((await db.query<{ s: string }>(`select public.decide_trip_join($1, true) as s`, [requestId])).rows[0].s).toBe('approved')
      expect((await db.query<{ s: string }>(`select public.decide_trip_join($1, true) as s`, [requestId])).rows[0].s).toBe('approved')
      await expect(db.query(`select public.decide_trip_join($1, null)`, [requestId]))
        .rejects.toMatchObject({ code: '22023', message: 'Choose whether to approve or decline the request.' })
    } finally {
      await resetDbRole()
    }
    expect(await count(`public.trip_member_access where trip_id = '${TRIP}' and user_id = '${JOINER}' and state = 'active'`)).toBe(1)
  })

  it('admin_set_trip_visibility rejects NULL and invalid values before auditing', async () => {
    // Non-admin still hits the admin gate first.
    await asUser(OWNER)
    try {
      await expect(db.query(`select public.admin_set_trip_visibility($1, null)`, [TRIP]))
        .rejects.toThrow('admin only')
    } finally {
      await resetDbRole()
    }

    const auditsBefore = await count(`public.admin_audit where target_id = '${TRIP}'`)

    await asUser(ADMIN, 'authenticated', true)
    try {
      await expect(db.query(`select public.admin_set_trip_visibility($1, null)`, [TRIP]))
        .rejects.toThrow('visibility must be private or public')
      await expect(db.query(`select public.admin_set_trip_visibility($1, 'friends')`, [TRIP]))
        .rejects.toThrow('visibility must be private or public')
    } finally {
      await resetDbRole()
    }

    expect(await count(`public.admin_audit where target_id = '${TRIP}'`)).toBe(auditsBefore)
    expect((await db.query<{ v: string }>(`select visibility as v from public.trips where id = '${TRIP}'`)).rows[0].v).toBe('private')

    // Valid flips still work and audit properly.
    await asUser(ADMIN, 'authenticated', true)
    try {
      await db.query(`select public.admin_set_trip_visibility($1, 'public')`, [TRIP])
      await db.query(`select public.admin_set_trip_visibility($1, 'private')`, [TRIP])
    } finally {
      await resetDbRole()
    }
    expect(await count(`public.admin_audit where target_id = '${TRIP}' and action = 'trip.set_visibility'`)).toBe(2)
    expect((await db.query<{ v: string }>(`select visibility as v from public.trips where id = '${TRIP}'`)).rows[0].v).toBe('private')
  })

  it('admin_delete_user treats NULL p_force as false for guard and audit', async () => {
    // Non-admin still hits the admin gate first.
    await asUser(OWNER)
    try {
      await expect(db.query(`select public.admin_delete_user($1, null)`, [CREATOR]))
        .rejects.toThrow('admin only')
    } finally {
      await resetDbRole()
    }

    // Creator with a published itinerary cannot be deleted with explicit NULL p_force.
    await asUser(ADMIN, 'authenticated', true)
    try {
      await expect(db.query(`select public.admin_delete_user($1, null)`, [CREATOR]))
        .rejects.toThrow(/user has 1 published itinerary\(ies\) — confirm force to delete them too/)
    } finally {
      await resetDbRole()
    }

    expect(await count(`auth.users where id = '${CREATOR}'`)).toBe(1)
    expect(await count(`public.published_itineraries where id = '${PUB}'`)).toBe(1)
    expect(await count(`public.admin_audit where target_id = '${CREATOR}'`)).toBe(0)

    // A user with zero published itineraries can be deleted with explicit NULL p_force,
    // and the audit row records boolean false rather than JSON null.
    await asUser(ADMIN, 'authenticated', true)
    try {
      await db.query(`select public.admin_delete_user($1, null)`, [PLAIN_USER])
    } finally {
      await resetDbRole()
    }

    expect(await count(`auth.users where id = '${PLAIN_USER}'`)).toBe(0)
    const plainAudit = await db.query<{ detail: { force: unknown; published: number } }>(
      `select detail from public.admin_audit where action = 'user.delete' and target_id = $1`,
      [PLAIN_USER],
    )
    expect(plainAudit.rows).toHaveLength(1)
    expect(plainAudit.rows[0].detail.force).toBe(false)
    expect(plainAudit.rows[0].detail.published).toBe(0)

    // Explicit true still deletes the creator and published itinerary and logs force: true.
    await asUser(ADMIN, 'authenticated', true)
    try {
      await db.query(`select public.admin_delete_user($1, true)`, [CREATOR])
    } finally {
      await resetDbRole()
    }

    expect(await count(`auth.users where id = '${CREATOR}'`)).toBe(0)
    expect(await count(`public.published_itineraries where id = '${PUB}'`)).toBe(0)
    const creatorAudit = await db.query<{ detail: { force: unknown; published: number } }>(
      `select detail from public.admin_audit where action = 'user.delete' and target_id = $1`,
      [CREATOR],
    )
    expect(creatorAudit.rows).toHaveLength(1)
    expect(creatorAudit.rows[0].detail.force).toBe(true)
    expect(creatorAudit.rows[0].detail.published).toBe(1)
  })
})
