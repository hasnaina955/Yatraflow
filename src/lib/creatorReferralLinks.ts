// ============ Creator referral links ============
// A creator saves a link, then puts it on a post. The link opens a public
// YatraFlow page with UTM tags. One opaque campaign id per saved link ties the
// visit and the first-touch signup back to that link. The tags feed the UTM
// capture and attribution system in `utmCapture.ts`.
//
// This file is the client boundary. It checks every value before a write and
// checks every RPC answer before a surface can read it. A bad answer throws,
// so the tab shows a failure with Retry instead of a wrong figure.
import { supabase } from './supabase'
import { PUBLIC_ORIGIN } from './shareUrl'

export const REFERRAL_DESTINATIONS = ['home', 'explore', 'profile'] as const
export type ReferralDestination = typeof REFERRAL_DESTINATIONS[number]

export const REFERRAL_WINDOWS = [7, 30, 90] as const
export type ReferralWindowDays = typeof REFERRAL_WINDOWS[number]

export const LABEL_MAX = 70
export const SLUG_MAX = 40
export const REFERRAL_TIMEOUT_MS = 10_000
export const REFERRAL_MEDIUM = 'creator'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG_RE = /^[a-z0-9][a-z0-9_-]*$/
const DIGITS_RE = /^\d+$/
const ASCII_EDGE_RE = /^[\t\n\v\f\r ]+|[\t\n\v\f\r ]+$/g

function hasControl(text: string): boolean {
  return [...text].some(char => {
    const code = char.charCodeAt(0)
    return code < 32 || code === 127
  })
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export function normaliseLabel(raw: string): string {
  return raw.replace(ASCII_EDGE_RE, '')
}

/** A label is plain text, one to seventy characters after an ASCII trim. */
export function validLabel(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const label = normaliseLabel(value)
  return [...label].length >= 1 && [...label].length <= LABEL_MAX && !hasControl(label)
}

/** Make a source or placement slug. Lower-case letters, digits, '-' and '_' only. */
export function normaliseSlug(raw: string): string {
  return raw.replace(ASCII_EDGE_RE, '').toLowerCase()
}

export function validSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 &&
    value.length <= SLUG_MAX && SLUG_RE.test(value)
}

export function validDestination(value: unknown): value is ReferralDestination {
  return typeof value === 'string' && (REFERRAL_DESTINATIONS as readonly string[]).includes(value)
}

export function validDays(value: unknown): value is ReferralWindowDays {
  return value === 7 || value === 30 || value === 90
}

export interface CreatorReferralLink {
  id: string
  label: string
  destination: ReferralDestination
  source: string
  content: string
  createdAt: number
}

export interface CreatorReferralReportRow extends CreatorReferralLink {
  visits: number
  uniqueVisitors: number
  signups: number
}

// ---- Fail-closed answer parsing ----
// One bad row fails the whole read. A table built from a partly wrong answer
// would claim traffic a creator never had.
function object(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid referral row')
  const row = Object.fromEntries(Object.entries(value))
  if (Object.keys(row).length !== keys.length || !keys.every(key => key in row)) throw new Error('Invalid referral row')
  return row
}

const LINK_KEYS = ['id', 'label', 'destination', 'source', 'content', 'created_at'] as const
const REPORT_KEYS = [...LINK_KEYS, 'visits', 'unique_visitors', 'signups'] as const

function linkDate(value: unknown): number {
  const at = typeof value === 'string' ? Date.parse(value) : typeof value === 'number' ? value : NaN
  if (!Number.isFinite(at)) throw new Error('Invalid referral date')
  return at
}

function count(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && DIGITS_RE.test(value) ? Number(value) : NaN
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid referral count')
  return n
}

function linkRow(raw: unknown, keys: readonly string[], error: unknown): Record<string, unknown> {
  if (error) throw error
  return object(raw, keys)
}

function toLink(row: Record<string, unknown>): CreatorReferralLink {
  const { id, label, destination, source, content, created_at: createdAt } = row
  if (!isUuid(id)) throw new Error('Invalid referral id')
  if (!validLabel(label)) throw new Error('Invalid referral label')
  if (!validDestination(destination)) throw new Error('Invalid referral destination')
  if (!validSlug(source)) throw new Error('Invalid referral source')
  if (!validSlug(content)) throw new Error('Invalid referral placement')
  return { id, label: normaliseLabel(label), destination, source, content, createdAt: linkDate(createdAt) }
}

export function parseReferralRow(data: unknown, error: unknown): CreatorReferralLink {
  return toLink(linkRow(data, LINK_KEYS, error))
}

export function parseReferralReport(data: unknown, error: unknown): CreatorReferralReportRow[] {
  if (error) throw error
  if (!Array.isArray(data)) throw new Error('Invalid referral report')
  const rows = data.map(raw => {
    const row = linkRow(raw, REPORT_KEYS, null)
    return {
      ...toLink(row),
      visits: count(row.visits),
      uniqueVisitors: count(row.unique_visitors),
      signups: count(row.signups),
    }
  })
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Duplicate referral rows')
  return rows
}

