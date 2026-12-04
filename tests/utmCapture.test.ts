import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { firstTouch, flushPendingTouch, parseUtm } from '../src/lib/utmCapture'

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
it('stores a calculator visit for the app without sending the query string', () => {
  const source = readFileSync('calculators/client.mjs', 'utf8').replace(/\r\n/g, '\n')
  const script = source.slice(source.indexOf('// Save the tagged visit'), source.indexOf('const cfg ='))
  const values = new Map<string, string>()
  const localStorage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
  runInNewContext(script, { URL, location: { href: 'https://example.com/goa/?utm_source=social&secret=x' }, document: { referrer: 'https://ref.example/path?private=x' }, localStorage, crypto: { randomUUID: () => 'id' }, setTimeout: (fn: () => void) => fn() })
  expect(JSON.parse(values.get('yf_pending_touch') ?? '{}')).toMatchObject({ p_anon_id: 'id', p_landing_path: '/goa/', p_referrer_host: 'ref.example', p_source: 'social', p_first: true })
  expect(JSON.parse(values.get('yf_first_touch') ?? '{}').source).toBe('social')
})
it('keeps the first tags', () => {
  const values = new Map<string, string>()
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
  const tags = { source: 'first', medium: null, campaign: null, content: null, term: null }
  expect(firstTouch(storage, tags, 'now')).toBe(true)
  expect(firstTouch(storage, { ...tags, source: 'second' }, 'later')).toBe(false)
  expect(JSON.parse(values.get('yf_first_touch') ?? '{}').source).toBe('first')
})
