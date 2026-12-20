// Pure validation, import size budget, and list filter helpers for the admin creator claim panel.

export const CLAIM_NAME_MAX = 120
export const CLAIM_HOME_CITY_MAX = 120
export const CLAIM_URL_MAX = 2048
export const CLAIM_BIO_MAX = 2000
export const CLAIM_OUTREACH_NOTE_MAX = 2000
export const CLAIM_LIST_LIMIT = 100

// Mirrored in api/_creatorClaimBudget.js (tests assert both stay identical).
// Days and stops are 4x the largest golden itinerary in docs/examples/itineraries/ (7 days, 6 stops/day), rounded up.
export const CLAIM_MAX_BYTES = 3_500_000
export const CLAIM_MAX_TRIPS = 20
export const CLAIM_MAX_DAYS_PER_TRIP = 30
export const CLAIM_MAX_STOPS_PER_DAY = 25

export type ClaimFormField =
  | 'name'
  | 'homeCity'
  | 'avatarUrl'
  | 'instagramUrl'
  | 'youtubeUrl'
  | 'creatorBio'
  | 'outreachNote'

export interface ClaimFormValues {
  name: string
  homeCity: string
  avatarUrl: string
  instagramUrl: string
  youtubeUrl: string
  creatorBio: string
  outreachNote: string
}

export type ClaimFormErrors = Partial<Record<ClaimFormField, string>>

export type ClaimStatus = 'unclaimed' | 'claimed' | 'revoked' | 'expired'
export type ClaimStatusFilter = 'all' | ClaimStatus
export type ClaimSortKey = 'recent' | 'expiry' | 'name'

export const CLAIM_STATUS_FILTERS: ReadonlyArray<readonly [ClaimStatusFilter, string]> = [
  ['all', 'All'],
  ['unclaimed', 'Unclaimed'],
  ['claimed', 'Claimed'],
  ['expired', 'Expired'],
  ['revoked', 'Revoked'],
]

export function claimStatusLabel(status: ClaimStatus): string {
  switch (status) {
    case 'unclaimed': return 'Unclaimed'
    case 'claimed': return 'Claimed'
    case 'expired': return 'Expired'
    case 'revoked': return 'Revoked'
  }
}

export function validateClaimName(value: string): string | null {
  if (value.length > CLAIM_NAME_MAX) {
    return `Creator name must be ${CLAIM_NAME_MAX} characters or fewer.`
  }
  if (!value.trim()) {
    return 'Creator name is required.'
  }
  return null
}

export function validateClaimOptionalText(value: string, max: number, label: string): string | null {
  if (value.length > max) {
    return `${label} must be ${max.toLocaleString('en-US')} characters or fewer.`
  }
  return null
}

export function validateClaimHttpsUrl(value: string, label: string): string | null {
  if (value.length > CLAIM_URL_MAX) {
    return `${label} must be ${CLAIM_URL_MAX.toLocaleString('en-US')} characters or fewer.`
  }
  const trimmed = value.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') {
      return `${label} must start with https://.`
    }
    if (parsed.username || parsed.password) {
      return `${label} must not include a username or password.`
    }
    return null
  } catch {
    return `Enter a valid HTTPS address for ${label.toLowerCase()}.`
  }
}

export function validateClaimForm(values: ClaimFormValues): ClaimFormErrors {
  const errors: ClaimFormErrors = {}
  const nameErr = validateClaimName(values.name)
  if (nameErr) errors.name = nameErr
  const cityErr = validateClaimOptionalText(values.homeCity, CLAIM_HOME_CITY_MAX, 'Home city')
  if (cityErr) errors.homeCity = cityErr
  const avatarErr = validateClaimHttpsUrl(values.avatarUrl, 'Avatar URL')
  if (avatarErr) errors.avatarUrl = avatarErr
  const igErr = validateClaimHttpsUrl(values.instagramUrl, 'Instagram URL')
  if (igErr) errors.instagramUrl = igErr
  const ytErr = validateClaimHttpsUrl(values.youtubeUrl, 'YouTube URL')
  if (ytErr) errors.youtubeUrl = ytErr
  const bioErr = validateClaimOptionalText(values.creatorBio, CLAIM_BIO_MAX, 'Creator bio')
  if (bioErr) errors.creatorBio = bioErr
  const noteErr = validateClaimOptionalText(values.outreachNote, CLAIM_OUTREACH_NOTE_MAX, 'Private admin note')
  if (noteErr) errors.outreachNote = noteErr
  return errors
}

export function buildClaimPayload(values: ClaimFormValues, trips: readonly unknown[]) {
  const socialLinks: Record<string, string> = {}
  if (values.instagramUrl.trim()) socialLinks.instagram = values.instagramUrl.trim()
  if (values.youtubeUrl.trim()) socialLinks.youtube = values.youtubeUrl.trim()
  return {
    name: values.name.trim(),
    avatarUrl: values.avatarUrl.trim() || null,
    homeCity: values.homeCity.trim() || null,
    creatorBio: values.creatorBio.trim() || null,
    outreachNote: values.outreachNote.trim() || null,
    socialLinks: Object.keys(socialLinks).length ? socialLinks : null,
    trips,
  }
}

const textEncoder = new TextEncoder()

/** UTF-8 byte length of the JSON-encoded value. Matches api/_creatorClaimBudget.js. */
export function measureClaimJsonBytes(value: unknown): number {
  const json = typeof value === 'string' ? value : JSON.stringify(value)
  if (typeof json !== 'string') return 0
  return textEncoder.encode(json).byteLength
}

