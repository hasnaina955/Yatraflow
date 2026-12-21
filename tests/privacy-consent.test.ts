// #1145: the privacy policy version recorded at signup, and the consent write.
// The version has one source (src/lib/privacyContent.ts), so the page's date and
// the recorded value cannot drift. The migration is pinned as text for the parts
// a unit test cannot see: grants, search_path, and the server-side clock.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { PRIVACY_UPDATED } from '../src/lib/privacyContent'
import {
  PRIVACY_POLICY_VERSION, needsPrivacyConsent, needsPrivacyAcceptance, privacyPromptDismissKey,
  isPrivacyPromptDismissed, dismissPrivacyPrompt,
} from '../src/lib/privacyConsent'
import { sourceFiles } from './uiSourceScan'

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

describe('needsPrivacyAcceptance', () => {
  it('is true when the recorded version is missing or empty', () => {
    expect(needsPrivacyAcceptance(null, PRIVACY_POLICY_VERSION)).toBe(true)
    expect(needsPrivacyAcceptance(undefined, PRIVACY_POLICY_VERSION)).toBe(true)
    expect(needsPrivacyAcceptance('', PRIVACY_POLICY_VERSION)).toBe(true)
  })

  it('is true for an older date and false for the current or a newer date', () => {
    expect(needsPrivacyAcceptance('2026-12-13', PRIVACY_POLICY_VERSION)).toBe(true)
    expect(needsPrivacyAcceptance('2026-11-01', PRIVACY_POLICY_VERSION)).toBe(true)
    expect(needsPrivacyAcceptance('2026-12-14', PRIVACY_POLICY_VERSION)).toBe(false)
    expect(needsPrivacyAcceptance('2026-12-15', PRIVACY_POLICY_VERSION)).toBe(false)
  })
})

describe('the session dismissal helpers', () => {
  function memoryStorage() {
    const values = new Map<string, string>()
    return {
      values,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value) },
    }
  }

  it('keys the dismissal by the policy version and the account', () => {
    expect(privacyPromptDismissKey('2026-12-14', 'user-a')).toBe('yf.privacyPromptDismissed:2026-12-14:user-a')
    expect(privacyPromptDismissKey('2026-12-14', 'user-b')).not.toBe(privacyPromptDismissKey('2026-12-14', 'user-a'))
  })

  it('stores and reads a dismissal for one account and version only', () => {
    const storage = memoryStorage()
    expect(isPrivacyPromptDismissed(storage, '2026-12-14', 'user-a')).toBe(false)
    dismissPrivacyPrompt(storage, '2026-12-14', 'user-a')
    expect(storage.values.get('yf.privacyPromptDismissed:2026-12-14:user-a')).toBe('1')
    expect(isPrivacyPromptDismissed(storage, '2026-12-14', 'user-a')).toBe(true)
    expect(isPrivacyPromptDismissed(storage, '2026-12-14', 'user-b')).toBe(false)
    expect(isPrivacyPromptDismissed(storage, '2026-12-15', 'user-a')).toBe(false)
  })

  it('treats missing storage and storage errors as not dismissed, and never throws on write', () => {
    expect(isPrivacyPromptDismissed(null, '2026-12-14', 'user-a')).toBe(false)
    expect(isPrivacyPromptDismissed(undefined, '2026-12-14', 'user-a')).toBe(false)
    expect(() => dismissPrivacyPrompt(null, '2026-12-14', 'user-a')).not.toThrow()
    expect(() => dismissPrivacyPrompt(undefined, '2026-12-14', 'user-a')).not.toThrow()
    const throwing = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
    }
    expect(isPrivacyPromptDismissed(throwing, '2026-12-14', 'user-a')).toBe(false)
    expect(() => dismissPrivacyPrompt(throwing, '2026-12-14', 'user-a')).not.toThrow()
  })
})

describe('the privacy policy acceptance migration', () => {
  const raw = read('../supabase/migrations/20261222_privacy_policy_acceptance.sql')
  const sql = codeOf(raw)

  it('defines the RPC as definer with a pinned search_path', () => {
    expect(sql).toMatch(/create or replace function public\.accept_privacy_policy\(p_version text\)/)
    expect(sql).toMatch(/returns void/)
    expect(sql).toMatch(/security definer/)
    expect(sql).toMatch(/set search_path = public/)
  })

  it('checks the caller, the account flag and the one published version', () => {
    expect(sql).toMatch(/if auth\.uid\(\) is null then\s+raise exception 'sign in first' using errcode = 'insufficient_privilege';/)
    expect(sql).toMatch(/if coalesce\(public\.is_disabled\(\), false\) then\s+raise exception 'account disabled' using errcode = 'insufficient_privilege';/)
    const literal = /if p_version is distinct from '([^']+)' then\s+raise exception 'invalid privacy policy version' using errcode = '22023';/.exec(sql)?.[1]
    expect(literal).toBe(PRIVACY_POLICY_VERSION)
    expect(sql).not.toMatch(/p_version !~/)
    expect(sql).not.toMatch(/Asia\/Kolkata/)
  })

  it('writes through the guard flag, requires an enabled row and stamps the time', () => {
    expect(sql).toMatch(/perform set_config\('yatraflow\.privacy_consent_write', 'on', true\);/)
    expect(sql).toMatch(/perform set_config\('yatraflow\.privacy_consent_write', 'off', true\);/)
    expect(sql).toMatch(/set privacy_policy_version = p_version,\s+privacy_consented_at = now\(\)/)
    expect(sql).toMatch(/where id = auth\.uid\(\)\s+and not is_disabled\s+and \(privacy_policy_version is null or privacy_policy_version < p_version\);/)
  })

  it('fails when the write did not leave the accepted version on the row', () => {
    expect(sql).toMatch(/if not exists \(select 1 from public\.profiles where id = auth\.uid\(\) and privacy_policy_version >= p_version\) then\s+raise exception 'privacy consent not recorded' using errcode = 'insufficient_privilege';/)
  })

  it('grants the RPC to authenticated only', () => {
    expect(sql).toMatch(/revoke all on function public\.accept_privacy_policy\(text\) from public, anon, authenticated, service_role;/)
    expect(sql).toMatch(/grant execute on function public\.accept_privacy_policy\(text\) to authenticated;/)
    expect(sql).not.toMatch(/grant execute on function public\.accept_privacy_policy\(text\) to (?:anon|public|service_role)/)
  })

  it('is mirrored byte for byte into schema.sql', () => {
    const schema = read('../supabase/schema.sql')
    expect(schema).toContain(raw)
    expect(codeOf(schema)).toContain(sql.trim())
  })
})

