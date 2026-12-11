// Supabase advisor 0011: is_reserved_creator_handle and slugify_itinerary_title
// must run with a fixed, empty search_path. Both use only pg_catalog built-ins,
// so the pin changes no result; this file keeps the migration ALTER-only and
// keeps a fresh schema.sql install in step with it.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const codeOf = (source: string) => source.replace(/--[^\n]*/g, ' ')

const FNS = ['is_reserved_creator_handle', 'slugify_itinerary_title'] as const

describe('search path pin on the handle and slug helpers', () => {
  const migration = codeOf(read('../supabase/migrations/20261211_pin_search_path_handle_slug.sql'))
  const schema = codeOf(read('../supabase/schema.sql'))

  it('only alters the two functions: no body, grant or row change', () => {
    expect(migration).not.toMatch(/create\s+or\s+replace\s+function/i)
    expect(migration).not.toMatch(/\b(grant|revoke)\b/i)
    expect(migration).not.toMatch(/\b(delete\s+from|update\s+public\.|insert\s+into)\b/i)
  })

  it('pins an empty search_path on each helper', () => {
    for (const fn of FNS) {
      expect(migration).toContain(`alter function public.${fn}(text) set search_path = '';`)
    }
  })

  it('a fresh schema.sql install defines each helper with the same pin', () => {
    for (const fn of FNS) {
      const at = schema.indexOf(`create or replace function public.${fn}(`)
      expect(at, `${fn} is missing from schema.sql`).toBeGreaterThan(-1)
      const header = schema.slice(at, schema.indexOf('$$', at))
      expect(header).toContain("set search_path = ''")
    }
  })
})
