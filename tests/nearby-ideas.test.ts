import { afterEach, describe, expect, it, vi } from 'vitest'
import { NearbyIdeas, showsNearbyIdeas } from '../src/lib/nearbyIdeas'
import { hasUserPlannedStop } from '../src/lib/dayCards'

const query = { anchor: { lat: 15, lng: 74 }, includeFuel: true, categoryBias: { museum: 1 } }
const hits = [{ id: 1, name: 'Fort', latitude: 15, longitude: 74, kind: 'poi' as const }]
afterEach(() => { vi.useRealTimers() })

describe('nearby chips', () => {
  it('keeps automatic and rejected rows unplanned without requesting invisible chips', () => {
    for (const rows of [[{ auto: true }], [{ status: 'rejected' }]]) {
      expect(hasUserPlannedStop(rows)).toBe(false)
      expect(showsNearbyIdeas(rows.length)).toBe(false)
    }
    expect(showsNearbyIdeas(0)).toBe(true)
  })

  it('shares pending and fresh results across a collapse, re-open or identical day', async () => {
    vi.useFakeTimers()
    const search = vi.fn(async () => hits)
    const session = new NearbyIdeas()
    const first = session.load(query, search)
    expect(session.load({ ...query }, search)).toBe(first)
    await first
    await session.load(query, search)
    expect(search).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(300_000)
    await session.load(query, search)
    await session.load({ ...query, includeFuel: false }, search)
    await session.load({ ...query, anchor: { ...query.anchor, lat: 16 } }, search)
    await session.load({ ...query, categoryBias: { museum: 0 } }, search)
    await new NearbyIdeas().load(query, search)
    expect(search).toHaveBeenCalledTimes(6)
  })

  it('retries failures, reuses empty results briefly, and limits chips to three', async () => {
    vi.useFakeTimers()
    const search = vi.fn(async () => Array(4).fill(hits[0]))
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([])
    const session = new NearbyIdeas()
    await expect(session.load(query, search)).rejects.toThrow('offline')
    await expect(session.load(query, search)).resolves.toEqual([])
    await expect(session.load(query, search)).resolves.toEqual([])
    vi.advanceTimersByTime(20_000)
    await expect(session.load(query, search)).resolves.toHaveLength(3)
    expect(search).toHaveBeenCalledTimes(3)
  })
})
