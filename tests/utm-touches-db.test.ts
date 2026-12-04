import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'

let db: PGlite
const id = '11111111-1111-4111-8111-111111111111'
const user = '22222222-2222-4222-8222-222222222222'
beforeAll(async () => {
  db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users (id uuid primary key, created_at timestamptz default now()); insert into auth.users (id) values ('${user}');
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true), '') = 'yes' $$;
    create function public.is_disabled() returns boolean language sql as $$ select coalesce(current_setting('test.disabled', true), '') = 'yes' $$;`)
  await db.exec(readFileSync('supabase/migrations/20261204_utm_touches.sql', 'utf8'))
})
afterAll(async () => { await db?.close() })
it('enforces role access, validates inputs and caps visits', async () => {
  await db.exec(`set role anon;`)
  expect((await db.query<{ s: string }>(`select public.record_utm_touch('${id}', '/go?secret=x', 'EXAMPLE.COM', 'social', null, 'launch', null, null, true) s`)).rows[0]?.s).toBe('recorded')
  await db.exec('reset role')
  expect((await db.query<{ n: number }>('select row_count::int n from public.utm_touch_budget')).rows[0]?.n).toBe(1)
  await db.exec('set role anon')
  expect((await db.query<{ s: string }>(`select public.record_utm_touch('${id}', '/', null, repeat('a', 101), null, null, null, null, false) s`)).rows[0]?.s).toBe('rejected')
  await expect(db.query('select * from public.utm_touches')).rejects.toThrow()
  await expect(db.query('select * from public.utm_touch_budget')).rejects.toThrow()
  await db.exec(`select public.record_utm_touch('${id}', '/', null, repeat('a', 101), null, null, null, null, false);
    do $$ begin for i in 1..25 loop perform public.record_utm_touch('${id}', '/', null, 'social', null, 'launch', null, null, false); end loop; end $$; reset role;`)
  const result = await db.query<{ count: number; landing_path: string; referrer_host: string }>(`select count(*)::int count, min(landing_path) landing_path, max(referrer_host) referrer_host from public.utm_touches`)
  expect(result.rows[0]).toEqual({ count: 20, landing_path: '/', referrer_host: 'example.com' })
  expect((await db.query<{ s: string }>(`select public.record_utm_touch('${id}', '/', null, 'x', null, null, null, null, false) s`)).rows[0]?.s).toBe('throttled')
})
it('claims once and reports only to admins, including signup-only groups', async () => {
  await db.exec(`set role authenticated; select set_config('test.uid', '${user}', false); select public.claim_first_touch('${id}'); select public.claim_first_touch('${id}');`)
  const attribution = await db.query<{ utm_source: string; utm_campaign: string }>('select utm_source, utm_campaign from public.profile_attribution')
  expect(attribution.rows).toEqual([{ utm_source: 'social', utm_campaign: 'launch' }])
  await expect(db.query(`select * from public.admin_utm_report(now() - interval '1 day', now() + interval '1 day')`)).rejects.toThrow()
  await db.exec(`select set_config('test.admin', 'yes', false);`)
  const result = await db.query<{ visits: number; unique_visitors: number; signups: number }>(`select visits::int, unique_visitors::int, signups::int from public.admin_utm_report(now() - interval '1 day', now() + interval '1 day')`)
  expect(result.rows).toEqual([{ visits: 20, unique_visitors: 1, signups: 1 }])
  await db.exec(`reset role; insert into auth.users (id) values ('33333333-3333-4333-8333-333333333333'); insert into public.profile_attribution(user_id, anon_id, utm_source) values ('33333333-3333-4333-8333-333333333333', '${id}', 'signup-only'); set role authenticated;`)
  const extra = await db.query<{ utm_source: string; signups: number }>(`select utm_source, signups::int from public.admin_utm_report(now() - interval '1 day', now() + interval '1 day') where utm_source = 'signup-only'`)
  expect(extra.rows).toEqual([{ utm_source: 'signup-only', signups: 1 }])
})
it('requires a recent account and a stored touch, and falls back to the earliest visit', async () => {
  const recent = '44444444-4444-4444-8444-444444444444'
  const old = '55555555-5555-4555-8555-555555555555'
  const other = '66666666-6666-4666-8666-666666666666'
  const marked = '88888888-8888-4888-8888-888888888888'
  const markedUser = '99999999-9999-4999-8999-999999999999'
  await db.exec(`reset role; insert into auth.users (id, created_at) values ('${recent}', now()), ('${old}', now() - interval '8 days'), ('${markedUser}', now());
    insert into public.utm_touches (anon_id, landing_path, utm_source, is_first_touch, created_at) values ('${other}', '/', 'earliest', false, now() - interval '2 hours'), ('${other}', '/', 'later', false, now());
    insert into public.utm_touches (anon_id, landing_path, utm_source, is_first_touch, created_at) values ('${marked}', '/', 'earlier', false, now() - interval '2 hours'), ('${marked}', '/', 'marked', true, now());
    set role authenticated; select set_config('test.uid', '${recent}', false); select public.claim_first_touch('77777777-7777-4777-8777-777777777777');`)
  expect((await db.query('select * from public.profile_attribution')).rows).toEqual([])
  await db.exec(`select public.claim_first_touch('${other}'); select public.claim_first_touch('${id}');`)
  expect((await db.query<{ utm_source: string }>('select utm_source from public.profile_attribution')).rows).toEqual([{ utm_source: 'earliest' }])
  await db.exec(`select set_config('test.uid', '${old}', false); select public.claim_first_touch('${id}');`)
  expect((await db.query('select * from public.profile_attribution')).rows).toEqual([])
  await db.exec(`select set_config('test.uid', '${markedUser}', false); select public.claim_first_touch('${marked}');`)
  expect((await db.query<{ utm_source: string }>('select utm_source from public.profile_attribution')).rows).toEqual([{ utm_source: 'earlier' }])
})
it('rejects disabled accounts and restricts owner reads while granting service access', async () => {
  await db.exec(`select set_config('test.uid', '${user}', false); select set_config('test.disabled', 'yes', false);`)
  const status = await db.query<{ status: string }>(`select public.claim_first_touch('${id}') status`)
  expect(status.rows[0]?.status).toBe('ineligible')
  expect((await db.query('select * from public.profile_attribution')).rows).toEqual([])
  await expect(db.query(`select * from public.admin_utm_report(now() - interval '1 day', now() + interval '1 day')`)).rejects.toThrow()
  await db.exec(`reset role; select set_config('test.disabled', 'no', false); set role service_role;`)
  expect((await db.query('select * from public.utm_touches')).rows.length).toBeGreaterThan(0)
  expect((await db.query('select * from public.profile_attribution')).rows.length).toBeGreaterThan(0)
  expect((await db.query('select * from public.utm_touch_budget')).rows).toHaveLength(1)
})
it('returns claim outcomes and reports signups by account creation date', async () => {
  const old = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const fresh = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  await db.exec(`reset role; insert into auth.users (id, created_at) values ('${old}', now() - interval '10 days'), ('${fresh}', now()); insert into public.profile_attribution (user_id, anon_id, utm_source) values ('${old}', '${id}', 'old-account'); set role authenticated; select set_config('test.uid', '${fresh}', false);`)
  expect((await db.query<{ s: string }>(`select public.claim_first_touch('dddddddd-dddd-4ddd-8ddd-dddddddddddd') s`)).rows[0]?.s).toBe('no_touch')
  expect((await db.query<{ s: string }>(`select public.claim_first_touch('${id}') s`)).rows[0]?.s).toBe('claimed')
  expect((await db.query<{ s: string }>(`select public.claim_first_touch('${id}') s`)).rows[0]?.s).toBe('exists')
  await db.exec(`select set_config('test.admin', 'yes', false);`)
  expect((await db.query(`select * from public.admin_utm_report(now() - interval '1 day', now() + interval '1 day') where utm_source = 'old-account'`)).rows).toEqual([])
  await db.exec(`reset role; delete from public.profile_attribution where user_id = '${old}'; set role authenticated; select set_config('test.uid', '${old}', false);`)
  expect((await db.query<{ s: string }>(`select public.claim_first_touch('${id}') s`)).rows[0]?.s).toBe('not_new')
})
it('uses server first touch, strips private path tails and enforces the global cap', async () => {
  const visitor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  await db.exec(`reset role; set role anon; select public.record_utm_touch('${visitor}', '/join/GOA-K7QFH3WT', null, 'x', null, null, null, null, false); select public.record_utm_touch('${visitor}', '/', null, 'y', null, null, null, null, true); reset role;`)
  const touches = await db.query<{ landing_path: string; is_first_touch: boolean }>(`select landing_path, is_first_touch from public.utm_touches where anon_id = '${visitor}' order by utm_source`)
  expect(touches.rows).toEqual([{ landing_path: '/join', is_first_touch: true }, { landing_path: '/', is_first_touch: false }])
  await db.exec(`insert into public.utm_touches (anon_id, landing_path, utm_source, is_first_touch) select gen_random_uuid(), '/', 'flood', false from generate_series(1,3000);`)
  const before = await db.query<{ count: number }>(`select count(*)::int count from public.utm_touches`)
  await db.exec(`set role anon;`)
  expect((await db.query<{ s: string }>(`select public.record_utm_touch(gen_random_uuid(), '/', null, 'blocked', null, null, null, null, true) s`)).rows[0]?.s).toBe('throttled')
  await db.exec(`reset role;`)
  expect((await db.query<{ count: number }>(`select count(*)::int count from public.utm_touches`)).rows).toEqual(before.rows)
})
it('recovers the exact budget and keeps the counter aligned during retention', async () => {
  const migration = readFileSync('supabase/migrations/20261204_utm_touches.sql', 'utf8').replace(/\r\n/g, '\n')
  await db.exec(`delete from public.utm_touches; insert into public.utm_touches (anon_id, landing_path, utm_source, is_first_touch, created_at) values (gen_random_uuid(), '/', 'expired', true, now() - interval '91 days'), (gen_random_uuid(), '/', 'recent', true, now() - interval '89 days');`)
  await db.exec(`update public.utm_touch_budget set row_count = 1000000;`)
  expect((await db.query<{ s: string }>(`select public.record_utm_touch(gen_random_uuid(), '/', null, 'recovered', null, null, null, null, true) s`)).rows[0]?.s).toBe('recorded')
  expect((await db.query<{ n: number }>('select row_count::int n from public.utm_touch_budget')).rows[0]?.n).toBe(1000000)
  expect((await db.query<{ s: string }>(`select public.record_utm_touch(gen_random_uuid(), '/', null, 'blocked', null, null, null, null, true) s`)).rows[0]?.s).toBe('throttled')
  await db.exec(`insert into public.utm_touches (anon_id, landing_path, utm_source, is_first_touch, created_at) values (gen_random_uuid(), '/', 'expired', true, now() - interval '91 days'); update public.utm_touch_budget set row_count = (select count(*) from public.utm_touches);`)
  const start = migration.indexOf('drop function if exists public.record_utm_touch')
  const end = migration.indexOf('revoke all on function public.record_utm_touch', start)
  await db.exec(migration.slice(start, end).replace('pg_catalog.random() < 0.01', 'true'))
  await db.exec(`select public.record_utm_touch(gen_random_uuid(), '/', null, 'new', null, null, null, null, true);`)
  const rows = await db.query<{ utm_source: string }>(`select utm_source from public.utm_touches order by utm_source`)
  expect(rows.rows.map(row => row.utm_source)).toEqual(['new', 'recent', 'recovered'])
  const counts = await db.query<{ budget: number; actual: number }>('select (select row_count::int from public.utm_touch_budget) budget, (select count(*)::int from public.utm_touches) actual')
  expect(counts.rows[0]?.budget).toBe(counts.rows[0]?.actual)
})
