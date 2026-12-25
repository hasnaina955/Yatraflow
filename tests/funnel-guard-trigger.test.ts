import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { TRANSPORT_MODES } from '../src/data/types'
import { CALC_PREFILL_SLUGS } from '../src/lib/calcPrefillCore'
import { CREATE_STAGES } from '../src/lib/createEvents'

const owner = '11111111-1111-4111-8111-111111111111'
const trip = '22222222-2222-4222-8222-222222222222'
const session = '0123456789abcdef0123456789abcdef'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('test.uid', true), '')::uuid
    $$;
    create table public.trips (id uuid primary key, owner_id uuid not null);
    create table public.trip_members (trip_id uuid, user_id uuid, role text);
    create table public.create_funnel_events (
      id bigserial primary key, event text not null, session_id text, user_id uuid,
      trip_id uuid, at timestamptz, phase text, meta jsonb
    );
    insert into public.trips (id, owner_id) values ('${trip}', '${owner}');
    insert into public.trip_members (trip_id, user_id, role) values ('${trip}', '${owner}', 'owner');
    select set_config('test.uid', '${owner}', false);
  `)
  const migration = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261209d_funnel_guard_modes.sql'),
    'utf8',
  ).replace(/\r\n/g, '\n')
  await db.exec(migration)
  await db.exec(migration)
  await db.exec(`
    create trigger create_funnel_guard before insert on public.create_funnel_events
      for each row execute function public.guard_create_funnel_event();
  `)
  const stagesMigration = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261225_create_funnel_abandon_steps.sql'),
    'utf8',
  )
  await db.exec(stagesMigration)
  await db.exec(stagesMigration)
})

afterAll(async () => { await db?.close() })

async function insertEvent(event: string, meta: Record<string, unknown> | null) {
  await db.query(
    `insert into public.create_funnel_events (event, session_id, trip_id, meta)
     values ($1, $2, $3, $4::jsonb)`,
    [event, session, trip, meta === null ? null : JSON.stringify(meta)],
  )
  const row = await db.query<{ meta: Record<string, unknown> | null }>(
    `select meta from public.create_funnel_events order by id desc limit 1`,
  )
  return row.rows[0]?.meta ?? null
}

const submitted = (meta: Record<string, unknown>) => insertEvent('submitted', meta)

describe('guard_create_funnel_event keeps the submitted meta', () => {
  it('keeps a rented-motorcycle submit', async () => {
    expect(await submitted({ days: 3, travellers: 2, mode: 'rented-motorcycle' }))
      .toEqual({ days: 3, travellers: 2, mode: 'rented-motorcycle' })
  })

  it('keeps a known calcSlug', async () => {
    const meta = await submitted({ days: 3, travellers: 2, mode: 'car', calcSlug: 'goa' })
    expect(meta).toHaveProperty('calcSlug', 'goa')
  })

  it('drops an unknown calcSlug', async () => {
    const meta = await submitted({ days: 3, travellers: 2, mode: 'car', calcSlug: 'paris' })
    expect(meta).toEqual({ days: 3, travellers: 2, mode: 'car' })
    expect(meta).not.toHaveProperty('calcSlug')
  })

  it('drops extra keys the app does not send', async () => {
    const meta = await submitted({ days: 3, travellers: 2, mode: 'car', name: 'Asha' })
    expect(meta).toEqual({ days: 3, travellers: 2, mode: 'car' })
    expect(meta).not.toHaveProperty('name')
  })

  it('still nulls meta for a started event', async () => {
    expect(await insertEvent('started', { anything: 'x' })).toBeNull()
  })
})

describe('the SQL allow-lists match the TypeScript constants', () => {
  for (const mode of TRANSPORT_MODES) {
    it(`keeps mode '${mode}'`, async () => {
      expect(await submitted({ days: 3, travellers: 2, mode }))
        .toEqual({ days: 3, travellers: 2, mode })
    })
  }

  for (const calcSlug of CALC_PREFILL_SLUGS) {
    it(`keeps calcSlug '${calcSlug}'`, async () => {
      expect(await submitted({ days: 3, travellers: 2, mode: 'car', calcSlug }))
        .toEqual({ days: 3, travellers: 2, mode: 'car', calcSlug })
    })
  }

  it.each(CREATE_STAGES)('keeps abandonment stage %s and drops extra fields', async lastStage => {
    expect(await insertEvent('abandoned', { lastStage, name: 'Asha' })).toEqual({ lastStage })
  })

  it('drops a stage that the app does not recognize', async () => {
    expect(await insertEvent('abandoned', { lastStage: 'Asha' })).toBeNull()
  })
})
