import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

describe('20261231_ola_routes_cap migration', () => {
  it('inserts ola_routes=90000 idempotently, preserves a lower cap, and mirrors schema.sql', async () => {
    const db = new PGlite()
    try {
      await db.exec('create role anon; create role authenticated; create role service_role;')
      await db.exec(read('supabase/migrations/20261118_provider_quota.sql'))
      await db.exec(read('supabase/migrations/20261207_google_maps_free_tier.sql'))
      const capSql = read('supabase/migrations/20261231_ola_routes_cap.sql')
      await db.exec(capSql)
      await db.exec(capSql)
      const first = await db.query<{ monthly_cap: number }>(
        "select monthly_cap from public.provider_quota_caps where sku = 'ola_routes'",
      )
      expect(first.rows).toEqual([{ monthly_cap: 90000 }])

      await db.exec("update public.provider_quota_caps set monthly_cap = 5000 where sku = 'ola_routes';")
      await db.exec(capSql)
      const preserved = await db.query<{ monthly_cap: number }>(
        "select monthly_cap from public.provider_quota_caps where sku = 'ola_routes'",
      )
      expect(preserved.rows).toEqual([{ monthly_cap: 5000 }])
    } finally {
      await db.close()
    }

    expect(read('supabase/schema.sql')).toContain("('ola_routes', 90000)")
  }, 30_000)
})
