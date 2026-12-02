// P2-3: trips created before the autoRole marker, whose owner already moved the
// start, must stop leaking. The guard migration tags the first auto stop of day 0,
// so the role branch drops it. This runs that backfill on PGlite and asserts the
// row, including the two cases that must NOT be tagged.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const GUARD = 'supabase/migrations/20261202_public_route_summary_guard.sql'

/** The backfill block, lifted from the migration so the test cannot drift from it. */
function backfill() {
  const text = readFileSync(resolve(process.cwd(), GUARD), 'utf8')
  const start = text.indexOf('-- ---------------------------------------------- legacy anchor backfill')
  const end = text.indexOf('commit;', start)
  if (start < 0 || end < 0) throw new Error('backfill block not found')
  return text.slice(start, end)
}

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create table public.trips (id text primary key, days jsonb not null default '[]'::jsonb);
  `)
}, 60_000)

afterAll(async () => {
  await db?.close()
})

async function firstStop(id: string) {
  const { rows } = await db.query<{ stop: Record<string, unknown> }>(
    `select days -> 0 -> 'stops' -> 0 as stop from public.trips where id = $1`, [id]
  )
  return rows[0]?.stop
}

describe('#1109 legacy anchor backfill', () => {
  it('tags an unmarked auto start anchor in day 0', async () => {
    await db.query(`insert into public.trips (id, days) values ('t_legacy', $1)`, [
      JSON.stringify([{ index: 0, stops: [{ id: 'a', auto: true, title: '12 Palm Grove, Kochi', lat: 9.93, lng: 76.26, orderInDay: 1 }] }]),
    ])
    await db.exec(backfill())
    expect((await firstStop('t_legacy'))?.autoRole).toBe('start')
  })

  it('does not tag a user stop, which is never auto', async () => {
    await db.query(`insert into public.trips (id, days) values ('t_user', $1)`, [
      JSON.stringify([{ index: 0, stops: [{ id: 'u', title: 'Hampi', lat: 15.3, lng: 76.4, orderInDay: 1 }] }]),
    ])
    await db.exec(backfill())
    expect((await firstStop('t_user'))?.autoRole).toBeUndefined()
  })

  it('leaves an anchor that is already marked alone, so it is idempotent', async () => {
    await db.query(`insert into public.trips (id, days) values ('t_end', $1)`, [
      JSON.stringify([{ index: 0, stops: [{ id: 'e', auto: true, autoRole: 'end', title: 'Manali', orderInDay: 1 }] }]),
    ])
    await db.exec(backfill())
    expect((await firstStop('t_end'))?.autoRole).toBe('end')
  })

  it('survives a trip with no day 0 stops', async () => {
    await db.query(`insert into public.trips (id, days) values ('t_empty', '[]'::jsonb)`)
    await db.exec(backfill())
    const { rows } = await db.query<{ days: unknown[] }>(`select days from public.trips where id = 't_empty'`)
    expect(rows[0].days).toEqual([])
  })
})
