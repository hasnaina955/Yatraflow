import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/20261206c_grant_only_creator_mode.sql', 'utf8').replace(/\r\n/g, '\n')
const schema = readFileSync('supabase/schema.sql', 'utf8').replace(/\r\n/g, '\n')

describe('grant-only creator mode', () => {
  it('keeps the schema and migration aligned', () => {
    expect(schema).toContain(migration.trim())
  })

  it('guards creator status while allowing profile edits and admin grants', async () => {
    const db = new PGlite()
    try {
      await db.exec(`
        create role anon; create role authenticated; create role service_role;
        create schema auth;
        create function auth.uid() returns uuid language sql stable as $$
          select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
        $$;
        create function public.is_admin() returns boolean language sql stable as $$
          select auth.uid() = '00000000-0000-0000-0000-000000000001'::uuid
        $$;
        create table public.profiles (id uuid primary key, is_creator boolean not null default false, name text, creator_bio text);
        create table public.admin_audit (actor_id uuid, action text, target_type text, target_id text, detail jsonb);
        create table public.creator_profile_claims (id uuid);
        grant usage on schema public, auth to authenticated;
        grant select, update on public.profiles to authenticated;
        alter table public.profiles enable row level security;
        create policy self_edit on public.profiles for all to authenticated using (id = auth.uid()) with check (id = auth.uid());
        insert into public.profiles (id, name) values ('00000000-0000-0000-0000-000000000002', 'Before');
      `)
      await db.exec(migration)
      await db.exec(migration)
      await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);`)
      await expect(db.exec(`update public.profiles set is_creator = true`)).rejects.toThrow('creator mode is grant-only')
      await db.exec(`select set_config('yatraflow.allow_creator_grant', 'on', false)`)
      await expect(db.exec(`update public.profiles set is_creator = true`)).rejects.toThrow('creator mode is grant-only')
      await db.exec(`select set_config('yatraflow.allow_creator_grant', 'off', false)`)
      await db.exec(`update public.profiles set name = 'After', creator_bio = 'Bio'`)
      expect((await db.query(`select name, creator_bio from public.profiles`)).rows).toEqual([{ name: 'After', creator_bio: 'Bio' }])
      await expect(db.exec(`select public.admin_set_creator('00000000-0000-0000-0000-000000000002', true)`)).rejects.toThrow('admin only')
      await db.exec(`select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false)`)
      await db.exec(`select public.admin_set_creator('00000000-0000-0000-0000-000000000002', true)`)
      await db.exec('reset role')
      expect((await db.query(`select is_creator from public.profiles`)).rows).toEqual([{ is_creator: true }])
      await db.exec(`set role authenticated; select public.admin_set_creator('00000000-0000-0000-0000-000000000002', false); reset role`)
      expect((await db.query(`select is_creator from public.profiles`)).rows).toEqual([{ is_creator: false }])
      expect((await db.query(`select count(*)::int as count from public.admin_audit`)).rows).toEqual([{ count: 2 }])
    } finally {
      await db.close()
    }
  }, 60_000)
})
