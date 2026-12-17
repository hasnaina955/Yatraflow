import { existsSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const sitemapPath = '../api/_sitemap.js'

// The sitemap's static half: the app shell plus the trip cost calculators and
// their hub. Derived from the manifest so adding a destination moves these
// counts with it instead of failing three unrelated assertions.
const CALC_MANIFEST = JSON.parse(readFileSync(new URL('../calculators/manifest.json', import.meta.url), 'utf8'))
// The hub, the calculators and the other generated pages (the bike rent page).
const CALCULATOR_URLS = CALC_MANIFEST.calculators.length + 1 + CALC_MANIFEST.pages.length
const STATIC_URLS = 1 + CALCULATOR_URLS + 13 // shell, hub and calculators, plus thirteen static pages (shipping policy and delete account included)
const fetchMock = vi.fn<typeof fetch>()

// 2026-09-17T00:00:00Z — a fixed instant so the expected <lastmod> is a literal
// rather than the handler's own formatting fed back to itself.
const SEP_17_2026_MS = 1789603200000

function makeRes() {
  return {
    statusCode: 0,
    headers: {} as Record<string, string>,
    body: '',
    ended: false,
    setHeader(key: string, value: string) { this.headers[key.toLowerCase()] = value },
    status(code: number) { this.statusCode = code; return this },
    send(body: string) { this.body = body; return this },
    end() { this.ended = true; return this },
  }
}

function respond(rows: unknown, status = 200) {
  fetchMock.mockResolvedValue(new Response(JSON.stringify(rows), { status }))
}

async function runHandler(method = 'GET') {
  const res = makeRes()
  const { default: handler } = await import(sitemapPath)
  await handler({ method }, res)
  return res
}

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', 'https://database.example.test/')
  vi.stubEnv('SUPABASE_ANON_KEY', 'test-anon-key')
  vi.stubEnv('PUBLIC_ORIGIN', undefined)
  vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', undefined)
  fetchMock.mockReset()
  fetchMock.mockRejectedValue(new Error('Unexpected fetch'))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('robots.txt', () => {
  it('ships as a real file rather than relying on a 404', () => {
    expect(existsSync(new URL('../public/robots.txt', import.meta.url))).toBe(true)
  })

  it('allows the app, blocks the API and the map proxy, and points at the sitemap', () => {
    const robots = read('../public/robots.txt')
    expect(robots).toMatch(/^User-agent: \*$/m)
    expect(robots).toMatch(/^Allow: \/$/m)
    // The /i/<id> rewrite target: indexing it would duplicate every itinerary.
    expect(robots).toMatch(/^Disallow: \/api\/$/m)
    expect(robots).toMatch(/^Disallow: \/mappls\/$/m)
    expect(robots).toMatch(/^Sitemap: https:\/\/www\.yatraflow\.in\/sitemap\.xml$/m)
  })

  it('keeps the app-shell id-bearing paths out of the index (#426 slice 3)', () => {
    // The real paths serve the client-rendered shell — one shell per unbounded
    // id, nothing per-URL for a crawler to read. Blocking the crawl keeps the
    // tag-carrying cards (the sitemap's entries) as the only indexed surface;
    // a visitor is unaffected, robots binds crawlers and not people.
    // Exact-line membership, not a built RegExp: the rules are literals and
    // the guard must read them as bytes, the way a crawler does.
    const rules = read('../public/robots.txt').split('\n').map(l => l.trim())
    for (const prefix of ['/pub/', '/creator/', '/mytrips/', '/created/', '/share/']) {
      expect(rules).toContain(`Disallow: ${prefix}`)
    }
    expect(rules).not.toContain('Disallow: /trip/')
    // /join stays open: the preview bots fetch its card, and its noindex keeps it out of search.
    expect(rules).not.toContain('Disallow: /join/')
  })

  it('does not try to disallow hash routes, which a crawler never sends', () => {
    // A fragment is not part of the request, so `Disallow: /#/trips` would be
    // inert. Guard against the rule being added later by someone who assumes
    // otherwise — the hash-routed screens are `/` and share the shell's rules.
    expect(read('../public/robots.txt')).not.toMatch(/Disallow:.*#/)
  })
})

describe('vercel.json', () => {
  it('routes /sitemap.xml to the sitemap handler and keeps the publication rewrite', () => {
    const config = JSON.parse(read('../vercel.json'))
    expect(config.rewrites.find((r: { source: string }) => r.source === '/sitemap.xml')?.destination).toBe('/api/meta?_r=sitemap')
    expect(config.rewrites.find((r: { source: string }) => r.source === '/i/:id')?.destination).toBe('/api/share?_r=i&id=:id')
  })

  it('routes the creator card and the id-less publication path in the same change (#362)', () => {
    // A handler without its rewrite is an unreachable surface — the repo rule
    // both sitemap and i.js followed, and /c/<id> follows it here.
    const config = JSON.parse(read('../vercel.json'))
    expect(config.rewrites.find((r: { source: string }) => r.source === '/c/:id')?.destination).toBe('/api/share?_r=c&id=:id')
    // `/i/:id` does not match `/i/` (no id segment), so without this the bare
    // path served the app shell instead of the handler's 404.
    expect(config.rewrites.find((r: { source: string }) => r.source === '/i/')?.destination).toBe('/api/share?_r=i')
  })

  it('the handlers share one canonical-origin resolver (#362)', () => {
    // Four surfaces used to mint addresses and disagreed; the two handlers and
    // the creator card now read the same module, pinned by the import.
    for (const path of ['../api/_i.js', '../api/_sitemap.js', '../api/_c.js']) {
      expect(read(path)).toMatch(/import \{ resolveOrigin \} from '\.\/_origin\.js'/)
    }
    expect(read('../api/_origin.js')).toMatch(/export function resolveOrigin\(/)
  })
})

describe('sitemap handler in node', () => {
  it('lists the shell and every publication as readable /trip/<slug>-<id> URLs', async () => {
    respond([
      { id: 'pub_kerala1', title: 'Kerala Monsoon Loop', refreshed_at: null, published_at: SEP_17_2026_MS },
      { id: 'pub_goa1', title: 'Goa North Beaches', refreshed_at: null, published_at: SEP_17_2026_MS },
    ])
    const res = await runHandler()
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/xml; charset=utf-8')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.body).toContain('<?xml version="1.0" encoding="UTF-8"?>')
    expect(res.body).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/ladakh-trip-cost-calculator/</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/goa-trip-cost-calculator/</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/trip-cost-calculators/</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/about</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/faq</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/updates</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/how-it-works</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/for-creators</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/explore</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/creators</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/trip/kerala-monsoon-loop-pub_kerala1</loc>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/trip/goa-north-beaches-pub_goa1</loc>')
    expect(res.body).not.toContain('/i/')
    expect(res.body).not.toContain('/mytrips/')
    expect(res.body.trimEnd().endsWith('</urlset>')).toBe(true)
  })

  it('reads the catalogue from the published-itineraries table', async () => {
    respond([])
    await runHandler()
    const [requested] = fetchMock.mock.calls[0] as [string]
    expect(String(requested)).toContain('/rest/v1/published_itineraries')
    expect(String(requested)).toContain('select=id,title,refreshed_at,published_at')
  })

  it('prefers refreshed_at over published_at, and falls back when it is null', async () => {
    const earlier = SEP_17_2026_MS - 86_400_000 // 2026-09-16
    respond([
      { id: 'pub_refreshed', title: 'Refreshed Trip', refreshed_at: SEP_17_2026_MS, published_at: earlier },
      { id: 'pub_neverref', title: 'Never Refreshed', refreshed_at: null, published_at: SEP_17_2026_MS },
    ])
    const res = await runHandler()
    expect(res.body).toContain('<loc>https://www.yatraflow.in/trip/refreshed-trip-pub_refreshed</loc>\n    <lastmod>2026-09-17</lastmod>')
    expect(res.body).toContain('<loc>https://www.yatraflow.in/trip/never-refreshed-pub_neverref</loc>\n    <lastmod>2026-09-17</lastmod>')
  })

  it('omits lastmod entirely rather than guessing when no timestamp is usable', async () => {
    respond([{ id: 'pub_undated', title: 'Undated Route', refreshed_at: null, published_at: null }])
    const res = await runHandler()
    expect(res.body).toContain('<loc>https://www.yatraflow.in/trip/undated-route-pub_undated</loc>')
    expect(res.body).not.toContain('<lastmod>')
  })

  it('skips rows whose id could not be a valid publication path', async () => {
    respond([
      { id: 'pub_fine1', title: 'Fine Trip', refreshed_at: null, published_at: SEP_17_2026_MS },
      { id: 'has space', title: 'Bad Space', refreshed_at: null, published_at: SEP_17_2026_MS },
      { id: 'not-a-pub-id', title: 'Non Pub Prefix', refreshed_at: null, published_at: SEP_17_2026_MS },
      { id: '', title: 'Empty', refreshed_at: null, published_at: SEP_17_2026_MS },
      { id: 42, title: 'Num', refreshed_at: null, published_at: SEP_17_2026_MS },
    ])
    const res = await runHandler()
    expect(res.body).toContain('/trip/fine-trip-pub_fine1')
    expect(res.body).not.toContain('has space')
    expect(res.body).not.toContain('not-a-pub-id')
    expect((res.body.match(/<loc>/g) ?? []).length).toBe(STATIC_URLS + 1) // static pages + one publication
  })

  it('serves the shell alone when the catalogue is genuinely empty', async () => {
    respond([])
    const res = await runHandler()
    expect(res.statusCode).toBe(200)
    expect((res.body.match(/<loc>/g) ?? []).length).toBe(STATIC_URLS) // the static pages alone
  })

  it('answers 503 rather than publishing a sitemap that omits every itinerary', async () => {
    // A valid-looking document listing only `/` would tell a crawler the
    // publications are gone. Unreachable must be distinguishable from empty.
    fetchMock.mockRejectedValue(new Error('network down'))
    const res = await runHandler()
    expect(res.statusCode).toBe(503)
    expect(res.body).toBe('')
  })

  it('answers 503 when the database credentials are absent', async () => {
    vi.stubEnv('SUPABASE_URL', undefined)
    vi.stubEnv('SUPABASE_ANON_KEY', undefined)
    const res = await runHandler()
    expect(res.statusCode).toBe(503)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('caches at the edge for an hour', async () => {
    respond([])
    const res = await runHandler()
    expect(res.headers['cache-control']).toContain('s-maxage=3600')
  })

  it('rejects writes and answers HEAD without a body', async () => {
    const post = await runHandler('POST')
    expect(post.statusCode).toBe(405)
    expect(post.headers.allow).toBe('GET, HEAD')

    respond([])
    const head = await runHandler('HEAD')
    expect(head.statusCode).toBe(200)
    expect(head.body).toBe('')
    expect(head.ended).toBe(true)
  })

  it('honours PUBLIC_ORIGIN so preview deployments do not advertise production URLs', async () => {
    vi.stubEnv('PUBLIC_ORIGIN', 'https://preview.example.test/')
    respond([])
    const res = await runHandler()
    expect(res.body).toContain('<loc>https://preview.example.test/</loc>')
    expect(res.body).not.toContain('www.yatraflow.in')
  })

  it('escapes XML metacharacters in the origin instead of emitting raw markup', async () => {
    // The escape function is the only barrier between an env-provided origin and
    // malformed XML. Codacy reads its `[...]` lookup as a "Generic Object Injection
    // Sink"; this asserts the emitted document, which is what actually matters and
    // is narrower than the pattern that cannot see the character-class restriction.
    vi.stubEnv('PUBLIC_ORIGIN', 'https://ex.test/?a=1&b=<2>')
    respond([])
    const res = await runHandler()
    expect(res.body).toContain('<loc>https://ex.test/?a=1&amp;b=&lt;2&gt;/</loc>')
  })

  describe('creator URLs use confirmed public cards', () => {
    const alice = '11111111-1111-4111-8111-111111111111'
    const bob = '22222222-2222-4222-8222-222222222222'
    const publication = {
      id: 'pub_sample', title: 'Renamed Sample', slug: 'original-sample',
      creator_id: alice, published_at: SEP_17_2026_MS,
    }
    const card = { id: alice, name: 'Alice', creator_handle: 'alice', creator_available: true }

    function queueCards(cards: unknown) {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([publication])))
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(cards)))
    }

    it('agrees with guide canonicals after title edits and uses the creator handle', async () => {
      const keyword = {
        ...publication, id: 'pub_meghalaya2026', title: 'New Meghalaya Title', slug: 'old-title',
      }
      fetchMock.mockImplementation(async input => {
        const url = new URL(String(input))
        if (url.pathname.endsWith('/get_public_profile_cards')) return new Response(JSON.stringify([card]))
        if (url.pathname.endsWith('/get_public_trip')) return new Response(JSON.stringify([{ days: [] }]))
        const id = url.searchParams.get('id')?.replace(/^eq\./, '')
        return new Response(JSON.stringify(id ? [id === publication.id ? publication : keyword] : [publication, keyword]))
      })
      const result = await runHandler()
      expect(result.statusCode).toBe(200)
      expect(result.body).toContain('<loc>https://www.yatraflow.in/creators/alice</loc>')
      expect(result.body).not.toContain(`/c/${alice}`)
      const guideHandlerPath = '../api/_i.js'
      const { default: guideHandler } = await import(guideHandlerPath)
      for (const segment of ['original-sample-pub_sample', 'meghalaya-itinerary-5-days']) {
        const guide = makeRes()
        await guideHandler({ method: 'GET', query: { id: segment, via: 'trip' } }, guide)
        const canonical = `https://www.yatraflow.in/trip/${segment}`
        expect(result.body).toContain(`<loc>${canonical}</loc>`)
        expect(guide.statusCode).toBe(200)
        expect(guide.body).toContain(`<link rel="canonical" href="${canonical}" />`)
      }
      expect(result.body).not.toContain('/trip/renamed-sample-')
      expect(result.body).not.toContain('/trip/old-title-')
    })

    it.each([null, 'bad--handle'])('keeps the UUID URL for an available creator with handle %s', async handle => {
      queueCards([{ ...card, creator_handle: handle }])
      const result = await runHandler()
      expect(result.statusCode).toBe(200)
      expect(result.body).toContain(`<loc>https://www.yatraflow.in/c/${alice}</loc>`)
      expect(result.body).toContain('/trip/original-sample-pub_sample')
    })

    it.each([
      ['unavailable', [{ ...card, creator_available: false }]],
      ['absent', []],
      ['nameless', [{ ...card, name: '  ' }]],
    ])('omits %s creators without removing their guides', async (_label, cards) => {
      queueCards(cards)
      const result = await runHandler()
      expect(result.statusCode).toBe(200)
      expect(result.body).toContain('/trip/original-sample-pub_sample')
      expect(result.body).not.toContain(`/c/${alice}`)
      expect(result.body).not.toContain('/creators/alice')
      expect((result.body.match(/<loc>/g) ?? []).length).toBe(STATIC_URLS + 1)
    })

    it('does not discover a creator through an invalid publication', async () => {
      respond([{ ...publication, id: 'pub-fixture-hidden' }])
      const result = await runHandler()
      expect(result.statusCode).toBe(200)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(result.body).not.toContain(`/c/${alice}`)
      expect((result.body.match(/<loc>/g) ?? []).length).toBe(STATIC_URLS)
    })

    it.each(['GET', 'HEAD'])('returns uncached 503 for a failed creator lookup on %s', async method => {
      for (const failure of ['http', 'network', 'invalid-json']) {
        fetchMock.mockReset()
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([publication])))
        if (failure === 'network') fetchMock.mockRejectedValueOnce(new Error('network down'))
        else fetchMock.mockResolvedValueOnce(new Response(failure === 'http' ? '' : '{', { status: failure === 'http' ? 503 : 200 }))
        const result = await runHandler(method)
        expect(result.statusCode, failure).toBe(503)
        expect(result.headers['cache-control'], failure).toBe('no-store')
        expect(result.body, failure).toBe('')
        expect(result.ended, failure).toBe(true)
      }
    })

    it.each([
      ['object body', {}],
      ['null card', [null]],
      ['missing identity', [{ name: 'Alice', creator_available: true }]],
      ['foreign identity', [{ ...card, id: bob }]],
      ['duplicate identity', [card, card]],
      ['missing availability', [{ id: alice, name: 'Alice', creator_handle: 'alice' }]],
      ['invalid availability', [{ ...card, creator_available: 'false' }]],
      ['invalid name', [{ ...card, name: 7 }]],
      ['invalid handle type', [{ ...card, creator_handle: { value: 'alice' } }]],
    ])('returns uncached 503 for %s', async (_label, cards) => {
      queueCards(cards)
      const result = await runHandler()
      expect(result.statusCode).toBe(503)
      expect(result.headers['cache-control']).toBe('no-store')
      expect(result.body).toBe('')
    })

    it('checks creator cards for HEAD before returning the same cache policy as GET', async () => {
      queueCards([card])
      const result = await runHandler('HEAD')
      expect(result.statusCode).toBe(200)
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(result.headers['cache-control']).toContain('s-maxage=3600')
      expect(result.body).toBe('')
      expect(result.ended).toBe(true)
    })

    it('keeps creator lookups below the row limit before treating missing cards as absent', async () => {
      const rows = Array.from({ length: 1001 }, (_, index) => ({
        ...publication, id: `pub_${index}`,
        creator_id: `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`,
      }))
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(rows.slice(0, 1000))))
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(rows.slice(1000))))
      fetchMock.mockImplementation(async (_input, init) => {
        const { p_ids: ids } = JSON.parse(String(init?.body)) as { p_ids: string[] }
        return new Response(JSON.stringify(ids.slice(0, 1000).map(id => ({ ...card, id, creator_handle: null }))))
      })
      const result = await runHandler()
      expect(result.statusCode).toBe(200)
      const requests = fetchMock.mock.calls.slice(2).map(([, init]) => JSON.parse(String(init?.body)).p_ids as string[])
      expect(requests.length).toBe(2)
      expect(requests.every(ids => ids.length <= 1000)).toBe(true)
      expect(new Set(requests.flat()).size).toBe(1001)
      expect(result.body).toContain(`<loc>https://www.yatraflow.in/c/${rows[1000].creator_id}</loc>`)
      expect((result.body.match(/<loc>/g) ?? []).length).toBe(STATIC_URLS + 2002)
    })
  })

  // #362 — the ceiling that was a comment instead of a fix, and the order that
  // buried updated classics.
  describe('pages past the 1000-row ceiling and orders by recency', () => {
    const PAGE = 1000
    const row = (id: string, publishedAt: number, refreshedAt: number | null = null, title = 'Sample Route') =>
      ({ id, title, published_at: publishedAt, refreshed_at: refreshedAt })

    it('keeps paging with a composite cursor until a short page, so row 1001 is listed', async () => {
      // Two full pages then a short one: the loop must issue three fetches and
      // emit all 1005 publications. A single-response mock would hide a
      // non-paging implementation, so each page is its own response.
      const first = Array.from({ length: PAGE }, (_, i) => row(`pub_${String(i).padStart(4, '0')}`, SEP_17_2026_MS - i))
      const second = Array.from({ length: PAGE }, (_, i) => row(`pub_b${String(i).padStart(4, '0')}`, SEP_17_2026_MS - PAGE - i))
      const third = [row('pub_the1001st', 1, null, 'Row 1001')]
      fetchMock.mockReset()
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(first), { status: 200 }))
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(second), { status: 200 }))
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(third), { status: 200 }))
      const res = await runHandler()
      expect(res.statusCode).toBe(200)
      expect(fetchMock).toHaveBeenCalledTimes(3)
      expect(res.body).toContain('/trip/row-1001-pub_the1001st')
      // the static pages + 1005 publications
      expect((res.body.match(/<loc>/g) ?? []).length).toBe(PAGE * 2 + 1 + STATIC_URLS)
    })

    it('the second page carries the cursor it was handed', async () => {
      const first = Array.from({ length: PAGE }, (_, i) => row(`pub-${i}`, SEP_17_2026_MS - i))
      fetchMock.mockReset()
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(first), { status: 200 }))
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      await runHandler()
      const second = String((fetchMock.mock.calls[1] as [string])[0])
      // A composite cursor on (published_at, id): strictly-before on the pair,
      // so the boundary row is neither skipped nor revisited.
      expect(second).toContain('or=(published_at.lt.')
      expect(second).toContain('and(published_at.eq.')
      expect(second).toContain('id.lt.pub-999')
    })

    it('an updated classic resurfaces above a newer untouched publication', async () => {
      const older = SEP_17_2026_MS - 86_400_000 * 30
      const newer = SEP_17_2026_MS - 86_400_000
      respond([
        row('pub_newer', newer, null, 'Newer Trip'),
        row('pub_classic', older, SEP_17_2026_MS, 'Updated Classic'),
      ])
      const res = await runHandler()
      expect(res.body.indexOf('/trip/updated-classic-pub_classic')).toBeGreaterThan(-1)
      expect(res.body.indexOf('/trip/updated-classic-pub_classic')).toBeLessThan(res.body.indexOf('/trip/newer-trip-pub_newer'))
      // lastmod still prefers the refreshed timestamp — unchanged contract.
      expect(res.body).toContain('<loc>https://www.yatraflow.in/trip/updated-classic-pub_classic</loc>\n    <lastmod>2026-09-17</lastmod>')
    })

    it('lists a creator page per creator with publications, deduped and id-validated', async () => {
      const alice = '11111111-1111-4111-8111-111111111111'
      const bob = '22222222-2222-4222-8222-222222222222'
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([
        { id: 'pub_1', published_at: SEP_17_2026_MS, refreshed_at: null, creator_id: alice },
        { id: 'pub_2', published_at: SEP_17_2026_MS - 1, refreshed_at: null, creator_id: alice },
        { id: 'pub_3', published_at: SEP_17_2026_MS - 2, refreshed_at: null, creator_id: bob },
        { id: 'pub_4', published_at: SEP_17_2026_MS - 3, refreshed_at: null, creator_id: 'not-a-uuid' },
      ])))
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([
        { id: alice, name: 'Alice', creator_available: true, creator_handle: null },
        { id: bob, name: 'Bob', creator_available: true, creator_handle: null },
      ])))
      const res = await runHandler()
      expect(res.body).toContain(`<loc>https://www.yatraflow.in/c/${alice}</loc>`)
      expect(res.body).toContain(`<loc>https://www.yatraflow.in/c/${bob}</loc>`)
      // One entry per creator, and nothing that would 400 at the handler.
      expect((res.body.match(new RegExp(`/c/${alice}`, 'g')) ?? []).length).toBe(1)
      expect(res.body).not.toContain('/c/not-a-uuid')
    })

    it('answers 503 when any page of the paged read fails', async () => {
      fetchMock.mockReset()
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(Array.from({ length: PAGE }, (_, i) => row(`p${i}`, 1))), { status: 200 }))
      fetchMock.mockRejectedValueOnce(new Error('network down mid-page'))
      const res = await runHandler()
      expect(res.statusCode).toBe(503)
    })
  })
})

