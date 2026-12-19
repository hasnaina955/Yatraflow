import type { PlaceHit } from './providers/hits'

type Point = { lat: number; lng: number }
type Query = {
  anchor: Point
  homeCenter?: Point | null
  includeFuel: boolean
  categoryBias: Record<string, number>
}
type Entry = { result: Promise<PlaceHit[]>; until: number }

/** The Timeline renders nearby chips only in the empty list. Automatic
 * anchors are still list rows, even though Smart Day can plan around them. */
export function showsNearbyIdeas(rowCount: number) {
  return rowCount === 0
}

/** Keep search results in one workspace session. When a day closes, other
 * days can still use the same request. Retry a failed search on the next open. */
export class NearbyIdeas {
  private entries = new Map<string, Entry>()

  load(query: Query, search: () => Promise<PlaceHit[]>): Promise<PlaceHit[]> {
    const { anchor, homeCenter, includeFuel, categoryBias } = query
    const key = JSON.stringify([anchor.lat, anchor.lng, homeCenter?.lat, homeCenter?.lng, includeFuel, categoryBias])
    const cached = this.entries.get(key)
    if (cached && cached.until > Date.now()) return cached.result
    const entry: Entry = { until: Infinity, result: search().then(hits => {
      entry.until = Date.now() + (hits.length ? 300_000 : 20_000)
      return hits.slice(0, 3)
    }, error => {
      if (this.entries.get(key) === entry) this.entries.delete(key)
      throw error
    }) }
    this.entries.set(key, entry)
    if (this.entries.size > 24) this.entries.delete(this.entries.keys().next().value!)
    return entry.result
  }
}
