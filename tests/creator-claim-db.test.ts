import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
const migration = read('supabase/migrations/20261128_creator_profile_claims.sql')
const resilience = read('supabase/migrations/20261221_creator_claim_admin_resilience.sql')
const schema = read('supabase/schema.sql')
const contracts = read('supabase/tests/creator_claims_contract.test.sql')

const adminId = '21111111-1111-4111-8111-111111111101'
const shadow = (n: number) => `21111111-1111-4111-8111-1111111111${String(10 + n)}`

/** A local database with the synthetic Auth helpers and every claim migration applied. */
async function claimDb() {
  const db = new PGlite()
  // Simulate the hosted Auth helpers with synthetic accounts only.
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(
      id uuid primary key, instance_id uuid, aud text, role text, email text,
      encrypted_password text, email_confirmed_at timestamptz, updated_at timestamptz,
      raw_user_meta_data jsonb not null default '{}'::jsonb,
      raw_app_meta_data jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
    $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    create publication supabase_realtime;
  `)
  await db.exec(schema)
  await db.exec(migration)
  await db.exec(read('supabase/migrations/20261206c_grant_only_creator_mode.sql'))
  await db.exec(resilience)
  return db
}

/** Synthetic admin plus shadow accounts. Nothing here is a real account. */
async function seedAccounts(db: PGlite, shadows: number) {
  const rows = [`('${adminId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin-resilience@synthetic.invalid', 'x', now(), '{"role":"masteradmin"}', '{"name":"Admin"}', now(), now())`]
  for (let n = 1; n <= shadows; n++) {
    rows.push(`('${shadow(n)}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'unclaimed+${shadow(n)}@internal.yatraflow.invalid', 'x', null, '{"is_unclaimed_shadow":true}', '{"name":"Unclaimed creator"}', now(), now())`)
  }
  await db.exec(`insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ${rows.join(',')};`)
}
const asAdmin = `
  select set_config('request.jwt.claim.sub', '${adminId}', true);
  select set_config('request.jwt.claims','{"sub":"${adminId}","role":"authenticated","app_metadata":{"role":"masteradmin"}}',true);
  set local role authenticated;`
const trips = (count: number) => JSON.stringify(Array.from({ length: count }, (_v, i) => ({ name: `Trip ${i + 1}`, destinations: ['Goa'], days: [] })))
const create = (n: number, hash: string, count: number, days = 30) =>
  `select * from public.admin_create_creator_claim('${shadow(n)}', '${hash.repeat(64)}', 'Seed ${n}', p_expires_days => ${days}, p_trips => '${trips(count)}');`

describe('Creator claim database contract', () => {
  it('keeps the migration and schema bootstrap aligned', () => {
    // The 20261221 migration lowers the trip limit, so the bootstrap carries that body.
    expect(schema).toContain(migration.trim().replace('not between 1 and 50', 'not between 1 and 20'))
    const fn = resilience.slice(resilience.indexOf('create or replace function public.admin_create_creator_claim('), resilience.indexOf('commit;')).trim()
    expect(schema).toContain(fn)
  })

  it('limits a claim to 20 trips in the database, matching the API', async () => {
    const db = await claimDb()
    try {
      await seedAccounts(db, 2)
      await db.exec(`begin; ${asAdmin}
        do $$ begin
          begin
            perform public.admin_create_creator_claim('${shadow(1)}', '${'a'.repeat(64)}', 'Too many', p_trips => '${trips(21)}');
            raise exception 'A claim with 21 trips was accepted';
          exception when sqlstate '22023' then
            if sqlerrm <> 'invalid creator claim trip count' then raise; end if;
          end;
        end $$;
        ${create(2, 'b', 20)}
        reset role; commit;`)
      const claims = await db.query<{ n: number }>(`select cardinality(trip_ids)::int as n from public.creator_profile_claims`)
      expect(claims.rows).toEqual([{ n: 20 }])
      const refused = await db.query(`select 1 from public.trips where owner_id = '${shadow(1)}'`)
      expect(refused.rows).toHaveLength(0)
    } finally {
      await db.close()
    }
  }, 60_000)

  it('revokes an unclaimed invitation after its expiry and still refuses a claimed one', async () => {
    const db = await claimDb()
    try {
      await seedAccounts(db, 3)
      await db.exec(`begin; ${asAdmin} ${create(1, 'c', 1)} ${create(2, 'd', 1)} reset role; commit;`)
      // Move one invitation past its expiry and mark the other as claimed.
      await db.exec(`update public.creator_profile_claims set expires_at = now() - interval '2 days' where token_hash = '${'c'.repeat(64)}';
        update public.creator_profile_claims set status = 'claimed', claimed_by = '${adminId}', claimed_at = now() where token_hash = '${'d'.repeat(64)}';`)
      await db.exec(`begin; ${asAdmin}
        select public.admin_revoke_creator_claim(id) from public.creator_profile_claims where token_hash = '${'c'.repeat(64)}';
        reset role; commit;`)
      const revoked = await db.query<{ status: string }>(`select status from public.creator_profile_claims where token_hash = '${'c'.repeat(64)}'`)
      expect(revoked.rows[0].status).toBe('revoked')
      // The seeded shadow account and its trips are gone after the revoke.
      expect((await db.query(`select 1 from auth.users where id = '${shadow(1)}'`)).rows).toHaveLength(0)
      expect((await db.query(`select 1 from public.trips where owner_id = '${shadow(1)}'`)).rows).toHaveLength(0)
      await expect(db.exec(`begin; ${asAdmin}
        select public.admin_revoke_creator_claim(id) from public.creator_profile_claims where token_hash = '${'d'.repeat(64)}';`))
        .rejects.toThrow(/claim_already_redeemed/)
      await db.exec('rollback')
      const claimed = await db.query<{ status: string }>(`select status from public.creator_profile_claims where token_hash = '${'d'.repeat(64)}'`)
      expect(claimed.rows[0].status).toBe('claimed')
    } finally {
      await db.close()
    }
  }, 60_000)

  it('is safe to run the resilience migration twice', async () => {
    const db = await claimDb()
    try {
      await db.exec(resilience)
    } finally {
      await db.close()
    }
  }, 60_000)

  it('runs the contract on a local SQL database', async () => {
    const db = await claimDb()
    try {
      await db.exec(contracts)
    } finally {
      await db.close()
    }
  }, 60_000)
})
