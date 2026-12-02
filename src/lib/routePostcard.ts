// The renderer can read only the title and place labels from the public guide.
export interface PostcardGuide {
  title: string
  places: readonly string[]
}

type PublicRow = Record<string, unknown>
const record = (value: unknown): PublicRow | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as PublicRow : null

const address = /\d|\b(?:home|house|flat|apartment|apt|plot|door|floor|building|bldg|tower|wing|suite|road|rd|street|st|lane|ln|avenue|ave|marg|cross|sector|colony|pincode)\b/i

/** Read only open stop labels. Do not fall back to the owner's trip or route summary. */
export function routePostcardGuide(
  response: unknown,
  publication: { tripId: string; title: string; premiumPriceInr?: number; freeDayIndexes: readonly number[] },
): PostcardGuide | null {
  if (!Array.isArray(response) || response.length !== 1) return null
  const row = record(response[0])
  if (row?.id !== publication.tripId || !Array.isArray(row.days)) return null
  const title = Array.from(publication.title.trim().replace(/\s+/g, ' ')).slice(0, 160).join('')
  if (!title) return null
  const paid = typeof publication.premiumPriceInr === 'number' && publication.premiumPriceInr > 0
  const allowedDays = new Set(publication.freeDayIndexes)
  const days = row.days.map(record).filter(day =>
    day !== null && Number.isInteger(day.index) && (day.index as number) >= 0 &&
    (day.locked === undefined || day.locked === false) && (!paid || allowedDays.has(day.index as number)),
  ).sort((a, b) => (a!.index as number) - (b!.index as number))
  const places: string[] = []
  const seen = new Set<string>()
  for (const day of days) {
    if (!Array.isArray(day?.stops)) continue
    const ordered = day.stops.map((raw, index) => {
      const stop = record(raw)
      const order = stop?.orderInDay
      return { stop, order: typeof order === 'number' && Number.isFinite(order) ? order : index }
    }).sort((a, b) => a.order - b.order)
    for (const { stop } of ordered) {
      if (!stop || stop.auto === true || stop.autoRole != null || stop.status === 'rejected') continue
      if (typeof stop.locationName !== 'string') continue
      const place = stop.locationName.trim().replace(/\s+/g, ' ')
      if (!place || place.length > 70 || address.test(place)) continue
      const key = place.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      places.push(place)
    }
  }
  return places.length ? { title, places } : null
}

/** Keep endpoints, and mark any gap instead of implying a direct leg. */
export function postcardRibbon(places: readonly string[]): readonly string[] {
  return places.length > 4 ? [places[0], places[1], '…', places[places.length - 2], places[places.length - 1]] : places
}

export function postcardFileName(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 56).replace(/-$/u, '')
  return `yatraflow-${slug || 'route'}-postcard.png`
}
