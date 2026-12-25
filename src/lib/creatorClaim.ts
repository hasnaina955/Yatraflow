// Public claim preview and transfer result: only reviewed fields enter the UI.
export type ClaimStatus = 'unclaimed' | 'claimed' | 'revoked' | 'expired' | 'invalid'
export type ClaimSocialPlatform = 'youtube' | 'instagram'
export interface ClaimSocialLinks {
  youtube?: string | null
  instagram?: string | null
}
export interface ClaimSocialLink {
  platform: ClaimSocialPlatform
  label: 'YouTube' | 'Instagram'
  href: string
  display: string
}
export interface ClaimCreator {
  name: string
  avatar_url?: string | null
  home_city?: string | null
  creator_bio?: string | null
  social_links?: ClaimSocialLinks | null
}
export interface ClaimTrip {
  id: string
  name: string
  destinations: string[]
  days: { index?: number; title?: string | null; stops: { title: string; arrivalTime?: string | null }[] }[]
}
export type ClaimPreview =
  | { status: 'unclaimed'; creator: ClaimCreator; trips: ClaimTrip[]; expires_at?: string }
  | { status: Exclude<ClaimStatus, 'unclaimed'> }

export interface ClaimTransfer {
  claimerId: string
  movedTripIds: string[]
}

export interface ClaimErrorInfo {
  code: string | null
  message: string
  offerSwitchAccount: boolean
}

const SOCIAL_PLATFORMS: readonly ClaimSocialPlatform[] = ['youtube', 'instagram']
const SOCIAL_LABELS: Record<ClaimSocialPlatform, 'YouTube' | 'Instagram'> = {
  youtube: 'YouTube',
  instagram: 'Instagram',
}
const SOCIAL_HOSTS: Record<ClaimSocialPlatform, ReadonlySet<string>> = {
  youtube: new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']),
  instagram: new Set(['instagram.com', 'www.instagram.com']),
}
const WRONG_ACCOUNT_CODES: ReadonlySet<string> = new Set(['invalid_claimer', 'claimer_ineligible'])
const WRONG_ACCOUNT_MESSAGE = 'This account cannot claim this profile. Use a different account to continue.'

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(v => typeof v === 'string')
}

function optionalText(value: unknown): value is string | null | undefined {
  return value == null || typeof value === 'string'
}

function parseSocialUrl(platform: ClaimSocialPlatform, raw: unknown): URL | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return null
    if (parsed.username || parsed.password || parsed.port) return null
    if (!SOCIAL_HOSTS[platform].has(parsed.hostname.toLowerCase())) return null
    return parsed
  } catch {
    return null
  }
}

function formatSocialDisplay(parsed: URL): string {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
  let path = parsed.pathname.replace(/\/+$/, '')
  if (path) {
    try { path = decodeURIComponent(path) } catch { /* Keep the encoded path when malformed. */ }
  }
  return path ? `${host}${path}` : host
}

/** Check reviewed social links and drop insecure, malformed, or off-host URLs. */
export function readClaimSocialLinks(value: unknown): ClaimSocialLink[] {
  if (!record(value)) return []
  const links: ClaimSocialLink[] = []
  for (const platform of SOCIAL_PLATFORMS) {
    const parsed = parseSocialUrl(platform, value[platform])
    if (!parsed) continue
    links.push({
      platform,
      label: SOCIAL_LABELS[platform],
      href: parsed.href,
      display: formatSocialDisplay(parsed),
    })
  }
  return links
}

function safeClaimSocialLinks(value: unknown): ClaimSocialLinks | null {
  const links = readClaimSocialLinks(value)
  if (!links.length) return null
  const out: ClaimSocialLinks = {}
  for (const link of links) out[link.platform] = link.href
  return out
}

function claimTrip(value: unknown): value is ClaimTrip {
  if (!record(value) || typeof value.id !== 'string' || !value.id || typeof value.name !== 'string' ||
      !strings(value.destinations) || !Array.isArray(value.days)) return false
  return value.days.every(day => record(day) && (day.index === undefined || Number.isInteger(day.index)) &&
    optionalText(day.title) && Array.isArray(day.stops) &&
    day.stops.every((stop: unknown) => record(stop) && typeof stop.title === 'string' && optionalText(stop.arrivalTime)))
}

/** A failed or malformed response is different from an invalid invitation. */
export function readClaimPreview(value: unknown): ClaimPreview | null {
  if (!record(value)) return null
  if (value.found === false && value.status === 'invalid') return { status: 'invalid' }
  if (value.found !== true) return null
  if (value.status === 'claimed' || value.status === 'revoked' || value.status === 'expired') {
    return { status: value.status }
  }
  if (value.status !== 'unclaimed' || !record(value.creator) || !Array.isArray(value.trips) ||
      typeof value.creator.name !== 'string' || !value.creator.name ||
      !value.trips.every(claimTrip) || !optionalText(value.creator.avatar_url) ||
      !optionalText(value.creator.home_city) || !optionalText(value.creator.creator_bio)) return null
  return {
    status: 'unclaimed',
    creator: {
      name: value.creator.name,
      avatar_url: value.creator.avatar_url,
      home_city: value.creator.home_city,
      creator_bio: value.creator.creator_bio,
      social_links: safeClaimSocialLinks(value.creator.social_links),
    },
    trips: value.trips,
    expires_at: typeof value.expires_at === 'string' ? value.expires_at : undefined,
  }
}

export function readClaimTransfer(value: unknown): ClaimTransfer | null {
  if (!record(value) || value.ok !== true || typeof value.claimerId !== 'string' ||
      !strings(value.movedTripIds) || !value.movedTripIds.length) return null
  return { claimerId: value.claimerId, movedTripIds: value.movedTripIds }
}

/** Map server claim errors and flag wrong-account codes for account switching. */
export function readClaimError(value: unknown, fallback: string): ClaimErrorInfo {
  const code = record(value) && typeof value.code === 'string' ? value.code : null
  if (code && WRONG_ACCOUNT_CODES.has(code)) {
    return { code, message: WRONG_ACCOUNT_MESSAGE, offerSwitchAccount: true }
  }
  const message = record(value) && typeof value.error === 'string' ? value.error : fallback
  return { code, message, offerSwitchAccount: false }
}

export function claimError(value: unknown, fallback: string): string {
  return readClaimError(value, fallback).message
}

/** Label the signed-in account so the creator can confirm it before claiming. */
export function claimAccountLabel(name?: string | null, email?: string | null): string {
  const cleanName = typeof name === 'string' ? name.trim() : ''
  const cleanEmail = typeof email === 'string' ? email.trim() : ''
  if (cleanName && cleanName !== 'Traveller' && cleanEmail && cleanName.toLowerCase() !== cleanEmail.toLowerCase()) {
    return `${cleanName} (${cleanEmail})`
  }
  return cleanEmail || cleanName || 'Unnamed account'
}
