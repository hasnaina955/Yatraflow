import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { claimIsFinal, firstTouch, flushPendingTouch, parseUtm, safeLandingPath, saveClaimStatus, validPendingTouch } from '../src/lib/utmCapture'
import { calculatorEnvScript } from '../scripts/prerender-static-pages.mjs'

const anonId = '11111111-1111-4111-8111-111111111111'
const touch = (source: string) => ({ p_anon_id: anonId, p_landing_path: '/', p_referrer_host: null, p_source: source, p_medium: null, p_campaign: null, p_content: null, p_term: null, p_first: false })
it('parses tags and skips private or invalid URLs', () => {
  expect(parseUtm('https://example.com/?utm_source=%20social%20&utm_campaign=launch')).toEqual({ source: 'social', medium: null, campaign: 'launch', content: null, term: null })
  expect(parseUtm('https://example.com/?x=1')).toBeNull()
  expect(parseUtm('https://example.com/claim/token?utm_source=x')).toBeNull()
  expect(parseUtm('https://example.com/share/yf1_payload?utm_source=x')).toBeNull()
  expect(parseUtm(`https://example.com/?utm_source=${'x'.repeat(101)}`)).toBeNull()
  expect(parseUtm('https://example.com/?utm_source=%00bad')).toBeNull()
  expect(parseUtm('https://example.com/?utm_source=%09bad')).toBeNull()
})
it('drops control characters in every queued text field', async () => {
  for (const key of ['p_anon_id', 'p_landing_path', 'p_referrer_host', 'p_source', 'p_medium', 'p_campaign', 'p_content', 'p_term']) {
    expect(validPendingTouch({ ...touch('good'), [key]: 'bad\u0000value' })).toBe(false)
    expect(validPendingTouch({ ...touch('good'), [key]: 'bad\u007fvalue' })).toBe(false)
  }
  const values = new Map([['yf_pending_touch', JSON.stringify([touch('bad\u0000value'), touch('good')])]])
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => { values.delete(key) } }
  const sent: unknown[] = []
  expect(await flushPendingTouch(storage, async payload => { sent.push(payload.p_source); return 'recorded' })).toBe(true)
  expect(sent).toEqual(['good'])
})
it('calculator rejects control tags and drops invalid queued text', async () => {
  const source = readFileSync('calculators/client.mjs', 'utf8').replace(/\r\n/g, '\n')
  const script = source.slice(source.indexOf('// Send tagged visits'), source.indexOf('const cfg ='))
  const values = new Map([['yf_pending_touch', JSON.stringify([touch('bad\u0000value'), { ...touch('bad-path'), p_landing_path: '/bad\u001fpath' }, { ...touch('bad-host'), p_referrer_host: 'bad\u007fhost' }])]])
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => values.delete(key) }
  let run: (() => Promise<void>) | undefined
  const sent: string[] = []
  const context = { URL, location: { href: 'https://example.com/goa-trip-cost-calculator/?utm_source=%00bad' }, document: { referrer: '' }, localStorage: storage, crypto: { randomUUID: () => anonId }, window: { __YF_SUPABASE__: { url: 'https://db.example', anonKey: 'public' } }, fetch: async (_url: string, options: { body: string }) => { sent.push(JSON.parse(options.body).p_source); return { ok: true, json: async () => 'recorded' } }, setTimeout: (fn: () => Promise<void>) => { run = fn } }
  runInNewContext(script, context)
  await run?.()
  expect(sent).toEqual([])
  expect(JSON.parse(values.get('yf_pending_touch') ?? '[]')).toHaveLength(3)
  runInNewContext(script, { ...context, location: { href: 'https://example.com/goa-trip-cost-calculator/?utm_source=good' } })
  await run?.()
  expect(sent).toEqual(['good'])
  expect(values.has('yf_pending_touch')).toBe(false)
})
it('drops malformed and rejected entries, keeps throttled entries and retries in order', async () => {
  const values = new Map([['yf_pending_touch', JSON.stringify([{}, touch('reject'), touch('wait'), touch('later')])]])
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => { values.delete(key) } }
  const calls: unknown[] = []
  expect(await flushPendingTouch(storage, async payload => { calls.push(payload.p_source); return payload.p_source === 'reject' ? 'rejected' : 'throttled' })).toBe(false)
  expect(calls).toEqual(['reject', 'wait'])
  expect(values.has('yf_pending_touch')).toBe(true)
  expect(JSON.parse(values.get('yf_pending_touch') ?? '[]')).toEqual([touch('wait'), touch('later')])
  expect(await flushPendingTouch(storage, async payload => { calls.push(payload.p_source); return 'recorded' })).toBe(true)
  expect(calls).toEqual(['reject', 'wait', 'wait', 'later'])
  expect(values.has('yf_pending_touch')).toBe(false)
})
it('sends calculator visits and saves failures in a bounded queue', async () => {
  const source = readFileSync('calculators/client.mjs', 'utf8').replace(/\r\n/g, '\n')
  const script = source.slice(source.indexOf('// Send tagged visits'), source.indexOf('const cfg ='))
  const values = new Map<string, string>()
  const localStorage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => values.delete(key) }
  let run: (() => Promise<void>) | undefined
  const calls: string[] = []
  const context = { URL, location: { href: 'https://example.com/goa-trip-cost-calculator/?utm_source=social&secret=x' }, document: { referrer: 'https://ref.example/path?private=x' }, localStorage, crypto: { randomUUID: () => anonId }, window: { __YF_SUPABASE__: { url: 'https://db.example', anonKey: 'public' } }, fetch: async (url: string) => { calls.push(url); return { ok: false } }, setTimeout: (fn: () => Promise<void>) => { run = fn } }
  runInNewContext(script, context)
  await run?.()
  expect(calls).toEqual(['https://db.example/rest/v1/rpc/record_utm_touch'])
  expect(JSON.parse(values.get('yf_pending_touch') ?? '[]')[0]).toMatchObject({ p_anon_id: anonId, p_landing_path: '/goa-trip-cost-calculator/', p_referrer_host: 'ref.example', p_source: 'social', p_first: true })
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
  runInNewContext(script, { URL, location: { href: 'https://example.com/goa-trip-cost-calculator/?utm_source=x' }, document: { referrer: '' }, localStorage: storage, crypto: { randomUUID: () => anonId }, window: { __YF_SUPABASE__: { url: 'https://db.example', anonKey: 'public' } }, fetch: async (url: string, options: { headers: Record<string, string> }) => { requests.push({ url, options }); return { ok: true, json: async () => 'recorded' } }, setTimeout: (fn: () => Promise<void>) => { run = fn } })
  await run?.()
  expect(requests[0]?.options.headers).toEqual({ apikey: 'public', Authorization: 'Bearer public', 'Content-Type': 'application/json' })
  expect(values.has('yf_pending_touch')).toBe(false)
})
it('flushes calculator visits oldest first and stops on throttle', async () => {
  const source = readFileSync('calculators/client.mjs', 'utf8').replace(/\r\n/g, '\n')
  const script = source.slice(source.indexOf('// Send tagged visits'), source.indexOf('const cfg ='))
  const values = new Map([['yf_pending_touch', JSON.stringify([{}, touch('old'), touch('next')])]])
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => values.delete(key) }
  const sent: string[] = []
  const statuses = ['rejected', 'throttled']
  let run: (() => Promise<void>) | undefined
  runInNewContext(script, { URL, location: { href: 'https://example.com/goa-trip-cost-calculator/?utm_source=new' }, document: { referrer: '' }, localStorage: storage, crypto: { randomUUID: () => anonId }, window: { __YF_SUPABASE__: { url: 'https://db.example', anonKey: 'public' } }, fetch: async (_url: string, options: { body: string }) => { sent.push(JSON.parse(options.body).p_source); return { ok: true, json: async () => statuses.shift() } }, setTimeout: (fn: () => Promise<void>) => { run = fn } })
  await run?.()
  expect(sent).toEqual(['old', 'next'])
  expect(JSON.parse(values.get('yf_pending_touch') ?? '[]').map((p: { p_source: string }) => p.p_source)).toEqual(['next', 'new'])
})
it('drops the oldest calculator visit when the queue is full', async () => {
  const source = readFileSync('calculators/client.mjs', 'utf8').replace(/\r\n/g, '\n')
  const script = source.slice(source.indexOf('// Send tagged visits'), source.indexOf('const cfg ='))
  const values = new Map([['yf_pending_touch', JSON.stringify(['a', 'b', 'c', 'd', 'e'].map(touch))]])
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => values.delete(key) }
  let run: (() => Promise<void>) | undefined
  runInNewContext(script, { URL, location: { href: 'https://example.com/goa-trip-cost-calculator/?utm_source=new' }, document: { referrer: '' }, localStorage: storage, crypto: { randomUUID: () => anonId }, window: {}, setTimeout: (fn: () => Promise<void>) => { run = fn } })
  await run?.()
  expect(JSON.parse(values.get('yf_pending_touch') ?? '[]').map((p: { p_source: string }) => p.p_source)).toEqual(['b', 'c', 'd', 'e', 'new'])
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