export function formatClaimBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1_000_000) {
    const kb = bytes / 1000
    return `${kb < 10 ? kb.toFixed(1).replace(/\.0$/, '') : Math.round(kb)} KB`
  }
  const mb = bytes / 1_000_000
  return `${mb.toFixed(2).replace(/\.?0+$/, '')} MB`
}

export interface ClaimBudgetReport {
  fileCount: number
  tripCount: number
  bytes: number
  maxDaysInTrip: number
  maxStopsInDay: number
  overBudget: boolean
  reason: string | null
}

function tripDays(trip: unknown): unknown[] {
  if (typeof trip !== 'object' || trip === null || !('days' in trip)) return []
  const days = (trip as { days?: unknown }).days
  return Array.isArray(days) ? days : []
}

function dayStops(day: unknown): unknown[] {
  if (typeof day !== 'object' || day === null || !('stops' in day)) return []
  const stops = (day as { stops?: unknown }).stops
  return Array.isArray(stops) ? stops : []
}

export function evaluateClaimBudget(payload: unknown, trips: readonly unknown[], fileCount: number): ClaimBudgetReport {
  const tripCount = trips.length
  let maxDaysInTrip = 0
  let maxStopsInDay = 0
  for (const trip of trips) {
    const days = tripDays(trip)
    if (days.length > maxDaysInTrip) maxDaysInTrip = days.length
    for (const day of days) {
      const stops = dayStops(day)
      if (stops.length > maxStopsInDay) maxStopsInDay = stops.length
    }
  }
  const bytes = measureClaimJsonBytes(payload)
  let reason: string | null = null
  if (tripCount > CLAIM_MAX_TRIPS) {
    reason = `Remove ${tripCount - CLAIM_MAX_TRIPS} trip file${tripCount - CLAIM_MAX_TRIPS === 1 ? '' : 's'}. You can send up to ${CLAIM_MAX_TRIPS} trips.`
  } else if (maxDaysInTrip > CLAIM_MAX_DAYS_PER_TRIP) {
    reason = `A trip has ${maxDaysInTrip} days. Each trip can have up to ${CLAIM_MAX_DAYS_PER_TRIP} days.`
  } else if (maxStopsInDay > CLAIM_MAX_STOPS_PER_DAY) {
    reason = `A day has ${maxStopsInDay} stops. Each day can have up to ${CLAIM_MAX_STOPS_PER_DAY} stops.`
  } else if (bytes > CLAIM_MAX_BYTES) {
    reason = `Total size is ${formatClaimBytes(bytes)}. Keep the request within ${formatClaimBytes(CLAIM_MAX_BYTES)}.`
  }
  return {
    fileCount,
    tripCount,
    bytes,
    maxDaysInTrip,
    maxStopsInDay,
    overBudget: reason !== null,
    reason,
  }
}

export function formatBudgetSummary(report: ClaimBudgetReport): string {
  const fileWord = report.fileCount === 1 ? 'file' : 'files'
  const tripWord = report.tripCount === 1 ? 'trip' : 'trips'
  return `${report.fileCount} ${fileWord}, ${report.tripCount} ${tripWord}, ${formatClaimBytes(report.bytes)} of ${formatClaimBytes(CLAIM_MAX_BYTES)}`
}

export function claimSubmitBlockReason(params: {
  busy: boolean
  parsing: boolean
  hasGeneratedUrl: boolean
  errors: ClaimFormErrors
  fileCount: number
  budget: ClaimBudgetReport
  hasDroppedStops: boolean
  hasWarnings: boolean
  reviewed: boolean
}): string | null {
  if (params.busy) return 'Creating invitation.'
  if (params.parsing) return 'Wait until the trip files finish reading.'
  if (params.hasGeneratedUrl) return 'Click Done before you create another invitation.'
  const firstError = Object.values(params.errors).find(Boolean)
  if (firstError) return firstError
  if (params.fileCount === 0) return 'Add at least one trip JSON file.'
  if (params.budget.overBudget) return params.budget.reason
  if (params.hasDroppedStops) return 'Fix stops with no usable location before you continue.'
  if (params.hasWarnings && !params.reviewed) return 'Confirm that you reviewed the import changes.'
  return null
}

export interface ClaimListItem {
  id: string
  target_name: string
  status: ClaimStatus
  expires_at: string
}

export type ClaimListViewState = 'loading' | 'failed' | 'empty' | 'no-match' | 'ready'

export function resolveClaimStatus(row: ClaimListItem, nowMs: number = Date.now()): ClaimStatus {
  if (row.status === 'unclaimed' && Date.parse(row.expires_at) <= nowMs) return 'expired'
  return row.status
}

export function filterClaimRows<T extends ClaimListItem>(
  rows: readonly T[],
  search: string,
  statusFilter: ClaimStatusFilter,
  nowMs: number = Date.now(),
): T[] {
  const needle = search.trim().toLowerCase()
  return rows.filter(row => {
    if (statusFilter !== 'all' && resolveClaimStatus(row, nowMs) !== statusFilter) return false
    if (needle && !row.target_name.toLowerCase().includes(needle)) return false
    return true
  })
}

export function claimListViewState(
  loadState: 'loading' | 'failed' | 'ready',
  totalLoaded: number,
  visibleCount: number,
): ClaimListViewState {
  if (loadState === 'loading') return 'loading'
  if (loadState === 'failed') return 'failed'
  if (totalLoaded === 0) return 'empty'
  if (visibleCount === 0) return 'no-match'
  return 'ready'
}
