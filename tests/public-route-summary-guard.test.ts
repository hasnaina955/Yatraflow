// #1109 follow-up pins: the start-slot rule is enforced on EVERY publication
// write, not only by the candidate Share form. Two paths wrote a raw start
// before this guard: a previous-version client (v0.92.1 and older still in a
// browser) and an undo that restores route_summary from its snapshot. Readers
// trust the stored string, so the database must be the last word.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (file: string) => readFileSync(resolve(repo, file), 'utf8').replace(/\r\n/g, '\n')

const guard = read('supabase/migrations/20261202_public_route_summary_guard.sql')
const schema = read('supabase/schema.sql')

describe('#1109 start-slot write guard', () => {
  it('runs BEFORE INSERT and UPDATE of route_summary, so no write path can skip it', () => {
    expect(guard).toMatch(/create trigger published_itineraries_coarsen_start/)
    expect(guard).toMatch(/before insert or update of route_summary on public\.published_itineraries/)
    expect(guard).toMatch(/for each row/)
  })

  it('coarsens slot 0 through the same function the backfill uses', () => {
    expect(guard).toMatch(/public\.coarsen_public_place\(new\.route_summary ->> 0\)/)
    expect(guard).toMatch(/jsonb_set\(\s*new\.route_summary, '\{0\}'/)
  })

  it('leaves a row that has no array summary or an empty slot 0 alone, so a bad write still surfaces', () => {
    expect(guard).toContain("jsonb_typeof(new.route_summary) = 'array'")
    expect(guard).toContain("jsonb_typeof(new.route_summary -> 0) = 'string'")
    expect(guard).toContain("nullif(btrim(new.route_summary ->> 0), '') is not null")
  })

  it('keeps the trigger function off the API surface', () => {
    expect(guard).toContain('revoke all on function public.coarsen_public_route_summary() from public, anon, authenticated;')
    expect(guard).not.toMatch(/grant execute on function public\.coarsen_public_route_summary/)
  })

  it('mirrors the guard into schema.sql so a fresh database gets it too', () => {
    expect(schema).toContain('create or replace function public.coarsen_public_route_summary()')
    expect(schema).toContain('create trigger published_itineraries_coarsen_start')
    expect(schema).toContain('revoke all on function public.coarsen_public_route_summary() from public, anon, authenticated;')
  })

  it('is idempotent: re-applying the file cannot fail or double-wrap', () => {
    expect(guard).toMatch(/create or replace function public\.coarsen_public_route_summary/)
    expect(guard).toContain('drop trigger if exists published_itineraries_coarsen_start')
  })
})
