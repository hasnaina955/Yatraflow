// Exercise Ola routing in-flight sharing, abort propagation, and transport failure handling.
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'ola-token', user: { id: 'ola-user' } } },
      }),
    },
  },
}))

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routePath, roadLegBetween, clearRouteCacheForTests, type LatLng } from '../src/lib/routing'
import { measureRoadChain, measureDayRide } from '../src/lib/tripRoad'
import { olaRoute, resetOlaRoutesTransportForTests } from '../src/lib/providers/olaRoutes'
import { resetGoogleMapsTransportForTests } from '../src/lib/providers/googleMapsTransport'
import { getAssumptions } from '../src/lib/engine'

const asm = getAssumptions({ transportMode: 'car' })
const KERALA: LatLng[] = Array.from({ length: 15 }, (_, i) => ({ lat: 10 + i * 0.01, lng: 77 + i * 0.01 }))
const A = KERALA[0]
const B = KERALA[1]

interface OlaBody { origin: LatLng; destination: LatLng; waypoints?: LatLng[] }
const pointsOf = (body: OlaBody): LatLng[] => [body.origin, ...(body.waypoints ?? []), body.destination]

function olaBody(body: OlaBody, legCount?: number): Response {
  const pts = pointsOf(body)
  const n = legCount ?? pts.length - 1
  const legs = Array.from({ length: n }, (_, i) => ({
    km: 10 + i,
    min: 10 + i,
    coords: [[pts[i]?.lng ?? A.lng, pts[i]?.lat ?? A.lat], [pts[i + 1]?.lng ?? B.lng, pts[i + 1]?.lat ?? B.lat]],
  }))
  return Response.json({ legs })
}

let calls: { ola: OlaBody[]; signals: (AbortSignal | undefined)[]; osrm: string[] }
type OlaHandler = (body: OlaBody, init: RequestInit | undefined) => Response | Promise<Response>

function stubFetch(handler: OlaHandler = body => olaBody(body)): void {
  calls = { ola: [], signals: [], osrm: [] }
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError')
    if (url === '/api/ola-routes') {
      const body = JSON.parse(String(init?.body ?? '{}')) as OlaBody
      calls.ola.push(body)
      calls.signals.push(init?.signal ?? undefined)
      return handler(body, init)
    }
    if (url.includes('router.project-osrm.org') || url.includes('googleapis.com')) {
      calls.osrm.push(url)
      throw new Error('forbidden host: ' + url)
    }
    throw new Error('unexpected fetch: ' + url)
  }))
}

const transportFailure: OlaHandler = () => { throw new TypeError('Failed to fetch') }

beforeEach(() => {
  clearRouteCacheForTests()
  resetOlaRoutesTransportForTests()
  resetGoogleMapsTransportForTests()
  vi.stubEnv('VITE_OLA_ROUTES', 'on')
  vi.stubGlobal('location', { protocol: 'https:' })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  resetOlaRoutesTransportForTests()
  resetGoogleMapsTransportForTests()
  clearRouteCacheForTests()
})

describe('a cold load makes one Ola attempt per chunk', () => {
  it('success: a 15-stop chain is two Ola requests, one per 12-point chunk', async () => {
    stubFetch()
    const legs = await routePath(KERALA, asm)
    expect(legs).toHaveLength(14)
    expect(legs.every(l => l.source === 'ola')).toBe(true)
    expect(calls.ola).toHaveLength(2)
    expect(calls.osrm).toHaveLength(0)
  })

  it('transport failure: 1 Ola request, no fallback host, then estimates', async () => {
    stubFetch(transportFailure)
    const legs = await routePath(KERALA, asm)
    expect(calls.ola).toHaveLength(1)
    expect(calls.osrm).toHaveLength(0)
    expect(legs).toHaveLength(14)
    expect(legs.transportFailed).toBe(true)
    expect(legs.every(l => l.source === 'estimate')).toBe(true)
  })

  it('measureRoadChain and measureDayRide skip the 2s retry on a transport failure', async () => {
    stubFetch(transportFailure)
    const sleep = vi.fn(async () => {})
    expect((await measureRoadChain(KERALA, asm, { sleep })).ok).toBe(false)
    expect(calls.ola).toHaveLength(1)
    expect((await measureDayRide(KERALA, asm, { sleep })).ok).toBe(false)
    expect(calls.ola).toHaveLength(2)
    expect(sleep).not.toHaveBeenCalled()
  })

  it.each([401, 403, 429])('HTTP %i does not split or fall back to another host', async status => {
    stubFetch(() => new Response('{}', { status }))
    const legs = await routePath(KERALA, asm)
    expect(calls.ola).toHaveLength(1)
    expect(calls.osrm).toHaveLength(0)
    expect(legs.transportFailed).toBe(true)
    expect(legs.every(l => l.source === 'estimate')).toBe(true)
  })
})

