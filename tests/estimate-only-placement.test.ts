// ============ Placement on an estimate-only road (#791) ============
// The app ships with road measurement off. These tests run that real setting:
// nothing here mocks the road policy, the grade, the binding, the writers, the
// planner or the store. The real TripWorkspace and the real MapTab render, and
// the captured production handlers run. Only the provider lookup, the Supabase
// transport, the toasts and the child surfaces that do not place stops are stubs.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement, useRef } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { prerender } from 'react-dom/static.edge'
import type { ItineraryStop, Trip, TripDecision } from '../src/data/types'
import type { DaySlot } from '../src/lib/daySlots'
import type { PlaceHit } from '../src/lib/providers/hits'
import type { WriterApplyChange, WriterReceipt } from '../src/pages/trip/map/mapWriterActions'

const seen = vi.hoisted(() => ({
  toasts: [] as string[],
  timeline: null as null | Record<string, unknown>,
  group: null as null | Record<string, unknown>,
  writers: null as unknown,
  writerDeps: null as unknown,
  shortlist: null as unknown,
  edit: null as unknown,
  applyChange: null as unknown,
}))

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: false,
  supabase: {
    rpc: async () => ({ data: null, error: { code: 'TEST', message: 'transport stub' } }),
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  },
}))
vi.mock('../src/components/ui', async original => ({
  ...await original<typeof import('../src/components/ui')>(),
  toast: (message: string) => { seen.toasts.push(message) },
  undoToast: (message: string) => { seen.toasts.push(message) },
}))
// These two tabs only receive the workspace road. Capture what they are given.
vi.mock('../src/pages/trip/TimelineTab', () => ({
  TimelineTab: (props: Record<string, unknown>) => { seen.timeline = props; return null },
}))
vi.mock('../src/pages/trip/GroupInputTab', () => ({
  GroupInputTab: (props: Record<string, unknown>) => { seen.group = props; return null },
}))
// The map canvas needs WebGL. It draws only and places nothing.
vi.mock('../src/components/TripMap', () => ({ TripMap: () => null }))
// Each wrapper calls the real hook and keeps the real handlers it returned.
vi.mock('../src/pages/trip/map/useMapWriters', async original => {
  const real = await original<typeof import('../src/pages/trip/map/useMapWriters')>()
  return { ...real, useMapWriters: (deps: Parameters<typeof real.useMapWriters>[0]) => {
    const live = {
      ...deps, resolvePick: async (hit: PlaceHit) => hit, operationGate: createWriterOperationGate(),
      applyChange: (seen.applyChange ?? deps.applyChange) as typeof deps.applyChange,
    }
    seen.writerDeps = live
    return seen.writers = real.useMapWriters(live)
  } }
})
vi.mock('../src/pages/trip/map/useShortlist', async original => {
  const real = await original<typeof import('../src/pages/trip/map/useShortlist')>()
  return { ...real, useShortlist: (deps: Parameters<typeof real.useShortlist>[0]) => {
    seen.shortlist = deps
    return real.useShortlist(deps)
  } }
})
vi.mock('../src/pages/trip/map/useMapEdit', async original => {
  const real = await original<typeof import('../src/pages/trip/map/useMapEdit')>()
  return { ...real, useMapEdit: (deps: Parameters<typeof real.useMapEdit>[0]) => {
    seen.edit = deps
    return real.useMapEdit(deps)
  } }
})

import { TripWorkspace } from '../src/pages/TripWorkspace'
import { getSnapshot, tripById } from '../src/store/store'
import { appRoadMeasurementEnabled } from '../src/lib/appRoadPolicy'
import { useMapWriters } from '../src/pages/trip/map/useMapWriters'
import { useShortlist } from '../src/pages/trip/map/useShortlist'
import { useMapEdit } from '../src/pages/trip/map/useMapEdit'
import { detailAddPreview, detailPreviewView } from '../src/pages/trip/map/detailPreview'
import { moveToDayRequest } from '../src/pages/trip/map/editing/stopEdit'
import { mapManualSlotStore } from '../src/pages/trip/map/manualSlotContexts'
import { placementRoadFacts, placementRoadView } from '../src/pages/trip/map/mapTabPipeline'
import { createWriterOperationGate } from '../src/pages/trip/map/writerOperationGate'
import { planDecisionResolution, type SlotResolutionContext } from '../src/pages/trip/slotResolutionAdapter'
import { createSmartDayProjection } from '../src/pages/trip/timeline/smartDayWriter'
import { timelineAddUnavailableCopy, type TimelineAddAvailability } from '../src/pages/trip/timeline/timelineAddAvailability'
import { stageProjectedRow, type TimelineProjectedWriterConfig } from '../src/pages/trip/timeline/timelineProjectedWriter'
import { rowFor } from './helpers/timelineWorkspaceHarness'

