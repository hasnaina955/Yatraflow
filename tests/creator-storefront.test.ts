// ============ Creator storefront read model — PLAN-pw12a §5, cases 1-6 ======
//
// Logic only: figures, the publications view, live-only scoping, start
// places, the lead route, and one type-level check that the storefront input
// accepts a `PublicUser`. No class names, no markup.
import { describe, expect, it } from 'vitest'
import type { PublicUser, PublishedItinerary } from '../src/data/types'
import { coverLinks, libraryOrder, seasonShelf, creatorShowcase, filterByStart, leadRoute, publishingSince, startPlaces, storefrontFigures, storefrontSections } from '../src/lib/creatorStorefront'

const NOW = Date.UTC(2026, 10, 15, 12)

function pub(overrides: Partial<PublishedItinerary> = {}): PublishedItinerary {
  return {
    id: 'p1',
    tripId: 't1',
    creatorId: 'c1',
    title: 'Route one',
    tagline: '',
    routeSummary: ['Kochi', 'Munnar'],
    durationDays: 3,
    estimatedBudgetPerPersonInr: 10000,
    travelStyle: 'relaxed',
    travelTips: [],
    warningsAndAssumptions: [],
    freeDayIndexes: [0],
    publishedAt: NOW - 86400000,
    views: 10,
    copies: 5,
    ...overrides,
  }
}

function user(overrides: Partial<PublicUser['profile']> = {}): PublicUser {
  return {
    id: 'c1',
    kind: 'public',
    profile: { name: 'Has9', isCreator: true, creatorAvailable: true, ...overrides },
  }
}

describe('storefrontFigures', () => {
  it('case 1: a total is null when the read is not ready, and a real 0 when it is', () => {
    const figures = storefrontFigures([], 'ready')
    expect(figures).toEqual({ liveRoutes: 0, views: 0, forks: 0, free: 0, paid: 0 })
    for (const read of ['reading', 'failed'] as const) {
      expect(storefrontFigures([pub()], read)).toEqual({
        liveRoutes: null,
        views: null,
        forks: null,
        free: null,
        paid: null,
      })
    }
  })
})

describe('storefrontSections', () => {
  it('case 2: the publications view is kept with rows after a failed read', () => {
    const sections = storefrontSections({ user: user(), pubs: [pub()], read: 'failed' })
    expect(sections.pubsView).toBe('kept')
  })

  it('case 2: failed or reading with no rows is never the empty copy', () => {
    expect(storefrontSections({ user: user(), pubs: [], read: 'failed' }).pubsView).toBe('failed')
    expect(storefrontSections({ user: user(), pubs: [], read: 'reading' }).pubsView).toBe('reading')
  })

  it('case 2: empty only after a ready read', () => {
    expect(storefrontSections({ user: user(), pubs: [], read: 'ready' }).pubsView).toBe('empty')
  })

  it('an all-unpublished list never shows the rows body, in any read state', () => {
    const gone = [pub({ id: 'gone', unpublishedAt: NOW })]
    expect(storefrontSections({ user: user(), pubs: gone, read: 'ready' }).pubsView).toBe('empty')
    expect(storefrontSections({ user: user(), pubs: gone, read: 'failed' }).pubsView).toBe('failed')
    expect(storefrontSections({ user: user(), pubs: gone, read: 'reading' }).pubsView).toBe('reading')
  })

  it('shows the cover links only for three visible sections', () => {
    expect(coverLinks(true, false, false, false)).toEqual([])
    expect(coverLinks(true, false, true, false).map(link => link.label)).toEqual(['Overview', 'Routes', 'Posts'])
    expect(coverLinks(false, false, false, true)).toEqual([])
    expect(coverLinks(true, true, false, true).map(link => link.label)).toEqual(['Overview', 'Featured', 'Routes', 'About'])
  })

  it('case 6: the storefront input accepts a PublicUser, needing no private field', () => {
    const input: Parameters<typeof storefrontSections>[0] = {
      user: user({ name: 'Public name only' }),
      pubs: [],
      read: 'ready',
    }
    expect(input.user.profile.name).toBe('Public name only')
  })
})

describe('unpublished routes', () => {
  it('case 3: are in no figure, no start-place count and no publishing-since date', () => {
    const pubs = [pub({ id: 'live', views: 10, copies: 2 }), pub({ id: 'gone', unpublishedAt: NOW, views: 100, copies: 50, publishedAt: NOW - 86400000 * 400 })]
    const figures = storefrontFigures(pubs, 'ready')
    expect(figures).toEqual({ liveRoutes: 1, views: 10, forks: 2, free: 1, paid: 0 })
    expect(publishingSince(pubs)).toBe(pubs[0].publishedAt)
    expect(startPlaces(pubs)).toEqual([])
  })
})

