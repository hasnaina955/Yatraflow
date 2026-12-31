import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import { groundAssumptions, hmToMinutes, addMinutesToClock, legBetween } from '../src/lib/engine'
import { estimateRoadLegs } from '../src/lib/routing'
import { arrivalForDeparture } from '../src/lib/stopForm'
import { readCssSource } from '../scripts/css-source-graph.mjs'

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const group = source('pages/trip/GroupInputTab.tsx')
const editor = source('components/StopEditor.tsx')
const travel = source('pages/trip/timeline/TravelPanel.tsx')

// Execute the shipped handlers in node, with their UI/provider boundaries injected.
// This is not a browser render test; reverting a handler changes the code exercised.
function evaluate(code: string, bindings: Record<string, unknown>, result: string) {
  const js = ts.transpile(code, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None })
  return new Function(...Object.keys(bindings), `${js}\nreturn ${result}`)(...Object.values(bindings))
}
function handler(text: string, name: string, bindings: Record<string, unknown>) {
  const file = ts.createSourceFile('component.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  let code = ''
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) code = node.getText(file)
    ts.forEachChild(node, visit)
  }
  visit(file)
  expect(code).not.toBe('')
  return evaluate(code, { estimateRoadLegs, ...bindings }, name)
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}

describe('Stage 2 P1 regressions', () => {
  it('parks a focus target, then scrolls and focuses only after render', () => {
    let pending: string | null = null
    let rendered = false
    let effect = () => {}
    const card = { scrollIntoView: vi.fn(), focus: vi.fn() }
    const document = { getElementById: vi.fn(() => rendered ? card : null) }
    const start = group.indexOf('  const [pendingTarget, setPendingTarget]')
    expect(start).toBeGreaterThan(-1)
    const code = group.slice(start, group.indexOf('\n  return (', start))
    const render = (items: { id: string }[]) => evaluate(code, {
      useState: () => [pending, (id: string | null) => { pending = id }],
      useEffect: (fn: () => void) => { effect = fn },
      document, scrollBehavior: () => 'auto', items,
      SECTION_DOM: {}, needsYou: [], needsSection: 'decisions',
      itemId: (item: { id: string }) => item.id,
      setView: () => {}, setSelectedIdeaId: () => {},
    }, 'focusItem')
    render([])('idea-1')
    expect(pending).toBe('gi-item-idea-1')
    render([])
    effect()
    expect(card.scrollIntoView).not.toHaveBeenCalled()
    expect(pending).toBe('gi-item-idea-1')
    rendered = true
    render([{ id: 'idea-1' }])
    effect()
    expect(document.getElementById).toHaveBeenCalledWith('gi-item-idea-1')
    expect(card.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' })
    expect(card.focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(card.scrollIntoView.mock.invocationCallOrder[0]).toBeLessThan(card.focus.mock.invocationCallOrder[0])
    expect(pending).toBeNull()
    render([{ id: 'idea-1' }])
    effect()
    expect(card.scrollIntoView).toHaveBeenCalledTimes(1)
    expect(group.match(/tabIndex=\{-1\} className=\{`(card gi-item|gin-row gi-item)/g)).toHaveLength(2)
  })

  it('keeps the cross-day append target outside the collapsed body, including empty days', () => {
    const day = source('pages/trip/timeline/DaySection.tsx')
    const header = day.slice(day.indexOf('<div className={`day-header'), day.indexOf('<SmoothCollapse open='))
    expect(header).toContain('editable ? dayDropHandlers(ordered.length) : {}')
    expect(day).toContain('onClick={() => onMoveBetweenDays(s)}')
  })

  it('places the existing narrow reset after all desktop folded rules and uses only ring ink', () => {
    const css = readCssSource('src/styles.css')
    expect(css.match(/@media \(max-width: 1278px\)/g)).toHaveLength(1)
    expect(css.indexOf('@media (max-width: 1278px)')).toBeGreaterThan(css.lastIndexOf('grid-template-columns: 48px minmax(0, 1fr) 48px'))
    expect(css).toContain('.gi-item:focus, .day-header.foreign-over { outline: none; box-shadow: var(--ring); }')
  })

  it('discards an old road lookup before it can fill a newer stop or start an hours lookup', async () => {
    const road = deferred<unknown>()
    const placeRequest = { current: 0 }
    const setV = vi.fn()
    const hours = vi.fn()
    const setLegState = vi.fn()
    const pick = handler(editor, 'onPlacePicked', {
      manualLegFields: { current: new Set() },
      open: true, placeRequest, invalidatePlaceRequest: () => { ++placeRequest.current },
      set: vi.fn(), setV, setLegState, setHoursState: vi.fn(), v: { openTime: '' },
      legContext: { fromPoint: {}, transportMode: 'car', dayStart: '08:00' },
      roadLegBetween: () => road.promise, groundAssumptions, fetchOpeningHours: hours,
    })
    const work = pick({ name: 'Old place', kind: 'poi', latitude: 10, longitude: 76 })
    expect(setV).toHaveBeenCalledTimes(1) // The local estimate is ready before the preview.
    setV.mockClear()
    ++placeRequest.current // stop/reset/close ownership invalidation
    road.resolve({ distanceKm: 10, durationMinutes: 20 })
    await work
    expect(setV).not.toHaveBeenCalled()
    expect(hours).not.toHaveBeenCalled()
    expect(setLegState).toHaveBeenCalledTimes(1) // stale finally cannot clear a newer spinner
    expect(editor).toContain('return () => { ++placeRequest.current }')
    expect(editor).toContain('}, [open, resetKey])')
  })

  it('uses ground timing and fares when adding a stop to a flight trip', async () => {
    let values = { departTime: '', legDistanceKm: 0, transportCostInrTotal: 0 }
    const fromPoint = { lat: 19.09, lng: 72.87 }
    const destination = { lat: 18.93, lng: 72.83 }
    const roadLegBetween = vi.fn(async (from, to, assumptions) => ({ ...legBetween(from, to, assumptions), source: 'estimate' }))
    const pick = handler(editor, 'onPlacePicked', {
      manualLegFields: { current: new Set() },
      open: true, placeRequest: { current: 0 }, invalidatePlaceRequest: () => {},
      legContext: { fromPoint, transportMode: 'flight', dayStart: '08:00' },
      groundAssumptions, hmToMinutes, addMinutesToClock, roadLegBetween,
      set: () => {}, setHoursState: () => {}, setLegState: () => {},
      setV: (update: (v: typeof values) => typeof values) => { values = update(values) }, v: { openTime: '' },
    })
    await pick({ name: 'Mumbai visit', kind: 'place', latitude: destination.lat, longitude: destination.lng })
    const expected = legBetween(fromPoint, destination, groundAssumptions({ transportMode: 'flight' }))
    expect(roadLegBetween.mock.calls[0][2].mode).toBe('car')
    expect(values).toMatchObject({
      legTravelMinutes: 0, legDistanceKm: 0,
      transportCostInrTotal: Math.round(expected.distanceKm * 9),
      arrivalTime: addMinutesToClock(480, expected.durationMinutes),
    })
  })

  it('keeps an automatic estimate out of the saved drive fields', async () => {
    let values = { departTime: '', legDistanceKm: 80, legTravelMinutes: 100, transportCostInrTotal: 0 }
    const pick = handler(editor, 'onPlacePicked', {
      manualLegFields: { current: new Set() },
      open: true, placeRequest: { current: 0 }, invalidatePlaceRequest: () => {},
      legContext: { fromPoint: { lat: 10, lng: 77 }, transportMode: 'car', dayStart: '08:00' },
      groundAssumptions, hmToMinutes, addMinutesToClock,
      roadLegBetween: async () => ({ distanceKm: 10, durationMinutes: 20, source: 'estimate' }),
      set: () => {}, setHoursState: () => {}, setLegState: () => {},
      setV: (update: (v: typeof values) => typeof values) => { values = update(values) }, v: { openTime: '' },
    })
    await pick({ name: 'Visit', kind: 'place', latitude: 10.1, longitude: 77.1 })
    // A saved pair reads as a recorded drive on the public guide.
    expect(values).toMatchObject({ legDistanceKm: 0, legTravelMinutes: 0, transportCostInrTotal: 176 })
  })

  it('moves an estimated arrival with the departure time', () => {
    const estimated = { legTravelMinutes: 0, legFromSource: 'estimate' as const, arrivalTime: '08:20' }
    expect(arrivalForDeparture(estimated, '09:00', 20)).toBe('09:20')
    expect(arrivalForDeparture({ ...estimated, legTravelMinutes: 45 }, '09:00', 20)).toBe('09:45')
    // A typed arrival without a picked place stays as typed.
    expect(arrivalForDeparture({ legTravelMinutes: 0, arrivalTime: '11:00' }, '09:00', 20)).toBe('11:00')
    // A stationary estimated leg (0 minutes) moves arrival to match departure.
    expect(arrivalForDeparture({ ...estimated, arrivalTime: '08:00' }, '09:00', 0)).toBe('09:00')
    expect(arrivalForDeparture({ ...estimated, legTravelMinutes: 45, arrivalTime: '08:00' }, '09:00', 0)).toBe('09:45')
    expect(arrivalForDeparture({ legTravelMinutes: 0, arrivalTime: '11:00' }, '09:00', 0)).toBe('11:00')
  })

  it('keeps an estimated arrival moving after typing a distance and uses 0 min for same pin', () => {
    const match = editor.match(/const legEstimate = [\s\S]*?:\s*null/)
    expect(match).not.toBeNull()
    const evalLegEstimate = (v: Record<string, unknown>, fromPoint: { lat: number; lng: number }) =>
      evaluate(match![0], {
        legContext: { fromPoint, transportMode: 'car', dayStart: '08:00' },
        v, groundAssumptions, legBetween, estimateRoadLegs,
      }, 'legEstimate')
    const typedDistance = {
      geocoded: true, lat: 10.1, lng: 77.1, legDistanceKm: 15, legTravelMinutes: 0,
      legFromSource: 'estimate' as const, arrivalTime: '08:25',
    }
    const est = evalLegEstimate(typedDistance, { lat: 10, lng: 77 })
    expect(est).not.toBeNull()
    expect(arrivalForDeparture(typedDistance, '10:00', est?.durationMinutes)).toBe(
      addMinutesToClock(hmToMinutes('10:00'), est!.durationMinutes),
    )
    const stationary = {
      geocoded: true, lat: 10, lng: 77, legDistanceKm: 0, legTravelMinutes: 0,
      legFromSource: 'estimate' as const, arrivalTime: '08:00',
    }
    const zeroEst = evalLegEstimate(stationary, { lat: 10, lng: 77 })
    expect(zeroEst?.durationMinutes).toBe(0)
    expect(arrivalForDeparture(stationary, '10:00', zeroEst?.durationMinutes)).toBe('10:00')
  })

  it('discards stale opening hours after another pick', async () => {
    const hours = deferred<unknown>()
    const placeRequest = { current: 0 }
    const set = vi.fn()
    const setHoursState = vi.fn()
    const pick = handler(editor, 'onPlacePicked', {
      manualLegFields: { current: new Set() },
      open: true, placeRequest, invalidatePlaceRequest: () => { ++placeRequest.current },
      set, setHoursState, legContext: undefined, v: { openTime: '' },
      fetchOpeningHours: () => hours.promise,
    })
    const work = pick({ name: 'Old place', kind: 'poi', latitude: 10, longitude: 76 })
    ++placeRequest.current
    set.mockClear()
    hours.resolve({ openTime: '09:00', closeTime: '17:00' })
    await work
    expect(set).not.toHaveBeenCalled()
    expect(setHoursState).toHaveBeenCalledTimes(1)
  })

  it('removing all halts invalidates the search without restoring them or writing stale cache', async () => {
    const spots = deferred<never[]>()
    const spotRequest = { current: 0 }
    const setPlan = vi.fn()
    const setHaltCache = vi.fn()
    const setResolving = vi.fn()
    const setSearched = vi.fn()
    const setHaltCacheTick = vi.fn()
    const toast = vi.fn()
    const roadPolylineRef = { current: null }
    const planRef = { current: [{ id: 'halt', km: 50, minutes: 20, purpose: 'meal', hit: null, pin: false }] }
    const journeyRef = { current: { points: [{ lat: 10, lng: 76 }], distanceKm: 100, driveMinutes: 120 } }
    const bindings = {
      spotRequest, setPlan, setHaltCache, setResolving, setSearched, setHaltCacheTick,
      journey: journeyRef.current, day: { index: 0 }, segmentsFromPlan: () => [],
      // #346: commitPlan reads the in-flight state. The harness extracts each
      // function separately, so the component's shared per-render closure is
      // simulated by binding the scenario's state statically.
      // #414: the halt stamp rides along the same way — the plan-inputs hash
      // the entry is checked against on read.
      haltInputsHash: 'hash-0', setHaltStale: vi.fn(),
      resolving: false, searchCommitting: false,
    }
    // The scenario: a search IS in flight when the user commits a plan edit.
    const commitPlan = handler(travel, 'commitPlan', { ...bindings, resolving: true, toast })
    const resolve = handler(travel, 'resolveSpots', {
      ...bindings, editable: true, plan: planRef.current,
      roadPolylineRef, planRef, journeyRef,
      trip: { transportMode: 'car', startLocationCoords: null, days: [] }, corridorAnchors: () => [],
      searchNearbyPoisMulti: () => spots.promise, googleEnabled: () => false,
      searchCitiesAlong: async () => [], commitPlan, toast, filterPlannedNearby: (c: unknown[]) => c,
      assignSegmentHits: () => [], annotateSegmentHits: (h: unknown[]) => h,
      setSlackPool: vi.fn(), MODE_SPEED: { car: 40 }, asymmetricDetourMinutes: () => null,
    })
    const work = resolve()
    // The user removes all halts BEFORE the search resolves: the supersede is
    // loud (#346), the plan is written empty, and the search's own late write
    // is then dropped by the bump rather than landing over the user's edit.
    commitPlan([])
    expect(toast).toHaveBeenCalledWith('Plan changed. The spot search was restarted. Press search again when ready.')
    ++spotRequest.current // the cancel the bump causes
    spots.resolve([])
    await work
    expect(setPlan).toHaveBeenCalledExactlyOnceWith([])
    // #414: the empty plan is written WITH its stamp — a cached entry with no
    // hash to check is exactly the stale-plan hole this closes.
    expect(setHaltCache).toHaveBeenCalledExactlyOnceWith(0, [], [], 'hash-0')
    expect(setSearched).not.toHaveBeenCalled()
    expect(setResolving.mock.calls).toEqual([[true], [false]])
    expect(travel).toContain('return () => { ++spotRequest.current }')
  })
})

it('saves the new fare and arrival while the second preview is pending', async () => {
  const fromPoint = { lat: 10, lng: 77 }
  const road = deferred<unknown>()
  let v = { title: 'Visit', locationName: 'B', departTime: '08:00', visitMinutes: 30, geocoded: true,
    transportCostInrTotal: 588, arrivalTime: '10:13' }
  const pick = handler(editor, 'onPlacePicked', {
    open: true, placeRequest: { current: 0 }, invalidatePlaceRequest: () => {},
    manualLegFields: { current: new Set() }, legContext: { fromPoint, transportMode: 'car', dayStart: '08:00' },
    groundAssumptions, hmToMinutes, addMinutesToClock, estimateRoadLegs, roadLegBetween: () => road.promise,
    set: (k: string, value: unknown) => { v = { ...v, [k]: value } }, setHoursState: vi.fn(), setLegState: vi.fn(),
    setV: (update: (prev: typeof v) => typeof v) => { v = update(v) }, v,
  })
  const pending = pick({ name: 'C', kind: 'place', latitude: 11, longitude: 77 })
  const onSave = vi.fn()
  await handler(editor, 'submit', { v, setErrs: vi.fn(), onSave })({ preventDefault: vi.fn() })
  road.resolve({ source: 'ola', distanceKm: 987, durationMinutes: 456 })
  await pending
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ locationName: 'C',
    transportCostInrTotal: 1251, arrivalTime: '11:29' }))
})

it('keeps Ola measurements out of stop fields, cost and arrival', async () => {
  const fromPoint = { lat: 10, lng: 77 }
  const to = { lat: 10.1, lng: 77.1 }
  const estimate = estimateRoadLegs([fromPoint, to], groundAssumptions({ transportMode: 'car' }))[0]
  let values = { departTime: '', legDistanceKm: 0, legTravelMinutes: 0, transportCostInrTotal: 0 }
  const pick = handler(editor, 'onPlacePicked', {
      manualLegFields: { current: new Set() },
    open: true, placeRequest: { current: 0 }, invalidatePlaceRequest: () => {},
    legContext: { fromPoint, transportMode: 'car', dayStart: '08:00' },
    groundAssumptions, hmToMinutes, addMinutesToClock, estimateRoadLegs,
    roadLegBetween: async () => ({ distanceKm: 987, durationMinutes: 456, source: 'ola' }),
    set: () => {}, setHoursState: () => {}, setLegState: () => {},
    setV: (update: (v: typeof values) => typeof values) => { values = update(values) }, v: { openTime: '' },
  })
  await pick({ name: 'Visit', kind: 'place', latitude: to.lat, longitude: to.lng })
  expect(values).toMatchObject({ legDistanceKm: 0, legTravelMinutes: 0,
    transportCostInrTotal: Math.round(estimate.distanceKm * 9), arrivalTime: addMinutesToClock(480, estimate.durationMinutes) })
})

it('does not send live measurements to sharing or offline packs', () => {
  const workspace = source('pages/TripWorkspace.tsx')
  expect(workspace).not.toMatch(/<(SaveTripPack|ShareTab)[^>]*=\{legCorrections\}/)
  const share = source('pages/trip/ShareTab.tsx')
  expect(share).not.toContain('legCorrections')
  expect(share).toContain('publishablePlannedKm(computeTotals(trip).totalDistanceKm)')
  expect(share).toContain('downloadTripIcs(trip)')
  expect(share).toContain('<PrintExport trip={trip} variant="row" />')
})

it('preserves typed leg values, including a zero fare, through a new road preview', async () => {
  const manual = { legDistanceKm: 42, legTravelMinutes: 25, transportCostInrTotal: 0, arrivalTime: '09:13' }
  let values = { ...manual, departTime: '08:00' }
  const pick = handler(editor, 'onPlacePicked', {
    open: true, placeRequest: { current: 0 }, invalidatePlaceRequest: () => {},
    manualLegFields: { current: new Set(Object.keys(manual)) },
    legContext: { fromPoint: { lat: 10, lng: 77 }, transportMode: 'car', dayStart: '08:00' },
    groundAssumptions, hmToMinutes, addMinutesToClock, estimateRoadLegs,
    roadLegBetween: async () => ({ distanceKm: 987, durationMinutes: 456, source: 'ola' }),
    set: () => {}, setHoursState: () => {}, setLegState: () => {},
    setV: (update: (v: typeof values) => typeof values) => { values = update(values) }, v: { ...values, openTime: '' },
  })
  await pick({ name: 'Visit', kind: 'place', latitude: 10.2, longitude: 77.2 })
  expect(values).toMatchObject(manual)
})
