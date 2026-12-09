import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// These assertions must stay on the actual payload literals. tsc -b checks
// their column names and values against the generated database types.
describe('creator write column contracts', () => {
  const store = readFileSync(new URL('../src/store/store.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const follows = readFileSync(new URL('../src/lib/creatorFollows.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const posts = readFileSync(new URL('../src/lib/creatorPosts.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  // The publish row moved to publishedItineraryRow (#1192). Its literal is checked
  // where it lives, and the store must hand that row to the upsert.
  const publishRow = readFileSync(new URL('../src/lib/publishedItineraryRow.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  it('checks the profiles write with the compiler', () => {
    const callStart = "from('profiles').update({"
    const callEnd = "} satisfies Database['public']['Tables']['profiles']['Update'])"
    const callStartIndex = store.indexOf(callStart)
    expect(callStartIndex).toBeGreaterThanOrEqual(0)
    const callEndIndex = store.indexOf(callEnd, callStartIndex)
    expect(callEndIndex).toBeGreaterThan(callStartIndex)
    expect(store.slice(callStartIndex + callStart.length, callEndIndex)).not.toContain(';')
  })
  it('checks the published_itineraries row with the compiler', () => {
    const callStart = 'return {'
    const callEnd = "} satisfies Database['public']['Tables']['published_itineraries']['Insert']"
    const callStartIndex = publishRow.indexOf(callStart)
    expect(callStartIndex).toBeGreaterThanOrEqual(0)
    const callEndIndex = publishRow.indexOf(callEnd, callStartIndex)
    expect(callEndIndex).toBeGreaterThan(callStartIndex)
    expect(publishRow.slice(callStartIndex + callStart.length, callEndIndex)).not.toContain(';')
  })
  it('hands the publish row to the upsert', () => {
    expect(store).toMatch(/from\('published_itineraries'\)\.upsert\(\s*publishedItineraryRow\(p, /)
  })
  it('sends null for a free publication price', () => {
    const start = publishRow.indexOf('return {')
    const end = publishRow.indexOf("} satisfies Database['public']['Tables']['published_itineraries']['Insert']", start)
    expect(start).toBeGreaterThanOrEqual(0)
    expect(end).toBeGreaterThan(start)
    expect(publishRow.slice(start, end)).toContain('premium_price_inr: p.premiumPriceInr || null')
  })
  it('checks the follow insert with the compiler', () => {
    expect(follows).toContain("insert({ follower, creator } satisfies Database['public']['Tables']['creator_follows']['Insert'])")
  })
  it('checks the post insert and caption update with the compiler', () => {
    expect(posts).toContain("insert satisfies Database['public']['Tables']['creator_posts']['Insert']")
    expect(posts).toContain("{ caption } satisfies Database['public']['Tables']['creator_posts']['Update']")
  })
})