describe('startPlaces and filterByStart', () => {
  it('case 4: counts sum to the live routes that have a start', () => {
    const pubs = [
      pub({ id: 'a', routeSummary: ['Kochi', 'Alleppey'] }),
      pub({ id: 'b', routeSummary: ['kochi'] }),
      pub({ id: 'c', routeSummary: ['Munnar'] }),
    ]
    const places = startPlaces(pubs)
    expect(places.map(place => place.place)).toEqual(['Kochi', 'Munnar'])
    expect(places.reduce((sum, place) => sum + place.count, 0)).toBe(3)
  })

  it('case 4: a route with an empty routeSummary or empty start is counted under no place', () => {
    const pubs = [
      pub({ id: 'a', routeSummary: ['Kochi'] }),
      pub({ id: 'b', routeSummary: ['Munnar'] }),
      pub({ id: 'c', routeSummary: [] }),
      pub({ id: 'd', routeSummary: ['', 'Alleppey'] }),
    ]
    const places = startPlaces(pubs)
    expect(places.map(place => place.place)).toEqual(['Kochi', 'Munnar'])
    expect(places.reduce((sum, place) => sum + place.count, 0)).toBe(2)
    expect(filterByStart(pubs, null).map(p => p.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(filterByStart(pubs, '')).toEqual([])
  })

  it('case 4: the filter returns the same objects, in a stable order', () => {
    const a = pub({ id: 'a', routeSummary: ['Kochi'] })
    const b = pub({ id: 'b', routeSummary: ['Munnar'] })
    const filtered = filterByStart([a, b], 'kochi')
    expect(filtered).toEqual([a])
    expect(filtered[0]).toBe(a)
  })
})

describe('leadRoute', () => {
  it('keeps low fork counts eligible for cover selection', () => {
    expect(leadRoute([pub({ copies: 2 })])?.copies).toBe(2)
  })

  it('case 5: the most forked live route, never an unpublished one', () => {
    const winner = pub({ id: 'winner', copies: 9 })
    const gone = pub({ id: 'gone', copies: 50, unpublishedAt: NOW })
    expect(leadRoute([winner, gone])).toBe(winner)
  })
})

describe('the Hub and the public cover', () => {
  const newest = pub({ id: 'new', publishedAt: NOW, copies: 0 })
  const favourite = pub({ id: 'popular', copies: 9, coverImageUrl: '/cover.jpg' })
  const retired = pub({ id: 'old', copies: 200, unpublishedAt: NOW })
  const other = pub({ id: 'foreign', creatorId: 'c2', copies: 99 })

  it('honours a live pick and never borrows a retired or unrelated cover', () => {
    const rows = [favourite, other, retired, newest]
    const chosen = creatorShowcase(rows, 'c1', 'new')
    expect(chosen.cover).toBe(favourite)
    expect(chosen.featured).toBe(newest)
    expect(chosen.pubs).toEqual([newest, favourite])
    for (const id of ['old', 'foreign', undefined]) {
      expect(creatorShowcase(rows, 'c1', id).cover).toBe(favourite)
    }
    expect(creatorShowcase([other, retired], 'c1').cover).toBeUndefined()
  })

  it('counts routes for the fallback feature and never substitutes artwork without a cover', () => {
    const rows = [pub({ copies: 1 }), newest]
    expect(creatorShowcase(rows, 'c1').cover).toBeUndefined()
    expect(creatorShowcase([favourite, newest], 'c1').featured).toBeUndefined()
    const three = [...rows, pub({ id: 'third', copies: 0, coverImageUrl: '/image.jpg' })]
    expect(creatorShowcase(three, 'c1').featured).toBe(rows[0])
    expect(creatorShowcase(three, 'c1').cover).toBe(three[2])
  })

  it('pins a visible feature without changing the original order or adding a filtered route', () => {
    const rows = [newest, favourite]
    expect(libraryOrder(rows, 'popular')).toEqual([favourite, newest])
    expect(libraryOrder(rows, 'foreign')).toEqual([newest, favourite])
    expect(rows[0]).toBe(newest)
  })

  it('wraps a season into the next year and counts only live, undated exclusions', () => {
    const jan = pub({ bestMonths: 1 })
    const dec = pub({ bestMonths: 2048 })
    expect(seasonShelf([jan, dec, pub({ bestMonths: 4 }), pub(), retired], 11)).toEqual({
      routes: [jan, dec], unknown: 1, range: 'Dec – Feb',
    })
  })
})
