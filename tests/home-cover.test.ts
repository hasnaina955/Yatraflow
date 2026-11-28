// The app Home draws the same painted region art as the other screens.
// This pins the order: own cover, painted art, chosen emoji, motif.
import { describe, expect, it } from 'vitest'
import { homeCoverFor } from '../src/lib/homeCover'
import { artEntryFor } from '../src/lib/regionArt'

const base = { id: 'trip-1', destinations: ['Munnar', 'Alleppey'], startLocation: 'Kochi', coverImageUrl: '', coverEmoji: '' }

describe('homeCoverFor', () => {
  it('keeps the cover the planner set, even with an emoji', () => {
    const cover = homeCoverFor({ ...base, coverImageUrl: ' https://example.com/a.jpg ', coverEmoji: '🌴' })
    expect(cover).toEqual({ kind: 'user', url: 'https://example.com/a.jpg' })
  })

  it('paints region art when there is no cover, and art beats a chosen emoji', () => {
    const cover = homeCoverFor({ ...base, coverEmoji: '🌴' })
    expect(cover.kind).toBe('art')
    if (cover.kind === 'art') expect(artEntryFor(cover.id)).toBeDefined()
  })

  it('treats the default compass as no choice', () => {
    expect(homeCoverFor({ ...base, coverEmoji: '🧭' }).kind).toBe('art')
  })

  it('gives the same art for the same trip', () => {
    expect(homeCoverFor(base)).toEqual(homeCoverFor({ ...base }))
  })

  it('still resolves art for a trip with no destinations', () => {
    expect(homeCoverFor({ ...base, destinations: [], startLocation: '' }).kind).toBe('art')
  })
})

describe('Home slots', () => {
  it('draw RegionArt with the motif as the floor, and load thumbs lazily', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(new URL('../src/pages/NativeHome.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toContain("import { RegionArt } from '../components/RegionArt'")
    expect(src.match(/<RegionArt/g)?.length).toBe(2)
    expect(src.match(/fallback=\{<TripArt region=\{regionFor\(trip\)\} \/>\}/g)?.length).toBe(2)
    expect(src).toContain('sizes="48px"')
    // Only the hero is eager; the row thumb keeps RegionArt's lazy default.
    expect(src.match(/\beager\b/g)?.length).toBe(1)
  })
})
