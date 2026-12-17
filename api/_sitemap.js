// #362: the sitemap used to stop at 1000 publications — PostgREST's default
// page size — and ordered by published_at alone, so an updated classic was
// buried under anything newer and publication 1001 was invisible forever. It
// now pages past the ceiling with a composite cursor, orders by the newer of
// published/refreshed, and lists creator pages (`/c/<id>`) alongside the
// publications. The catalogue reads once; the order is computed here.
import { resolveOrigin } from './_origin.js'
import { escapeXml } from './_escape.js'
import { guidePath, isPublicGuideId } from '../src/lib/guideAddress.js'
import { normalizeCreatorHandle } from '../src/lib/creatorHandle.js'

// The static trip cost calculators, their hub and the bike rent page. A literal, not a read of
// calculators/manifest.json: a Vercel function only gets the files its imports
// reach, and a runtime read of an untraced path fails in production while
// passing locally. `tests/calculators.test.ts` pins this list against the
// manifest in both directions, so a new destination cannot ship unlisted and a
// dead slug cannot linger.
const CALCULATOR_PATHS = [
  '/trip-cost-calculators/',
  '/goa-trip-cost-calculator/',
  '/rajasthan-trip-cost-calculator/',
  '/meghalaya-trip-cost-calculator/',
  '/ladakh-trip-cost-calculator/',
  '/ladakh-bike-rent/',
]

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
// Creator ids are profile UUIDs; listing anything else would put a URL in the
// sitemap that the creator card handler answers 400 for. Same literal the
// handler pins (the api files cannot import client code, so this is the
// literal-test agreement the repo uses).
const CREATOR_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PAGE = 1000
// 20k publications plus their creators stays inside the sitemap protocol's
// 50k-URL limit while bounding the handler's runtime; the old ceiling's
// comment admitted the cap rather than removing it, which this replaces.
const MAX_PAGES = 20

/**
 * Epoch-milliseconds → W3C date (`YYYY-MM-DD`).
 * An absent or unparseable timestamp yields `''` and the caller omits the tag:
 * a missing `<lastmod>` is honest, a guessed one is not.
 */
function toLastmod(value) {
  const ms = Number(value)
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return ''
  return date.toISOString().slice(0, 10)
}

/** The row's recency for ordering: the newer of refreshed and published.
 *  `publishItinerary` preserves `publishedAt` and bumps only `refreshedAt`,
 *  so this is what makes an updated classic resurface without touching the
 *  `lastmod` contract below (which still prefers `refreshed_at`). */
function recencyOf(row) {
  const refreshed = Number(row?.refreshed_at)
  if (Number.isFinite(refreshed) && refreshed > 0) return refreshed
  const published = Number(row?.published_at)
  if (Number.isFinite(published) && published > 0) return published
  return 0
}

/** One page of the catalogue, cursor-paged on (published_at, id) so no row is
 *  skipped while another is revisited. `published_at IS NULL` rows sort first
 *  under DESC, so a null cursor pages within the nulls rather than dropping
 *  them (null comparisons are never true in SQL). The query is built as raw
 *  text — not URLSearchParams — because PostgREST's `or=(...)` and `and(...)`
 *  grammar percent-encodes into something a human reading the fetch log (and
 *  the pins) cannot audit, and the values that go into it (integers,
 *  id-validated ids) need no encoding beyond encodeURIComponent on the id. */
function pageQuery(cursor, includeSlug = true) {
  const params = [
    includeSlug
      ? 'select=id,title,refreshed_at,published_at,creator_id,slug'
      : 'select=id,title,refreshed_at,published_at,creator_id',
    // Marker filter (#350's vocabulary): a soft-unpublished row survives with
    // unpublished_at set, so "missing row" can no longer mean "not listed".
    // Query-side, never post-fetch — the pagination trusts body.length < PAGE
    // and a cursor built from the last raw row, so dropping rows after the
    // fetch would desynchronize page boundaries.
    'unpublished_at=is.null',
    'order=published_at.desc,id.desc',
    `limit=${PAGE}`,
  ]
  if (cursor) {
    if (cursor.publishedAt === null) {
      params.push('published_at=is.null', `id=lt.${encodeURIComponent(cursor.id)}`)
    } else {
      params.push(`or=(published_at.lt.${cursor.publishedAt},and(published_at.eq.${cursor.publishedAt},id.lt.${encodeURIComponent(cursor.id)}))`)
    }
  }
  return params.join('&')
}