const OWNER = 'owner-791'
const TRIP_ID = 'trip-791'

function stop(id: string, title: string, lat: number, lng: number, orderInDay: number): ItineraryStop {
  return {
    id, title, category: 'sightseeing', locationName: title, lat, lng, visitMinutes: 30,
    entryFeeInrPerPerson: 0, transportCostInrTotal: 0, priority: 'nice-to-have', status: 'confirmed', orderInDay,
  }
}

function makeTrip(over: Partial<Trip> = {}): Trip {
  return {
    id: TRIP_ID, name: 'Estimate trip', startLocation: 'Kochi', destinations: ['Madurai'],
    startDate: '2027-02-01', endDate: '2027-02-02', travellers: 2, transportMode: 'car',
    budgetPerPersonInr: 9000, travelStyle: 'balanced', fixedCommitments: [],
    startLocationCoords: { lat: 10, lng: 76 }, destinationCoords: [{ lat: 10, lng: 78 }],
    days: [
      { id: 'day-a', index: 0, title: 'Day 1', stops: [stop('a1', 'First', 10, 76.2, 1), stop('a2', 'Second', 10, 76.8, 2)] },
      { id: 'day-b', index: 1, title: 'Day 2', stops: [stop('b1', 'Third', 10, 77.2, 1), stop('b2', 'Fourth', 10, 77.8, 2)] },
    ],
    expenses: [], members: [{ userId: OWNER, role: 'organizer', joinedAt: 1 }],
    coverEmoji: '🧭', visibility: 'private', ownerId: OWNER,
    createdAt: 1, updatedAt: 1, writeVersion: 7, roundTrip: false, ...over,
  } as Trip
}

/** A place about 6 km off the line, between the first and the second stop. */
const CAFE: PlaceHit = {
  id: 'cafe-791', name: 'Between Cafe', latitude: 10.05, longitude: 76.5,
  kind: 'poi', category: 'food', placeId: 'P-791', source: 'google',
}

function seed(trip: Trip) {
  const db = getSnapshot()
  db.sessionUserId = OWNER
  db.trips = [trip]
  db.decisions = []
  db.users = [{ kind: 'private', id: OWNER, email: 'owner@example.test', profile: { name: 'Test Owner', avatar: '🧭' }, createdAt: 1 } as unknown as (typeof db.users)[number]]
}

/** Render the real workspace and wait for its lazy tab. */
async function renderWorkspace(tab: string): Promise<string> {
  const { prelude } = await prerender(createElement(TripWorkspace, { tripId: TRIP_ID, initialTab: tab, onNavigate: () => {} }))
  return new Response(prelude).text()
}

beforeEach(() => {
  seen.toasts.length = 0
  mapManualSlotStore.clear()
  seen.timeline = seen.group = null
  seen.writers = seen.shortlist = seen.edit = null
  seed(makeTrip())
})

/** Run each staged mutator on a copy, as the workspace preview does. */
function collector() {
  const staged: Array<{ proposed: Trip; keep: () => void }> = []
  const applyChange: WriterApplyChange = (mutator, _kind, _day, onKept) => {
    const proposed = structuredClone(tripById(TRIP_ID)!)
    mutator(proposed)
    const receipt: WriterReceipt = { kind: 'acknowledged', revision: 'r8', writeVersion: 8 }
    staged.push({ proposed, keep: () => {
      getSnapshot().trips = [{ ...proposed, writeVersion: 8 }]
      onKept?.(receipt)
    } })
  }
  return { staged, applyChange }
}

const titles = (trip: Trip, day: number) => trip.days[day].stops.map(s => s.title)

/** Render the Map tab and give the real writer hooks a visible apply. */
async function openMap() {
  const sink = collector()
  seen.applyChange = sink.applyChange
  const html = await renderWorkspace('map')
  return {
    ...sink, html,
    writers: seen.writers as ReturnType<typeof useMapWriters>,
    writerDeps: seen.writerDeps as Parameters<typeof useMapWriters>[0],
    shortlistDeps: seen.shortlist as Parameters<typeof useShortlist>[0],
    editDeps: seen.edit as Parameters<typeof useMapEdit>[0],
  }
}

