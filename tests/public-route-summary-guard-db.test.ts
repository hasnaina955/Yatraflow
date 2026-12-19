// #1109 follow-up: the trigger must actually coarsen a stored start on a real
// database. The source-scan test (tests/public-route-summary-guard.test.ts) only
// proves a string exists; a semantically empty jsonb_set passes it. This one runs
// the guard migration on PGlite and asserts the ROW, so a no-op trigger fails.
//
// Only coarsen_public_place is lifted from the privacy migration: the rest of that
// file redefines get_public_trip against the full trips table, which this focused
// harness does not build. The guard itself is loaded verbatim from its file.
//
// #1116 item 3: the array-of-strings CHECK is loaded verbatim after the guard,
// so these tests run against the same column rule as production.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const GUARD = 'supabase/migrations/20261202_public_route_summary_guard.sql'
const ARRAY_CHECK = 'supabase/migrations/20261220_route_summary_array_check.sql'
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
  await db.exec(readFileSync(resolve(process.cwd(), ARRAY_CHECK), 'utf8'))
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

  // #1116 item 3 changes this test on purpose. It used to store the object and
  // read it back. The trigger still does not rewrite the object, but the CHECK
  // now refuses the write, so the bad write surfaces as an error to the writer.
  it('refuses a non-array summary, so a bad write surfaces at the writer', async () => {
    await expect(db.query(
      `insert into public.published_itineraries (id, route_summary)
       values ('pub_bad', '{"not":"an array"}'::jsonb)`
    )).rejects.toThrow(/published_itineraries_route_summary_string_array/)
    expect(await summary('pub_bad')).toBeUndefined()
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

describe('#1116 item 3: route_summary is an array of strings, on a real database', () => {
  const quarantine = async () => (await db.query<{ pub_id: string; route_summary: unknown }>(
    `select pub_id, route_summary from public.published_itineraries_route_summary_quarantine order by pub_id`
  )).rows

  it.each([
    ['an object in slot 0', '[{"address": "Flat 3B, Palm Grove"}, "Munnar"]'],
    ['a number item', '[560038, "Kochi"]'],
    ['a nested array, which a lax jsonpath lets through', '[["42 MG Road"], "Coorg"]'],
    ['a JSON null item', '["Kochi", null]'],
    ['a JSON null value', 'null'],
    ['a JSON string value', '"Delhi & Agra"'],
  ])('refuses %s', async (_label, json) => {
    await expect(db.query(
      `insert into public.published_itineraries (id, route_summary) values ('pub_shape', $1::jsonb)`, [json]
    )).rejects.toThrow(/published_itineraries_route_summary_string_array/)
  })

  it('accepts an empty array and an empty start slot', async () => {
    await db.query(`insert into public.published_itineraries (id, route_summary) values ('pub_none', '[]'::jsonb)`)
    expect(await summary('pub_none')).toEqual([])
    expect((await summary('pub_empty'))?.[0]).toBe('')
  })

  it('repairs a bad row stored before the constraint, and keeps the original in quarantine', async () => {
    const sql = readFileSync(resolve(process.cwd(), ARRAY_CHECK), 'utf8')
    await db.exec('alter table public.published_itineraries drop constraint published_itineraries_route_summary_string_array')
    await db.query(
      `insert into public.published_itineraries (id, route_summary) values
         ('pub_old_obj', '{"raw": "Flat 3B, Palm Grove"}'::jsonb),
         ('pub_old_slot0', '[{"address": "Flat 3B"}, "Munnar", 5, "Kochi"]'::jsonb),
         ('pub_old_tail', '["Kochi", null, "Munnar"]'::jsonb)`
    )
    await db.exec(sql)
    // The repaired value is the one the readers already show (rowToPublished).
    expect(await summary('pub_old_obj')).toEqual([])
    expect(await summary('pub_old_slot0')).toEqual(['', 'Munnar', 'Kochi'])
    expect(await summary('pub_old_tail')).toEqual(['Kochi', 'Munnar'])
    expect(await quarantine()).toEqual([
      { pub_id: 'pub_old_obj', route_summary: { raw: 'Flat 3B, Palm Grove' } },
      { pub_id: 'pub_old_slot0', route_summary: [{ address: 'Flat 3B' }, 'Munnar', 5, 'Kochi'] },
      { pub_id: 'pub_old_tail', route_summary: ['Kochi', null, 'Munnar'] },
    ])
    // A rerun finds no bad row, so it copies nothing and changes nothing.
    await db.exec(sql)
    expect(await quarantine()).toHaveLength(3)
    expect(await summary('pub_old_slot0')).toEqual(['', 'Munnar', 'Kochi'])
  })

  it('keeps the quarantine table off the API surface', async () => {
    const { rows } = await db.query<{ rls: boolean; acl: string | null }>(
      `select c.relrowsecurity as rls, array_to_string(c.relacl, ',') as acl from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'published_itineraries_route_summary_quarantine'`
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].rls).toBe(true)
    expect(rows[0].acl ?? '').not.toMatch(/anon=/)
    expect(rows[0].acl ?? '').not.toMatch(/authenticated=/)
  })
})