// #362 — the creator card handler. Executed, not string-matched: the repo rule
// is that a handler is pinned by running it, because the metadata is the
// product.
const creatorPath = '../api/_c.js'
const CREATOR_ID = '11111111-1111-4111-8111-111111111111'

async function runCreator(query: Record<string, unknown> = { id: CREATOR_ID }, method = 'GET') {
  const res = makeRes()
  const { default: handler } = await import(creatorPath)
  await handler({ method, query }, res)
  return res
}

function creatorProfileResponse(name = 'Asha Menon', bio = 'Slow travel across the Western Ghats') {
  return new Response(JSON.stringify([{ name, creator_bio: bio }]), { status: 200 })
}

function countResponse(total: number) {
  return new Response(JSON.stringify(Array.from({ length: total }, (_, index) => ({
    id: `trip-${index}`, title: `Trip ${index}`, tagline: 'A public plan',
  }))), { status: 200 })
}

describe('creator card handler in node', () => {
  it('serves the creator profile and live itinerary links without a redirect', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(creatorProfileResponse())
    fetchMock.mockResolvedValueOnce(countResponse(3))
    const res = await runCreator()
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(res.body).toContain('<title>Asha Menon on YatraFlow — India Routes &amp; Stats</title>')
    expect(res.body).toContain('Slow travel across the Western Ghats')
    expect(res.body).toContain('3 published itineraries')
    expect(res.body).toContain('<h1>Asha Menon</h1>')
    expect(res.body).toContain('href="/i/trip-0"')
    expect(res.body).not.toContain('location.replace(')
    expect(res.body).toContain(`<link rel="canonical" href="https://www.yatraflow.in/c/${CREATOR_ID}"`)
    expect(res.body).toContain('og:url" content="https://www.yatraflow.in/c/')
    // One public catalogue read supplies the links and count.
    const second = fetchMock.mock.calls[1] as [string, { method?: string }]
    expect(String(second[0])).toContain('creator_id=eq.')
    expect(String(second[0])).toContain('unpublished_at=is.null')
    expect(second[1]?.method).not.toBe('HEAD')
  })

  it('leads the card with the routes, states and planned kilometres it can prove', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(creatorProfileResponse('Asha Menon', 'Ghats coffee routes'))
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([
      { id: 'trip-0', title: 'Spiti loop', tagline: 'High passes', planned_km: 420, state_codes: ['HP'] },
      { id: 'trip-1', title: 'Meghalaya', tagline: 'Rain', planned_km: 320, state_codes: ['ML', 'AS'] },
      { id: 'trip-2', title: 'Coorg', tagline: 'Coffee', planned_km: null, state_codes: null },
    ]), { status: 200 }))
    const res = await runCreator()
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain('Indian states')
    expect(res.body).toContain('3 timed routes across 3 Indian states (740 km planned).')
    expect(res.body).toContain('Open &amp; fork for your group.')
    expect(res.body).toContain('og:title" content="Asha Menon on YatraFlow — India Routes &amp; Stats"')
  })

  it('never turns an unknown distance into zero kilometres', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(creatorProfileResponse())
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([
      { id: 'trip-0', title: 'Spiti loop', tagline: 'High passes', planned_km: null, state_codes: ['HP'] },
      { id: 'trip-1', title: 'Meghalaya', tagline: 'Rain', planned_km: null, state_codes: null },
    ]), { status: 200 }))
    const res = await runCreator()
    expect(res.statusCode).toBe(200)
    // Two routes, one state, no known distance: the distance clause is absent.
    expect(res.body).toContain('2 timed routes across 1 Indian state.')
    expect(res.body).not.toContain('0 km planned')
  })

  it('counts a genuine zero-distance route as a known distance', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(creatorProfileResponse())
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([
      { id: 'trip-0', title: 'Coorg', tagline: 'Coffee', planned_km: 0, state_codes: ['KA'] },
    ]), { status: 200 }))
    const res = await runCreator()
    expect(res.body).toContain('1 timed route across 1 Indian state (0 km planned).')
  })

  it('falls back to the publication count in the description when there is no bio', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(creatorProfileResponse('Ravi', ''))
    fetchMock.mockResolvedValueOnce(countResponse(1))
    const res = await runCreator()
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain('1 published itinerary')
    expect(res.body).toContain('<h1>Ravi</h1>')
  })

  it('reports an unreadable catalogue without claiming the creator is new', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(creatorProfileResponse())
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }))
    const res = await runCreator()
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain('Published itineraries could not be loaded')
    expect(res.body).not.toContain('New to YatraFlow')
  })

  it('escapes profile-controlled text instead of emitting raw markup', async () => {
    // The behavioural pin for what Codacy's taint rules gesture at in
    // api/_c.js (see .codacy.yml): the name and bio are the only user data the
    // card renders, and they go through the escaper. This asserts the EMITTED
    // document, which is what actually matters and is narrower than the pattern
    // that cannot see the escape call — the same argument the sitemap's origin
    // escaping pin makes.
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(creatorProfileResponse('<script>alert(1)</script> & "friends"', 'bio with <b>markup</b> & \'quotes\''))
    fetchMock.mockResolvedValueOnce(countResponse(2))
    const res = await runCreator()
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;friends&quot;')
    expect(res.body).toContain('bio with &lt;b&gt;markup&lt;/b&gt; &amp; &#39;quotes&#39;')
    expect(res.body).not.toContain('<script>alert(1)</script>')
  })

  it('answers 404 — a card, not a blank — for an unknown creator', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
    const res = await runCreator()
    expect(res.statusCode).toBe(404)
    expect(res.ended).toBe(true)
  })

  it('answers 503 when the profile read fails, and never fetches the count', async () => {
    fetchMock.mockReset()
    fetchMock.mockRejectedValue(new Error('network down'))
    const res = await runCreator()
    expect(res.statusCode).toBe(503)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('answers 404 for a malformed id and 404 for the bare /c/ path, without fetch', async () => {
    const malformed = await runCreator({ id: 'two words' })
    expect(malformed.statusCode).toBe(400)
    const bare = await runCreator({ id: undefined })
    expect(bare.statusCode).toBe(404)
    const array = await runCreator({ id: ['one'] })
    expect(array.statusCode).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('answers 405 for writes and HEAD without a body', async () => {
    const post = await runCreator({ id: CREATOR_ID }, 'POST')
    expect(post.statusCode).toBe(405)
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(creatorProfileResponse())
    fetchMock.mockResolvedValueOnce(countResponse(2))
    const head = await runCreator({ id: CREATOR_ID }, 'HEAD')
    expect(head.statusCode).toBe(200)
    expect(head.body).toBe('')
    expect(head.ended).toBe(true)
  })

  it('honours PUBLIC_ORIGIN for the canonical, like the other handlers', async () => {
    vi.stubEnv('PUBLIC_ORIGIN', 'https://preview.example.test/')
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(creatorProfileResponse())
    fetchMock.mockResolvedValueOnce(countResponse(2))
    const res = await runCreator()
    expect(res.body).toContain(`rel="canonical" href="https://preview.example.test/c/${CREATOR_ID}"`)
    expect(res.body).not.toContain('www.yatraflow.in')
  })

  it('serves /creators/<handle> with handle canonical and 302-redirects /c/<uuid> when a handle exists', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
      id: CREATOR_ID, name: 'Hasnain', creator_bio: 'Himalayan routes', creator_handle: 'hasnain', creator_available: true,
    }]), { status: 200 }))
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([
      { id: 'pub_spiti1', title: 'Renamed Spiti Guide', slug: 'spiti-valley-circuit', tagline: 'High passes' },
    ]), { status: 200 }))
    const handleRes = await runCreator({ handle: 'hasnain', via: 'creators' })
    expect(handleRes.statusCode).toBe(200)
    expect(handleRes.body).toContain('<link rel="canonical" href="https://www.yatraflow.in/creators/hasnain"')
    expect(handleRes.body).toContain('href="/trip/spiti-valley-circuit-pub_spiti1"')

    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
      id: CREATOR_ID, name: 'Hasnain', creator_handle: 'hasnain', creator_available: true,
    }]), { status: 200 }))
    const legacyRes = await runCreator({ id: CREATOR_ID, via: 'c', ref: 'copy' })
    expect(legacyRes.statusCode).toBe(302)
    expect(legacyRes.headers['cache-control']).toBe('public, max-age=300')
    expect(legacyRes.headers.location).toBe('https://www.yatraflow.in/creators/hasnain?ref=copy')
  })
})
