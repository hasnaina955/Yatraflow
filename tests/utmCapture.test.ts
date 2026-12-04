import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { claimIsFinal, firstTouch, flushPendingTouch, parseUtm, safeLandingPath, saveClaimStatus } from '../src/lib/utmCapture'
import { calculatorEnvScript } from '../scripts/prerender-static-pages.mjs'

it('parses tags and skips private or invalid URLs', () => {
  expect(parseUtm('https://example.com/?utm_source=%20social%20&utm_campaign=launch')).toEqual({ source: 'social', medium: null, campaign: 'launch', content: null, term: null })
  expect(parseUtm('https://example.com/?x=1')).toBeNull()
  expect(parseUtm('https://example.com/claim/token?utm_source=x')).toBeNull()
  expect(parseUtm('https://example.com/share/yf1_payload?utm_source=x')).toBeNull()
  expect(parseUtm(`https://example.com/?utm_source=${'x'.repeat(101)}`)).toBeNull()
})
it('retries a pending calculator visit and clears it only after success', async () => {
  const values = new Map([['yf_pending_touch', JSON.stringify({ p_anon_id: 'id', p_source: 'campaign' })]])
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => { values.delete(key) } }
  expect(await flushPendingTouch(storage, async () => false)).toBe(false)
  expect(values.has('yf_pending_touch')).toBe(true)
  expect(await flushPendingTouch(storage, async payload => payload.p_source === 'campaign')).toBe(true)
  expect(values.has('yf_pending_touch')).toBe(false)
})
it('sends calculator visits and saves failures in a bounded queue', async () => {
  const source = readFileSync('calculators/client.mjs', 'utf8').replace(/\r\n/g, '\n')
  const script = source.slice(source.indexOf('// Send tagged visits'), source.indexOf('const cfg ='))
  const values = new Map<string, string>()
  const localStorage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => values.delete(key) }
  let run: (() => Promise<void>) | undefined
  const calls: string[] = []
  const context = { URL, location: { href: 'https://example.com/goa-trip-cost-calculator/?utm_source=social&secret=x' }, document: { referrer: 'https://ref.example/path?private=x' }, localStorage, crypto: { randomUUID: () => 'id' }, window: { __YF_SUPABASE__: { url: 'https://db.example', anonKey: 'public' } }, fetch: async (url: string) => { calls.push(url); return { ok: false } }, setTimeout: (fn: () => Promise<void>) => { run = fn } }
  runInNewContext(script, context)
  await run?.()
  expect(calls).toEqual(['https://db.example/rest/v1/rpc/record_utm_touch'])
  expect(JSON.parse(values.get('yf_pending_touch') ?? '[]')[0]).toMatchObject({ p_anon_id: 'id', p_landing_path: '/goa-trip-cost-calculator/', p_referrer_host: 'ref.example', p_source: 'social', p_first: true })
  for (let i = 0; i < 7; i++) await run?.()
  expect(JSON.parse(values.get('yf_pending_touch') ?? '[]')).toHaveLength(5)
  values.clear()
  const priorCalls = calls.length
  context.window.__YF_SUPABASE__ = { url: '', anonKey: '' }
  await run?.()
  expect(calls).toHaveLength(priorCalls)
  expect(JSON.parse(values.get('yf_pending_touch') ?? '[]')).toHaveLength(1)
  expect(JSON.parse(values.get('yf_first_touch') ?? '{}').source).toBe('social')
})
it('restricts paths and marks only final claim statuses', () => {
  expect(safeLandingPath('/join/GOA-K7QFH3WT')).toBe('/join')
  expect(safeLandingPath('/trip/abc')).toBe('/trip/abc')
  expect(safeLandingPath('/invite/private?token=x')).toBe('/invite')
  expect(['claimed', 'exists', 'not_new', 'no_touch'].every(claimIsFinal)).toBe(true)
  expect(claimIsFinal('ineligible')).toBe(false)
  expect(claimIsFinal(null)).toBe(false)
  const flags = new Map<string, string>()
  const storage = { setItem: (key: string, value: string) => { flags.set(key, value) } }
  saveClaimStatus(storage, 'one', 'ineligible')
  expect(flags.size).toBe(0)
  saveClaimStatus(storage, 'two', 'claimed')
  expect([...flags.keys()]).toEqual(['yf_first_touch_claimed:two'])
})
it('sends a calculator visit with public credentials and clears a successful pending visit', async () => {
  const source = readFileSync('calculators/client.mjs', 'utf8').replace(/\r\n/g, '\n')
  const script = source.slice(source.indexOf('// Send tagged visits'), source.indexOf('const cfg ='))
  const values = new Map<string, string>()
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => values.delete(key) }
  const requests: { url: string; options: { headers: Record<string, string> } }[] = []
  let run: (() => Promise<void>) | undefined
  runInNewContext(script, { URL, location: { href: 'https://example.com/goa-trip-cost-calculator/?utm_source=x' }, document: { referrer: '' }, localStorage: storage, crypto: { randomUUID: () => 'id' }, window: { __YF_SUPABASE__: { url: 'https://db.example', anonKey: 'public' } }, fetch: async (url: string, options: { headers: Record<string, string> }) => { requests.push({ url, options }); return { ok: true } }, setTimeout: (fn: () => Promise<void>) => { run = fn } })
  await run?.()
  expect(requests[0]?.options.headers).toEqual({ apikey: 'public', Authorization: 'Bearer public', 'Content-Type': 'application/json' })
  expect(values.has('yf_pending_touch')).toBe(false)
})
it('generates calculator config only when both public values exist', () => {
  expect(calculatorEnvScript({ VITE_SUPABASE_URL: 'https://db.example' })).toBe('')
  expect(calculatorEnvScript({ VITE_SUPABASE_URL: 'https://db.example', VITE_SUPABASE_ANON_KEY: 'public' })).toContain('window.__YF_SUPABASE__=')
})
it('keeps the first tags', () => {
  const values = new Map<string, string>()
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
  const tags = { source: 'first', medium: null, campaign: null, content: null, term: null }
  expect(firstTouch(storage, tags, 'now')).toBe(true)
  expect(firstTouch(storage, { ...tags, source: 'second' }, 'later')).toBe(false)
  expect(JSON.parse(values.get('yf_first_touch') ?? '{}').source).toBe('first')
})
