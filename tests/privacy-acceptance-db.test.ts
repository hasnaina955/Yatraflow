// The consent write accepts the new policy version and two older versions on
// PGlite against the shipped SQL. An installed app still sends the old one.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PRIVACY_POLICY_VERSION } from '../src/lib/privacyConsent'

const MIGRATION = 'supabase/migrations/20261231_privacy_policy_ola.sql'
const USER = '13860000-0000-4000-8000-000000000001'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function public.is_disabled() returns boolean language sql stable as $$ select false $$;
    create table public.profiles (
      id uuid primary key,
      privacy_policy_version text,
      privacy_consented_at timestamptz,
      is_disabled boolean not null default false
    );
  `)
  await db.exec(readFileSync(resolve(process.cwd(), MIGRATION), 'utf8'))
})

afterAll(async () => { await db.close() })

beforeEach(async () => {
  await db.exec(`delete from public.profiles; insert into public.profiles (id) values ('${USER}');`)
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [USER])
})

const accept = (version: string | null) => db.query('select public.accept_privacy_policy($1)', [version])
const recorded = async () =>
  (await db.query<{ v: string | null }>('select privacy_policy_version as v from public.profiles')).rows[0].v

describe('accept_privacy_policy after the 31 December policy change', () => {
  it('records the published version', async () => {
    await accept(PRIVACY_POLICY_VERSION)
    expect(await recorded()).toBe('2026-12-31')
  })

  it.each(['2026-12-14', '2026-12-26'])('still records installed version %s', async version => {
    await accept(version)
    expect(await recorded()).toBe(version)
  })

  it('does not move a newer record back', async () => {
    await accept('2026-12-31')
    await accept('2026-12-26')
    await accept('2026-12-14')
    expect(await recorded()).toBe('2026-12-31')
  })

  it.each(['2026-12-13', '2026-12-27', '', null])('refuses %j and records nothing', async (version) => {
    await expect(accept(version)).rejects.toThrow('invalid privacy policy version')
    expect(await recorded()).toBeNull()
  })
})
