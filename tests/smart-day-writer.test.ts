import { describe, expect, it, vi } from 'vitest'
import { seedData } from '../src/data/seed'
import type { JourneyRow } from '../src/lib/journeyProjection'
import { placeKeysOf } from '../src/lib/placeIdentity'
import type { PlaceHit } from '../src/lib/providers/hits'
import { createWriterOperationGate } from '../src/pages/trip/map/writerOperationGate'
import type { WriterApplyChange } from '../src/pages/trip/map/mapWriterActions'
import { createTimelineWriterController } from '../src/pages/trip/timeline/timelineWriterController'
import type { TimelineProjectedWriterConfig } from '../src/pages/trip/timeline/timelineProjectedWriter'
import { runTimelineProjectedRetry } from '../src/pages/trip/timeline/timelineWriterRunner'
import { createSmartDayProjection, runTimelineSmartDay } from '../src/pages/trip/timeline/smartDayWriter'

function row(id: string, lat: number, slotKey: JourneyRow['slotKey']): JourneyRow {
  const hit: PlaceHit = {
    id, name: id, latitude: lat, longitude: 76.3, kind: 'poi',
    source: 'google', placeId: id, category: slotKey ? 'food' : 'viewpoint',
  }
  return {
    key: id, tripId: 'trip', dayId: 'day', dayIndex: 0, lens: 'drive',
    purpose: slotKey ? 'meal' : 'sight', slotRef: slotKey ? { tripId: 'trip', dayId: 'day', key: slotKey } : null,
    slotKey, stopId: null, hit, placeKeys: placeKeysOf(hit), origin: slotKey ? 'engine' : 'drive',
    detourMin: 5, detourKm: 2, budgetSharePct: 10, visitMin: null, bufferMin: null,
    netAddedMin: null, arriveMin: null, arriveLabel: null, arriveSource: 'candidate',
    windowMin: null, inWindow: null, reason: null, source: hit.source!, freshness: 'live',
    vote: null, actions: { preview: true, add: true, shortlist: true, vote: false, navigate: true },
  }
}

function workspace() {
  const trip = structuredClone(seedData.trips[0])
  trip.id = 'trip'
  trip.days = [{ id: 'day', index: 0, title: 'On the way', stops: [] }]
  const rows = [row('Cafe', 10.35, 'lunch'), row('View', 10.2, null)]
  let saved = trip
  let staged = structuredClone(trip)
  const applyChange = vi.fn<WriterApplyChange>(mutate => {
    staged = structuredClone(saved)
    mutate(staged)
  })
  const onAcknowledged = vi.fn()
  const resolvePick = vi.fn(async (hit: PlaceHit): Promise<PlaceHit | null> => hit)
  const config: TimelineProjectedWriterConfig = {
    trip, resolvePick, applyChange, currentTrip: () => saved, onAcknowledged,
    road: { road: { routeKey: 'route' }, routeKmOf: latitude => latitude * 10 },
    gate: createWriterOperationGate(),
  }
  const controller = createTimelineWriterController()
  controller.setCurrentIdentity({ tripId: 'trip', identityGeneration: 1 })
  const project = createSmartDayProjection(config)
  const preview = project(rows, 0)!
  const stage = () => runTimelineSmartDay({ controller, config, dayIndex: 0, rows, preview })
  return {
    trip, rows, project, preview, stage, config, controller, resolvePick, applyChange, onAcknowledged,
    draft: () => staged.days[0].stops,
    keep: () => {
      saved = staged
      applyChange.mock.calls.at(-1)![3]?.({ kind: 'acknowledged', revision: 'r3', writeVersion: 3 })
    },
  }
}

