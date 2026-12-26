import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/20261226_trip_write_receipt.sql', 'utf8')
const schema = readFileSync('supabase/schema.sql', 'utf8')

it('preserves a receipt across access changes and retires it on the next content edit', async () => {
  const db = new PGlite()
  try {
    const access = schema.slice(schema.indexOf('create or replace function public.trip_access_only_change('),
      schema.indexOf('alter table public.trips add column if not exists client_write_revision'))
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create sequence public.trip_write_version_seq;
      create table public.trips (name text, write_version bigint, access_version bigint default 0);
      insert into public.trips values ('Old trip', 0, 0);
      ${access}
    `)
    await db.exec(migration)
    await db.exec(migration)
    await db.exec(`
      create trigger trips_advance_write_version before insert or update on public.trips
      for each row execute function public.advance_trip_write_version();
    `)
    const read = async () => (await db.query('select name, write_version, client_write_revision, cover_emoji_chosen from trips')).rows[0]
    expect(await read()).toMatchObject({ cover_emoji_chosen: false, client_write_revision: null })
    await db.exec("update trips set name='First edit', client_write_revision='a', cover_emoji_chosen=true where write_version=0")
    const first = await read()
    expect(first).toMatchObject({ write_version: 1, client_write_revision: 'a', cover_emoji_chosen: true })
    await db.exec("update trips set name='Stale retry', client_write_revision='a' where write_version=0")
    await db.exec('update trips set access_version=1')
    expect(await read()).toEqual(first)
    await db.exec("update trips set name='Second edit', client_write_revision='b' where write_version=1")
    expect(await read()).toMatchObject({ write_version: 2, client_write_revision: 'b' })
    await db.exec("update trips set name='Other client'")
    expect(await read()).toMatchObject({ write_version: 3, client_write_revision: null })
  } finally {
    await db.close()
  }
}, 90000)
