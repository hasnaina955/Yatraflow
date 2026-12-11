import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A crawler that fetches a copied /pub/<id> link must see the same card as
// /i/<id>. Humans fetching the same address still get the app. Two halves are
// pinned here: the rewrite order and user-agent gate in vercel.json, and the
// address the card advertises when the handler is called with `via=pub`.

/** Normalised to `\n` on read: this repo checks out CRLF on Windows. */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

type Rewrite = {
  source: string
  destination: string
  has?: Array<{ type: string; key: string; value: string }>
}

const config = JSON.parse(read('../vercel.json')) as { rewrites: Rewrite[] }

// The crawler list is built from this string literal only. The handler never
// builds a RegExp from a request value; neither does this test.
// No inline `(?i)` flag: Vercel's matcher is not documented to accept one, so each
// name carries the casing its crawler really sends. Search and AI indexers are
// included since #1125: an old `/pub/<id>` link must 301 them to the readable
// `/trip/<slug>-<id>` address, which is the canonical the sitemap lists.
const CRAWLER_NAMES = 'facebookexternalhit|facebookcatalog|meta-externalagent|meta-externalfetcher|WhatsApp|Twitterbot|LinkedInBot|Slackbot|Slack-ImgProxy|Discordbot|TelegramBot|SkypeUriPreview|Applebot|Pinterestbot|Pinterest/0\\.|redditbot|Embedly|Googlebot|bingbot|Google-InspectionTool|DuckDuckBot|Baiduspider|YandexBot|Slurp|GPTBot|OAI-SearchBot|ChatGPT-User|PerplexityBot|Perplexity-User|ClaudeBot|Claude-SearchBot|Claude-User|DuckAssistBot|Amazonbot|MistralAI-User'
const crawlerRe = new RegExp(CRAWLER_NAMES)
const CRAWLER_HEADER = `.*(${CRAWLER_NAMES}).*`

const PUB_ID = 'kerala-trip_1'
const fetchMock = vi.fn<typeof fetch>()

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

async function runCard(query: Record<string, string>) {
  const res = makeRes()
  const { default: handler } = await import('../api/_i.js')
  await handler({ method: 'GET', query }, res)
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
  // A found row and a readable trip: the card is complete and cacheable.
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
    id: PUB_ID, title: 'Monsoon Escape', route_summary: ['Kochi'], duration_days: 5,
  }]), { status: 200 }))
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
    days: [{ index: 0, title: 'Arrival', stops: [] }],
  }]), { status: 200 }))
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('vercel.json — crawler card at /pub/<id>', () => {
  it('puts the /pub rewrite before the SPA catch-all', () => {
    const pub = config.rewrites.find((r) => r.source === '/pub/:slug')
    const catchAll = config.rewrites.find((r) => r.destination === '/app.html')
    expect(pub).toBeDefined()
    expect(catchAll).toBeDefined()
    expect(config.rewrites.indexOf(pub!)).toBeLessThan(config.rewrites.indexOf(catchAll!))
    expect(pub!.destination).toBe('/api/share?_r=i&id=:slug&via=pub')
  })

  it('gates that rewrite on the crawler user-agent header', () => {
    const pub = config.rewrites.find((r) => r.source === '/pub/:slug')!
    expect(pub.has).toEqual([{ type: 'header', key: 'user-agent', value: CRAWLER_HEADER }])
    for (const agent of [
      'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      'WhatsApp/2.23.20.0',
      'Twitterbot/1.0',
      'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
      'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
      'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
      'TelegramBot (like TwitterBot)',
      'Mozilla/5.0 (compatible; Applebot/0.1; +http://www.apple.com/go/applebot)',
      'Pinterest/0.2 (+http://www.pinterest.com/bot.html)',
    ]) {
      expect(crawlerRe.test(agent), agent).toBe(true)
    }
    // Search and AI indexers reach the server too, so an old /pub/ link 301s them (#1125).
    for (const agent of [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
      // The AI answer engines that fetch a page when a person asks about it, not only to train.
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +Claude-SearchBot@anthropic.com)',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)',
      'DuckAssistBot/1.2; (+http://duckduckgo.com/duckassistbot.html)',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amazonbot/0.1; +https://developer.amazon.com/support/amazonbot) Chrome/119.0.6045.214 Safari/537.36',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; MistralAI-User/1.0; +https://docs.mistral.ai/robots)',
    ]) {
      expect(crawlerRe.test(agent), agent).toBe(true)
    }
    // A person is never sent the card: a desktop browser or an in-app Pinterest browser.
    for (const agent of [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 [Pinterest/iOS]',
    ]) {
      expect(crawlerRe.test(agent), agent).toBe(false)
    }
  })
})

