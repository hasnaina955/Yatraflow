import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FamilyScanOpts } from '../src/lib/geocode'
import { openingVerdict } from '../src/lib/providers/hours'
import { smartDayFree } from '../src/lib/providers/smartDayFree'

const points = Array.from({ length: 6 }, (_, i) => ({ lat: 10, lng: 76 + i / 3 }))
const opts: FamilyScanOpts = {
  purposes: ['sight', 'meal'], families: ['nature', 'faith', 'culture'],
  routeCoords: points.map(p => [p.lng, p.lat]), rejectOnFailure: true, spreadKm: 60,
}
function node(index: number, name: string, tags: Record<string, string>) {
  return { type: 'node', id: index, lat: 10.001, lon: points[index].lng, tags: { name, ...tags } }
}

const examples = [
  node(0, 'Sunrise Ridge', { tourism: 'viewpoint', opening_hours: 'Mo-Sa 08:00-11:00, 14:00-18:00; Su off' }),
  node(1, 'Town Cafe', { amenity: 'cafe', opening_hours: '11:30-01:00' }),
  node(2, 'Forest Sanctuary', { leisure: 'nature_reserve', opening_hours: '24/7' }),
  node(4, 'Morning Market', { amenity: 'marketplace', opening_hours: 'Mo-Fr 06:00-15:00; PH off' }),
  node(5, 'Hill Temple', { amenity: 'place_of_worship' }),
]

function provider(osm: () => Response, wiki?: () => Response) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('interpreter')) return osm()
    if (url.includes('wikipedia.org') && wiki) return wiki()
    throw new Error('unexpected request')
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => vi.unstubAllGlobals())

describe('smart day free first pass', () => {
  it('uses one named meal and sight batch across the full drive and retains route spread', async () => {
    const fetch = provider(() => Response.json({ elements: [...examples, ...examples] }))
    const onCoverage = vi.fn()
    const results = await smartDayFree(points, 10000, 16, { ...opts, onCoverage })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toBe('https://overpass-api.de/api/interpreter')
    const query = new URLSearchParams(String(fetch.mock.calls[0][1]?.body)).get('data')!
    for (const selector of ['restaurant', 'cafe', 'viewpoint', 'museum', 'national_park', 'place_of_worship', 'marketplace']) {
      expect(query).toContain(selector)
    }
    for (const { lat, lng } of points) expect(query).toContain(`around:10000,${lat},${lng}`)
    expect(query.match(/out center tags 8;/g)).toHaveLength(12)
    expect(onCoverage).toHaveBeenCalledWith(expect.objectContaining({ anchorCount: 6, radiusM: 10000, complete: false }))
    expect(results).toHaveLength(5)
    expect(results.find(h => h.name === 'Forest Sanctuary')).toMatchObject({ family: 'nature', subtype: 'wildlife' })
    expect(results.find(h => h.name === 'Town Cafe')).toMatchObject({ category: 'food' })
    expect(results.find(h => h.name === 'Hill Temple')?.alongRouteKm).toBeGreaterThan(170)
  })

  it('keeps meal alternatives when a busy town could fill the entire result with sights', async () => {
    const tags = [{ tourism: 'museum' }, { amenity: 'restaurant' }, { natural: 'beach' },
      { tourism: 'gallery' }, { tourism: 'attraction' }, { amenity: 'place_of_worship' }]
    const elements = tags.flatMap((tag, group) => Array.from({ length: 6 }, (_, n) => ({
      type: 'node', id: group * 100 + n, lat: 10 + 0.01 * group, lon: 76 + 0.01 * n,
      tags: { name: 'Venue-' + group + '-' + n, ...tag },
    })))
    const fetch = provider(() => Response.json({ elements: [
      ...elements, node(0, 'Private garden', { leisure: 'garden', access: 'private' }),
    ] }))
    const hits = await smartDayFree([points[0]], 10000, 16, opts)
    expect(hits).toHaveLength(16)
    expect(hits.filter(h => h.category === 'food')).toHaveLength(3)
    expect(hits.find(h => h.name === 'Private garden')).toBeUndefined()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('passes split, weekday and overnight hours to the planner without claiming complex exceptions', async () => {
    const fetch = provider(() => Response.json({ elements: examples }))
    const hits = await smartDayFree(points, 10000, 16, opts)
    const hours = (name: string) => hits.find(hit => hit.name === name)?.hours
    expect(openingVerdict(hours('Sunrise Ridge'), '2026-12-14', 10 * 60, 60).state).toBe('open')
    expect(openingVerdict(hours('Sunrise Ridge'), '2026-12-14', 10 * 60, 61).state).toBe('closed')
    expect(openingVerdict(hours('Sunrise Ridge'), '2026-12-14', 14 * 60, 30).state).toBe('open')
    expect(openingVerdict(hours('Sunrise Ridge'), '2026-12-13', 14 * 60, 30).state).toBe('closed')
    expect(openingVerdict(hours('Town Cafe'), '2026-12-14', 10, 30).state).toBe('open')
    expect(openingVerdict(hours('Forest Sanctuary'), null, 750, 90).state).toBe('open')
    expect(hours('Morning Market')).toBeUndefined()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps a useful meal even if the optional Wikipedia read fails', async () => {
    const fetch = provider(() => Response.json({ elements: [examples[1]] }), () => new Response(null, { status: 429 }))
    expect(await smartDayFree(points, 10000, 16, opts)).toMatchObject([{ name: 'Town Cafe' }])
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('uses one search at the last anchor on OSM failure and reports only actual coverage', async () => {
    const fetch = provider(() => Response.json({ elements: [], remark: 'runtime error' }), () => Response.json({
      query: { pages: ['Hill Museum', 'Local School', 'Old Mayor'].map((title, pageid) => ({
        pageid, title, coordinates: [{ lat: 10.01, lon: points[5].lng }],
      })) },
    }))
    const onCoverage = vi.fn()
    const hits = await smartDayFree(points, 18000, 16, { ...opts, onCoverage })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(hits.map(h => h.name)).toEqual(['Hill Museum'])
    expect(onCoverage).toHaveBeenCalledWith(expect.objectContaining({ anchorCount: 1, radiusM: 10000 }))
  })

  it('separates an empty result from a provider failure and never fans out into geocoding', async () => {
    const empty = provider(() => Response.json({ elements: [] }), () => Response.json({ query: { pages: {} } }))
    expect(await smartDayFree(points, 12000, 16, opts)).toEqual([])
    expect(empty).toHaveBeenCalledTimes(2)
    const failed = provider(() => new Response(null, { status: 429 }), () => new Response(null, { status: 503 }))
    await expect(smartDayFree(points, 12000, 16, opts)).rejects.toThrow('provider')
    expect(failed).toHaveBeenCalledTimes(2)
  })

  it('respects a closed sheet before, during and after a provider read', async () => {
    const controller = new AbortController()
    const fetch = provider(() => {
      controller.abort()
      return Response.json({ elements: examples })
    })
    const request = () => smartDayFree(points, 8000, 16, { ...opts, signal: controller.signal })
    await expect(request()).rejects.toMatchObject({ name: 'AbortError' })
    await expect(request()).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true)
  })
})
