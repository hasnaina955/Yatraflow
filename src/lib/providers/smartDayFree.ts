import type { FamilyScanOpts } from '../geocode'
import { queriesForFamily, queriesForPurpose } from '../purposeQueries'
import { familyFromName } from './families'
import { fetchOverpass, nearbyOsmHits, searchNearbyWikipedia, isBlockedOsmPlace } from './free'
import { circleCoverage, distToNearest, hasCoords, projectOntoPolyline, rankAndCap, samePlace, type PlaceHit } from './hits'

type Point = { lat: number; lng: number }

// Keep a separate output limit per anchor and purpose in one request. An
// urban centre with many restaurants must not take the whole road's quota.
function dayQuery(points: Point[], radius: number, count: number, opts: FamilyScanOpts) {
  const groups = [
    [...queriesForPurpose('meal').overpassSelectors, 'amenity=cafe'],
    [...queriesForPurpose('sight').overpassSelectors, 'tourism=museum', 'tourism=gallery',
      'natural=beach', 'waterway=waterfall', 'leisure=park', 'historic=fort',
      ...(opts.families ?? []).flatMap(f => queriesForFamily(f).overpassSelectors)],
  ]
  const limit = Math.ceil(count * 3 / points.length)
  const blocks = groups.map(selectors => {
    const keys = new Map<string, Set<string>>()
    for (const selector of selectors) {
      const [key, value] = selector.split('=')
      if (!keys.has(key)) keys.set(key, new Set())
      keys.get(key)!.add(value)
    }
    return points.map(({ lat, lng }) => {
      const clauses = Array.from(keys, ([key, values]) =>
        `nwr(around:${radius},${lat},${lng})[name][${key}~"^(${[...values].join('|')})$"];`).join('')
      return `(${clauses});out center tags ${limit};`
    }).join('')
  })
  return '[out:json][timeout:3];' + blocks.join('')
}

function timed(signal: AbortSignal | undefined, ms: number) {
  const timeout = AbortSignal.timeout(ms)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

/** A single free first pass before a possible Google top-up. The full free
 * stack remains available to users without Google. No per-place lookups. */
export async function smartDayFree(
  anchors: Point[], radiusM: number, count: number, opts: FamilyScanOpts,
): Promise<PlaceHit[]> {
  const { signal } = opts
  signal?.throwIfAborted()
  const points = anchors.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
    p.lat !== 0 && p.lng !== 0 && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180).slice(0, 6)
  if (!points.length || !Number.isFinite(count) || count <= 0 || !Number.isFinite(radiusM) || radiusM <= 0) return []
  const radius = Math.min(Math.ceil(radiusM), 20000)
  const road = opts.routeCoords?.map(([lng, lat]) => ({ lat, lng })) ?? null
  let osm: PlaceHit[] = []
  const blocked: PlaceHit[] = []
  let failed = false
  try {
    const query = dayQuery(points, radius, Math.min(32, count), opts)
    const items = await fetchOverpass(query, timed(signal, 3000), true, 'public')
    osm = nearbyOsmHits(items, points, undefined, blocked)
  } catch {
    signal?.throwIfAborted()
    failed = true
  }
  signal?.throwIfAborted()
  const usable = (hit: PlaceHit) => hasCoords(hit) && Math.abs(hit.latitude) <= 90 && Math.abs(hit.longitude) <= 180
    && !!hit.name.trim() && distToNearest(hit, points) <= radius
  const hits = osm.filter(usable)
  const meal = (hit: PlaceHit) => hit.category === 'food' || hit.category === 'cafe'
  const sights = hits.filter(hit => !meal(hit))
  if (!failed) opts.onCoverage?.(circleCoverage(road, points, radius))
  // Wikipedia can supplement sights only. Ask once near the least covered
  // anchor. Preserve every usable OSM result if Wikipedia fails.
  if (sights.length < 3) {
    const reach = (point: Point) => sights.filter(h => distToNearest(h, [point]) <= radius).length
    const target = points.reduce((a, b) => reach(a) < reach(b) ? a : b)
    const wikiRadius = Math.min(radius, 10000)
    try {
      const wiki = await searchNearbyWikipedia([target], wikiRadius, 6, timed(signal, 1500))
      signal?.throwIfAborted()
      if (failed) opts.onCoverage?.(circleCoverage(road, [target], wikiRadius))
      for (const hit of wiki) {
        if (!usable(hit) || isBlockedOsmPlace(hit, blocked) || distToNearest(hit, [target]) > wikiRadius || hits.some(existing => samePlace(existing, hit))) continue
        // A Wikipedia page can describe a school or administrative office.
        if (familyFromName(hit.name) || /\b(park|garden|viewpoint|zoo|aquarium|attraction|monument|heritage|museum|temple|church|mosque|gallery|palace|cathedral|shrine)\b/i.test(`${hit.name} ${hit.description ?? ''}`)) hits.push(hit)
      }
    } catch {
      signal?.throwIfAborted()
      failed = true
    }
  }
  signal?.throwIfAborted()
  if (failed && hits.length === 0 && opts.rejectOnFailure) throw new Error('No place provider returned usable results')
  if (road && opts.spreadKm) {
    for (const hit of hits) hit.alongRouteKm = projectOntoPolyline(hit, road)?.km
  }
  const ranked = rankAndCap(hits, points, radius, count, opts)
  // Free discovery must keep some meal options for the scheduler. The
  // general tourist score can fill every slot with a sight in a busy city.
  const reserved = Math.min(3, Math.floor(count / 4))
  const missing = reserved - ranked.filter(meal).length
  if (ranked.length === count && missing > 0) {
    const alternatives = rankAndCap(hits.filter(meal), points, radius, reserved, opts)
      .filter(hit => !ranked.some(kept => samePlace(kept, hit)))
    const slots = Math.min(alternatives.length, missing)
    let toRemove = slots
    for (let i = ranked.length - 1; i >= 0 && toRemove; i--) {
      if (meal(ranked[i])) continue
      ranked.splice(i, 1)
      toRemove--
    }
    ranked.push(...alternatives.slice(0, slots))
  }
  return ranked
}