describe('api/_i.js — /pub card address', () => {
  it('advertises the copied /pub/<id> link for via=pub', async () => {
    const res = await runCard({ id: PUB_ID, via: 'pub' })
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain(`<meta property="og:url" content="https://www.yatraflow.in/pub/${PUB_ID}" />`)
    expect(res.body).toContain(`<link rel="canonical" href="https://www.yatraflow.in/pub/${PUB_ID}" />`)
    expect(res.headers['vary']).toBe('User-Agent')
  })

  it('never redirects a crawler to the address it is already on', async () => {
    // A crawler that runs script would reload this card forever. A `ref` makes the
    // link a shared link, which is the case that used to emit the redirect.
    const shared = await runCard({ id: PUB_ID, via: 'pub', ref: 'wa' })
    expect(shared.body).not.toContain('location.replace')
    expect(shared.body).toContain(`<link rel="canonical" href="https://www.yatraflow.in/pub/${PUB_ID}" />`)
  })

  it('keeps the /i/<id> card and its headers for non-pub legacy callers', async () => {
    const res = await runCard({ id: PUB_ID })
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain(`<meta property="og:url" content="https://www.yatraflow.in/i/${PUB_ID}" />`)
    expect(res.body).toContain(`<link rel="canonical" href="https://www.yatraflow.in/i/${PUB_ID}" />`)
    expect(res.headers['vary']).toBeUndefined()
  })
})

describe('readable guide addresses at /trip/<slug>-pub_<id> (#1125)', () => {
  // A creator's guide: it has no keyword address, so it keeps `<slug>-<id>`.
  const GUIDE_ID = 'pub_creator7spiti'
  const GUIDE_SLUG = `spiti-valley-circuit-${GUIDE_ID}`
  const BUYER_UUID = '11111111-1111-4111-8111-111111111111'

  it('routes /trip/:slug crawlers (social + search) to api/share before the SPA catch-all', () => {
    const tripRule = config.rewrites.find((r) => r.source === '/trip/:slug')
    const catchAll = config.rewrites.find((r) => r.destination === '/app.html')
    expect(tripRule).toBeDefined()
    expect(catchAll).toBeDefined()
    expect(config.rewrites.indexOf(tripRule!)).toBeLessThan(config.rewrites.indexOf(catchAll!))
    expect(tripRule!.destination).toBe('/api/share?_r=i&id=:slug&via=trip')
    const tripRe = new RegExp(tripRule!.has![0].value)
    expect(tripRe.test('WhatsApp/2.23.20.0')).toBe(true)
    expect(tripRe.test('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(true)
    expect(tripRe.test('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36')).toBe(false)
  })

  it('serves head, JSON-LD, OG card and canonical on /trip/<slug>-pub_<id> with ref kept off canonical', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
      id: GUIDE_ID, title: 'Spiti Valley Circuit', route_summary: ['Shimla', 'Manali'], duration_days: 7,
    }]), { status: 200 }))
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
      days: [{ index: 0, title: 'Shimla to Narkanda', stops: [] }],
    }]), { status: 200 }))

    const res = await runCard({ id: GUIDE_SLUG, via: 'trip' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['vary']).toBe('User-Agent')
    expect(res.body).toContain(`<link rel="canonical" href="https://www.yatraflow.in/trip/${GUIDE_SLUG}" />`)
    expect(res.body).toContain(`<meta property="og:url" content="https://www.yatraflow.in/trip/${GUIDE_SLUG}" />`)
    expect(res.body).toContain('application/ld+json')
    expect(res.body).toContain(`"url":"https://www.yatraflow.in/trip/${GUIDE_SLUG}"`)
    expect(res.body).not.toContain('location.replace')

    // With ref: ref never enters canonical or og:url.
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
      id: GUIDE_ID, title: 'Spiti Valley Circuit', route_summary: ['Shimla', 'Manali'], duration_days: 7,
    }]), { status: 200 }))
    const withRef = await runCard({ id: GUIDE_SLUG, via: 'trip', ref: 'wa' })
    expect(withRef.statusCode).toBe(200)
    expect(withRef.body).toContain(`<link rel="canonical" href="https://www.yatraflow.in/trip/${GUIDE_SLUG}" />`)
    expect(withRef.body).toContain(`<meta property="og:url" content="https://www.yatraflow.in/trip/${GUIDE_SLUG}" />`)
    expect(withRef.body).not.toContain('location.replace')
  })

  it('fails closed on ?buyer= on /trip/<slug>-pub_<id>', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
      id: GUIDE_ID, title: 'Spiti Valley Circuit', route_summary: ['Shimla', 'Manali'], duration_days: 7,
    }]), { status: 200 }))
    // owns_publication RPC rejects/returns false -> fail closed
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(false), { status: 200 }))

    const res = await runCard({ id: GUIDE_SLUG, via: 'trip', buyer: BUYER_UUID })
    expect(res.statusCode).toBe(200)
    expect(res.body).not.toContain('I bought ')
    expect(res.body).toContain(`<link rel="canonical" href="https://www.yatraflow.in/trip/${GUIDE_SLUG}" />`)
    expect(res.body).toContain(`<meta property="og:url" content="https://www.yatraflow.in/trip/${GUIDE_SLUG}" />`)
  })

  it('301s /i/<id>, /pub/<id>, and stale /trip/<old-slug>-<id> to the current slug', async () => {
    const queries: Record<string, string>[] = [
      { id: GUIDE_ID },
      { id: GUIDE_ID, via: 'pub' },
      { id: `old-title-${GUIDE_ID}`, via: 'trip' },
    ]
    for (const query of queries) {
      fetchMock.mockReset()
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
        id: GUIDE_ID, title: 'Spiti Valley Circuit', route_summary: ['Shimla', 'Manali'], duration_days: 7,
      }]), { status: 200 }))
      const res = await runCard({ ...query, ref: 'wa' })
      expect(res.statusCode).toBe(301)
      expect(res.headers['location']).toBe(`https://www.yatraflow.in/trip/${GUIDE_SLUG}?ref=wa`)
    }
  })

  it('keeps noindex and no-canonical 404 for a missing or invalid guide id', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
    const missing = await runCard({ id: `missing-${GUIDE_ID}`, via: 'trip' })
    expect(missing.statusCode).toBe(404)
    expect(missing.body).toContain('<meta name="robots" content="noindex" />')
    expect(missing.body).not.toContain('rel="canonical"')

    const bad = await runCard({ id: 'not-a-guide-address', via: 'trip' })
    expect(bad.statusCode).toBe(404)
    expect(bad.body).toContain('<meta name="robots" content="noindex" />')
    expect(bad.body).not.toContain('rel="canonical"')
  })
})

