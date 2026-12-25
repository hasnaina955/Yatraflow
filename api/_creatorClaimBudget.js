// Server-side request size budget for admin creator claim creation.
// Mirrored in src/lib/creatorClaimAdminForm.ts (tests assert both stay identical).

export const CLAIM_MAX_BYTES = 3_500_000
export const CLAIM_MAX_TRIPS = 20
export const CLAIM_MAX_DAYS_PER_TRIP = 30
export const CLAIM_MAX_STOPS_PER_DAY = 25

/** UTF-8 byte length of the JSON-encoded value. Matches src/lib/creatorClaimAdminForm.ts. */
export function measureClaimJsonBytes(value) {
  const json = typeof value === 'string' ? value : JSON.stringify(value)
  if (typeof json !== 'string') return 0
  return Buffer.byteLength(json, 'utf8')
}

/** Return a 413 error payload when the claim request exceeds the budget, or null when safe. */
export function checkClaimBudgetError(body) {
  if (body == null) return null
  let bytes
  try {
    bytes = measureClaimJsonBytes(body)
  } catch {
    return { code: 'claim_too_large', error: 'The claim request is too large. Send fewer or smaller trip files.' }
  }
  if (bytes > CLAIM_MAX_BYTES) {
    return { code: 'claim_too_large', error: 'The claim request exceeds 3.5 MB. Send fewer or smaller trip files.' }
  }
  if (typeof body !== 'object' || Array.isArray(body)) return null
  const trips = body.trips
  if (!Array.isArray(trips)) return null
  if (trips.length > CLAIM_MAX_TRIPS) {
    return { code: 'claim_too_large', error: `The claim request has too many trips. Send up to ${CLAIM_MAX_TRIPS} trips.` }
  }
  for (const trip of trips) {
    if (!trip || typeof trip !== 'object' || Array.isArray(trip)) continue
    const days = trip.days
    if (!Array.isArray(days)) continue
    if (days.length > CLAIM_MAX_DAYS_PER_TRIP) {
      return { code: 'claim_too_large', error: `A trip has too many days. Each trip can have up to ${CLAIM_MAX_DAYS_PER_TRIP} days.` }
    }
    for (const day of days) {
      if (!day || typeof day !== 'object' || Array.isArray(day)) continue
      if (Array.isArray(day.stops) && day.stops.length > CLAIM_MAX_STOPS_PER_DAY) {
        return { code: 'claim_too_large', error: `A day has too many stops. Each day can have up to ${CLAIM_MAX_STOPS_PER_DAY} stops.` }
      }
    }
  }
  return null
}
