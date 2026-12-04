import { describe, expect, it } from 'vitest'
import { offlinePackOwner } from '../src/lib/offlinePackOwner'
import { buildTripPack, clearTripPacks, packPath, readTripPacks, removeTripPack, saveTripPack } from '../src/lib/tripPacks'

function storage() {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
  }
}

const owner = 'owner-a'
const trip = {
  id: 'ladakh', name: 'A Ladakh road trip', startLocation: 'Leh', destinations: ['Nubra'],
  startDate: '2026-12-12', inviteCode: 'not-for-device',
  days: [{ id: 'day-1', index: 0, stops: [] }],
  members: [{ userId: owner, role: 'owner' as const, joinedAt: 1 }, { userId: 'editor-b', role: 'editor' as const, joinedAt: 2 }],
}
const clocks = () => ({ startsAt: '08:00', activeStops: [{ title: 'Khardung La', locationName: 'Ladakh' }], arrivalTimes: ['10:00'], departures: ['10:30'] })
const pack = buildTripPack(trip, owner, clocks, 24800, 10)!

describe('offline trip packs', () => {
  it('keeps only a read-only plan for the owner', () => {
    expect(buildTripPack(trip, 'editor-b', clocks, 24800)).toBeNull()
    expect(JSON.stringify(pack)).not.toMatch(/members|invite|not-for-device/)
    expect(pack.days[0].stops[0]).toEqual({ title: 'Khardung La', location: 'Ladakh', arrive: '10:00', depart: '10:30' })
    expect(pack.budget).toBe(24800)
    expect(packPath('a?b')).toBe('/trips/offline/a%3Fb')
  })

  it('keeps locked days out and does not show a whole-trip budget for an incomplete copy', () => {
    const full = { ...trip, days: [...trip.days, { id: 'locked-day', index: 1, locked: true, stops: [] }] }
    const copy = buildTripPack(full, owner, day => {
      expect(day.locked).not.toBe(true)
      return clocks()
    }, 100)!
    expect(copy.partial).toBe(true)
    expect(copy.budget).toBeNull()
    expect(copy.days).toHaveLength(1)
  })

  it('replaces only this trip, removes only local data, and clears by account', () => {
    const disk = storage()
    expect(saveTripPack(owner, pack, disk)).toBe(true)
    expect(saveTripPack(owner, { ...pack, tripId: 'goa' }, disk)).toBe(true)
    expect(saveTripPack(owner, { ...pack, title: 'Updated' }, disk)).toBe(true)
    expect(saveTripPack('owner-b', pack, disk)).toBe(false)
    expect(saveTripPack('owner-b', { ...pack, ownerId: 'owner-b' }, disk)).toBe(true)
    expect(readTripPacks(owner, disk).packs.map(p => p.title)).toEqual(['Updated', pack.title])
    expect(removeTripPack(owner, 'goa', disk)).toBe(true)
    expect(readTripPacks(owner, disk).packs).toHaveLength(1)
    clearTripPacks(owner, disk)
    expect(readTripPacks(owner, disk)).toEqual({ status: 'ready', packs: [] })
    expect(readTripPacks('owner-b', disk).packs).toHaveLength(1)
  })

  it('does not confuse storage failure with missing data or discard a saved copy on quota failure', () => {
    const disk = storage()
    saveTripPack(owner, pack, disk)
    expect(saveTripPack(owner, { ...pack, title: 'New title' }, { ...disk, setItem: () => { throw new Error('quota') } })).toBe(false)
    expect(readTripPacks(owner, disk).packs).toEqual([pack])
    const [key] = disk.data.keys()
    for (const bad of ['invalid JSON', JSON.stringify([{ ...pack, ownerId: 'wrong' }]), JSON.stringify([{ ...pack, days: [null] }])]) {
      disk.data.set(key, bad)
      expect(readTripPacks(owner, disk)).toEqual({ status: 'failed', packs: [] })
      expect(saveTripPack(owner, pack, disk)).toBe(false)
    }
  })
})

describe('offline pack owner fallback', () => {
  it('selects only the account correlated to the existing local session, even after token expiry', () => {
    const encode = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
    const jwt = `header.${encode({ sub: owner, session_id: '4316c990-c3e1-4e52-b8e5-8a52a586c0a3', exp: 1 })}.sig`
    const session = { access_token: jwt, user: { id: owner }, expires_at: 1 }
    const read = (value: unknown) => offlinePackOwner({ getItem: () => JSON.stringify(value) }, 'session')
    expect(read(session)).toBe(owner)
    expect(read({ ...session, user: { id: 'other' } })).toBeNull()
    expect(read(null)).toBeNull()
    expect(read({ ...session, access_token: 'bad' })).toBeNull()
  })
})