describe('in-flight sharing', () => {
  it('two concurrent identical routePath calls share one Ola request per chunk', async () => {
    stubFetch()
    const [x, y] = await Promise.all([routePath(KERALA, asm), routePath(KERALA, asm)])
    expect(calls.ola).toHaveLength(2)
    expect(x.every(l => l.source === 'ola')).toBe(true)
    expect(y.map(l => l.distanceKm)).toEqual(x.map(l => l.distanceKm))
  })

  it('concurrent single legs share one Ola request by cache key', async () => {
    stubFetch()
    const [x, y] = await Promise.all([roadLegBetween(A, B, asm), roadLegBetween(A, B, asm)])
    expect(calls.ola).toHaveLength(1)
    expect(x.source).toBe('ola')
    expect(y.source).toBe('ola')
  })

  it('an aborted first subscriber does not cancel the second subscriber', async () => {
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    stubFetch(async (body, init) => {
      await gate
      if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError')
      return olaBody(body)
    })
    const first = new AbortController()
    const second = new AbortController()
    const p1 = routePath(KERALA, asm, first.signal)
    const p2 = routePath(KERALA, asm, second.signal)
    first.abort()
    await new Promise(r => setTimeout(r, 5))
    expect(calls.signals[0]?.aborted).toBe(false)
    release()
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r2.every(l => l.source === 'ola')).toBe(true)
    expect(r1.every(l => l.source === 'estimate')).toBe(true)
    expect(calls.ola).toHaveLength(2)
  })

  it('StrictMode replay (subscribe, abort, subscribe in one tick) stays one request per chunk', async () => {
    stubFetch()
    const first = new AbortController()
    const p1 = routePath(KERALA, asm, first.signal)
    first.abort()
    const p2 = routePath(KERALA, asm, new AbortController().signal)
    const [, r2] = await Promise.all([p1, p2])
    expect(calls.ola).toHaveLength(2)
    expect(r2.every(l => l.source === 'ola')).toBe(true)
  })

  it('when every subscriber aborts, the shared request is cancelled', async () => {
    stubFetch((_body, init) => new Promise<Response>((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))
    }))
    const ac = new AbortController()
    const p = routePath(KERALA, asm, ac.signal)
    ac.abort()
    await p
    await new Promise(r => setTimeout(r, 5))
    expect(calls.ola).toHaveLength(1)
    expect(calls.signals[0]?.aborted).toBe(true)
    stubFetch()
    expect((await routePath(KERALA, asm)).every(l => l.source === 'ola')).toBe(true)
    expect(calls.ola).toHaveLength(2)
  })
})

describe('olaRoute honours the caller signal', () => {
  it('the fetch signal aborts when the caller aborts', async () => {
    stubFetch()
    const ac = new AbortController()
    await olaRoute(A, B, [], ac.signal)
    const sent = calls.signals[0]!
    expect(sent.aborted).toBe(false)
    ac.abort()
    expect(sent.aborted).toBe(true)
  })

  it('an already-aborted caller sends no request', async () => {
    stubFetch()
    const ac = new AbortController()
    ac.abort()
    await expect(olaRoute(A, B, [], ac.signal)).rejects.toThrow()
    expect(calls.ola).toHaveLength(0)
  })
})

it('shares concurrent failures but retries a fresh request', async () => {
  stubFetch(() => { throw new TypeError('offline') })
  const results = await Promise.all([routePath(KERALA, asm), routePath(KERALA, asm)])
  expect(calls.ola).toHaveLength(1)
  for (const result of results) expect(result.failure?.reason).toBe('network')
  stubFetch()
  expect((await routePath(KERALA, asm)).every(l => l.source === 'ola')).toBe(true)
})

it('rejects collapsed legs and keeps a valid two-point shape on retry', async () => {
  const start = [A.lng, A.lat]
  const end = [B.lng, B.lat]
  for (const coords of [[start], [start, start]]) {
    stubFetch(() => Response.json({ legs: [{ km: 10, min: 10, coords }] }))
    const rejected = await routePath([A, B], asm)
    expect(rejected.failure?.reason).toBe('validation')
    expect(rejected[0].source).toBe('estimate')
  }
  stubFetch()
  const measured = await routePath([A, B], asm)
  expect(measured[0]).toMatchObject({ geometry: [start, end], distanceKm: 10, durationMinutes: 10 })
  expect(measured.failure).toBeUndefined()
})