describe('keyword addresses for YatraFlow\'s own guides', () => {
  const GOA_ID = 'pub_goa2026'
  const GOA_ADDRESS = 'goa-itinerary-4-days'
  const OLD_GOA = `goa-north-to-the-quiet-south-${GOA_ID}`
  const goaRow = () => new Response(JSON.stringify([{
    id: GOA_ID, title: 'Goa, North to the Quiet South', slug: 'goa-north-to-the-quiet-south',
    route_summary: ['Goa', 'Palolem'], duration_days: 4,
  }]), { status: 200 })

  it('serves the guide at its keyword address with that address as canonical', async () => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(goaRow())
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{ days: [{ index: 0, title: 'North Goa', stops: [] }] }]), { status: 200 }))
    const res = await runCard({ id: GOA_ADDRESS, via: 'trip' })
    expect(res.statusCode).toBe(200)
    expect(String(fetchMock.mock.calls[0][0])).toContain(`id=eq.${GOA_ID}`)
    expect(res.body).toContain(`<link rel="canonical" href="https://www.yatraflow.in/trip/${GOA_ADDRESS}" />`)
    expect(res.body).toContain(`<meta property="og:url" content="https://www.yatraflow.in/trip/${GOA_ADDRESS}" />`)
    expect(res.body).not.toContain('location.replace')
  })

  it('301s the old /trip/<slug>-<id>, /pub/<id> and /i/<id> addresses to the keyword address', async () => {
    const queries: Record<string, string>[] = [
      { id: OLD_GOA, via: 'trip' },
      { id: GOA_ID, via: 'pub' },
      { id: GOA_ID },
    ]
    for (const query of queries) {
      fetchMock.mockReset()
      fetchMock.mockResolvedValueOnce(goaRow())
      const res = await runCard({ ...query, ref: 'wa' })
      expect(res.statusCode, JSON.stringify(query)).toBe(301)
      expect(res.headers['location']).toBe(`https://www.yatraflow.in/trip/${GOA_ADDRESS}?ref=wa`)
    }
  })
})
