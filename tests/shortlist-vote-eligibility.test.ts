import { createElement, useRef } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { PlaceHit } from '../src/lib/geocode'
import { placeIdentity } from '../src/lib/placeIdentity'
import { ShortlistTray } from '../src/pages/trip/map/ShortlistTray'
import { useOmnibarPlacement } from '../src/pages/trip/map/useOmnibarPlacement'
import { useShortlist, type ShortlistDeps } from '../src/pages/trip/map/useShortlist'

const { postVote } = vi.hoisted(() => ({ postVote: vi.fn(async () => ({ status: 'applied' })) }))
vi.mock('../src/components/ui', () => ({ toast: vi.fn(), undoToast: vi.fn() }))
vi.mock('../src/store/store', () => ({
  addDecision: postVote,
  admitTripPreview: vi.fn(),
  tripById: vi.fn(),
}))

beforeEach(() => postVote.mockClear())

function renderShortlist(hits: PlaceHit[], dismissed: string[] = []) {
  const deps: ShortlistDeps = {
    tripId: 'fixture-trip',
    identity: placeIdentity({ days: [] }, undefined, new Set(dismissed)),
    resolvePick: vi.fn(async hit => hit),
    applyChange: vi.fn(),
    setAddedIds: vi.fn(),
    newStopId: () => 'fixture-stop',
    dayForKm: () => 0,
    poiVisitMinutes: () => 30,
    routeKmOf: () => null,
    detourMinFor: () => null,
    busy: false,
    setBusy: vi.fn(),
  }
  let list!: ReturnType<typeof useShortlist>
  let placement!: ReturnType<typeof useOmnibarPlacement>
  function Probe() {
    const seeded = useRef(false)
    list = useShortlist(deps)
    placement = useOmnibarPlacement({
      picked: { h: hits[0], km: 0, off: null },
      activeDayIndex: 0, allDays: false, days: [], dayForKm: deps.dayForKm, activeDaySlots: [],
      shortlist: list.shortlist, shortlistCanVote: list.canVote, identity: deps.identity,
      openAddModal: vi.fn(), addManualCandidate: vi.fn(),
      toggleShortlist: list.toggleShortlist, raiseShortlistVote: list.raiseShortlistVote,
    })
    if (!seeded.current) {
      seeded.current = true
      for (const hit of hits) list.toggleShortlist(hit)
    }
    return createElement(ShortlistTray, {
      count: list.trayShortlist.length, canVote: list.canVote, busy: false,
      onAddAll: list.addShortlisted, onVote: list.raiseShortlistVote, onClear: list.clearShortlist,
    })
  }
  const html = renderToStaticMarkup(createElement(Probe))
  const voteButton = html.match(/<button[^>]*>Send to a vote<\/button>/)?.[0]
  const choice = placement.omniPlacement.find(option => option.kind === 'vote')
  return { choice, voteButton, raiseVote: list.raiseShortlistVote, resolvePick: deps.resolvePick }
}

const cafe: PlaceHit = {
  id: 'cafe', placeId: 'cafe-key', source: 'google', name: 'Cafe',
  latitude: 26.1, longitude: 91.8, kind: 'poi',
}
const viewpoint: PlaceHit = {
  ...cafe, id: 'viewpoint', placeId: 'viewpoint-key', name: 'Viewpoint', latitude: 26.2,
}

it.each([
  { scenario: 'only the selected place', hits: [cafe] },
  { scenario: 'two search records for the same place', hits: [cafe, { ...cafe, id: 'duplicate' }] },
  { scenario: 'a second place that was dismissed', hits: [cafe, viewpoint], dismissed: ['viewpoint'] },
])('blocks both vote controls with $scenario', async ({ hits, dismissed }) => {
  const view = renderShortlist(hits, dismissed)
  expect(view.choice?.disabled).toBe(true)
  expect(view.voteButton).toContain('disabled=""')
  await view.raiseVote()
  expect(view.resolvePick).not.toHaveBeenCalled()
  expect(postVote).not.toHaveBeenCalled()
})

it('enables both vote controls for two distinct shortlisted places', async () => {
  const view = renderShortlist([cafe, viewpoint])
  expect(view.choice?.disabled).toBe(false)
  expect(view.voteButton).toBeDefined()
  expect(view.voteButton).not.toContain('disabled')
  await view.raiseVote()
  expect(postVote).toHaveBeenCalledExactlyOnceWith('fixture-trip', expect.objectContaining({
    options: [expect.objectContaining({ id: 'cafe' }), expect.objectContaining({ id: 'viewpoint' })],
  }))
})
