import { expect, it } from 'vitest'
import { firstTouch, parseUtm } from '../src/lib/utmCapture'

it('parses tags and skips private or invalid URLs', () => {
  expect(parseUtm('https://example.com/?utm_source=%20social%20&utm_campaign=launch')).toEqual({ source: 'social', medium: null, campaign: 'launch', content: null, term: null })
  expect(parseUtm('https://example.com/?x=1')).toBeNull()
  expect(parseUtm('https://example.com/claim/token?utm_source=x')).toBeNull()
  expect(parseUtm('https://example.com/share/yf1_payload?utm_source=x')).toBeNull()
  expect(parseUtm(`https://example.com/?utm_source=${'x'.repeat(101)}`)).toBeNull()
})
it('keeps the first tags', () => {
  const values = new Map<string, string>()
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
  const tags = { source: 'first', medium: null, campaign: null, content: null, term: null }
  expect(firstTouch(storage, tags, 'now')).toBe(true)
  expect(firstTouch(storage, { ...tags, source: 'second' }, 'later')).toBe(false)
  expect(JSON.parse(values.get('yf_first_touch') ?? '{}').source).toBe('first')
})
