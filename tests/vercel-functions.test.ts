import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import share from '../api/share.js'
import payments from '../api/payments.js'
import meta from '../api/meta.js'
import creatorClaim from '../api/creator-claim.js'
import { routeParam, runtimeRouteParam } from '../api/_route.js'

type ResponseStub = {
  statusCode: number
  headers: Record<string, string>
  body: string
  setHeader(key: string, value: string): void
  status(code: number): ResponseStub
  send(body: string): ResponseStub
  end(): ResponseStub
}

function makeRes(): ResponseStub {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(key, value) { this.headers[key.toLowerCase()] = value },
    status(code) { this.statusCode = code; return this },
    send(body) { this.body = body; return this },
    end() { return this },
  }
}

function filesUnder(directory: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('_')) continue
    const path = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...filesUnder(path))
    else if (/\.(?:js|ts|mjs|cjs)$/.test(entry.name)) files.push(path)
  }
  return files
}

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
  rewrites: Array<{ source: string; destination: string; transforms?: Array<{ type: string; op: string; args: string }> }>
}

describe('Vercel function footprint and routes', () => {
  it('keeps ten or fewer deployable API entrypoints', () => {
    const apiDirectory = fileURLToPath(new URL('../api/', import.meta.url))
    expect(filesUnder(apiDirectory).length).toBeLessThanOrEqual(10)
  })

  it('rewrites each API destination to an existing function', () => {
    for (const rewrite of config.rewrites) {
      const pathname = new URL(rewrite.destination, 'https://yatraflow.test').pathname
      if (!pathname.startsWith('/api/')) continue
      expect(readFileSync(fileURLToPath(new URL(`..${pathname}.js`, import.meta.url)), 'utf8')).toBeTruthy()
    }
  })

  it('uses fixed runtime paths for consolidated rewrites', () => {
    const dispatchRewrites = config.rewrites.filter(item =>
      item.destination.startsWith('/api/share?')
      || item.destination.startsWith('/api/payments?')
      || item.destination.startsWith('/api/meta?')
      || item.destination.startsWith('/api/creator-claim?')
    )
    const sources = dispatchRewrites.map(rewrite => rewrite.source)
    expect(sources).toEqual(expect.arrayContaining([
      '/i/:id', '/i/', '/c/:id', '/pub/:slug', '/join/:code', '/claim',
      '/sitemap.xml', '/android/manifest.json', '/android/latest.apk',
      '/api/checkout', '/api/payments-verify', '/api/admin-creator-claims',
      '/api/i', '/api/c', '/api/join', '/api/sitemap', '/api/android-manifest',
    ]))

    for (const rewrite of dispatchRewrites) {
      const target = new URL(rewrite.destination, 'https://yatraflow.test')
      const route = target.searchParams.get('_r') ?? (rewrite.source === '/claim' ? 'og' : null)
      expect(route, `missing dispatch key for ${rewrite.source}`).not.toBeNull()
      expect(rewrite.transforms).toEqual([{
        type: 'request.path',
        op: 'set',
        args: `/api/_dispatch/${target.pathname.slice('/api/'.length)}/${route}`,
      }])
    }
  })
})

describe('dispatch parameters', () => {
  it('uses the trusted runtime route before caller query values', () => {
    const req = { url: '/api/_dispatch/share/i?_r=c', query: { _r: 'c' } }
    expect(runtimeRouteParam(req)).toBe('i')
    expect(routeParam(req)).toBe('i')
  })

  it('uses the last direct query value when no runtime route exists', () => {
    expect(routeParam({ query: { _r: ['c', 'i'] } })).toBe('i')
  })
})

describe('domain dispatchers', () => {
  it('rejects an unknown share route and dispatches the final query value', async () => {
    const unknown = makeRes()
    await share({ query: { _r: 'unknown' } }, unknown)
    expect(unknown.statusCode).toBe(404)
    expect(unknown.headers['cache-control']).toBe('no-store')

    const selected = makeRes()
    await share({ method: 'GET', query: { _r: ['unknown', 'i'] } }, selected)
    expect(selected.statusCode).toBe(404)
    expect(selected.headers['content-type']).toBe('text/html; charset=utf-8')
  })

  it('returns a no-store JSON 404 for an unknown payments route', async () => {
    const res = makeRes()
    await payments({ query: { _r: 'unknown' } }, res)
    expect(res.statusCode).toBe(404)
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8')
    expect(res.headers['cache-control']).toBe('no-store')
    expect(JSON.parse(res.body)).toEqual({ error: 'Not found' })
  })

  it.each(['checkout', 'verify'])('keeps the %s POST-only guard', async route => {
    const res = makeRes()
    await payments({ method: 'GET', url: `/api/_dispatch/payments/${route}`, query: { _r: route } }, res)
    expect(res.statusCode).toBe(405)
    expect(res.headers.allow).toBe('POST')
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8')
    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('returns a no-store 404 for an unknown metadata route', async () => {
    const res = makeRes()
    await meta({ query: { _r: 'unknown' } }, res)
    expect(res.statusCode).toBe(404)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
  })

  it('keeps the Android manifest method guard through the metadata dispatcher', async () => {
    const res = makeRes()
    await meta({ method: 'POST', url: '/api/_dispatch/meta/android', query: { _r: 'android' } }, res)
    expect(res.statusCode).toBe(405)
    expect(res.headers.allow).toBe('GET, HEAD')
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8')
  })
})

describe('creator claim compatibility dispatch', () => {
  it('keeps the public OG card when a direct request includes both flags', () => {
    const res = makeRes()
    creatorClaim({ method: 'GET', query: { og: '1', _r: 'admin' } }, res)
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow, noarchive')
    expect(res.headers['cache-control']).toBe('private, no-store, max-age=0')
  })

  it('keeps the admin rewrite authenticated even when the caller adds og=1', () => {
    const res = makeRes()
    creatorClaim({
      method: 'GET',
      url: '/api/_dispatch/creator-claim/admin?og=1',
      query: { og: '1', _r: 'admin' },
    }, res)
    expect(res.statusCode).toBe(403)
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8')
    expect(res.headers['cache-control']).toBe('private, no-store, max-age=0')
  })

  it('keeps the crawler rewrite on the OG card despite query overrides', () => {
    const res = makeRes()
    creatorClaim({
      method: 'GET',
      url: '/api/_dispatch/creator-claim/og?og=0&_r=admin',
      query: { og: '0', _r: 'admin' },
    }, res)
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
  })

  it('keeps the crawler rewrite method guard for non-GET requests', () => {
    const res = makeRes()
    creatorClaim({
      method: 'POST',
      url: '/api/_dispatch/creator-claim/og?og=1',
      query: { og: '1' },
      body: { action: 'preview', token: 'invalid' },
    }, res)
    expect(res.statusCode).toBe(404)
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8')
  })

  it('keeps the admin method guard and Allow header', () => {
    const res = makeRes()
    creatorClaim({ method: 'PUT', url: '/api/_dispatch/creator-claim/admin', query: { _r: 'admin' } }, res)
    expect(res.statusCode).toBe(405)
    expect(res.headers.allow).toBe('GET, POST, DELETE')
  })
})