/** Mount one real hook and return its last value. `act` runs once in render. */
function mount<T>(use: () => T, act?: (api: T) => void): T {
  let api: T | undefined
  function Probe() {
    const ran = useRef(false)
    api = use()
    if (act && !ran.current) { ran.current = true; act(api) }
    return null
  }
  renderToStaticMarkup(createElement(Probe))
  return api as T
}

/** The estimate evidence must never reach the saved trip as a measurement. */
function expectNoRoadClaim(trip: Trip) {
  const saved = JSON.stringify(trip)
  expect(saved).not.toMatch(/measured|routeKey|offRouteKm|cumKm|"estimate"/i)
}

describe('the shipped road setting', () => {
  it('is estimates only, so these tests run what the app runs', () => {
    expect(appRoadMeasurementEnabled()).toBe(false)
  })
})

describe('Map', () => {
  it('orders train stops by the pins even when Ola is on for road trips', async () => {
    vi.stubEnv('VITE_OLA_ROUTES', 'on')
    try {
      seed(makeTrip({ transportMode: 'train' }))
      const map = await openMap()
      expect(map.shortlistDeps.roadEstimated).toBe(true)
      expect(map.shortlistDeps.roadMeasured).toBe(false)
      await map.writers.addPoiToDay(CAFE, 0)
      expect(titles(map.staged[0].proposed, 0)).toEqual(['First', 'Between Cafe', 'Second'])
      expectNoRoadClaim(map.staged[0].proposed)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('adds a suggested place between its neighbours, not at the end of the day', async () => {
    const map = await openMap()
    await map.writers.addPoiToDay(CAFE, 0)
    expect(map.staged).toHaveLength(1)
    expect(titles(map.staged[0].proposed, 0)).toEqual(['First', 'Between Cafe', 'Second'])
    expect(titles(map.staged[0].proposed, 1)).toEqual(['Third', 'Fourth'])
    expectNoRoadClaim(map.staged[0].proposed)
  })

  it('keeps the estimate marked: the grade is estimated and never measured', async () => {
    const map = await openMap()
    expect(map.shortlistDeps.roadMeasured).toBe(false)
    expect(map.shortlistDeps.roadEstimated).toBe(true)
    expect(map.shortlistDeps.roadBinding?.generation).toContain('"estimate"')
    expect(map.shortlistDeps.roadBinding?.generation).not.toMatch(/google|osrm|routes/)
    // No page text claims a measured road.
    expect(map.html).not.toMatch(/road measured/i)
  })

  it('saves the shortlist in road order on both days', async () => {
    const map = await openMap()
    const later: PlaceHit = { ...CAFE, id: 'later-791', placeId: 'P-792', name: 'Later View', latitude: 9.95, longitude: 77.5 }
    const deps = {
      ...map.shortlistDeps, applyChange: map.applyChange, resolvePick: async (hit: PlaceHit) => hit,
      dayForKm: (km: number | null | undefined) => km == null ? null : km < 110 ? 0 : 1,
    }
    const kmOf = map.shortlistDeps.routeKmOf
    const api = mount(() => useShortlist(deps), list => {
      for (const hit of [later, CAFE]) list.toggleShortlist({ ...hit, cumKm: kmOf(hit.latitude, hit.longitude) ?? undefined })
    })
    expect(api.trayShortlist).toHaveLength(2)
    await api.addShortlisted()
    expect(map.staged).toHaveLength(1)
    expect(titles(map.staged[0].proposed, 0)).toEqual(['First', 'Between Cafe', 'Second'])
    expect(titles(map.staged[0].proposed, 1)).toEqual(['Third', 'Later View', 'Fourth'])
    expectNoRoadClaim(map.staged[0].proposed)
  })

  it('previews the add at the slot that the save uses, with a marked drive time', async () => {
    const map = await openMap()
    const edit = mount(() => useMapEdit(map.editDeps), api => api.startAdd(CAFE, 0))
    expect(edit.unknown).toBeNull()
    expect(edit.session.phase).toBe('previewing')
    if (edit.session.phase !== 'previewing') return
    expect(titles(edit.session.preview.proposedTrip, 0)).toEqual(['First', 'Between Cafe', 'Second'])

    const raw = detailAddPreview({ trip: tripById(TRIP_ID)!, dayIndex: 0, hit: CAFE, routeKmOf: map.editDeps.routeKmOf })
    expect(raw?.kind).toBe('ready')
    const line = (view: ReturnType<typeof detailPreviewView>) => view.lines.flatMap(l => l.parts.map(p => p.text)).join(' ')
    expect(line(detailPreviewView(raw!, hm => hm, true))).toContain('Drive times · Estimated')
    expect(line(detailPreviewView(raw!, hm => hm))).not.toContain('Drive times · Estimated')
  })

  it('moves a stop to another day at its place on the way', async () => {
    const trip = makeTrip()
    trip.days[1].stops[0] = stop('b1', 'Third', 10, 76.5, 1)
    seed(trip)
    const map = await openMap()
    const result = moveToDayRequest(trip, 'b1', 0, s => map.editDeps.routeKmOf(s.lat, s.lng))
    expect(result.kind).toBe('ok')
    if (result.kind !== 'ok') return
    const proposed = structuredClone(trip)
    result.request.mutate(proposed)
    expect(titles(proposed, 0)).toEqual(['First', 'Third', 'Second'])
  })

  it('fills the open day parts from chosen places', async () => {
    const map = await openMap()
    // A corridor scan fills the day parts in the browser. Supply one open part.
    const lunch: DaySlot = {
      key: 'lunch', kind: 'meal', label: 'Lunch', state: 'empty',
      windowMin: [720, 900], windowLabel: '12:00 - 15:00', segment: null, filledStop: null,
      auto: false, drift: null, urgencyMin: null, candidates: [], reason: null,
      ref: { tripId: TRIP_ID, dayId: 'day-a', key: 'lunch' },
    }
    mapManualSlotStore.file({ tripId: TRIP_ID, dayId: 'day-a', slotKey: 'lunch' }, CAFE)
    const api = mount(() => useMapWriters({ ...map.writerDeps, activeDaySlots: [lunch] }))
    await api.fillTheDay()
    expect(map.staged).toHaveLength(1)
    expect(titles(map.staged[0].proposed, 0)).toEqual(['First', 'Between Cafe', 'Second'])
    expectNoRoadClaim(map.staged[0].proposed)
  })
})

describe('Timeline', () => {
  type Hop = NonNullable<Parameters<typeof timelineConfigOf>[0]>
  function timelineConfigOf(hop: Pick<TimelineProjectedWriterConfig, 'road' | 'currentTrip' | 'onAcknowledged'>, applyChange: WriterApplyChange): TimelineProjectedWriterConfig {
    return {
      ...hop, trip: tripById(TRIP_ID)!, applyChange, resolvePick: async hit => hit,
      gate: createWriterOperationGate(),
    }
  }

  it('offers the add and places the row in road order', async () => {
    await renderWorkspace('timeline')
    expect(seen.timeline?.projectedAvailability).toEqual({ kind: 'available' })
    const hop = seen.timeline?.projectedWriter as Hop
    const sink = collector()
    const config = timelineConfigOf(hop, sink.applyChange)
    const result = await stageProjectedRow(config, rowFor(tripById(TRIP_ID)!, CAFE), 0, () => {})
    expect(result.status).toBe('staged')
    expect(titles(sink.staged[0].proposed, 0)).toEqual(['First', 'Between Cafe', 'Second'])
    expectNoRoadClaim(sink.staged[0].proposed)
  })

  it('builds the Plan my day preview in road order', async () => {
    await renderWorkspace('timeline')
    const hop = seen.timeline?.projectedWriter as Hop
    const sink = collector()
    const config = timelineConfigOf(hop, sink.applyChange)
    const rows = [rowFor(tripById(TRIP_ID)!, CAFE)]
    const preview = createSmartDayProjection(config)(rows, 0)
    expect(preview).not.toBeNull()
    expect(titles(preview!.proposedTrip, 0)).toEqual(['First', 'Between Cafe', 'Second'])
  })

  it('refuses a stale preview after the trip changed', async () => {
    await renderWorkspace('timeline')
    const hop = seen.timeline?.projectedWriter as Hop
    const sink = collector()
    const config = timelineConfigOf(hop, sink.applyChange)
    const moved = makeTrip({ writeVersion: 8 })
    moved.days[0].stops[1] = stop('a2', 'Second', 10.4, 76.9, 2)
    seed(moved)
    const result = await stageProjectedRow(config, rowFor(moved, CAFE), 0, () => {})
    expect(result.status).toBe('refused')
    expect(sink.staged).toHaveLength(0)
  })

  it('gives no net added minutes, because those read as measured', async () => {
    await renderWorkspace('timeline')
    expect((seen.timeline?.smartContext as { netAddedRoad: unknown }).netAddedRoad).toBeNull()
    expect(seen.timeline?.legCorrections).toBeUndefined()
  })
})

describe('Group vote', () => {
  const decision: TripDecision = {
    id: 'd-791', tripId: TRIP_ID, question: 'Lunch?', context: '',
    options: [
      { id: 'slot:lunch:cafe', label: 'Cafe', place: {
        title: 'Between Cafe', category: 'food', locationName: 'Cafe', lat: CAFE.latitude, lng: CAFE.longitude,
        visitMinutes: 45, dayId: 'day-a', dayIndex: 0,
      } },
      { id: 'slot:lunch:other', label: 'Other' },
    ],
    votesByUserId: { [OWNER]: 'slot:lunch:cafe' }, comments: [], status: 'open', raisedBy: OWNER, createdAt: 1,
  }

  it('places the winner before the next stop on the way', async () => {
    await renderWorkspace('group')
    const context = seen.group?.slotResolution as SlotResolutionContext
    expect(context.road?.measured?.estimated).toBe(true)
    const plan = planDecisionResolution({ trip: context.trip, decision, optionId: 'slot:lunch:cafe', road: context.road })
    expect(plan.kind).toBe('ordered')
    if (plan.kind !== 'ordered') return
    expect(plan.target.orderedPlacement).toMatchObject({ dayId: 'day-a', beforeStopId: 'a2', expectedRevision: 7 })
  })
})

describe('Plan my day labels', () => {
  it('does not promise a reset period for an unspecified search limit', () => {
    const source = readFileSync(new URL('../src/pages/trip/timeline/SmartDayPlanner.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    const notice = /status === 'quota'\) return <Notice[^>]*text="([^"]+)"/.exec(source)?.[1]
    expect(notice).toMatch(/limit/i)
    expect(notice).not.toMatch(/daily|monthly|tomorrow|midnight/i)
  })

  it('marks its times as estimates while measurement is off', () => {
    const source = readFileSync(new URL('../src/pages/trip/timeline/SmartDayPlanner.tsx', import.meta.url), 'utf8')
    expect(source).toContain("{appRoadMeasurementEnabled() ? 'Added time' : 'Est. added time'}")
    expect(source).toContain("{appRoadMeasurementEnabled() ? 'Time left' : 'Est. time left'}")
    expect(source).toContain('Drive times are straight-line estimates, not road measurements.')
  })
})

describe('trips with no road to follow', () => {
  it('still refuses a trip by air, with its own reason', async () => {
    seed(makeTrip({ transportMode: 'flight' }))
    await renderWorkspace('timeline')
    expect(seen.timeline?.projectedWriter).toBeUndefined()
    expect(seen.timeline?.projectedAvailability).toEqual({ kind: 'road-unmeasured', reason: 'air-journey' })
    const map = await openMap()
    await map.writers.addPoiToDay(CAFE, 0)
    expect(map.staged).toHaveLength(0)
    // The line must not tell the user to wait for a measurement.
    expect(seen.toasts.at(-1)).toBe('Route · Changed or unavailable · Nothing added')
  })

  it('asks for pins, not for a measurement that cannot happen', async () => {
    seed(makeTrip({
      startLocationCoords: undefined, destinationCoords: undefined,
      days: [{ id: 'day-a', index: 0, title: 'Day 1', stops: [stop('a1', 'First', 10, 76.2, 1)] }],
    }))
    await renderWorkspace('timeline')
    const availability = seen.timeline?.projectedAvailability as TimelineAddAvailability
    expect(availability).toEqual({ kind: 'road-unmeasured', reason: 'no-pins' })
    expect(timelineAddUnavailableCopy(availability)).toMatch(/^Pin at least two different places/)
    expect(timelineAddUnavailableCopy(availability)).not.toMatch(/measure/i)
  })

  it('never trusts an old measured road, or an estimate for another chain', () => {
    const trip = makeTrip()
    const other = placementRoadView(makeTrip({ destinationCoords: [{ lat: 11, lng: 78 }] }), null)
    expect(placementRoadFacts({ trip, road: other, hasLine: true })).toMatchObject({ routeKey: null, reason: 'stale-chain' })
    const old = placementRoadView(trip, {
      status: 'ok', chain: other!.chain, retry: () => {},
      legs: [{ source: 'ola', distanceKm: 1, durationMinutes: 1, geometry: [[76, 10], [78, 10]] }],
    })
    expect(old!.legs!.every(leg => leg.source === 'estimate')).toBe(true)
    expect(old!.chain!.points).toHaveLength(6)
  })
})
