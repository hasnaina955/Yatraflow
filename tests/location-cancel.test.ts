import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveOrPrompt } from '../src/lib/resolvePick'
import { requestSignal } from '../src/lib/providers/requestSignal'

async function setup(google = false) {
  vi.resetModules()
  vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'off')
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', google ? 'fixture' : '')
  vi.stubEnv('VITE_MAPPLS_KEY', 'fixture')
  return import('../src/lib/geocode')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function stalled(_url: string, init: RequestInit) {
  const signal = init.signal!
  return new Promise<Response>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}

describe('place search cancellation', () => {
  it('keeps the Wikipedia address and search options fixed when a place name contains URL punctuation', async () => {
    const { searchPlaces } = await setup()
    const fetcher = vi.fn(async (_url: string) => Response.json({}))
    vi.stubGlobal('fetch', fetcher)
    const query = 'Pune & Goa?gsrlimit=50#fort'
    await searchPlaces(query)
    const urls = fetcher.mock.calls.map(([address]) => new URL(address, 'https://app.test'))
    const wiki = urls.find(url => url.searchParams.has('gsrsearch'))
    expect(wiki?.origin).toBe('https://en.wikipedia.org')
    expect(wiki?.pathname).toBe('/w/api.php')
    expect(wiki?.searchParams.getAll('gsrsearch')).toEqual([query])
    expect(wiki?.searchParams.getAll('gsrlimit')).toEqual(['5'])
    expect(wiki?.hash).toBe('')
  })

  it('aborts each free provider when the next keystroke replaces the query', async () => {
    const { searchPlaces } = await setup()
    const fetcher = vi.fn(stalled)
    vi.stubGlobal('fetch', fetcher)
    for (const q of ['pu', 'pun', 'pune']) {
      const controller = new AbortController()
      const pending = searchPlaces(q, { signal: controller.signal })
      controller.abort()
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    }
    expect(fetcher).toHaveBeenCalledTimes(9)
    for (const [, init] of fetcher.mock.calls) expect(init.signal?.aborted).toBe(true)
  })

  it('does not start fallback or record a failed autocomplete on cancellation', async () => {
    const { searchPlaces, autocompleteFallbackCounts } = await setup(true)
    const fetcher = vi.fn(stalled)
    vi.stubGlobal('fetch', fetcher)
    const controller = new AbortController()
    const pending = searchPlaces('Kochi', { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(autocompleteFallbackCounts().failed).toBe(0)
  })

  it('uses completed results in provider order when Wikipedia stalls', async () => {
    const { searchPlacesText } = await setup(true)
    const deadline = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms =>
      ms === 6000 ? deadline.signal : new AbortController().signal)
    let finish!: () => void
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes('searchText')) return new Promise<Response>(resolve => {
        finish = () => resolve(Response.json({ places: [{
          id: 'g', displayName: { text: 'Fort' }, location: { latitude: 10, longitude: 77 },
        }] }))
      })
      if (url.includes('open-meteo')) return Response.json({ results: [{ id: 1, name: 'Town', latitude: 11, longitude: 78 }] })
      if (url.includes('wikipedia')) return stalled(url, init)
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetcher)
    const pending = searchPlacesText('Fort')
    expect(fetcher).toHaveBeenCalledTimes(4) // All started while Google is pending.
    expect(timeout).toHaveBeenCalledWith(6000)
    deadline.abort(new DOMException('timeout', 'TimeoutError'))
    finish()
    expect((await pending).map(hit => hit.source)).toEqual(['google', 'open-meteo'])
  })

  it('stops coordinate resolution without opening a stale manual prompt', async () => {
    const { requireHitCoords } = await setup()
    const fetcher = vi.fn(stalled)
    vi.stubGlobal('fetch', fetcher)
    const controller = new AbortController()
    const prompt = vi.fn(async () => null)
    const pending = resolveOrPrompt({
      source: 'mappls', id: 'm', name: 'Hill', kind: 'poi', latitude: 0, longitude: 0, eLoc: 'Hill',
    }, requireHitCoords, prompt, controller.signal)
    controller.abort()
    await expect(pending).resolves.toBeNull()
    expect(fetcher.mock.calls[0][1].signal?.aborted).toBe(true)
    expect(prompt).not.toHaveBeenCalled()
  })

  it('keeps cancellation and timeouts on a browser without AbortSignal.any', () => {
    const deadline = new AbortController()
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
    vi.stubGlobal('AbortSignal', class extends AbortSignal { static override any = undefined as unknown as typeof AbortSignal.any })
    const caller = new AbortController()
    const first = requestSignal(caller.signal)
    const second = requestSignal(new AbortController().signal)
    caller.abort()
    expect(first.aborted).toBe(true)
    expect(second.aborted).toBe(false)
    deadline.abort()
    expect(second.aborted).toBe(true)
  })
})
