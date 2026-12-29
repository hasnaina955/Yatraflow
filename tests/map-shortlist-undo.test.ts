import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { PlaceHit } from '../src/lib/geocode'
import { placeIdentity } from '../src/lib/placeIdentity'
import { useShortlist, type ShortlistDeps } from '../src/pages/trip/map/useShortlist'

const { undoActions } = vi.hoisted(() => ({ undoActions: [] as Array<() => void> }))
vi.mock('../src/components/ui', () => ({
  toast: vi.fn(),
  undoToast: (_message: string, undo: () => void) => { undoActions.push(undo) },
}))
vi.mock('../src/store/store', () => ({
  addDecision: vi.fn(),
  admitTripPreview: vi.fn(),
  tripById: vi.fn(),
}))

type Shortlist = ReturnType<typeof useShortlist>

function runShortlist(...steps: Array<(shortlist: Shortlist) => void>): PlaceHit[] {
  undoActions.length = 0
  const deps: ShortlistDeps = {
    tripId: 'fixture-trip',
    identity: placeIdentity({ days: [] }),
    resolvePick: async hit => hit,
    applyChange: vi.fn(),
    setAddedIds: vi.fn(),
    newStopId: () => 'fixture-stop',
    dayForKm: () => null,
    poiVisitMinutes: () => 30,
    routeKmOf: () => null,
    detourMinFor: () => null,
    busy: false,
    setBusy: vi.fn(),
  }
  let result: PlaceHit[] = []
  function Probe() {
    const shortlist = useShortlist(deps)
    result = shortlist.trayShortlist
    const step = steps.shift()
    step?.(shortlist)
    return null
  }
  renderToStaticMarkup(createElement(Probe))
  expect(steps).toHaveLength(0)
  return result
}

const cafe: PlaceHit = { id: 'cafe', name: 'Cafe', latitude: 26.1, longitude: 91.8, kind: 'poi', source: 'osm' }
const viewpoint: PlaceHit = { ...cafe, id: 'viewpoint', name: 'Viewpoint', latitude: 26.2 }

it('restores cleared places alongside places added after Clear', () => {
  expect(runShortlist(
    list => list.toggleShortlist(cafe),
    list => list.clearShortlist(),
    list => list.toggleShortlist(viewpoint),
    () => undoActions[0]!(),
  )).toEqual([cafe, viewpoint])
})

it('keeps the newer record when a cleared place was shortlisted again', () => {
  const updatedCafe = { ...cafe, name: 'Cafe and bakery' }
  expect(runShortlist(
    list => list.toggleShortlist(cafe),
    list => list.clearShortlist(),
    list => list.toggleShortlist(updatedCafe),
    () => undoActions[0]!(),
  )).toEqual([updatedCafe])
})

it('restores each cleared selection when two Undo actions are used', () => {
  expect(runShortlist(
    list => list.toggleShortlist(cafe),
    list => list.clearShortlist(),
    list => list.toggleShortlist(viewpoint),
    list => list.clearShortlist(),
    () => undoActions[1]!(),
    () => undoActions[0]!(),
  )).toEqual([cafe, viewpoint])
})
