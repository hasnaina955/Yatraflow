import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('Map free-provider fallback', () => {
  it('keeps ranked Overpass hits when Wikipedia is empty and Mappls fails', async () => {
    vi.stubEnv('VITE_MAPPLS_KEY', 'test-mappls-key')
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('maps.mail.ru/osm/tools/overpass')) {
        return Response.json({ elements: [{
          type: 'node', id: 7, lat: 12.01, lon: 77.01,
          tags: { name: 'Free Falls', natural: 'waterfall' },
        }] })
      }
      if (url.includes('en.wikipedia.org/w/api.php')) return Response.json({ query: { pages: {} } })
      if (url.includes('/mappls/search/places/nearby/')) return new Response('{}', { status: 503 })
      throw new Error(`Unexpected URL ${url}`)
    })
    vi.stubGlobal('fetch', fetch)
    const { searchNearbyPoisMultiFree } = await import('../src/lib/providers/free')

    const hits = await searchNearbyPoisMultiFree(
      [{ lat: 12, lng: 77 }], 10_000, 10, { rejectOnFailure: true }, ['sight'], ['nature'],
    )

    expect(hits.some(hit => hit.id === 'osm_node_7' && hit.source === 'osm')).toBe(true)
    expect(fetch.mock.calls.some(([input]) => String(input).includes('/mappls/search/places/nearby/'))).toBe(true)
  })

  it('keeps the failure visible when every successful provider returns no usable hits', async () => {
    vi.stubEnv('VITE_MAPPLS_KEY', 'test-mappls-key')
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('en.wikipedia.org/w/api.php')) return Response.json({ query: { pages: {} } })
      return new Response('{}', { status: 503 })
    })
    vi.stubGlobal('fetch', fetch)
    const { searchNearbyPoisMultiFree } = await import('../src/lib/providers/free')

    await expect(searchNearbyPoisMultiFree(
      [{ lat: 12, lng: 77 }], 10_000, 10, { rejectOnFailure: true }, ['sight'], ['nature'],
    )).rejects.toThrow('Overpass search failed')
  })

  it('propagates an aborted Map scan', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { searchNearbyPoisMultiFree } = await import('../src/lib/providers/free')
    const controller = new AbortController()
    controller.abort()

    await expect(searchNearbyPoisMultiFree(
      [{ lat: 12, lng: 77 }], 10_000, 10, { rejectOnFailure: true, signal: controller.signal }, ['sight'], ['nature'],
    )).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetch).not.toHaveBeenCalled()
  })
})
