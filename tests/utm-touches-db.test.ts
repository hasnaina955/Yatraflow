import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'

let db: PGlite
const id = '11111111-1111-4111-8111-111111111111'
const user = '22222222-2222-4222-8222-222222222222'
beforeAll(async () => {
  db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create schema auth; create table auth.users (id uuid primary key); insert into auth.users values ('${user}');
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true), '') = 'yes' $$;`)
  await db.exec(readFileSync('supabase/migrations/20261204_utm_touches.sql', 'utf8'))
})
afterAll(async () => { await db?.close() })
it('enforces role access, validates inputs and caps visits', async () => {
  await db.exec(`set role anon; select public.record_utm_touch('${id}', '/go?secret=x', 'EXAMPLE.COM', 'social', null, 'launch', null, null, true);`)
  await expect(db.query('select * from public.utm_touches')).rejects.toThrow()
  await db.exec(`select public.record_utm_touch('${id}', '/', null, repeat('a', 101), null, null, null, null, false);
    do $$ begin for i in 1..25 loop perform public.record_utm_touch('${id}', '/', null, 'social', null, 'launch', null, null, false); end loop; end $$; reset role;`)
  const result = await db.query<{ count: number; landing_path: string; referrer_host: string }>(`select count(*)::int count, min(landing_path) landing_path, max(referrer_host) referrer_host from public.utm_touches`)
  expect(result.rows[0]).toEqual({ count: 20, landing_path: '/', referrer_host: 'example.com' })
})
it('claims once and reports only to admins, including signup-only groups', async () => {
  await db.exec(`set role authenticated; select set_config('test.uid', '${user}', false); select public.claim_first_touch('${id}', 'social', 'launch', null); select public.claim_first_touch('${id}', 'other', 'other', null);`)
  await expect(db.query(`select * from public.admin_utm_report(now() - interval '1 day', now() + interval '1 day')`)).rejects.toThrow()
  await db.exec(`select set_config('test.admin', 'yes', false);`)
  const result = await db.query<{ visits: number; unique_visitors: number; signups: number }>(`select visits::int, unique_visitors::int, signups::int from public.admin_utm_report(now() - interval '1 day', now() + interval '1 day')`)
  expect(result.rows).toEqual([{ visits: 20, unique_visitors: 1, signups: 1 }])
  await db.exec(`reset role; insert into auth.users values ('33333333-3333-4333-8333-333333333333'); insert into public.profile_attribution(user_id, anon_id, utm_source) values ('33333333-3333-4333-8333-333333333333', '${id}', 'signup-only'); set role authenticated;`)
  const extra = await db.query<{ utm_source: string; signups: number }>(`select utm_source, signups::int from public.admin_utm_report(now() - interval '1 day', now() + interval '1 day') where utm_source = 'signup-only'`)
  expect(extra.rows).toEqual([{ utm_source: 'signup-only', signups: 1 }])
})