async function fetchPublicationRows(url, key) {
  const rows = []
  let cursor = null
  let includeSlug = true
  for (let page = 0; page < MAX_PAGES; page++) {
    let response = await fetch(
      `${url.replace(/\/+$/, '')}/rest/v1/published_itineraries?${pageQuery(cursor, includeSlug)}`,
      {
        headers: { apikey: key, authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4000),
      },
    )
    if (page === 0 && includeSlug && response.status === 400) {
      includeSlug = false
      response = await fetch(
        `${url.replace(/\/+$/, '')}/rest/v1/published_itineraries?${pageQuery(cursor, false)}`,
        {
          headers: { apikey: key, authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(4000),
        },
      )
    }
    if (!response.ok) throw new Error(`catalogue read failed: ${response.status}`)
    const body = await response.json()
    if (!Array.isArray(body)) throw new Error('catalogue read failed: unexpected body')
    rows.push(...body)
    if (body.length < PAGE) break
    const last = body[body.length - 1]
    const id = last?.id
    // A cursor id that is not a valid path id cannot be echoed into a query
    // safely, so the paging stops rather than risking injection into the
    // next request; the rows already collected still list.
    if (typeof id !== 'string' || !ID_RE.test(id)) break
    const publishedAt = Number(last.published_at)
    cursor = { publishedAt: Number.isFinite(publishedAt) && publishedAt > 0 ? publishedAt : null, id }
  }
  return rows
}

async function fetchCreatorPaths(url, key, creatorIds) {
  const paths = new Map()
  // Bound each lookup to the row limit before treating a missing card as absent.
  for (let offset = 0; offset < creatorIds.length; offset += PAGE) {
    const ids = creatorIds.slice(offset, offset + PAGE)
    const expected = new Set(ids)
    const seen = new Set()
    const response = await fetch(
      `${url.replace(/\/+$/, '')}/rest/v1/rpc/get_public_profile_cards`,
      {
        method: 'POST',
        headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ p_ids: ids }),
        signal: AbortSignal.timeout(4000),
      },
    )
    if (!response || !response.ok) throw new Error('creator cards read failed')
    const cards = await response.json()
    if (!Array.isArray(cards)) throw new Error('creator cards read failed: unexpected body')
    for (const card of cards) {
      if (!card || !expected.has(card.id) || seen.has(card.id) ||
          typeof card.creator_available !== 'boolean' ||
          (card.name !== null && typeof card.name !== 'string') ||
          (card.creator_handle != null && typeof card.creator_handle !== 'string')) {
        throw new Error('creator cards read failed: unexpected card')
      }
      seen.add(card.id)
      // The public handler rejects unavailable cards and marks nameless cards noindex.
      if (!card.creator_available || !card.name?.trim()) continue
      const handle = normalizeCreatorHandle(card.creator_handle)
      paths.set(card.id, handle ? `/creators/${handle}` : `/c/${card.id}`)
    }
  }
  return paths
}

