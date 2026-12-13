import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

const sql = (date: string) => readFileSync(new URL(`../supabase/migrations/${date}.sql`, import.meta.url), 'utf-8')

it('reserves Google quota atomically on the server in the Pacific billing month', async () => {
  const db = new PGlite()
  try {
    await db.exec('create role anon; create role authenticated; create role service_role;')
    await db.exec(sql('20261118_provider_quota'))
    const patch = sql('20261207_google_maps_free_tier')
    await db.exec(patch)
    await db.exec("update public.provider_quota_caps set monthly_cap = 2 where sku = 'maps_text_pro';")
    await db.exec(patch) // preserves a lower operator cap
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`)
      await expect(db.query("select public.consume_provider_quota('maps_text_pro')")).rejects.toThrow(/permission denied/)
      await db.exec('reset role')
    }
    await db.exec('set role service_role')
    const responses = await Promise.all(Array.from({ length: 5 }, () =>
      db.query<{ ok: boolean }>("select public.consume_provider_quota('maps_text_pro') as ok")))
    expect(responses.filter(r => r.rows[0]?.ok)).toHaveLength(2)
    expect((await db.query("select public.consume_provider_quota('not_a_sku') as ok")).rows).toEqual([{ ok: false }])
    await db.exec('reset role')
    const usage = await db.query("select used, month = date_trunc('month', clock_timestamp() at time zone 'America/Los_Angeles')::date as pacific from public.provider_quota_usage where sku = 'maps_text_pro'")
    expect(usage.rows).toEqual([{ used: 2, pacific: true }])
  } finally {
    await db.close()
  }
}, 30_000)

it('resets all users for 2026-12-13 UTC without touching other days', async () => {
  const db = new PGlite()
  try {
    await db.exec('create role anon; create role authenticated; create role service_role;')
    await db.exec(sql('20261118_provider_quota'))
    await db.exec(sql('20261207_google_maps_free_tier'))
    await db.exec(`
      insert into public.google_maps_user_daily_usage (user_id, day, used) values
        ('00000000-0000-4000-8000-000000000001', date '2026-12-13', 60),
        ('00000000-0000-4000-8000-000000000002', date '2026-12-13', 12),
        ('00000000-0000-4000-8000-000000000001', date '2026-12-12', 60);
    `)
    await db.exec(sql('20261213_reset_maps_daily_quota'))
    const remaining = await db.query<{ user_id: string; day: string; used: number }>(
      "select user_id::text, day::text, used from public.google_maps_user_daily_usage order by day, user_id",
    )
    expect(remaining.rows).toEqual([
      { user_id: '00000000-0000-4000-8000-000000000001', day: '2026-12-12', used: 60 },
    ])
  } finally {
    await db.close()
  }
}, 30_000)