// ---- Public address ----
/** The campaign is the server's opaque id with a fixed prefix. No handle, no
 *  free text and no redirect address ever enters a referral link. */
export function referralCampaign(id: string): string {
  if (!isUuid(id)) throw new Error('Invalid referral id')
  return `creator_${id}`
}

/** Only the three fixed destinations are allowed. A profile link uses the
 *  signed-in creator's own id, never a value from the form. */
export function referralPath(destination: ReferralDestination, creatorId?: string): string {
  if (destination === 'home') return '/'
  if (destination === 'explore') return '/explore'
  if (destination === 'profile') {
    if (!isUuid(creatorId)) throw new Error('Invalid creator id for a profile link')
    return `/creator/${creatorId}`
  }
  throw new Error('Invalid referral destination')
}

/** Build the address a creator shares. The origin is fixed to the canonical
 *  public host, so no caller can turn this into an off-site redirect. */
export function buildReferralUrl(
  link: Pick<CreatorReferralLink, 'id' | 'destination' | 'source' | 'content'>,
  creatorId?: string,
): string {
  if (!validSlug(link.source) || !validSlug(link.content)) throw new Error('Invalid referral tags')
  const url = new URL(referralPath(link.destination, creatorId), PUBLIC_ORIGIN)
  url.searchParams.set('utm_source', link.source)
  url.searchParams.set('utm_medium', REFERRAL_MEDIUM)
  url.searchParams.set('utm_campaign', referralCampaign(link.id))
  url.searchParams.set('utm_content', link.content)
  return url.toString()
}

// ---- Form ----
export interface ReferralDraft {
  label: string
  destination: string
  source: string
  content: string
}

export type ReferralDraftCheck =
  | { ok: true; value: { label: string; destination: ReferralDestination; source: string; content: string } }
  | { ok: false; error: string }

export function checkReferralDraft(draft: ReferralDraft): ReferralDraftCheck {
  const label = normaliseLabel(draft.label)
  if (!validLabel(label)) return { ok: false, error: `Use a label of 1 to ${LABEL_MAX} characters.` }
  if (!validDestination(draft.destination)) return { ok: false, error: 'Choose where the link should go.' }
  const source = normaliseSlug(draft.source)
  if (!validSlug(source)) return { ok: false, error: `Source must be a lower-case slug of 1 to ${SLUG_MAX} characters.` }
  const content = normaliseSlug(draft.content)
  if (!validSlug(content)) return { ok: false, error: `Placement must be a lower-case slug of 1 to ${SLUG_MAX} characters.` }
  return { ok: true, value: { label, destination: draft.destination, source, content } }
}

export function checkReferralLabel(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const label = normaliseLabel(raw)
  return validLabel(label)
    ? { ok: true, value: label }
    : { ok: false, error: `Use a label of 1 to ${LABEL_MAX} characters.` }
}

// ---- RPC boundary ----
function timed(signal?: AbortSignal): AbortSignal {
  const limit = AbortSignal.timeout(REFERRAL_TIMEOUT_MS)
  return signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, limit]) : limit
}

export type ReferralWrite = { label: string; destination: ReferralDestination; source: string; content: string }

export async function createCreatorReferral(write: ReferralWrite, signal?: AbortSignal): Promise<CreatorReferralLink> {
  const { data, error } = await supabase.rpc('creator_referral_create', {
    p_label: write.label,
    p_destination: write.destination,
    p_source: write.source,
    p_content: write.content,
  }).abortSignal(timed(signal))
  return parseReferralRow(data, error)
}

export async function renameCreatorReferral(id: string, rawLabel: string, signal?: AbortSignal): Promise<CreatorReferralLink> {
  if (!isUuid(id)) throw new Error('Invalid referral id')
  const checked = checkReferralLabel(rawLabel)
  if (!checked.ok) throw new Error(checked.error)
  const { data, error } = await supabase.rpc('creator_referral_rename', {
    p_id: id,
    p_label: checked.value,
  }).abortSignal(timed(signal))
  return parseReferralRow(data, error)
}

export async function fetchCreatorReferralReport(days: ReferralWindowDays, signal?: AbortSignal): Promise<CreatorReferralReportRow[]> {
  if (!validDays(days)) throw new Error('Invalid report window')
  const { data, error } = await supabase.rpc('creator_referral_report', { p_days: days }).abortSignal(timed(signal))
  return parseReferralReport(data, error)
}

export const creatorReferralLinksApi = {
  create: createCreatorReferral,
  rename: renameCreatorReferral,
  report: fetchCreatorReferralReport,
}
export type CreatorReferralLinksApi = typeof creatorReferralLinksApi

export const REFERRAL_WINDOW_LABEL: Record<ReferralWindowDays, string> = { 7: '7 days', 30: '30 days', 90: '90 days' }
