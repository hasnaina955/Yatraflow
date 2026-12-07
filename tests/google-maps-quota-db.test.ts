import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/20261207_google_maps_free_tier.sql', 'utf8')

describe('Google Maps quota database', () => {
  it('enforces user limits, permissions and a fresh monthly bucket', async () => {
    const db = new PGlite()
    try {
      await db.exec(`
        create role anon; create role authenticated; create role service_role;
        create table public.provider_quota_caps (sku text primary key, monthly_cap integer not null);
        create table public.provider_quota_usage (sku text not null, month date not null, used integer not null, primary key (sku, month));
      `)
      await db.exec(migration)
      const user = '8914303d-004d-47a3-86f3-bcbc2c3d11cf'
      const other = '8914303d-004d-47a3-86f3-bcbc2c3d11ce'
      for (let i = 0; i < 61; i++) {
        const result = await db.query<{ ok: boolean }>('select public.consume_google_maps_user_quota($1, 60) as ok', [user])
        expect(result.rows[0].ok).toBe(i < 60)
      }
      expect((await db.query<{ ok: boolean }>('select public.consume_google_maps_user_quota($1, 60) as ok', [other])).rows[0].ok).toBe(true)
      for (const role of ['anon', 'authenticated']) {
        const result = await db.query<{ allowed: boolean }>('select has_function_privilege($1, $2, $3) as allowed', [role, 'public.consume_google_maps_user_quota(uuid,integer)', 'execute'])
        expect(result.rows[0].allowed).toBe(false)
      }
      await db.exec("insert into public.provider_quota_usage values ('maps_text_pro', (date_trunc('month', clock_timestamp() at time zone 'America/Los_Angeles') - interval '1 month')::date, 4000)")
      expect((await db.query<{ ok: boolean }>("select public.consume_provider_quota('maps_text_pro') as ok")).rows[0].ok).toBe(true)
      expect((await db.query<{ used: number }>("select used from public.provider_quota_usage where sku = 'maps_text_pro' order by month desc")).rows.map(row => row.used)).toEqual([1, 4000])
    } finally {
      await db.close()
    }
  })
})
