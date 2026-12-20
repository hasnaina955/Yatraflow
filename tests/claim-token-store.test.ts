import { describe, expect, it } from 'vitest'
import {
  CLAIM_TOKEN_DEFAULT_AGE_MS,
  CLAIM_TOKEN_KEY,
  CLAIM_TOKEN_MAX_AGE_MS,
  clearClaimToken,
  readClaimToken,
  setClaimExpiry,
} from '../src/lib/claimToken'

const TOKEN = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const DAY_MS = 24 * 60 * 60 * 1000
const T0 = 1_700_000_000_000

function makeFakeStorage(initial?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial ?? {}))
  const ops: string[] = []
  const storage = {
    getItem: (key: string) => {
      ops.push(`get:${key}`)
      return map.get(key) ?? null
    },
    setItem: (key: string, value: string) => {
      ops.push(`set:${key}`)
      map.set(key, value)
    },
    removeItem: (key: string) => {
      ops.push(`remove:${key}`)
      map.delete(key)
    },
  }
  return { map, ops, storage }
}

describe('claim token storage lifecycle', () => {
  it('stores JSON with savedAt and clears the hash once for a valid fragment', () => {
    const { map, storage } = makeFakeStorage()
    let cleared = 0
    const result = readClaimToken(`#${TOKEN}`, () => storage, () => { cleared += 1 }, () => T0)
    expect(result).toBe(TOKEN)
    expect(cleared).toBe(1)
    expect(JSON.parse(map.get(CLAIM_TOKEN_KEY) ?? '')).toEqual({ entries: [{ token: TOKEN, savedAt: T0 }] })
  })

  it('returns null and leaves empty storage and hash untouched for a non-claim hash', () => {
    const { map, ops, storage } = makeFakeStorage()
    let cleared = 0
    const result = readClaimToken('#access_token=abc&type=signup', () => storage, () => { cleared += 1 }, () => T0)
    expect(result).toBeNull()
    expect(cleared).toBe(0)
    expect(map.size).toBe(0)
    expect(ops).toEqual([`get:${CLAIM_TOKEN_KEY}`])
  })

  it('returns a stored token with an unknown claim expiry inside the short default window', () => {
    const { map, storage } = makeFakeStorage({
      [CLAIM_TOKEN_KEY]: JSON.stringify({ entries: [{ token: TOKEN, savedAt: T0 }] }),
    })
    const result = readClaimToken('', () => storage, () => {}, () => T0 + CLAIM_TOKEN_DEFAULT_AGE_MS - 1)
    expect(result).toBe(TOKEN)
    expect(map.has(CLAIM_TOKEN_KEY)).toBe(true)
  })

  it('removes a stored token with an unknown claim expiry after the short default window', () => {
    const { map, storage } = makeFakeStorage({
      [CLAIM_TOKEN_KEY]: JSON.stringify({ entries: [{ token: TOKEN, savedAt: T0 }] }),
    })
    const result = readClaimToken('', () => storage, () => {}, () => T0 + CLAIM_TOKEN_DEFAULT_AGE_MS + 1)
    expect(result).toBeNull()
    expect(map.has(CLAIM_TOKEN_KEY)).toBe(false)
  })

  it('rejects and removes a stored token whose savedAt is in the future', () => {
    const { map, storage } = makeFakeStorage({
      [CLAIM_TOKEN_KEY]: JSON.stringify({ entries: [{ token: TOKEN, savedAt: T0 + 1000 }] }),
    })
    const result = readClaimToken('', () => storage, () => {}, () => T0)
    expect(result).toBeNull()
    expect(map.has(CLAIM_TOKEN_KEY)).toBe(false)
  })

  it('rejects and removes a legacy bare-string value', () => {
    const { map, storage } = makeFakeStorage({
      [CLAIM_TOKEN_KEY]: TOKEN,
    })
    const result = readClaimToken('', () => storage, () => {}, () => T0)
    expect(result).toBeNull()
    expect(map.has(CLAIM_TOKEN_KEY)).toBe(false)
  })

  it('rejects and removes malformed JSON', () => {
    const { map, storage } = makeFakeStorage({
      [CLAIM_TOKEN_KEY]: '{not-json',
    })
    const result = readClaimToken('', () => storage, () => {}, () => T0)
    expect(result).toBeNull()
    expect(map.has(CLAIM_TOKEN_KEY)).toBe(false)
  })

  it('still returns the hash token when setItem throws', () => {
    const { storage } = makeFakeStorage()
    const throwingStorage = {
      ...storage,
      setItem: () => { throw new Error('quota exceeded') },
    }
    let cleared = 0
    const result = readClaimToken(`#${TOKEN}`, () => throwingStorage, () => { cleared += 1 }, () => T0)
    expect(result).toBe(TOKEN)
    expect(cleared).toBe(1)
  })

  it('removes the stored key on clearClaimToken', () => {
    const { map, storage } = makeFakeStorage({
      [CLAIM_TOKEN_KEY]: JSON.stringify({ entries: [{ token: TOKEN, savedAt: T0 }] }),
    })
    clearClaimToken(() => storage)
    expect(map.has(CLAIM_TOKEN_KEY)).toBe(false)
  })

  it('keeps a token saved in the earlier single-entry format until its default window ends', () => {
    const { storage } = makeFakeStorage({
      [CLAIM_TOKEN_KEY]: JSON.stringify({ token: TOKEN, savedAt: T0 }),
    })
    expect(readClaimToken('', () => storage, () => {}, () => T0 + DAY_MS)).toBe(TOKEN)
  })
})

