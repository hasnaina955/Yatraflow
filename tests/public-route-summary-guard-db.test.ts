// #1109 follow-up: the trigger must actually coarsen a stored start on a real
// database. The source-scan test (tests/public-route-summary-guard.test.ts) only
// proves a string exists; a semantically empty jsonb_set passes it. This one runs
// the guard migration on PGlite and asserts the ROW, so a no-op trigger fails.
//
// Only coarsen_public_place is lifted from the privacy migration: the rest of that
// file redefines get_public_trip against the full trips table, which this focused
// harness does not build. The guard itself is loaded verbatim from its file.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const GUARD = 'supabase/migrations/20261202_public_route_summary_guard.sql'
const PRIVACY = 'supabase/migrations/20261201b_public_place_last_segment.sql'

/** coarsen_public_place, copied verbatim from the privacy migration. */
function coarsenFunction() {
  const text = readFileSync(resolve(process.cwd(), PRIVACY), 'utf8')
  const start = text.indexOf('create or replace function public.coarsen_public_place')
  if (start < 0) throw new Error('coarsen_public_place not found')
  const end = text.indexOf('$$;', start)
  return text.slice(start, end + 3)
}

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create table public.trips (id text primary key, days jsonb not null default '[]'::jsonb);
    create table public.published_itineraries (
      id text primary key,
      route_summary jsonb not null default '[]'::jsonb
    );
  `)
  await db.exec(coarsenFunction())
  await db.exec(readFileSync(resolve(process.cwd(), GUARD), 'utf8'))
}, 120_000)

afterAll(async () => {
  await db?.close()
})

async function summary(id: string) {
  const { rows } = await db.query<{ route_summary: unknown[] }>(
    'select route_summary from public.published_itineraries where id = $1', [id]
  )
  return rows[0]?.route_summary
}

describe('#1109 start-slot write guard, on a real database', () => {
  it('coarsens a raw street address on INSERT', async () => {
    await db.query(
      `insert into public.published_itineraries (id, route_summary)
       values ('pub_insert', '["42 MG Road, Bengaluru, Karnataka", "Coorg"]'::jsonb)`
    )
    expect((await summary('pub_insert'))?.[0]).toBe('Karnataka')
  })

  it('coarsens a raw street address on UPDATE', async () => {
    await db.query(`update public.published_itineraries set route_summary = '["12 Palm Grove, Kochi", "Munnar"]'::jsonb where id = 'pub_insert'`)
    expect((await summary('pub_insert'))?.[0]).toBe('Kochi')
  })

  it('coarsens on an upsert, which is the path a previous-version client takes', async () => {
    await db.query(
      `insert into public.published_itineraries (id, route_summary)
       values ('pub_insert', '["Flat 3B, Palm Grove, Kochi", "Munnar"]'::jsonb)
       on conflict (id) do update set route_summary = excluded.route_summary`
    )
    expect((await summary('pub_insert'))?.[0]).toBe('Kochi')
  })

  it('leaves a non-array summary alone, so a bad write still surfaces', async () => {
    await db.query(
      `insert into public.published_itineraries (id, route_summary)
       values ('pub_bad', '{"not":"an array"}'::jsonb)`
    )
    expect(await summary('pub_bad')).toEqual({ not: 'an array' })
  })

  it('leaves an empty slot 0 alone rather than inventing a place', async () => {
    await db.query(
      `insert into public.published_itineraries (id, route_summary)
       values ('pub_empty', '["", "Coorg"]'::jsonb)`
    )
    expect((await summary('pub_empty'))?.[0]).toBe('')
  })

  it('is idempotent: re-applying the migration keeps working', async () => {
    await db.exec(readFileSync(resolve(process.cwd(), GUARD), 'utf8'))
    await db.query(
      `insert into public.published_itineraries (id, route_summary)
       values ('pub_again', '["7 Hill View, Shimla", "Manali"]'::jsonb)`
    )
    expect((await summary('pub_again'))?.[0]).toBe('Shimla')
  })

  it('rewrites a raw start that was stored before the trigger existed', async () => {
    // A row published before this release, then left alone by the owner.
    await db.exec(`
      alter table public.published_itineraries disable trigger published_itineraries_coarsen_start;
      insert into public.published_itineraries (id, route_summary)
        values ('pub_stale', '["42 MG Road, Bengaluru, Karnataka", "Coorg"]'::jsonb);
      alter table public.published_itineraries enable trigger published_itineraries_coarsen_start;
    `)
    expect((await summary('pub_stale'))?.[0]).toBe('42 MG Road, Bengaluru, Karnataka')
    await db.exec(readFileSync(resolve(process.cwd(), GUARD), 'utf8'))
    expect((await summary('pub_stale'))?.[0]).toBe('Karnataka')
    expect((await summary('pub_stale'))?.[1]).toBe('Coorg')
  })

  it('grants nothing to the API roles', async () => {
    const { rows } = await db.query<{ acl: string | null }>(
      `select array_to_string(p.proacl, ',') as acl from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'coarsen_public_route_summary'`
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].acl ?? '').not.toMatch(/anon=/)
    expect(rows[0].acl ?? '').not.toMatch(/authenticated=/)
  })
})
