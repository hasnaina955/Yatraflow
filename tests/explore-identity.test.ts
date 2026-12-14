import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { artCoverUrl } from '../src/lib/artCover'
import { publicationIdentity } from '../src/lib/publicationIdentity'

const pub = { id: 'weekend', routeSummary: ['Mumbai', 'Baga', 'Anjuna', 'Old Goa'] }

describe('Explore and the public itinerary share a publication', () => {
  it('illustrates the destination while keeping the origin in the published route', () => {
    const { route, cover } = publicationIdentity(pub)
    expect(route).toEqual(['Mumbai', 'Baga', 'Anjuna', 'Old Goa'])
    expect(cover.candidates[0]).toMatchObject({ kind: 'generated', id: expect.stringContaining('goa') })
  })

  it('keeps an explicit return, without making it an art destination or adding one to a one-way route', () => {
    const routeSummary = [...pub.routeSummary, 'Mumbai']
    const { route, cover } = publicationIdentity({ ...pub, routeSummary })
    expect(route).toEqual([...pub.routeSummary, 'Mumbai'])
    expect(cover).toEqual(publicationIdentity(pub).cover)
  })

  it('respects a withheld origin and keeps the first visible destination', () => {
    const { route, cover } = publicationIdentity({ ...pub, routeSummary: ['', ' Goa ', '   '] })
    expect(route).toEqual(['Goa'])
    expect(cover.candidates[0]).toMatchObject({ kind: 'generated', id: expect.stringContaining('goa') })
    expect(publicationIdentity({ ...pub, routeSummary: [] }).route).toEqual([])
  })

  it('sizes a stored photo and keeps the exact same scenes behind it if it fails', () => {
    const coverImageUrl = 'https://upload.wikimedia.org/wikipedia/commons/3/3a/Chandratal_1.JPG'
    const { cover } = publicationIdentity({ ...pub, coverImageUrl })
    expect(cover.candidates).toEqual([
      { kind: 'user', url: 'https://commons.wikimedia.org/wiki/Special:Redirect/file/Chandratal_1.JPG?width=1200' },
      ...publicationIdentity(pub).cover.candidates,
    ])
  })

  it('honors an explicit artwork choice once, using responsive scene files', () => {
    const coverImageUrl = artCoverUrl('goa-1')!
    const { cover } = publicationIdentity({ ...pub, coverImageUrl })
    const scene = { kind: 'generated', id: 'goa-1' }
    expect(cover.candidates[0]).toEqual(scene)
    expect(cover.candidates.slice(1)).not.toContainEqual(scene)
    expect(cover.candidates.some(candidate => candidate.kind === 'user')).toBe(false)
  })

  it('links and displays the public title and route independent of later trip edits', () => {
    const read = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
    const card = read('components/explore/ExploreCard.tsx')
    expect(card).toContain('const title = pub.title')
    expect(card).toContain('guidePath(pub.id, title, pub.slug)')
    expect(read('components/explore/FeaturedCard.tsx')).toContain('guidePath(pub.id, pub.title, pub.slug)')
    expect(read('components/explore/ExploreCover.tsx')).toContain('publicationIdentity(pub)')
    const page = read('pages/PublicItinerary.tsx')
    expect(page).toContain('const { cover, route } = publicationIdentity(pub)')
    expect(page).toMatch(/<TripKitHero[\s\S]*?title=\{pub\.title\}[\s\S]*?route=\{route\.join\(' → '\)\}/)
  })
})
