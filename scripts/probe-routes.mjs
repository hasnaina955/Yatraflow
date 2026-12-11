#!/usr/bin/env node
// ============================================================================
// Deployed-route resolution probe.
//
// `vercel.json` decides, for every request, whether a path reaches the app shell
// (`app.html`), a prerendered page, a static file, or nothing at all. "Nothing at
// all" is what makes a real HTTP 404 possible: Vercel serves `404.html` with
// status 404 only when no rewrite matched. A catch-all rewrite would serve the
// shell with status 200 for every URL, which is the bug #1102 fixed.
//
// The repo test (tests/vercel-unknown-path-404.test.ts) checks patterns and file
// existence. It cannot say what the DEPLOYED response is. This script closes that
// gap without Vercel credentials: it reads the real `vercel.json`, applies the
// rules in Vercel's order (exact → regex, first match wins) against the real
// `dist/` tree, and reports the outcome per URL.
//
// Usage:
//   npm run probe:routes                 (uses dist/; build first)
//   npm run probe:routes -- --json
//
// Exit codes: 0 every case behaved as expected · 1 a case failed
// ============================================================================

import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const json = process.argv.includes('--json')

const config = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'))
const rewrites = Array.isArray(config.rewrites) ? config.rewrites : []

/** Vercel source patterns are path-to-regexp strings. Only the two forms this
 *  repo uses are handled: a literal path, and one anchored regex in parens. */
function matcher(source) {
  const exact = /^\/[A-Za-z0-9._~\-/]*$/.test(source) && !source.includes('(')
  if (exact) return (url) => (url === source || url === source + '/' ? {} : null)
  const body = source.startsWith('(') && source.endsWith(')') ? source.slice(1, -1) : source
  let re
  try { re = new RegExp('^' + body + '$') } catch { return () => null }
  return (url) => {
    const hit = re.exec(url)
    if (!hit) return null
    return hit.groups ? { ...hit.groups } : {}
  }
}

/** A destination may interpolate `:param` and `$1`. */
function resolve(destination, params, hit) {
  return destination
    .replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, (_, key) => params[key] ?? '')
    .replace(/\$(\d+)/g, (_, n) => hit?.[Number(n)] ?? '')
}

const rules = rewrites.map((r) => ({ ...r, test: matcher(r.source) }))

/** Files that exist in the build, as URL paths. */
const files = new Set()
function walk(dir, base = '') {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    const url = base + '/' + name
    if (statSync(full).isDirectory()) walk(full, url)
    else {
      files.add(url)
      if (name === 'index.html') files.add(base + '/')
    }
  }
}
walk(dist)

function resolveUrl(url) {
  for (const rule of rules) {
    const params = rule.test(url)
    if (params) return { kind: 'rewrite', destination: resolve(rule.destination, params), source: rule.source }
  }
  if (files.has(url)) return { kind: 'file', destination: url }
  return { kind: 'none', destination: null }
}

const cases = [
  // Valid app paths: must reach the shell or a prerendered page, never 404.
  { url: '/new', expect: 'rewrite' },
  { url: '/profile', expect: 'rewrite' },
  { url: '/creator-hub', expect: 'rewrite' },
  { url: '/purchases', expect: 'rewrite' },
  { url: '/mytrips/abc', expect: 'rewrite' },
  { url: '/mytrips/abc/map', expect: 'rewrite' },
  { url: '/trip/spiti-valley-pub_usoazm90lrp', expect: 'rewrite' },
  { url: '/trip/goa-itinerary-4-days', expect: 'rewrite' },
  { url: '/trip-cost-calculators/', expect: 'file' },
  { url: '/goa-trip-cost-calculator/', expect: 'file' },
  { url: '/ladakh-trip-cost-calculator/', expect: 'file' },
  { url: '/updates', expect: 'rewrite', destination: '/updates/index.html' },
  { url: '/explore', expect: 'rewrite', destination: '/explore/index.html' },
  { url: '/creators', expect: 'rewrite', destination: '/creators/index.html' },
  { url: '/faq', expect: 'rewrite', destination: '/faq/index.html' },
  // Invalid app paths: must match nothing, so Vercel answers 404.
  { url: '/claim/anything', expect: 'none' },
  { url: '/trip/abc/unknown-tab', expect: 'none' },
  { url: '/mytrips/abc/unknown-tab', expect: 'none' },
  { url: '/__nope', expect: 'none' },
  // The custom page must exist for Vercel to serve it.
  { url: '/404.html', expect: 'file' },
]

const results = cases.map((c) => {
  const got = resolveUrl(c.url)
  const ok = got.kind === c.expect && (c.destination === undefined || got.destination === c.destination)
  return { ...c, ...got, ok }
})

if (json) {
  process.stdout.write(JSON.stringify({ total: results.length, failed: results.filter((r) => !r.ok).length, results }, null, 2) + '\n')
} else {
  for (const r of results) {
    const mark = r.ok ? 'ok  ' : 'FAIL'
    process.stdout.write(`${mark} ${r.url.padEnd(34)} ${r.kind.padEnd(8)} ${r.destination ?? '(no rewrite → Vercel 404)'}\n`)
  }
  process.stdout.write(`\n${results.length} cases · ${results.filter((r) => !r.ok).length} failed\n`)
}

process.exit(results.some((r) => !r.ok) ? 1 : 0)