describe('the privacy acceptance wiring', () => {
  const files = sourceFiles('src').map(file => ({
    file: file.replace(/\\/g, '/'),
    text: readFileSync(file, 'utf8').replace(/\r\n/g, '\n'),
  }))

  function codeTokens(file: string, text: string): string {
    const variant = file.endsWith('.tsx') ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, variant, text)
    const tokens: string[] = []
    for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
      tokens.push(scanner.getTokenText())
    }
    return tokens.join(' ')
  }

  function callSpans(source: string, name: string): string[] {
    const spans: string[] = []
    let from = 0
    for (;;) {
      const at = source.indexOf(`${name}(`, from)
      if (at === -1) return spans
      let depth = 0
      let end = at + name.length
      for (; end < source.length; end++) {
        if (source[end] === '(') depth += 1
        else if (source[end] === ')') {
          depth -= 1
          if (depth === 0) { end += 1; break }
        }
      }
      spans.push(source.slice(at, end))
      from = end
    }
  }

  it('names accept_privacy_policy in src code only in the store RPC and its generated type', () => {
    const hits = files
      .filter(f => codeTokens(f.file, f.text).includes('accept_privacy_policy'))
      .map(f => f.file)
      .sort()
    expect(hits).toEqual(['src/store/store.ts', 'src/types/database.generated.ts'])
  })

  it('calls the accept_privacy_policy RPC once, inside acceptPrivacyPolicy', () => {
    const store = files.find(f => f.file === 'src/store/store.ts')!.text
    const rpc = "supabase.rpc('accept_privacy_policy'"
    expect(store.split(rpc)).toHaveLength(2)
    const start = store.indexOf('export async function acceptPrivacyPolicy')
    expect(start).toBeGreaterThan(-1)
    const nextExport = store.indexOf('\nexport ', start + 1)
    const fn = store.slice(start, nextExport === -1 ? undefined : nextExport)
    expect(fn).toContain(rpc)
  })

  it('calls acceptPrivacyPolicy only from the prompt agree handler', () => {
    const callers = files.filter(f => /acceptPrivacyPolicy\s*\(/.test(f.text))
    expect(callers.map(f => f.file).sort()).toEqual([
      'src/components/PrivacyAcceptancePrompt.tsx',
      'src/store/store.ts',
    ])
    const store = callers.find(f => f.file.endsWith('/store/store.ts'))!.text
    expect(store.match(/acceptPrivacyPolicy\s*\(/g)).toHaveLength(1)
    expect(store).toMatch(/export async function acceptPrivacyPolicy\(/)
    const prompt = callers.find(f => f.file.endsWith('/PrivacyAcceptancePrompt.tsx'))!.text
    expect(prompt.match(/acceptPrivacyPolicy\s*\(/g)).toHaveLength(1)
    const handler = prompt.match(/async function onAgree\(\)[^{]*\{([\s\S]*?)\n  \}/)?.[1] ?? ''
    expect(handler).toContain('acceptPrivacyPolicy(')
    const refs = [...prompt.matchAll(/\bonAgree\b/g)].map(match => match.index ?? 0)
    expect(refs).toHaveLength(2)
    const lineAt = (index: number) => prompt.slice(prompt.lastIndexOf('\n', index) + 1, prompt.indexOf('\n', index))
    expect(lineAt(refs[0])).toContain('async function onAgree(')
    expect(lineAt(refs[1])).toMatch(/onClick=\{/)
    for (const body of callSpans(prompt, 'useEffect')) {
      expect(body).not.toContain('acceptPrivacyPolicy')
      expect(body).not.toContain('onAgree')
    }
  })

  it('mounts the prompt per account and never on the privacy page', () => {
    const app = files.find(f => f.file === 'src/App.tsx')!.text
    expect(app).toMatch(/parts\[0\] !== 'privacy' && <PrivacyAcceptancePrompt key=\{sessionUserId \?\? 'none'\} \/>/)
  })
})
