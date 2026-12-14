// #1145: the privacy policy version recorded at signup, and the consent write.
// The version has one source (src/lib/privacyContent.ts), so the page's date and
// the recorded value cannot drift. The migration is pinned as text for the parts
// a unit test cannot see: grants, search_path, and the server-side clock.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { PRIVACY_POLICY_VERSION, PRIVACY_UPDATED } from '../src/lib/privacyContent'
import { needsPrivacyConsent } from '../src/lib/privacyConsent'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const codeOf = (source: string) => source.replace(/--[^\n]*/g, ' ')

describe('the privacy policy version', () => {
  it('is an ISO date', () => {
    expect(PRIVACY_POLICY_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('is the date the privacy page prints', () => {
    expect(PRIVACY_POLICY_VERSION).toBe('2026-12-14')
    expect(PRIVACY_UPDATED).toBe('Last updated: 14 December 2026')
  })
})

describe('needsPrivacyConsent', () => {
  it('is true when nothing was recorded', () => {
    expect(needsPrivacyConsent(null)).toBe(true)
    expect(needsPrivacyConsent(undefined)).toBe(true)
  })

  it('is false for an older recorded version', () => {
    expect(needsPrivacyConsent('2026-12-13')).toBe(false)
    expect(needsPrivacyConsent('2026-12-09')).toBe(false)
    expect(needsPrivacyConsent('2026-11-01')).toBe(false)
  })

  it('is false for the current version', () => {
    expect(needsPrivacyConsent(PRIVACY_POLICY_VERSION)).toBe(false)
  })
})

describe('the privacy consent migration', () => {
  const sql = codeOf(read('../supabase/migrations/20261209b_profile_privacy_consent.sql'))

  it('adds the two nullable profile columns', () => {
    expect(sql).toMatch(/alter table public\.profiles add column if not exists privacy_policy_version text;/)
    expect(sql).toMatch(/alter table public\.profiles add column if not exists privacy_consented_at timestamptz;/)
  })

  it('the signup trigger copies only a valid metadata version and the server time', () => {
    expect(sql).toMatch(/declare v text := new\.raw_user_meta_data ->> 'privacy_policy_version';/)
    expect(sql).toMatch(/case when v ~ '\^\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$' then v end/)
    expect(sql).toMatch(/case when v ~ '\^\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$' then now\(\) end/)
  })

  it('the RPC is definer, pins search_path and stamps the time itself', () => {
    const rpc = sql.slice(sql.indexOf('create or replace function public.record_privacy_consent'))
    expect(rpc).toMatch(/security definer/)
    expect(rpc).toMatch(/set search_path = public/)
    expect(rpc).toMatch(/privacy_consented_at = now\(\)/)
    expect(rpc).not.toMatch(/privacy_consented_at\s*=\s*p_/)
  })

  it('grants the RPC to authenticated only', () => {
    expect(sql).toMatch(/revoke all on function public\.record_privacy_consent\(text\) from public, anon;/)
    expect(sql).toMatch(/grant execute on function public\.record_privacy_consent\(text\) to authenticated;/)
    expect(sql).not.toMatch(/grant execute on function public\.record_privacy_consent\(text\) to (?:anon|public)/)
  })

  it('records a new account once, and only within 15 minutes of signup', () => {
    const trigger = sql.slice(
      sql.indexOf('create or replace function public.handle_new_user'),
      sql.indexOf('create or replace function public.guard_profile_privacy_consent'),
    )
    expect(sql).toContain('auth.users')
    expect(sql).toContain("interval '15 minutes'")
    expect(sql).not.toContain('<> p_version')
    expect(trigger).toContain("'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'")
  })

  it('guards a direct write of the two columns', () => {
    expect(sql).toMatch(/before update of privacy_policy_version, privacy_consented_at on public\.profiles/)
    expect(sql).toMatch(/raise exception 'privacy consent is recorded by record_privacy_consent'/)
  })

  it('is mirrored into schema.sql', () => {
    const schema = codeOf(read('../supabase/schema.sql'))
    expect(schema).toContain(sql.trim())
  })

  it('is the newest mirror block in schema.sql before J6', () => {
    // 20261210_account_deletion.sql (J6) is the one migration newer than this,
    // so its mirror block is the only one allowed after this block.
    const raw = read('../supabase/migrations/20261209b_profile_privacy_consent.sql').trimEnd()
    const schema = read('../supabase/schema.sql')
    const at = schema.indexOf(raw)
    expect(at).toBeGreaterThan(-1)
    const after = schema.slice(at + raw.length)
    expect(after.match(/^-- \d{8}[a-z]?_[a-z0-9_]+\.sql$/gm)).toEqual(['-- 20261210_account_deletion.sql'])
  })
})
