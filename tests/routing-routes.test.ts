// ============ Routing facade: Ola Maps + polyline codec (#6, #791) ============
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'ola-test-token', user: { id: 'ola-user' } } },
      }),
    },
  },
}))

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decodePolyline } from '../src/lib/providers/polyline'
import { olaRoute, olaRoutesEnabled, resetOlaRoutesTransportForTests } from '../src/lib/providers/olaRoutes'
import { roadLegBetween, clearRouteCacheForTests } from '../src/lib/routing'
import { getAssumptions } from '../src/lib/engine'

const A = { lat: 10.0, lng: 77.0 }
const B = { lat: 10.1, lng: 77.1 }

describe('decodePolyline', () => {
  it('decodes the canonical Google example vector', () => {
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')
    expect(pts.length).toBe(3)
    expect(pts[0]).toEqual([-120.2, 38.5])
    expect(pts[1][1]).toBeCloseTo(40.7)
    expect(pts[2][0]).toBeCloseTo(-126.453)
  })

  it('handles an empty string', () => {
    expect(decodePolyline('')).toEqual([])
  })
})

describe('routing facade with Ola Maps', () => {
  beforeEach(() => {
    clearRouteCacheForTests()
    resetOlaRoutesTransportForTests()
    vi.stubGlobal('location', { protocol: 'https:' })
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    resetOlaRoutesTransportForTests()
    clearRouteCacheForTests()
  })

  it('uses /api/ola-routes when VITE_OLA_ROUTES=on', async () => {
    vi.stubEnv('VITE_OLA_ROUTES', 'on')
    expect(olaRoutesEnabled()).toBe(true)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      legs: [{ km: 8, min: 10, coords: [[A.lng, A.lat], [B.lng, B.lat]] }],
    })))
    const leg = await roadLegBetween(A, B, getAssumptions({ transportMode: 'car' }))
    expect(leg.source).toBe('ola')
    expect(leg.distanceKm).toBeCloseTo(8)
  })

  it('stays off with no fetch when VITE_OLA_ROUTES is unset', async () => {
    vi.stubEnv('VITE_OLA_ROUTES', undefined)
    expect(olaRoutesEnabled()).toBe(false)
    await expect(olaRoute(A, B)).rejects.toThrow()
    const f = vi.fn(async (input: RequestInfo | URL) => { throw new Error('unexpected fetch: ' + String(input)) })
    vi.stubGlobal('fetch', f)
    const leg = await roadLegBetween(A, B, getAssumptions({ transportMode: 'car' }))
    expect(leg.source).toBe('estimate')
    expect(f).not.toHaveBeenCalled()
  })
})
