import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'

let db: PGlite
const creatorA = '11111111-1111-4111-8111-111111111111'
const creatorB = '22222222-2222-4222-8222-222222222222'
const visitorA = '33333333-3333-4333-8333-333333333333'
const visitorB = '44444444-4444-4444-8444-444444444444'
const selfVisitor = '55555555-5555-4555-8555-555555555555'
const beforeLink = '66666666-6666-4666-8666-666666666666'
const visitorC = '77777777-7777-4777-8777-777777777777'

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, created_at timestamptz not null default now());
    create table public.profiles (id uuid primary key references auth.users(id), is_creator boolean not null default false, is_disabled boolean not null default false);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true), '') = 'yes' $$;
    create function public.is_disabled() returns boolean language sql as $$ select coalesce(current_setting('test.disabled', true), '') = 'yes' $$;
    insert into auth.users (id) values ('${creatorA}'), ('${creatorB}'), ('${visitorA}'), ('${visitorB}'), ('${selfVisitor}'), ('${beforeLink}'), ('${visitorC}');
    insert into public.profiles (id, is_creator) values ('${creatorA}', true), ('${creatorB}', true), ('${visitorA}', false), ('${visitorB}', false), ('${selfVisitor}', false), ('${beforeLink}', false), ('${visitorC}', false);
  `)
  await db.exec(readFileSync('supabase/migrations/20261204_utm_touches.sql', 'utf8'))
  await db.exec(readFileSync('supabase/migrations/20261205_creator_referral_links.sql', 'utf8'))
})

afterAll(async () => { await db?.close() })

it('keeps the referral migration in the schema bootstrap', () => {
  const schema = readFileSync('supabase/schema.sql', 'utf8').replace(/\r\n/g, '\n')
  const migration = readFileSync('supabase/migrations/20261205_creator_referral_links.sql', 'utf8').replace(/\r\n/g, '\n')
  expect(schema).toContain(migration.trim().replace(/^begin;\s*|\s*commit;$/g, '').trim())
})

async function createLink(owner: string, label: string) {
  await db.exec(`set role authenticated; select set_config('test.uid', '${owner}', false);`)
  const result = await db.query<{ link: { id: string; label: string; destination: string; source: string; content: string } }>(
    `select public.creator_referral_create('${label}', 'profile', 'instagram', 'bio') link`,
  )
  await db.exec('reset role')
  return result.rows[0]!.link
}

it('creates links only for active creators, validates fields, and hides direct table access', async () => {
  const link = await createLink(creatorA, '  Instagram bio  ')
  expect(link).toMatchObject({ label: 'Instagram bio', destination: 'profile', source: 'instagram', content: 'bio' })
  expect(link.id).toMatch(/^[0-9a-f-]{36}$/i)

  await db.exec(`set role authenticated; select set_config('test.uid', '${creatorA}', false);`)
  const normalized = await db.query<{ source: string; content: string }>(`select (public.creator_referral_create('Trim test', 'home', ' Instagram ', ' BIO ')->>'source') source, (public.creator_referral_create('Second trim test', 'home', ' Instagram ', ' BIO ')->>'content') content`)
  expect(normalized.rows).toEqual([{ source: 'instagram', content: 'bio' }])
  await db.exec('reset role')

  await db.exec(`set role authenticated; select set_config('test.uid', '${visitorA}', false);`)
  await expect(db.query(`select public.creator_referral_create('Test', 'home', 'instagram', 'bio')`)).rejects.toThrow('creator_required')
  await expect(db.query('select * from public.creator_referral_links')).rejects.toThrow()
  await expect(db.query(`select public.creator_referral_create('   ', 'home', 'instagram', 'bio')`)).rejects.toThrow()
  await expect(db.query(`select public.creator_referral_create('Valid', 'redirect', 'instagram', 'bio')`)).rejects.toThrow()
  await expect(db.query(`select public.creator_referral_create('Valid', 'home', 'instagram', 'bio!')`)).rejects.toThrow()
  await expect(db.query("select public.creator_referral_create('Valid', 'home', 'instagram', 'bad' || chr(10) || 'label')")).rejects.toThrow()
  await db.exec('reset role')
  expect((await db.query<{ allowed: boolean }>(`select has_function_privilege('anon', 'public.creator_referral_create(text,text,text,text)', 'execute') allowed`)).rows[0]?.allowed).toBe(false)
  expect((await db.query<{ allowed: boolean }>(`select has_function_privilege('anon', 'public.creator_referral_rename(uuid,text)', 'execute') allowed`)).rows[0]?.allowed).toBe(false)
  expect((await db.query<{ allowed: boolean }>(`select has_function_privilege('anon', 'public.creator_referral_report(integer)', 'execute') allowed`)).rows[0]?.allowed).toBe(false)
  await db.exec(`update public.profiles set is_disabled = true where id = '${creatorA}'; set role authenticated; select set_config('test.uid', '${creatorA}', false);`)
  await expect(db.query(`select public.creator_referral_create('Disabled', 'home', 'instagram', 'bio')`)).rejects.toThrow('creator_required')
  await db.exec(`reset role; update public.profiles set is_disabled = false where id = '${creatorA}'`)
})

it('reports only exact creator link visits and first-touch signups in the selected window', async () => {
  const link = await createLink(creatorA, 'Bio')
  const campaign = `creator_${link.id}`
  await db.exec(`
    insert into public.utm_touches (anon_id, landing_path, utm_source, utm_medium, utm_campaign, utm_content, is_first_touch)
    values
      ('${visitorA}', '/creator/${creatorA}', 'instagram', 'creator', '${campaign}', 'bio', true),
      ('${visitorA}', '/creator/${creatorA}', 'instagram', 'creator', '${campaign}', 'bio', false),
      ('${visitorB}', '/creator/${creatorA}', 'instagram', 'creator', '${campaign}', 'bio', false),
      ('${selfVisitor}', '/creator/${creatorA}', 'instagram', 'creator', '${campaign}', 'bio', false),
      (gen_random_uuid(), '/explore', 'instagram', 'creator', '${campaign}', 'bio', false),
      (gen_random_uuid(), '/creator/${creatorA}', 'instagram', 'social', '${campaign}', 'bio', false),
      (gen_random_uuid(), '/creator/${creatorA}', 'instagram', 'creator', 'creator_wrong', 'bio', false);
    insert into public.profile_attribution (user_id, anon_id, utm_source, utm_campaign, utm_content)
    values
      ('${visitorA}', '${visitorA}', 'instagram', '${campaign}', 'bio'),
      ('${visitorB}', '${visitorB}', 'instagram', '${campaign}', 'bio'),
      ('${creatorA}', '${selfVisitor}', 'instagram', '${campaign}', 'bio'),
      ('${beforeLink}', '${beforeLink}', 'instagram', '${campaign}', 'bio');
    update auth.users set created_at = now() where id in ('${visitorA}', '${visitorB}', '${creatorA}');
  `)

  await db.exec(`set role authenticated; select set_config('test.uid', '${creatorA}', false);`)
  const result = await db.query<{ id: string; visits: number; unique_visitors: number; signups: number }>(`select id, visits, unique_visitors, signups from public.creator_referral_report(7)`)
  expect(result.rows.find(row => row.id === link.id)).toEqual({ id: link.id, visits: 4, unique_visitors: 3, signups: 2 })
  await expect(db.query('select * from public.creator_referral_report(8)')).rejects.toThrow('invalid_report_window')
  await expect(db.query('select * from public.creator_referral_report(null)')).rejects.toThrow('invalid_report_window')
  await db.exec('reset role')
})

it('attributes a signup through the existing capture and claim RPCs', async () => {
  const link = await createLink(creatorB, 'Reel')
  const anonId = '88888888-8888-4888-8888-888888888888'
  const campaign = `creator_${link.id}`
  await db.exec(`update auth.users set created_at = now() where id = '${visitorC}';`)
  await db.exec(`set role anon; select public.record_utm_touch('${anonId}', '/creator/${creatorB}', null, 'instagram', 'creator', '${campaign}', 'bio', null, true); reset role;`)
  await db.exec(`set role authenticated; select set_config('test.uid', '${visitorC}', false); select public.claim_first_touch('${anonId}'); reset role;`)
  const attribution = await db.query<{ utm_campaign: string; utm_source: string; utm_content: string }>(`select utm_campaign, utm_source, utm_content from public.profile_attribution where user_id = '${visitorC}'`)
  expect(attribution.rows).toEqual([{ utm_campaign: campaign, utm_source: 'instagram', utm_content: 'bio' }])

  await db.exec(`set role authenticated; select set_config('test.uid', '${creatorB}', false);`)
  const report = await db.query<{ visits: number; unique_visitors: number; signups: number }>(`select visits, unique_visitors, signups from public.creator_referral_report(7) where id = '${link.id}'`)
  expect(report.rows).toEqual([{ visits: 1, unique_visitors: 1, signups: 1 }])
  await db.exec('reset role')
})

it('isolates creator reports and rename access, keeps link tags stable, and enforces the link cap', async () => {
  const linkA = await createLink(creatorA, 'A link')
  const linkB = await createLink(creatorB, 'B link')
  const campaignA = `creator_${linkA.id}`
  await db.exec(`insert into public.utm_touches (anon_id, landing_path, utm_source, utm_medium, utm_campaign, utm_content, is_first_touch)
    values ('${visitorA}', '/creator/${creatorA}', 'instagram', 'creator', '${campaignA}', 'bio', true);`)

  await db.exec(`set role authenticated; select set_config('test.uid', '${creatorA}', false);`)
  const renamed = await db.query<{ link: { id: string; label: string; source: string; content: string } }>(
    `select public.creator_referral_rename('${linkA.id}', 'Renamed') link`,
  )
  expect(renamed.rows[0]?.link).toMatchObject({ id: linkA.id, label: 'Renamed', source: linkA.source, content: linkA.content })
  await expect(db.query(`select public.creator_referral_rename('${linkB.id}', 'Steal')`)).rejects.toThrow('referral_link_not_found')
  const own = await db.query<{ id: string; label: string; visits: number }>('select id, label, visits from public.creator_referral_report(30)')
  expect(own.rows.find(row => row.id === linkA.id)).toEqual({ id: linkA.id, label: 'Renamed', visits: 1 })

  for (let index = 0; index < 95; index += 1) {
    await db.query(`select public.creator_referral_create('Link ${index}', 'home', 'instagram', 'place-${index}')`)
  }
  await expect(db.query(`select public.creator_referral_create('Over limit', 'home', 'instagram', 'last')`)).rejects.toThrow('referral_link_limit')
  await db.exec('reset role')

  await db.exec(`set role authenticated; select set_config('test.uid', '${creatorB}', false);`)
  const theirs = await db.query<{ id: string; label: string; visits: number }>('select id, label, visits from public.creator_referral_report(30)')
  expect(theirs.rows.find(row => row.id === linkB.id)).toEqual({ id: linkB.id, label: 'B link', visits: 0 })
  await db.exec('reset role')
})
