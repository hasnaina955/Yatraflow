import { afterEach, describe, expect, it, vi } from 'vitest'
import { exploreDeparture, keepsExplore, restoreExploreLink, type CreatorReturn, type ExploreReturn } from '../src/lib/exploreReturn'

const saved: ExploreReturn = {
  session: '1:null', guideId: 'pub_goa2026', top: 182,
  from: '/explore?q=Goa&style=packed&max=20000&dur=medium&sort=newest',
  savedOnly: true, freeOnly: true, visibleCount: 24,
}

afterEach(() => vi.unstubAllGlobals())

describe('Explore return', () => {
  it('follows this guide through a canonical address change and returns to the same query', () => {
    for (const route of [saved.from, '/trip/old-name-pub_goa2026', '/trip/goa-itinerary-4-days', '/pub/pub_goa2026']) {
      expect(keepsExplore(saved, saved.session, route)).toBe(true)
    }
    expect(saved.from).not.toMatch(/saved|free|count/i)
  })

  it('drops local choices for another page, query, publication or account', () => {
    for (const route of ['/explore', '/explore?q=Goa', '/trip/other-pub_goa', '/pub/pub_goa', '/trips', '/creator/river']) {
      expect(keepsExplore(saved, saved.session, route)).toBe(false)
    }
    expect(keepsExplore(saved, '2:null', saved.from)).toBe(false)
    expect(keepsExplore(saved, '1:reader', saved.from)).toBe(false)
  })

  it.each(['/trip/goa-itinerary-4-days', '#/trip/goa-itinerary-4-days'])('returns to the right publication after reorder for %s', href => {
    class Link {
      target = ''
      offsetTop = 82
      offsetParent = { offsetTop: 900 }
      constructor(public address: string) {}
      closest(selector: string) { return selector === 'a' ? this : null }
      getAttribute() { return this.address }
      hasAttribute() { return false }
      focus = vi.fn()
    }
    vi.stubGlobal('Element', Link)
    const scrollTo = vi.fn()
    vi.stubGlobal('window', { scrollY: 800, scrollTo })
    const event = { target: new Link(href), button: 0 } as unknown as Parameters<typeof exploreDeparture>[0]
    expect(exploreDeparture({ ...event, ctrlKey: true })).toBeUndefined()
    expect(exploreDeparture({ ...event, metaKey: true })).toBeUndefined()
    expect(exploreDeparture(event)).toEqual({ guideId: saved.guideId, top: saved.top })

    const other = new Link('/trip/goa-pub_other')
    const current = new Link('/trip/new-name-pub_goa2026')
    current.offsetParent.offsetTop = 1300
    const root = { querySelectorAll: () => [other, current] }
    restoreExploreLink(root as unknown as HTMLElement, saved)
    expect(other.focus).not.toHaveBeenCalled()
    expect(current.focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(scrollTo).toHaveBeenCalledWith({ top: 1200, behavior: 'instant' })
  })

  it('falls back to the results when this guide disappears', () => {
    const focus = vi.fn()
    const root = { querySelectorAll: () => [], querySelector: () => ({ focus }) }
    restoreExploreLink(root as unknown as HTMLElement, saved)
    expect(focus).toHaveBeenCalledOnce()
  })
})

describe('creator route return', () => {
  const creator: CreatorReturn = {
    session: saved.session, from: '/creators/asha', guideId: saved.guideId, top: 120,
    shelf: 'library', start: 'Mumbai', thisMonth: true, preview: false,
  }
  it('keeps only the same creator and guide in this session', () => {
    expect(keepsExplore(creator, saved.session, '/creators/asha')).toBe(true)
    expect(keepsExplore(creator, saved.session, '/pub/pub_goa2026')).toBe(true)
    expect(keepsExplore(creator, saved.session, '/creators/ravi')).toBe(false)
    expect(keepsExplore(creator, 'different', creator.from)).toBe(false)
  })
  it('searches the original shelf even if the same guide is featured above it', () => {
    const focus = vi.fn()
    const link = { getAttribute: () => '/pub/pub_goa2026', closest: () => null, offsetTop: 620, focus }
    const root = { querySelector: vi.fn(() => ({ querySelectorAll: () => [link] })) }
    const scrollTo = vi.fn()
    vi.stubGlobal('window', { scrollTo })
    restoreExploreLink(root as unknown as HTMLElement, creator)
    expect(root.querySelector).toHaveBeenCalledWith('.cr-store-library')
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(scrollTo).toHaveBeenCalledWith({ top: 500, behavior: 'instant' })
  })
})
