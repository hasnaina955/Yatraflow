import { afterEach, describe, expect, it, vi } from 'vitest'
import { keepsTripList, restoreTripLink, tripListDeparture, type TripListReturn } from '../src/lib/tripListReturn'

const saved: TripListReturn = {
  session: '1:editor', q: 'Goa', sortKey: 'name', layout: 'list', style: 'all',
  tripId: 'a', href: '/mytrips/a', linkIndex: 1, top: 240,
}

afterEach(() => vi.unstubAllGlobals())

describe('My trips round trip', () => {
  it('keeps only this workspace and the two list routes in the same session', () => {
    for (const parts of [['mytrips', 'a', 'board'], ['mytrips', 'a'], ['trips'], ['mytrips']]) {
      expect(keepsTripList(saved, saved.session, parts)).toBe(true)
    }
    for (const parts of [['mytrips', 'b'], ['explore'], ['new'], []]) {
      expect(keepsTripList(saved, saved.session, parts)).toBe(false)
    }
    expect(keepsTripList(saved, '1:elsewhere', ['trips'])).toBe(false)
    expect(keepsTripList(saved, '2:editor', ['trips'])).toBe(false)
  })

  it.each(['/mytrips/a', '#/mytrips/a'])('restores the exact link and follows a reordered card for %s', href => {
    class Link {
      offsetTop = 40
      offsetParent = { offsetTop: 700 }
      closest() { return this }
      getAttribute() { return href }
      hasAttribute() { return false }
      focus = vi.fn()
    }
    const title = new Link()
    const open = new Link()
    const list = { querySelectorAll: () => [title, open] } as unknown as HTMLDivElement
    const event = { target: open, currentTarget: list, button: 0 } as unknown as Parameters<typeof tripListDeparture>[0]
    const scrollTo = vi.fn()
    vi.stubGlobal('window', { scrollY: 500, scrollTo })
    vi.stubGlobal('Element', Link)
    expect(tripListDeparture({ ...event, metaKey: true })).toBeUndefined()
    const origin = tripListDeparture(event)
    expect(origin).toEqual({ tripId: 'a', href, linkIndex: 1, top: 240 })
    open.offsetParent.offsetTop += 160
    restoreTripLink(list, { ...saved, ...origin })
    expect(title.focus).not.toHaveBeenCalled()
    expect(open.focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(scrollTo).toHaveBeenCalledWith({ top: 660, behavior: 'instant' })
  })

  it('returns to search if the original card no longer matches', () => {
    const focus = vi.fn()
    const list = { querySelectorAll: () => [], querySelector: () => ({ focus }) }
    restoreTripLink(list as unknown as HTMLDivElement, saved)
    expect(focus).toHaveBeenCalledOnce()
  })
})
