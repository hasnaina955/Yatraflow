// One route table (#1105). App.tsx routes by string comparison, not by pattern,
// so this test reads its source instead: a `case '…'` or a `parts[0] === '…'`
// check whose segment is missing from lib/routeTable.ts fails here. The
// rewrite test then requires a vercel.json rewrite for every table pattern.
// tests/route-integrity.test.ts checks the other direction (table ⊆ App.tsx).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { ROUTE_TABLE, routeHeads } from '../src/lib/routeTable'
import { CREATE_SEGMENT, ROUTED_SEGMENTS } from '../src/lib/routes'

/** App.tsx with CRLF read as LF and whole-line comments removed, so a route
 *  named in prose is never mistaken for a route in code. */
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/^\s*\/\/.*$/gm, '')

/** The first segments App.tsx routes on: `case '…'` and `parts[0] ===/!== '…'`.
 *  The create route's case names an imported constant, so it is checked below. */
const appSegments = new Set<string>([
  ...Array.from(app.matchAll(/case '([a-z-]+)'/g), m => m[1]),
  ...Array.from(app.matchAll(/parts\[0\] (?:===|!==) '([a-z-]+)'/g), m => m[1]),
])

describe('route table (#1105)', () => {
  it('parses a real router, so the check below cannot pass on an empty set', () => {
    expect(appSegments.size).toBeGreaterThan(8)
    expect(appSegments.has('trip')).toBe(true)
    expect(appSegments.has('claim')).toBe(true)
  })

  it('names every segment App.tsx routes on', () => {
    const table = new Set(routeHeads())
    const missing = [...appSegments].filter(segment => !table.has(segment)).map(segment => `/${segment}`)
    expect(missing, 'App.tsx routes a segment that src/lib/routeTable.ts does not list').toEqual([])
  })

  it('feeds the router its known-or-unknown check from the table', () => {
    // App.tsx's `switch` guard reads ROUTED_SEGMENTS, and that list is now
    // derived from the table, so the two cannot drift apart.
    expect([...ROUTED_SEGMENTS].sort()).toEqual(routeHeads().sort())
    expect(ROUTED_SEGMENTS).toContain(CREATE_SEGMENT)
  })

  it('keeps each table entry a single absolute pattern, with no duplicates', () => {
    for (const pattern of ROUTE_TABLE) {
      expect(pattern.startsWith('/'), pattern).toBe(true)
      expect(pattern.split('/')[1], pattern).toBeTruthy()
    }
    expect(new Set(ROUTE_TABLE).size).toBe(ROUTE_TABLE.length)
  })
})