type Fake = ReturnType<typeof makeFakeStorage>

function openTab(local: Fake, hash: string, now: number) {
  const tab = makeFakeStorage()
  const token = readClaimToken(hash, () => local.storage, () => {}, () => now, () => tab.storage)
  return { tab, token }
}

function reopen(local: Fake, tab: Fake, now: number) {
  return readClaimToken('', () => local.storage, () => {}, () => now, () => tab.storage)
}

describe('claim token retention follows the claim expiry', () => {
  it('(a) returns a token on day 10 of a 180-day claim', () => {
    const { storage } = makeFakeStorage()
    readClaimToken(`#${TOKEN}`, () => storage, () => {}, () => T0)
    setClaimExpiry(() => storage, TOKEN, new Date(T0 + 180 * DAY_MS).toISOString(), () => T0)
    expect(readClaimToken('', () => storage, () => {}, () => T0 + 10 * DAY_MS)).toBe(TOKEN)
    expect(readClaimToken('', () => storage, () => {}, () => T0 + 179 * DAY_MS)).toBe(TOKEN)
  })

  it('(b) drops the token after the claim expiry', () => {
    const { map, storage } = makeFakeStorage()
    readClaimToken(`#${TOKEN}`, () => storage, () => {}, () => T0)
    setClaimExpiry(() => storage, TOKEN, new Date(T0 + 20 * DAY_MS).toISOString(), () => T0)
    expect(readClaimToken('', () => storage, () => {}, () => T0 + 20 * DAY_MS - 1)).toBe(TOKEN)
    expect(readClaimToken('', () => storage, () => {}, () => T0 + 20 * DAY_MS + 1)).toBeNull()
    expect(map.has(CLAIM_TOKEN_KEY)).toBe(false)
  })

  it('(b) never keeps a token past the hard maximum, whatever the claim says', () => {
    const { storage } = makeFakeStorage()
    readClaimToken(`#${TOKEN}`, () => storage, () => {}, () => T0)
    setClaimExpiry(() => storage, TOKEN, new Date(T0 + 400 * DAY_MS).toISOString(), () => T0)
    expect(readClaimToken('', () => storage, () => {}, () => T0 + CLAIM_TOKEN_MAX_AGE_MS)).toBe(TOKEN)
    expect(readClaimToken('', () => storage, () => {}, () => T0 + CLAIM_TOKEN_MAX_AGE_MS + 1)).toBeNull()
  })

  it('(b) removes the token when the preview reports an expiry in the past', () => {
    const { map, storage } = makeFakeStorage()
    readClaimToken(`#${TOKEN}`, () => storage, () => {}, () => T0)
    setClaimExpiry(() => storage, TOKEN, new Date(T0 - 1000).toISOString(), () => T0)
    expect(map.has(CLAIM_TOKEN_KEY)).toBe(false)
  })

  it('ignores an unreadable expiry and keeps the short default', () => {
    const { storage } = makeFakeStorage()
    readClaimToken(`#${TOKEN}`, () => storage, () => {}, () => T0)
    setClaimExpiry(() => storage, TOKEN, 'not-a-date', () => T0)
    expect(readClaimToken('', () => storage, () => {}, () => T0 + CLAIM_TOKEN_DEFAULT_AGE_MS - 1)).toBe(TOKEN)
    expect(readClaimToken('', () => storage, () => {}, () => T0 + CLAIM_TOKEN_DEFAULT_AGE_MS + 1)).toBeNull()
  })
})

