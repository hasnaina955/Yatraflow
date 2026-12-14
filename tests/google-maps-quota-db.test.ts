import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/20261207_google_maps_free_tier.sql', 'utf8')
const schemaSql = readFileSync('supabase/schema.sql', 'utf8')
const atomicMigration = readFileSync('supabase/migrations/20261214_google_maps_atomic_quota.sql', 'utf8')

describe('Google Maps quota database', () => {
  it('keeps both quota functions and their grants identical in new and upgraded databases', () => {
    const sql = atomicMigration.replace(/\r\n/g, '\n')
    const schema = schemaSql.replace(/\r\n/g, '\n')
    for (const name of ['reserve_google_maps_quota', 'release_google_maps_quota']) {
      const start = sql.indexOf('create or replace function public.' + name + '(')
      const grant = sql.indexOf('to service_role;', start)
      expect(start).toBeGreaterThanOrEqual(0)
      expect(grant).toBeGreaterThan(start)
      expect(schema).toContain(sql.slice(start, grant + 'to service_role;'.length))
    }
  })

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
  }, 30_000)

  it('reserves daily and shared quota atomically without burning daily quota on shared refusal', async () => {
    const db = new PGlite()
    try {
      await db.exec(`
        create role anon; create role authenticated; create role service_role;
        create schema auth;
        create table auth.users (
          id uuid primary key,
          email text,
          raw_user_meta_data jsonb not null default '{}'::jsonb,
          raw_app_meta_data jsonb not null default '{}'::jsonb,
          created_at timestamptz not null default now()
        );
        create function auth.uid() returns uuid language sql stable as $$
          select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
        $$;
        create function auth.jwt() returns jsonb language sql stable as $$
          select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
        $$;
        create function auth.role() returns text language sql stable as $$
          select nullif(current_setting('request.jwt.claim.role', true), '')
        $$;
        create function auth.email() returns text language sql stable as $$
          select nullif(current_setting('request.jwt.claim.email', true), '')
        $$;
        create publication supabase_realtime;
      `)
      await db.exec(schemaSql)
      // Re-run atomic migration twice to verify idempotency.
      await db.exec(atomicMigration)
      await db.exec(atomicMigration)

      const user = '8914303d-004d-47a3-86f3-bcbc2c3d11cf'
      const disabledUser = '8914303d-004d-47a3-86f3-bcbc2c3d11ce'
      await db.exec(`
        insert into auth.users (id, email) values ('${user}', 'u@example.com'), ('${disabledUser}', 'd@example.com');
        update public.profiles set is_disabled = true where id = '${disabledUser}';
      `)

      for (const role of ['anon', 'authenticated']) {
        for (const fn of [
          'public.reserve_google_maps_quota(uuid,integer,text)',
          'public.release_google_maps_quota(uuid,text,date,date,boolean,boolean)',
        ]) {
          const priv = await db.query<{ allowed: boolean }>('select has_function_privilege($1, $2, $3) as allowed', [role, fn, 'execute'])
          expect(priv.rows[0].allowed).toBe(false)
        }
      }

      // A shared refusal must leave daily usage at zero, even on retry.
      await db.exec("update public.provider_quota_caps set monthly_cap = 0 where sku = 'maps_text_pro';")
      for (let i = 0; i < 3; i++) {
        const res = await db.query<{ v: { status: string } }>("select public.reserve_google_maps_quota($1, 60, 'maps_text_pro') as v", [user])
        expect(res.rows[0].v.status).toBe('shared_limit')
      }
      expect((await db.query<{ count: string }>('select count(*)::text from public.google_maps_user_daily_usage where user_id = $1', [user])).rows[0].count).toBe('0')

      // When shared cap allows 2 and user daily cap is 3, shared refusal leaves daily at 2.
      await db.exec("update public.provider_quota_caps set monthly_cap = 2 where sku = 'maps_text_pro';")
      const verdicts = await Promise.all(Array.from({ length: 4 }, () =>
        db.query<{ v: { status: string; day?: string; month?: string } }>("select public.reserve_google_maps_quota($1, 3, 'maps_text_pro') as v", [user])))
      const granted = verdicts.map(r => r.rows[0].v).filter(v => v.status === 'granted')
      expect(granted).toHaveLength(2)
      expect(verdicts.map(r => r.rows[0].v.status).filter(v => v === 'shared_limit')).toHaveLength(2)
      expect((await db.query<{ used: number }>('select used from public.google_maps_user_daily_usage where user_id = $1', [user])).rows).toEqual([{ used: 2 }])

      // When daily cap is hit (2 of 2), shared monthly usage is not consumed.
      await db.exec("update public.provider_quota_caps set monthly_cap = 10 where sku = 'maps_text_pro';")
      const dailyDenied = await db.query<{ v: { status: string } }>("select public.reserve_google_maps_quota($1, 2, 'maps_text_pro') as v", [user])
      expect(dailyDenied.rows[0].v.status).toBe('daily_limit')
      expect((await db.query<{ used: number }>("select used from public.provider_quota_usage where sku = 'maps_text_pro'")).rows).toEqual([{ used: 2 }])

      // Disabled accounts cannot reserve either table.
      const disabledRes = await db.query<{ v: { status: string } }>("select public.reserve_google_maps_quota($1, 60, 'maps_text_pro') as v", [disabledUser])
      expect(disabledRes.rows[0].v.status).toBe('daily_limit')
      expect((await db.query<{ used: number }>("select used from public.provider_quota_usage where sku = 'maps_text_pro'")).rows).toEqual([{ used: 2 }])

      // Pre-dispatch release targets only the exact reserved day/month, even across a reset boundary.
      const reservedDay = granted[0].day!
      const reservedMonth = granted[0].month!
      await db.query(
        "insert into public.google_maps_user_daily_usage (user_id, day, used) values ($1, ($2::date + interval '1 day')::date, 1)",
        [user, reservedDay],
      )
      await db.query(
        "insert into public.provider_quota_usage (sku, month, used) values ('maps_text_pro', ($1::date + interval '1 month')::date, 1)",
        [reservedMonth],
      )

      // Null day/month never falls back to clock_timestamp().
      await db.query("select public.release_google_maps_quota($1, 'maps_text_pro', null, null, true, true)", [user])
      expect((await db.query<{ used: number }>('select used from public.google_maps_user_daily_usage where user_id = $1 and day = $2::date', [user, reservedDay])).rows).toEqual([{ used: 2 }])

      await db.query("select public.release_google_maps_quota($1, 'maps_text_pro', $2::date, $3::date, true, true)", [user, reservedDay, reservedMonth])
      await db.query("select public.release_google_maps_quota($1, 'maps_text_pro', $2::date, $3::date, true, true)", [user, reservedDay, reservedMonth])
      await db.query("select public.release_google_maps_quota($1, 'maps_text_pro', $2::date, $3::date, true, true)", [user, reservedDay, reservedMonth])
      expect((await db.query<{ used: number }>('select used from public.google_maps_user_daily_usage where user_id = $1 order by day', [user])).rows).toEqual([{ used: 0 }, { used: 1 }])
      expect((await db.query<{ used: number }>("select used from public.provider_quota_usage where sku = 'maps_text_pro' order by month")).rows).toEqual([{ used: 0 }, { used: 1 }])
    } finally {
      await db.close()
    }
  }, 60_000)
})
