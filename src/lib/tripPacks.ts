import type { Trip } from '../data/types'

const PREFIX = 'yatraflow-trip-packs:'
export const PACKS_PATH = '/trips/offline'
export const packPath = (tripId: string): `/${string}` => `${PACKS_PATH}/${encodeURIComponent(tripId)}`

type Stop = { title: string; location: string; arrive: string; depart: string }
type Day = { title: string; number: number; startsAt: string; stops: Stop[] }
export type TripPack = {
  version: 1
  ownerId: string
  tripId: string
  title: string
  route: string[]
  savedAt: number
  startDate: string
  budget: number | null
  days: Day[]
  partial: boolean
}

type ClockRows = { startsAt: string; activeStops: { title: string; locationName: string }[]; arrivalTimes: string[]; departures: string[] }

/** Project only the itinerary fields that the reader uses. No member, account,
 * payment, invite, map or collaboration data goes into the pack. */
export function buildTripPack(trip: Pick<Trip, 'id' | 'name' | 'startLocation' | 'destinations' | 'startDate' | 'members' | 'days'>, ownerId: string, clocks: (day: Trip['days'][number]) => ClockRows, budget: number, savedAt = Date.now()): TripPack | null {
  if (!trip.members?.some(member => member.userId === ownerId && member.role === 'owner')) return null
  const visible = trip.days.filter(day => !day.locked)
  const days = [...visible].sort((a, b) => a.index - b.index).map(day => {
    const schedule = clocks(day)
    return {
      number: day.index + 1,
      title: day.title || `Day ${day.index + 1}`,
      startsAt: schedule.startsAt,
      stops: schedule.activeStops.map((stop, index) => ({
        title: stop.title, location: stop.locationName || '',
        arrive: schedule.arrivalTimes[index] || '', depart: schedule.departures[index] || '',
      })),
    }
  })
  return {
    version: 1, ownerId, tripId: trip.id, title: trip.name,
    route: [trip.startLocation, ...trip.destinations].filter(Boolean),
    savedAt, startDate: trip.startDate,
    budget: visible.length === trip.days.length && Number.isFinite(budget) ? budget : null,
    days, partial: visible.length !== trip.days.length,
  }
}

type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type PackRead = { status: 'ready'; packs: TripPack[] } | { status: 'failed'; packs: [] }

const isText = (value: unknown) => typeof value === 'string'
function isPack(value: unknown, ownerId: string): value is TripPack {
  if (!value || typeof value !== 'object') return false
  const p = value as TripPack
  return p.version === 1 && p.ownerId === ownerId && isText(p.tripId) && isText(p.title)
    && Number.isFinite(p.savedAt) && p.savedAt > 0 && p.savedAt <= 8.64e15 && isText(p.startDate)
    && Array.isArray(p.route) && p.route.every(isText)
    && (p.budget === null || Number.isFinite(p.budget)) && typeof p.partial === 'boolean'
    && Array.isArray(p.days) && p.days.every(d => d && Number.isInteger(d.number) && isText(d.title)
      && isText(d.startsAt) && Array.isArray(d.stops) && d.stops.every(s => s
        && [s.title, s.location, s.arrive, s.depart].every(isText)))
}

export function readTripPacks(ownerId: string, storage?: StoragePort): PackRead {
  try {
    const bytes = (storage ?? localStorage).getItem(PREFIX + ownerId)
    if (bytes === null) return { status: 'ready', packs: [] }
    const data: unknown = JSON.parse(bytes)
    if (!Array.isArray(data) || !data.every(p => isPack(p, ownerId))) return { status: 'failed', packs: [] }
    return { status: 'ready', packs: data }
  } catch { return { status: 'failed', packs: [] } }
}

/** Replace only this trip. A failed write leaves the previous copy in place. */
export function saveTripPack(ownerId: string, pack: TripPack, storage?: StoragePort): boolean {
  try {
    if (!isPack(pack, ownerId)) return false
    const port = storage ?? localStorage
    const current = readTripPacks(ownerId, port)
    if (current.status !== 'ready') return false
    port.setItem(PREFIX + ownerId, JSON.stringify([pack, ...current.packs.filter(p => p.tripId !== pack.tripId)]))
    return true
  } catch { return false }
}

export function removeTripPack(ownerId: string, tripId: string, storage?: StoragePort): boolean {
  try {
    const port = storage ?? localStorage
    const current = readTripPacks(ownerId, port)
    if (current.status !== 'ready') return false
    const packs = current.packs.filter(p => p.tripId !== tripId)
    if (packs.length === current.packs.length) return true
    if (packs.length === 0) port.removeItem(PREFIX + ownerId)
    else port.setItem(PREFIX + ownerId, JSON.stringify(packs))
    return true
  } catch { return false }
}

export function clearTripPacks(ownerId: string, storage?: StoragePort): void {
  try { (storage ?? localStorage).removeItem(PREFIX + ownerId) } catch { /* Storage is not available. */ }
}

export function subscribeConnection(update: () => void): () => void {
  window.addEventListener('online', update)
  window.addEventListener('offline', update)
  return () => {
    window.removeEventListener('online', update)
    window.removeEventListener('offline', update)
  }
}
export const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false
export const serverOnline = () => true

/** Check the cached shell and its startup files before saving. A
 * controller alone is not enough after a deploy or a cache eviction. */
export async function browserSupportsOfflinePack(): Promise<boolean> {
  try {
    if (!navigator.serviceWorker?.controller) return false
    const response = await caches.match('/app.html')
    if (!response?.ok) return false
    const shell = new DOMParser().parseFromString(await response.text(), 'text/html')
    const entries = 'script[type="module"][src], link[rel="modulepreload"][href], link[rel="stylesheet"][href]'
    const urls = (doc: Document, selector: string) => Array.from(doc.querySelectorAll(selector), el => el.getAttribute('src') ?? el.getAttribute('href') ?? '')
      .map(raw => new URL(raw, location.origin))
      .filter(url => url.origin === location.origin && url.pathname.startsWith('/assets/'))
      .map(url => url.href)
    const startup = urls(shell, entries)
    const currentScripts = urls(document, 'script[type="module"][src]')
    return currentScripts.length > 0 && currentScripts.every(url => startup.includes(url))
      && (await Promise.all(startup.map(url => caches.match(url)))).every(item => item?.ok)
  } catch { return false }
}
