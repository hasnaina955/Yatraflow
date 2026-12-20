import { claimTokenFromHash } from './routes'

// The invitation token is a secret. This module keeps it only as long as the
// claim itself can still be redeemed, so a slow email confirmation does not
// lose a valid invitation. Each token has its own entry, and a per-tab pointer
// names the one that started the current sign-in flow.
export const CLAIM_TOKEN_KEY = 'yf.claimToken'
export const CLAIM_FLOW_KEY = 'yf.claimFlow'
const DAY_MS = 24 * 60 * 60 * 1000
/** Window used until the preview reports the claim expiry. */
export const CLAIM_TOKEN_DEFAULT_AGE_MS = 3 * DAY_MS
/** Longest window the server issues a claim for (180 days). Nothing outlives it. */
export const CLAIM_TOKEN_MAX_AGE_MS = 180 * DAY_MS
const MAX_ENTRIES = 5
type ClaimStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type Entry = { token: string; savedAt: number; expiresAt?: number }

/** One-way 53-bit mix (cyrb53). It labels a token without carrying it. */
export function claimFingerprint(token: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < token.length; i += 1) {
    const ch = token.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)
}

function toEntry(value: unknown): Entry | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as { token?: unknown; savedAt?: unknown; expiresAt?: unknown }
  if (typeof record.token !== 'string' || typeof record.savedAt !== 'number' || !Number.isFinite(record.savedAt)) return null
  const token = claimTokenFromHash(`#${record.token}`)
  if (!token) return null
  const expiresAt = typeof record.expiresAt === 'number' && Number.isFinite(record.expiresAt) ? record.expiresAt : undefined
  return { token, savedAt: record.savedAt, expiresAt }
}

function isLive(entry: Entry, now: number): boolean {
  return entry.savedAt <= now && now <= (entry.expiresAt ?? entry.savedAt + CLAIM_TOKEN_DEFAULT_AGE_MS)
}

function writeEntries(storage: () => ClaimStorage, entries: Entry[]): void {
  try {
    if (entries.length) storage().setItem(CLAIM_TOKEN_KEY, JSON.stringify({ entries }))
    else storage().removeItem(CLAIM_TOKEN_KEY)
  } catch { /* Storage may be unavailable. */ }
}

/** Reads the live entries and drops the dead ones from storage. */
function loadEntries(storage: () => ClaimStorage, now: number): Entry[] {
  let raw: string | null
  try { raw = storage().getItem(CLAIM_TOKEN_KEY) } catch { return [] }
  if (raw == null) return []
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { parsed = null }
  const list: unknown[] = parsed && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown }).entries)
    ? (parsed as { entries: unknown[] }).entries
    : [parsed]
  const entries = list.flatMap(item => {
    const entry = toEntry(item)
    return entry && isLive(entry, now) ? [entry] : []
  })
  if (JSON.stringify({ entries }) !== raw) writeEntries(storage, entries)
  return entries
}

function readFlow(session?: () => ClaimStorage): string | null {
  if (!session) return null
  try { return session().getItem(CLAIM_FLOW_KEY) } catch { return null }
}

function setFlow(session: (() => ClaimStorage) | undefined, token: string): void {
  if (!session) return
  try { session().setItem(CLAIM_FLOW_KEY, claimFingerprint(token)) } catch { /* Tab storage may be unavailable. */ }
}

function dropFlow(session?: () => ClaimStorage): void {
  if (!session) return
  try { session().removeItem(CLAIM_FLOW_KEY) } catch { /* Tab storage may be unavailable. */ }
}

/**
 * A token in the address always wins. Without one, the tab's own flow decides:
 * restore exactly that token, or nothing. A tab with no flow, such as an email
 * confirmation tab, restores the only stored token and never guesses between two.
 */
export function readClaimToken(
  hash: string,
  storage: () => ClaimStorage,
  clearHash: () => void,
  now: () => number = Date.now,
  session?: () => ClaimStorage,
): string | null {
  const fromUrl = claimTokenFromHash(hash)
  const entries = loadEntries(storage, now())
  if (fromUrl) {
    const prior = entries.find(entry => entry.token === fromUrl)
    const next: Entry = { token: fromUrl, savedAt: now(), expiresAt: prior?.expiresAt }
    writeEntries(storage, [next, ...entries.filter(entry => entry.token !== fromUrl)].slice(0, MAX_ENTRIES))
    setFlow(session, fromUrl)
    clearHash()
    return fromUrl
  }
  const flow = readFlow(session)
  if (flow) return entries.find(entry => claimFingerprint(entry.token) === flow)?.token ?? null
  if (entries.length !== 1) return null
  setFlow(session, entries[0].token)
  return entries[0].token
}

/** Keeps the token until the claim expires, never past the hard maximum. */
export function setClaimExpiry(
  storage: () => ClaimStorage,
  token: string,
  expiresAt: string | undefined,
  now: () => number = Date.now,
): void {
  const expiry = expiresAt ? Date.parse(expiresAt) : Number.NaN
  if (!Number.isFinite(expiry)) return
  const current = now()
  const entries = loadEntries(storage, current)
  if (!entries.some(entry => entry.token === token)) return
  writeEntries(storage, entries.flatMap(entry => {
    if (entry.token !== token) return [entry]
    return expiry <= current ? [] : [{ ...entry, expiresAt: Math.min(expiry, current + CLAIM_TOKEN_MAX_AGE_MS) }]
  }))
}

/**
 * Forgets one token, or every token and the tab flow when none is named. A named
 * clear keeps the tab pointer, so a finished tab never adopts another invitation.
 */
export function clearClaimToken(
  storage: () => ClaimStorage,
  token?: string,
  session?: () => ClaimStorage,
  now: () => number = Date.now,
): void {
  if (!token) {
    dropFlow(session)
    try { storage().removeItem(CLAIM_TOKEN_KEY) } catch { /* Storage may be unavailable. */ }
    return
  }
  writeEntries(storage, loadEntries(storage, now()).filter(entry => entry.token !== token))
}
