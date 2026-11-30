// Supabase advisor 0028: trigger functions must not be reachable as RPCs.
// handle_new_user (auth.users signup trigger) and rls_auto_enable (Supabase's
// event trigger) fire regardless of EXECUTE, so every API role loses it.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const codeOf = (source: string) => source.replace(/--[^\n]*/g, ' ')

describe('trigger function grant lockdown', () => {
  const lockdown = codeOf(read('../supabase/migrations/20261201_trigger_fn_grant_lockdown.sql'))
  const schema = codeOf(read('../supabase/schema.sql'))

  it('is grants-only: it changes no function body and no rows', () => {
    expect(lockdown).not.toMatch(/create\s+or\s+replace\s+function/i)
    expect(lockdown).not.toMatch(/\bdelete\s+from\b/i)
    expect(lockdown).not.toMatch(/\bupdate\s+public\./i)
    expect(lockdown).not.toMatch(/\bgrant\s+execute\b/i)
  })

  it('revokes handle_new_user from public, anon and authenticated', () => {
    expect(lockdown).toMatch(/revoke all on function public\.handle_new_user\(\) from public, anon, authenticated;/)
  })

  it('revokes rls_auto_enable only where it exists', () => {
    expect(lockdown).toMatch(/to_regprocedure\('public\.rls_auto_enable\(\)'\) is not null/)
    expect(lockdown).toMatch(/revoke all on function public\.rls_auto_enable\(\) from public, anon, authenticated/)
  })

  it('leaves the public RLS helpers callable (policies for the public role use them)', () => {
    for (const fn of ['is_member', 'is_editor', 'is_admin', 'is_disabled', 'can_read_publication']) {
      expect(lockdown).not.toMatch(new RegExp(`function public\\.${fn}\\(`))
    }
  })

  it('a fresh schema.sql install revokes handle_new_user before wiring the trigger', () => {
    const revoke = schema.indexOf('revoke all on function public.handle_new_user() from public, anon, authenticated;')
    const fn = schema.indexOf('create or replace function public.handle_new_user()')
    const trigger = schema.indexOf('create trigger on_auth_user_created')
    expect(fn).toBeGreaterThan(-1)
    expect(revoke).toBeGreaterThan(fn)
    expect(trigger).toBeGreaterThan(revoke)
  })
})