describe('two invitations never share one slot', () => {
  it('(c) restores the exact token that started each tab flow', () => {
    const local = makeFakeStorage()
    const first = openTab(local, `#${TOKEN}`, T0)
    const second = openTab(local, `#${OTHER}`, T0 + 1000)
    expect(first.token).toBe(TOKEN)
    expect(second.token).toBe(OTHER)
    expect(reopen(local, first.tab, T0 + DAY_MS)).toBe(TOKEN)
    expect(reopen(local, second.tab, T0 + DAY_MS)).toBe(OTHER)
  })

  it('(c) returns nothing instead of a guess when a new tab finds two invitations', () => {
    const local = makeFakeStorage()
    openTab(local, `#${TOKEN}`, T0)
    openTab(local, `#${OTHER}`, T0 + 1000)
    expect(reopen(local, makeFakeStorage(), T0 + DAY_MS)).toBeNull()
    expect(local.map.has(CLAIM_TOKEN_KEY)).toBe(true)
  })

  it('(c) restores the only stored token in a new tab, such as an email confirmation tab', () => {
    const local = makeFakeStorage()
    openTab(local, `#${TOKEN}`, T0)
    const fresh = makeFakeStorage()
    expect(reopen(local, fresh, T0 + DAY_MS)).toBe(TOKEN)
    expect(reopen(local, fresh, T0 + DAY_MS)).toBe(TOKEN)
  })

  it('(c) does not fall back to another token when the tab\'s own token is gone', () => {
    const local = makeFakeStorage()
    const first = openTab(local, `#${TOKEN}`, T0)
    openTab(local, `#${OTHER}`, T0 + 1000)
    clearClaimToken(() => local.storage, TOKEN, () => first.tab.storage, () => T0 + 2000)
    expect(reopen(local, first.tab, T0 + 3000)).toBeNull()
  })

  it('(d) lets a fragment token win over a stored token and keeps both', () => {
    const local = makeFakeStorage()
    const tab = makeFakeStorage()
    readClaimToken(`#${TOKEN}`, () => local.storage, () => {}, () => T0, () => tab.storage)
    const result = readClaimToken(`#${OTHER}`, () => local.storage, () => {}, () => T0 + 1000, () => tab.storage)
    expect(result).toBe(OTHER)
    expect(reopen(local, tab, T0 + 2000)).toBe(OTHER)
    const stored = JSON.parse(local.map.get(CLAIM_TOKEN_KEY) ?? '{}') as { entries?: Array<{ token: string }> }
    expect((stored.entries ?? []).map(entry => entry.token).sort()).toEqual([TOKEN, OTHER].sort())
  })

  it('(d) keeps the claim expiry when the same link is opened again', () => {
    const { storage } = makeFakeStorage()
    readClaimToken(`#${TOKEN}`, () => storage, () => {}, () => T0)
    setClaimExpiry(() => storage, TOKEN, new Date(T0 + 30 * DAY_MS).toISOString(), () => T0)
    readClaimToken(`#${TOKEN}`, () => storage, () => {}, () => T0 + DAY_MS)
    expect(readClaimToken('', () => storage, () => {}, () => T0 + 10 * DAY_MS)).toBe(TOKEN)
  })

  it('(e) removes only the named token after a claim result and keeps that tab off the other one', () => {
    const local = makeFakeStorage()
    const first = openTab(local, `#${TOKEN}`, T0)
    openTab(local, `#${OTHER}`, T0 + 1000)
    clearClaimToken(() => local.storage, TOKEN, () => first.tab.storage, () => T0 + 2000)
    expect(reopen(local, first.tab, T0 + 3000)).toBeNull()
    expect(reopen(local, makeFakeStorage(), T0 + 3000)).toBe(OTHER)
  })

  it('(e) removes the whole key when the last token is cleared', () => {
    const local = makeFakeStorage()
    const first = openTab(local, `#${TOKEN}`, T0)
    clearClaimToken(() => local.storage, TOKEN, () => first.tab.storage, () => T0 + 1000)
    expect(local.map.has(CLAIM_TOKEN_KEY)).toBe(false)
    expect(reopen(local, first.tab, T0 + 2000)).toBeNull()
  })

  it('(e) clears every token and the tab flow when no token is named', () => {
    const local = makeFakeStorage()
    const first = openTab(local, `#${TOKEN}`, T0)
    openTab(local, `#${OTHER}`, T0 + 1000)
    clearClaimToken(() => local.storage, undefined, () => first.tab.storage)
    expect(local.map.has(CLAIM_TOKEN_KEY)).toBe(false)
    expect(first.tab.map.size).toBe(0)
  })

  it('never writes the token itself into the tab pointer', () => {
    const local = makeFakeStorage()
    const first = openTab(local, `#${TOKEN}`, T0)
    expect(first.tab.map.size).toBe(1)
    for (const value of first.tab.map.values()) expect(value).not.toContain(TOKEN)
  })

  it('still works when the tab storage throws', () => {
    const local = makeFakeStorage()
    const broken = () => { throw new Error('private mode') }
    expect(readClaimToken(`#${TOKEN}`, () => local.storage, () => {}, () => T0, broken)).toBe(TOKEN)
    expect(readClaimToken('', () => local.storage, () => {}, () => T0 + DAY_MS, broken)).toBe(TOKEN)
    expect(() => clearClaimToken(() => local.storage, TOKEN, broken)).not.toThrow()
  })
})