function renderSitemap(rows, creators, creatorPaths, origin) {
  // List public pages with readable content and their own canonical URLs.
  // Keep private workspace and API paths out of this document.
  const entries = [`  <url>\n    <loc>${escapeXml(`${origin}/`)}</loc>\n  </url>`,
    // The static trip cost calculators (public/*-trip-cost-calculator/) and their
    // hub: real crawlable pages with their own titles, descriptions and
    // canonicals. No lastmod: the handler only prints dates it can derive (see
    // toLastmod), and the pages' own JSON-LD carries dateModified.
    ...CALCULATOR_PATHS.map((path) => `  <url>\n    <loc>${escapeXml(`${origin}${path}`)}</loc>\n  </url>`),
    // Static copy pages: real crawlable text with their own titles. No lastmod,
    // for the same reason as the calculators above. Each is prerendered at build
    // time, so its text is in the HTML a crawler receives.
    `  <url>\n    <loc>${escapeXml(`${origin}/about`)}</loc>\n  </url>`,
    `  <url>\n    <loc>${escapeXml(`${origin}/faq`)}</loc>\n  </url>`,
    `  <url>\n    <loc>${escapeXml(`${origin}/updates`)}</loc>\n  </url>`,
    `  <url>\n    <loc>${escapeXml(`${origin}/how-it-works`)}</loc>\n  </url>`,
    `  <url>\n    <loc>${escapeXml(`${origin}/for-creators`)}</loc>\n  </url>`,
    // The privacy policy: plain copy, prerendered like the copy pages.
    `  <url>\n    <loc>${escapeXml(`${origin}/privacy`)}</loc>\n  </url>`,
    // The legal pages Razorpay checks: plain copy, prerendered like the copy pages.
    `  <url>\n    <loc>${escapeXml(`${origin}/terms`)}</loc>\n  </url>`,
    `  <url>\n    <loc>${escapeXml(`${origin}/refund`)}</loc>\n  </url>`,
    `  <url>\n    <loc>${escapeXml(`${origin}/contact`)}</loc>\n  </url>`,
    `  <url>\n    <loc>${escapeXml(`${origin}/shipping`)}</loc>\n  </url>`,
    `  <url>\n    <loc>${escapeXml(`${origin}/delete-account`)}</loc>\n  </url>`,
    // The two listing pages. Each is prerendered with its own title, description,
    // canonical and an intro with plain links; the live list loads after boot.
    `  <url>\n    <loc>${escapeXml(`${origin}/explore`)}</loc>\n  </url>`,
    `  <url>\n    <loc>${escapeXml(`${origin}/creators`)}</loc>\n  </url>`,
  ]
  // Ordered by recency, not arrival: an updated classic belongs above a newer
  // row nobody has touched since it published.
  const ordered = [...rows].sort((a, b) => recencyOf(b) - recencyOf(a))
  for (const row of ordered) {
    const id = row?.id
    if (!isPublicGuideId(id)) continue
    const lastmod = toLastmod(row.refreshed_at ?? row.published_at)
    entries.push(
      '  <url>\n' +
      `    <loc>${escapeXml(`${origin}${guidePath(id, row.title, row.slug)}`)}</loc>\n` +
      (lastmod ? `    <lastmod>${lastmod}</lastmod>\n` : '') +
      '  </url>',
    )
  }
  for (const creatorId of creators) {
    const path = creatorPaths.get(creatorId)
    if (!path) continue
    entries.push(`  <url>\n    <loc>${escapeXml(`${origin}${path}`)}</loc>\n  </url>`)
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</urlset>
`
}

export default async function handler(req, res) {
  res.setHeader('content-type', 'application/xml; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('allow', 'GET, HEAD')
    return res.status(405).end()
  }

  const origin = resolveOrigin()

  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY
  let rows = null
  if (url && key) {
    try {
      rows = await fetchPublicationRows(url, key)
    } catch {
      rows = null
    }
  }

  // An unreachable catalogue answers 503 rather than a valid-looking document
  // listing only the shell: the latter tells a crawler every publication has
  // gone. A 503 is retried; a wrong sitemap is believed.
  if (rows === null) return res.status(503).end()

  // Read creator cards for listed guides. The cards determine availability and canonical paths.
  const creators = [...new Set(rows
    .filter(row => isPublicGuideId(row?.id))
    .map(row => row?.creator_id)
    .filter(id => typeof id === 'string' && CREATOR_ID_RE.test(id)),
  )].sort()

  let creatorPaths
  try {
    creatorPaths = await fetchCreatorPaths(url, key, creators)
  } catch {
    // A failed lookup must not replace handle URLs with cached legacy aliases.
    return res.status(503).end()
  }

  // The catalogue only changes when someone publishes, so an hour at the edge
  // costs nothing and keeps crawls off the database.
  res.setHeader('cache-control', 'public, s-maxage=3600, stale-while-revalidate=86400')
  res.status(200)
  return req.method === 'HEAD' ? res.end() : res.send(renderSitemap(rows, creators, creatorPaths, origin))
}