describe('Smart day uses one reviewed batch', () => {
  it('prices the exact stops in road order, allocates no real IDs and waits for Keep', async () => {
    const h = workspace()
    const expected = h.preview.proposedTrip.days[0].stops
    expect(expected.map(stop => stop.title)).toEqual(['View', 'Cafe'])
    expect(expected.map(stop => stop.notes)).toEqual(['', ''])
    expect(h.preview.stopIds).toEqual(expected.map(stop => stop.id).reverse())
    expect(h.trip.days[0].stops).toHaveLength(0)
    expect(h.resolvePick).not.toHaveBeenCalled()
    expect(h.applyChange).not.toHaveBeenCalled()
    expect(await Promise.all([h.stage(), h.stage()])).toEqual([true, false])
    expect(h.applyChange).toHaveBeenCalledOnce()
    expect(h.resolvePick).toHaveBeenCalledTimes(2)
    expect(h.draft().map(stop => stop.id)).not.toEqual(h.preview.stopIds)
    expect(h.draft().map((stop, i) => ({ ...stop, id: expected[i].id }))).toEqual(expected)
    expect(h.onAcknowledged).not.toHaveBeenCalled()
    h.keep()
    expect(h.onAcknowledged).toHaveBeenCalledOnce()
    expect(h.onAcknowledged.mock.calls[0][0].placed).toHaveLength(2)
  })

  it('drops a pending preview when the planner closes and releases the writer', async () => {
    const h = workspace()
    const request = new AbortController()
    const result = runTimelineSmartDay({ ...h, dayIndex: 0, signal: request.signal })
    expect(h.resolvePick).toHaveBeenCalled()
    request.abort()
    expect(await result).toBe(false)
    expect(h.applyChange).not.toHaveBeenCalled()
    expect(h.controller.getSnapshot().busy).toBe(false)
    expect(await h.stage()).toBe(true)
  })

  it('refuses empty, duplicate, blocked, foreign, mismatched and unmeasured picks as a unit', () => {
    const h = workspace()
    const [first, second] = h.rows
    expect(h.project([], 0)).toBeNull()
    expect(h.project([{ ...first, slotRef: null }], 0)).toBeNull()
    expect(h.project([{ ...first, freshness: 'stale' }], 0)).toBeNull()
    expect(h.project([first, row('Extra', 10.5, 'lunch')], 0)).toBeNull()
    expect(h.project([first, row('Cafe', 10.35, null)], 0)).toBeNull()
    expect(h.project([first, { ...second, tripId: 'other' }], 0)).toBeNull()
    expect(h.project([first, { ...second, dayId: 'other' }], 0)).toBeNull()
    expect(h.project([first, { ...second, actions: { ...second.actions, add: false } }], 0)).toBeNull()
    expect(h.project([first, { ...second, stopId: 'already-here' }], 0)).toBeNull()
    expect(h.project([first, row('Invalid', 0, null)], 0)).toBeNull()
    expect(createSmartDayProjection({ ...h.config, road: { road: null, routeKmOf: () => null } })(h.rows, 0)).toBeNull()
  })

  it.each(['hours', 'point', 'category', 'missing'] as const)('declines the whole changed batch for %s and releases the gate', async change => {
    const h = workspace()
    const hit = h.rows[1].hit
    h.resolvePick.mockResolvedValueOnce(h.rows[0].hit).mockResolvedValueOnce(
      change === 'missing' ? null :
        change === 'hours' ? { ...hit, closeTime: '09:15' } :
          change === 'point' ? { ...hit, latitude: 10.44 } : { ...hit, category: 'hotel' },
    )
    expect(await h.stage()).toBe(false)
    expect(h.applyChange).not.toHaveBeenCalled()
    expect(h.controller.getSnapshot().error).toMatch(/Review/)
    expect(await h.stage()).toBe(true)
  })

  it('accepts a richer description when place identity and timing still agree', async () => {
    const h = workspace()
    h.resolvePick.mockResolvedValueOnce({ ...h.rows[0].hit, description: 'Cafe by the bridge' })
    expect(await h.stage()).toBe(true)
    expect(h.draft()[1].description).toBe('Cafe by the bridge')
  })

  it('refuses a change in the reviewed detour or slot time before resolving', async () => {
    const h = workspace()
    h.rows[0].windowMin = [720, 900]
    h.rows[1].detourMin = 40
    expect(await h.stage()).toBe(false)
    expect(h.resolvePick).not.toHaveBeenCalled()
  })

  it('refuses a proposal against a changed budget even with the same stop chain', async () => {
    const h = workspace()
    h.trip.budgetPerPersonInr = 1
    expect(await h.stage()).toBe(false)
    expect(h.resolvePick).not.toHaveBeenCalled()
  })

  it.each(['trip', 'preview', 'owner'] as const)('rechecks %s after the last provider await', async change => {
    const h = workspace()
    h.resolvePick.mockResolvedValueOnce(h.rows[0].hit).mockImplementationOnce(async hit => {
      if (change === 'trip') h.trip.days[0].startTime = '18:00'
      if (change === 'preview') h.config.canStageSmartDay = () => false
      if (change === 'owner') h.controller.setCurrentIdentity({ tripId: 'trip', identityGeneration: 2 })
      return hit
    })
    expect(await h.stage()).toBe(false)
    expect(h.applyChange).not.toHaveBeenCalled()
  })

  it('reuses both pending IDs on an uncertain retry and never resolves the picks twice', async () => {
    const h = workspace()
    expect(await h.stage()).toBe(true)
    const ids = h.draft().map(stop => stop.id)
    h.applyChange.mock.calls[0][4]?.onUncertain?.()
    expect(h.controller.currentTicket()?.intent).toBe('batch')
    expect(await h.stage()).toBe(false)
    await runTimelineProjectedRetry(h)
    expect(h.applyChange).toHaveBeenCalledTimes(2)
    expect(h.draft().map(stop => stop.id)).toEqual(ids)
    expect(h.resolvePick).toHaveBeenCalledTimes(2)
    h.keep()
    expect(h.controller.currentTicket()).toBeNull()
    expect(h.controller.hasUnresolved()).toBe(false)
  })
})
