// Exercise the Ola client provider and routing facade with VITE_OLA_ROUTES=on.
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'ola-session-token', user: { id: 'u-ola-1' } } },
      }),
    },
  },
}))

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appRoadMeasurementEnabled } from '../src/lib/appRoadPolicy'
import { getAssumptions } from '../src/lib/engine'
import { olaRoute, olaRoutesEnabled, resetOlaRoutesTransportForTests } from '../src/lib/providers/olaRoutes'
import { clearRouteCacheForTests, routePath } from '../src/lib/routing'

const A = { lat: 19.076, lng: 72.8777 }
const B = { lat: 18.9894, lng: 73.1175 }
const C = { lat: 18.7544, lng: 73.4063 }
const asm = getAssumptions({ transportMode: 'car' })

beforeEach(() => {
  clearRouteCacheForTests()
  resetOlaRoutesTransportForTests()
  vi.stubGlobal('location', { protocol: 'https:' })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  clearRouteCacheForTests()
  resetOlaRoutesTransportForTests()
})

describe('VITE_OLA_ROUTES switch and Ola client provider', () => {
  it('stays off when VITE_OLA_ROUTES is unset', async () => {
    vi.stubEnv('VITE_OLA_ROUTES', undefined)
    expect(appRoadMeasurementEnabled()).toBe(false)
    expect(olaRoutesEnabled()).toBe(false)
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const legs = await routePath([A, B], asm)
    expect(fetch).not.toHaveBeenCalled()
    expect(legs[0].source).toBe('estimate')
    expect(legs.failure?.reason).toBe('disabled')
  })

  it('calls /api/ola-routes and stamps source ola when VITE_OLA_ROUTES=on', async () => {
    vi.stubEnv('VITE_OLA_ROUTES', 'on')
    expect(appRoadMeasurementEnabled()).toBe(true)
    expect(olaRoutesEnabled()).toBe(true)
    const fetch = vi.fn(async () => Response.json({
      legs: [
        { km: 36.58, min: 50.35, coords: [[A.lng, A.lat], [72.95, 19.04], [B.lng, B.lat]] },
        { km: 50.09, min: 50.35, coords: [[B.lng, B.lat], [73.25, 18.88], [C.lng, C.lat]] },
      ],
    }))
    vi.stubGlobal('fetch', fetch)

    const legs = await routePath([A, B, C], asm)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith('/api/ola-routes', expect.objectContaining({ method: 'POST' }))
    expect(legs).toHaveLength(2)
    expect(legs.every(l => l.source === 'ola')).toBe(true)
    expect(legs[0].distanceKm).toBeCloseTo(36.58, 2)
    expect(legs[0].durationMinutes).toBe(50)
  })

  it('pauses the account for the rest of the UTC day on MAPS_USER_DAILY_LIMIT', async () => {
    vi.stubEnv('VITE_OLA_ROUTES', 'on')
    const resetAt = Date.now() + 60_000
    const fetch = vi.fn(async () => Response.json({ code: 'MAPS_USER_DAILY_LIMIT', resetAt }, { status: 429 }))
    vi.stubGlobal('fetch', fetch)

    const first = await routePath([A, B], asm)
    const second = await routePath([B, C], asm)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(first.failure).toMatchObject({ reason: 'daily_quota', status: 429, resetAt })
    expect(second.failure).toMatchObject({ reason: 'daily_quota', status: 429, resetAt })
  })

  it('rejects a response whose leg count does not match the request', async () => {
    vi.stubEnv('VITE_OLA_ROUTES', 'on')
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ legs: [] })))
    await expect(olaRoute(A, C, [B])).rejects.toThrow(/malformed|leg count/i)
  })
})
