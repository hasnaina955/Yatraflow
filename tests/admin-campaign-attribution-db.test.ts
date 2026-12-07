import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'

let db: PGlite

const admin = '11111111-1111-4111-8111-111111111111'
const creatorA = '22222222-2222-4222-8222-222222222222'
const creatorB = '33333333-3333-4333-8333-333333333333'
const creatorC = '44444444-4444-4444-8444-444444444444'
const visitor1 = '55555555-5555-4555-8555-555555555555'
const visitor2 = '66666666-6666-4666-8666-666666666666'
const signup1 = '77777777-7777-4777-8777-777777777777'
const signup2 = '88888888-8888-4888-8888-888888888888'
const signup3 = '99999999-9999-4999-8999-999999999999'
const signup4 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

const linkA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const linkB = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const linkC = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const linkD = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

type AttributionRow = {
  utm_source: string | null
  utm_campaign: string | null
  utm_content: string | null
  visits: number
  unique_visitors: number
  signups: number
  creator_name: string | null
  link_label: string | null
  total_groups: number
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, created_at timestamptz not null default now());
    create table public.profiles (
      id uuid primary key references auth.users(id) on delete cascade,
      name text not null default 'Traveller',
      is_creator boolean not null default false,
      is_disabled boolean not null default false
    );
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true), '') = 'yes' $$;
    create function public.is_disabled() returns boolean language sql as $$ select coalesce(current_setting('test.disabled', true), '') = 'yes' $$;
    insert into auth.users (id) values
      ('${admin}'), ('${creatorA}'), ('${creatorB}'), ('${creatorC}'),
      ('${visitor1}'), ('${visitor2}'), ('${signup1}'), ('${signup2}'), ('${signup3}'), ('${signup4}');
    insert into public.profiles (id, name, is_creator) values
      ('${creatorA}', 'Asha', true),
      ('${creatorB}', 'Bina', true),
      ('${creatorC}', 'Chitra', true);
  `)
  await db.exec(readFileSync('supabase/migrations/20261204_utm_touches.sql', 'utf8'))
  await db.exec(readFileSync('supabase/migrations/20261205_creator_referral_links.sql', 'utf8'))
  await db.exec(readFileSync('supabase/migrations/20261206_admin_campaign_attribution.sql', 'utf8'))
})

afterAll(async () => { await db?.close() })

async function asAdmin() {
  await db.exec(`
    set role authenticated;
    select set_config('test.uid', '${admin}', false);
    select set_config('test.admin', 'yes', false);
    select set_config('test.disabled', 'no', false);
  `)
}

async function attributionRows(): Promise<AttributionRow[]> {
  const result = await db.query<AttributionRow>(`
    select utm_source, utm_campaign, utm_content,
      visits::int as visits, unique_visitors::int as unique_visitors, signups::int as signups,
      creator_name, link_label, total_groups::int as total_groups
    from public.admin_campaign_attribution(7)
  `)
  return result.rows
}

it('keeps the attribution migration in the schema bootstrap', () => {
  const schema = readFileSync('supabase/schema.sql', 'utf8').replace(/\r\n/g, '\n')
  const migration = readFileSync('supabase/migrations/20261206_admin_campaign_attribution.sql', 'utf8').replace(/\r\n/g, '\n')
  expect(schema).toContain(migration.trim().replace(/^begin;\s*|\s*commit;$/g, '').trim())
})

it('gates the RPC to enabled admins and accepts only the three windows', async () => {
  expect((await db.query<{ allowed: boolean }>(
    `select has_function_privilege('anon', 'public.admin_campaign_attribution(integer)', 'execute') allowed`,
  )).rows[0]?.allowed).toBe(false)
  expect((await db.query<{ allowed: boolean }>(
    `select has_function_privilege('authenticated', 'public.admin_campaign_attribution(integer)', 'execute') allowed`,
  )).rows[0]?.allowed).toBe(true)

  // The migration leaves the private tables private.
  expect((await db.query<{ allowed: boolean }>(
    `select has_table_privilege('authenticated', 'public.creator_referral_links', 'select') allowed`,
  )).rows[0]?.allowed).toBe(false)
  expect((await db.query<{ allowed: boolean }>(
    `select has_table_privilege('authenticated', 'public.utm_touches', 'select') allowed`,
  )).rows[0]?.allowed).toBe(false)

  await db.exec('set role anon')
  await expect(db.query('select * from public.admin_campaign_attribution(7)')).rejects.toThrow()
  await db.exec('reset role')

  await db.exec(`
    set role authenticated;
    select set_config('test.uid', '${visitor1}', false);
    select set_config('test.admin', 'no', false);
    select set_config('test.disabled', 'no', false);
  `)
  await expect(db.query('select * from public.creator_referral_links')).rejects.toThrow()
  await expect(db.query('select * from public.utm_touches')).rejects.toThrow()
  await expect(db.query('select * from public.admin_campaign_attribution(7)')).rejects.toThrow('Admin access required')

  await db.exec(`select set_config('test.admin', 'yes', false); select set_config('test.disabled', 'yes', false);`)
  await expect(db.query('select * from public.admin_campaign_attribution(7)')).rejects.toThrow('Admin access required')

  await db.exec(`select set_config('test.disabled', 'no', false);`)
  await expect(db.query('select * from public.admin_campaign_attribution(8)')).rejects.toThrow('invalid_report_window')
  await expect(db.query('select * from public.admin_campaign_attribution(null)')).rejects.toThrow('invalid_report_window')

  // The admin gate runs before the window check.
  await db.exec(`select set_config('test.admin', 'no', false);`)
  await expect(db.query('select * from public.admin_campaign_attribution(8)')).rejects.toThrow('Admin access required')
  await db.exec('reset role')
})

it('resolves exact creator links and keeps unmatched rows unchanged', async () => {
  await db.exec('reset role')
  await db.exec(`
    insert into public.creator_referral_links (id, creator_id, label, destination, utm_source, utm_content) values
      ('${linkA}', '${creatorA}', 'Bio link', 'profile', 'instagram', 'bio'),
      ('${linkB}', '${creatorB}', 'Reel link', 'home', 'youtube', 'reel'),
      ('${linkC}', '${creatorC}', 'Story link', 'explore', 'threads', 'story'),
      ('${linkD}', '${creatorC}', 'Post link', 'home', 'x', 'post');
    insert into public.utm_touches (anon_id, landing_path, utm_source, utm_medium, utm_campaign, utm_content, is_first_touch) values
      ('${visitor1}', '/creator/${creatorA}', 'instagram', 'creator', 'creator_${linkA}', 'bio', true),
      ('${visitor1}', '/creator/${creatorA}', 'instagram', 'creator', 'creator_${linkA}', 'bio', false),
      ('${visitor2}', '/creator/${creatorA}', 'instagram', 'creator', 'creator_${linkA}', 'bio', false),
      ('${visitor1}', '/', 'youtube', 'creator', 'creator_${linkB}', 'reel', true),
      ('${visitor1}', '/explore', 'threads', 'creator', 'creator_${linkC}', 'story', true),
      ('${visitor2}', '/', 'x', 'creator', 'creator_${linkD}', 'post', true),
      ('${visitor2}', '/creator/${creatorA}', 'youtube', 'creator', 'creator_${linkA}', 'bio', false),
      ('${visitor2}', '/creator/${creatorA}', 'instagram', 'creator', 'creator_${linkA}', 'story', false),
      ('${visitor2}', '/creator/${creatorA}', 'instagram', 'creator', 'creator_not-a-uuid', 'bio', false),
      ('${visitor2}', '/', 'newsletter', 'email', 'launch', 'email', false);
    insert into public.profile_attribution (user_id, anon_id, utm_source, utm_campaign, utm_content) values
      ('${signup1}', '${visitor1}', 'instagram', 'creator_${linkA}', 'bio'),
      ('${signup4}', '${visitor2}', 'manual-signup', 'manual-campaign', null);
    insert into public.utm_touches (anon_id, landing_path, utm_source, utm_medium, utm_campaign, utm_content, is_first_touch) values
      ('${visitor1}', '/', 'order-test', 'creator', 'order-high-signups', 'c', false),
      ('${visitor1}', '/', 'order-test', 'creator', 'order-high-visits', 'c', false),
      ('${visitor2}', '/', 'order-test', 'creator', 'order-high-visits', 'c', false),
      ('${signup1}', '/', 'order-test', 'creator', 'order-high-visits', 'c', false),
      ('${signup2}', '/', 'order-test', 'creator', 'order-high-visits', 'c', false),
      ('${visitor1}', '/', 'order-test', 'creator', 'order-low', 'c', false),
      ('${visitor1}', '/', 'order-test', 'creator', 'order-tie-b', 'c', false),
      ('${visitor1}', '/', 'order-test', 'creator', 'order-tie-a', 'c', false);
    insert into public.profile_attribution (user_id, anon_id, utm_source, utm_campaign, utm_content) values
      ('${signup2}', '${visitor1}', 'order-test', 'order-high-signups', 'c'),
      ('${signup3}', '${visitor2}', 'order-test', 'order-high-signups', 'c');
    update auth.users set created_at = now()
    where id in ('${signup1}', '${signup2}', '${signup3}', '${signup4}');
  `)
  await asAdmin()

  const shape = await db.query('select * from public.admin_campaign_attribution(7) limit 0')
  expect(shape.fields.map(field => field.name)).toEqual([
    'utm_source', 'utm_campaign', 'utm_content', 'visits', 'unique_visitors', 'signups',
    'creator_name', 'link_label', 'total_groups',
  ])
  const types = await db.query<{ visits: string; total_groups: string }>(`
    select pg_typeof(visits)::text visits, pg_typeof(total_groups)::text total_groups
    from public.admin_campaign_attribution(7) limit 1
  `)
  expect(types.rows[0]).toEqual({ visits: 'bigint', total_groups: 'bigint' })

  const rows = await attributionRows()
  const find = (source: string, campaign: string, content: string | null) => rows.find(row =>
    row.utm_source === source && row.utm_campaign === campaign && row.utm_content === content)

  expect(find('instagram', `creator_${linkA}`, 'bio')).toMatchObject({
    visits: 3, unique_visitors: 2, signups: 1, creator_name: 'Asha', link_label: 'Bio link',
  })
  expect(find('youtube', `creator_${linkB}`, 'reel')).toMatchObject({
    visits: 1, unique_visitors: 1, signups: 0, creator_name: 'Bina', link_label: 'Reel link',
  })
  // Tag mismatch: the campaign is registered, but the source is not.
  expect(find('youtube', `creator_${linkA}`, 'bio')).toMatchObject({
    visits: 1, unique_visitors: 1, signups: 0, creator_name: null, link_label: null,
  })
  // Tag mismatch: the content is not the registered content.
  expect(find('instagram', `creator_${linkA}`, 'story')).toMatchObject({
    visits: 1, unique_visitors: 1, signups: 0, creator_name: null, link_label: null,
  })
  // An arbitrary campaign string never reaches a UUID cast.
  expect(find('instagram', 'creator_not-a-uuid', 'bio')).toMatchObject({
    visits: 1, unique_visitors: 1, signups: 0, creator_name: null, link_label: null,
  })
  expect(find('newsletter', 'launch', 'email')).toMatchObject({
    visits: 1, unique_visitors: 1, signups: 0, creator_name: null, link_label: null,
  })
  // A signup with no visit is still a group, with null names.
  expect(find('manual-signup', 'manual-campaign', null)).toMatchObject({
    visits: 0, unique_visitors: 0, signups: 1, creator_name: null, link_label: null,
  })

  expect(rows.filter(row => row.utm_source === 'order-test').map(row => row.utm_campaign)).toEqual([
    'order-high-signups', 'order-high-visits', 'order-low', 'order-tie-a', 'order-tie-b',
  ])

  const report = await db.query<{ groups: number }>(`
    select count(*)::int groups from public.admin_utm_report(now() - interval '7 days', now() + interval '1 day')
  `)
  expect(new Set(rows.map(row => row.total_groups))).toEqual(new Set([report.rows[0]?.groups]))
  await db.exec('reset role')
})

it('falls back to the raw campaign when the link or the creator is gone', async () => {
  await db.exec('reset role')
  await db.exec(`delete from public.creator_referral_links where id = '${linkC}'`)
  await asAdmin()
  let rows = await attributionRows()
  expect(rows.find(row => row.utm_campaign === `creator_${linkC}`)).toMatchObject({
    utm_source: 'threads', utm_content: 'story', visits: 1, creator_name: null, link_label: null,
  })
  await db.exec('reset role')

  await db.exec(`delete from public.profiles where id = '${creatorC}'`)
  await asAdmin()
  rows = await attributionRows()
  expect(rows.find(row => row.utm_campaign === `creator_${linkD}`)).toMatchObject({
    utm_source: 'x', utm_content: 'post', visits: 1, creator_name: null, link_label: null,
  })
  await db.exec('reset role')
})

it('keeps the shared admin and creator report flows intact', async () => {
  await asAdmin()
  const adminRow = await db.query<{ visits: number; unique_visitors: number; signups: number }>(`
    select visits::int as visits, unique_visitors::int as unique_visitors, signups::int as signups
    from public.admin_utm_report(now() - interval '7 days', now() + interval '1 day')
    where utm_source = 'instagram' and utm_campaign = 'creator_${linkA}' and utm_content = 'bio'
  `)
  expect(adminRow.rows).toEqual([{ visits: 3, unique_visitors: 2, signups: 1 }])

  await db.exec(`select set_config('test.uid', '${creatorA}', false);`)
  const creatorRow = await db.query<{ visits: number; unique_visitors: number; signups: number }>(`
    select visits, unique_visitors, signups from public.creator_referral_report(7) where id = '${linkA}'
  `)
  expect(creatorRow.rows).toEqual([{ visits: 3, unique_visitors: 2, signups: 1 }])
  await db.exec('reset role')
})

it('caps the window at 200 rows and reports the full group count', async () => {
  await db.exec('reset role')
  await db.exec('delete from public.profile_attribution; delete from public.utm_touches;')
  await db.exec(`
    insert into public.utm_touches (anon_id, landing_path, utm_source, utm_campaign, utm_content, is_first_touch)
    select gen_random_uuid(), '/', 'cap-test', 'cap_' || lpad(g::text, 3, '0'), 'slot', false
    from generate_series(1, 205) g;
  `)
  await asAdmin()
  const rows = await attributionRows()
  expect(rows).toHaveLength(200)
  expect(rows[0]?.total_groups).toBe(205)
  expect(rows.at(-1)?.total_groups).toBe(205)
  expect(rows.map(row => row.utm_campaign)).toEqual(
    Array.from({ length: 200 }, (_, index) => `cap_${String(index + 1).padStart(3, '0')}`),
  )
  await db.exec('reset role')
})
