// #1381 — partial-batch retention, structured failure reasons, and honest dashed rendering via Ola Maps.
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'tok', user: { id: 'u1' } } },
      }),
    },
  },
}))

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAssumptions } from '../src/lib/engine'
import { resetGoogleMapsTransportForTests } from '../src/lib/providers/googleMapsTransport'
import { OlaQuotaExhaustedError, resetOlaRoutesTransportForTests } from '../src/lib/providers/olaRoutes'
import { classifyRoadFailure, clearRouteCacheForTests, peekMeasuredLegs, routeCacheSizeForTests } from '../src/lib/routing'
import {
  mapRoadSegmentsFromLegs,
  measureRoadChain,
  roadFailureLabel,
  type RoadChain,
} from '../src/lib/tripRoad'

const asm = getAssumptions({ transportMode: 'car' })
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const A = { lat: 26.000, lng: 91.800 }
const B = { lat: 26.003, lng: 91.800 }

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
  clearRouteCacheForTests()
  resetOlaRoutesTransportForTests()
  resetGoogleMapsTransportForTests()
})

describe('#1381 partial batch retention and failure classification', () => {
  const pts22 = Array.from({ length: 22 }, (_, i) => ({ lat: 26 + i * 0.01, lng: 91.8 + i * 0.01 }))

  it.each([
    { status: 403, reason: 'auth' },
    { status: 429, reason: 'rate_limit', body: { code: 'MAPS_UPSTREAM_RATE_LIMIT', retryAfterMs: 1200 } },
    { status: 503, reason: 'unavailable' },
  ])('keeps valid batch 1 legs when batch 2 returns HTTP $status', async ({ status, reason, body }) => {
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      calls++
      if (calls === 1) {
        const req = JSON.parse(String(init?.body ?? '{}')) as {
          origin: { lat: number; lng: number }
          waypoints?: Array<{ lat: number; lng: number }>
          destination: { lat: number; lng: number }
        }
        const chunk = [req.origin, ...(req.waypoints ?? []), req.destination]
        const legs = chunk.slice(1).map((end, i) => ({
          km: 1,
          min: 1.5,
          coords: [[chunk[i].lng, chunk[i].lat], [end.lng, end.lat]],
        }))
        return Response.json({ legs })
      }
      return Response.json(body ?? { error: 'failed' }, { status })
    }))

    const sleep = vi.fn(async () => {})
    const outcome = await measureRoadChain(pts22, asm, { sleep })
    expect(calls).toBe(2)
    expect(sleep).not.toHaveBeenCalled()
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.failure?.reason).toBe(reason)
    expect(outcome.legs).toHaveLength(21)
    expect(outcome.legs.slice(0, 11).every(l => l.source === 'ola')).toBe(true)
    expect(outcome.legs.slice(11).every(l => l.source === 'estimate')).toBe(true)
    expect(routeCacheSizeForTests()).toBe(11)
    expect(peekMeasuredLegs(pts22, asm.mode).slice(0, 11).every(Boolean)).toBe(true)
    expect(peekMeasuredLegs(pts22, asm.mode).slice(11).every(x => x === undefined)).toBe(true)

    const chain: RoadChain = {
      points: pts22,
      ptDay: pts22.map((_, i) => (i === 0 ? null : Math.floor((i - 1) / 5))),
      outboundCount: 22,
      hasDestTail: false,
    }
    const segs = mapRoadSegmentsFromLegs(chain, outcome.legs)
    expect(segs).not.toBeNull()
    expect(segs?.estimatedLegCount).toBe(10)
    expect(segs?.measured).toHaveLength(1)
    expect(segs?.estimated).toHaveLength(1)
    expect(segs?.measured[0].length).toBe(12)
    expect(segs?.estimated[0].length).toBe(11)
  })

  it('drops the first failure after a good second try', async () => {
    const good = [{ source: 'ola' as const, distanceKm: 1, durationMinutes: 2, geometry: [[A.lng, A.lat], [B.lng, B.lat]] as [number, number][] }]
    const bad = Object.assign([{ ...good[0], source: 'estimate' as const }], { failure: { reason: 'validation' as const } })
    const measure = vi.fn().mockResolvedValueOnce(bad).mockResolvedValueOnce(good)
    expect(await measureRoadChain([A, B], asm, { measure, sleep: async () => {} })).toEqual({ ok: true, legs: good })
  })

  it('calls only the per-user limit a daily limit', () => {
    expect(classifyRoadFailure(new OlaQuotaExhaustedError()).reason).toBe('shared_quota')
    expect(classifyRoadFailure(new OlaQuotaExhaustedError({ code: 'MAPS_SHARED_QUOTA_LIMIT' })).reason).toBe('shared_quota')
    expect(classifyRoadFailure(new OlaQuotaExhaustedError({ code: 'MAPS_USER_DAILY_LIMIT', resetAt: 5 }))).toEqual({ reason: 'daily_quota', status: 429, resetAt: 5 })
  })

  it('formats daily quota reset time and other failure labels safely', () => {
    const resetAt = Date.UTC(2026, 11, 27, 0, 0)
    expect(roadFailureLabel({ reason: 'daily_quota', status: 429, resetAt })).toBe('Daily Maps limit reached. Resets at 00:00 UTC.')
    expect(roadFailureLabel({ reason: 'shared_quota' })).toContain('Shared Maps quota')
    expect(roadFailureLabel({ reason: 'rate_limit' })).toContain('rate-limiting')
    expect(roadFailureLabel({ reason: 'auth', status: 403 })).toContain('refused')
    expect(roadFailureLabel({ reason: 'validation' })).toContain('could not be verified')
    expect(roadFailureLabel({ reason: 'unavailable', status: 503 })).toContain('unavailable')
    expect(roadFailureLabel({ reason: 'network' })).toContain('Could not reach')
    expect(roadFailureLabel({ reason: 'disabled' })).toContain('paused')
    expect(roadFailureLabel(undefined)).toBe('Distance and drive time will appear after a retry.')
  })

  it('wires standalone Map retry and partial dashed rendering independently of travelDayNeed', () => {
    const mapTab = read('../src/pages/trip/MapTab.tsx')
    const tripMap = read('../src/components/TripMap.tsx')
    expect(mapTab).toContain('mainRouteSegments={roadSegments}')
    expect(mapTab).toContain('roadFailureLabel(road?.failure)')
    expect(mapTab).toContain('partialCount > 0')
    expect(tripMap).toContain('yf-main-measured-')
    expect(tripMap).toContain('yf-main-estimated-')
  })
})
