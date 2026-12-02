// ============ Calendar export (.ics) ============
// The Share tab downloads timed stop events, flights, and standalone commitments.
// The event description gives the travel time into each stop.
//
// Convert India trip times to UTC so imports preserve the same instant
// in each calendar time zone.

import type { Trip } from '../data/types'
import { buildJourney, fmtDur, hmToMinutes, type LegEstimate } from './engine'
import { googleMapsStopDirectionsUrl } from './externalMaps'
import { haversineKm } from './geo'

/** Fold per RFC 5545 §3.1: content lines longer than 75 octets are split,
 *  continuation lines start with a space. An octet is a UTF-8 byte, not a
 *  code point; ₹ is one character but three octets. The walk stays per code
 *  point, so no multi-byte character or surrogate pair is ever split. The
 *  continuation space counts toward the 75. */
function foldLine(line: string): string[] {
  const utf8 = new TextEncoder()
  const octets = (s: string) => utf8.encode(s).length
  if (octets(line) <= 75) return [line]
  const out: string[] = []
  let buf = ''
  let bufBytes = 0
  for (const ch of [...line]) {
    const chBytes = octets(ch)
    if (bufBytes + chBytes > 75) {
      out.push(buf)
      buf = ' '
      bufBytes = 1
    }
    buf += ch
    bufBytes += chBytes
  }
  if (buf) out.push(buf)
  return out
}

/** Escape text values per RFC 5545 §3.3.11. */
function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n')
}

/** Format a trip date plus a day offset. UTC arithmetic keeps date math independent of the device time zone. */
export function icsDate(startDate: string, dayIndex: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return ''
  const d = new Date(`${startDate}T00:00:00Z`)
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== startDate) return ''
  d.setUTCDate(d.getUTCDate() + dayIndex)
  if (!Number.isFinite(d.getTime())) return ''
  const date = d.toISOString().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.replace(/-/g, '') : ''
}

/** Normalize a stored clock without turning an invalid value into an event. */
function clock(value: string | undefined): string | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value?.trim() ?? '')
  return match && +match[1] <= 23 && +match[2] <= 59
    ? `${match[1].padStart(2, '0')}:${match[2]}` : null
}

// YatraFlow plans trips and domestic flights in India. Its current civil time
// is UTC+05:30 throughout the year.
const INDIA_OFFSET_MINUTES = 330

function eventTime(startDate: string, dayIndex: number, minutes: number): string {
  const utcMinutes = Math.round(minutes) - INDIA_OFFSET_MINUTES
  const dayOffset = Math.floor(utcMinutes / 1440)
  const ymd = icsDate(startDate, dayIndex + dayOffset)
  if (!ymd) return ''
  const withinDay = utcMinutes - dayOffset * 1440
  const hours = String(Math.floor(withinDay / 60)).padStart(2, '0')
  const mins = String(withinDay % 60).padStart(2, '0')
  return `${ymd}T${hours}${mins}00Z`
}

const CRLF = '\r\n'

/** Build the full VCALENDAR text for a trip. */
export function buildIcs(trip: Trip, legCorrections?: Record<string, LegEstimate>): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//YatraFlow//Trip Planner//EN',
    'CALSCALE:GREGORIAN',
  ]

  const push = (l: string) => lines.push(...foldLine(l))

  const exportedCommitments = new Set<Trip['fixedCommitments'][number]>()
  for (const day of trip.days) {
    if (!icsDate(trip.startDate, day.index)) continue
    const journey = buildJourney(trip, day, legCorrections)
    const start = clock(journey.startTime)
    const origin = trip.startLocationCoords
    if (!start) continue
    const byStop = new Map<string, Trip['fixedCommitments']>()
    for (const commitment of trip.fixedCommitments) {
      if (commitment.dayIndex !== day.index || commitment.stopId == null) continue
      const id = String(commitment.stopId)
      const linked = byStop.get(id) ?? []
      linked.push(commitment)
      byStop.set(id, linked)
    }

    // Accumulate the same legs and dwell as the journey. Its displayed clocks
    // wrap at midnight and alone cannot tell us which date an event is on.
    let cursor = hmToMinutes(start) + (journey.startDayOffset ?? 0) * 1440
    for (const point of journey.points) {
      const travel = point.legIn?.durationMinutes ?? 0
      const arrival = cursor + travel
      cursor = arrival + point.dwellMinutes
      // The origin is not a scheduled stop. Airport waypoints are part of the
      // flight, but an actual destination reached by the route is a stop.
      if (point.kind === 'start' || (point.synthesized && point.kind !== 'destination')) continue

      const startsAt = eventTime(trip.startDate, day.index, arrival)
      if (!startsAt) continue
      const endsAt = eventTime(trip.startDate, day.index, cursor)
      const linked = point.synthesized ? [] : byStop.get(String(point.stop.id)) ?? []
      const description = [`Travel to this stop: ${fmtDur(travel)}`]
      // A home return and a stop at the trip's start must not add a private
      // location or an exact pin to a file that can be forwarded.
      const atOrigin = origin && haversineKm(point.lat, point.lng, origin.lat, origin.lng) < 0.1
      const isReturnPoint = journey.direction === 'return' && point.kind === 'destination'
      const mapUrl = point.stop.autoRole === 'start' || atOrigin || isReturnPoint
        ? null : googleMapsStopDirectionsUrl(point)
      if (mapUrl) description.push(`Directions: ${mapUrl}`)
      for (const commitment of linked) {
        const time = clock(commitment.time)
        if (!time) continue
        description.push(`${commitment.title}: ${time}`)
        const boarding = clock(commitment.boardingTime)
        if (boarding) description.push(`Boarding closes: ${boarding}`)
        if (commitment.notes) description.push(commitment.notes)
        exportedCommitments.add(commitment)
      }

      push('BEGIN:VEVENT')
      push(`UID:${esc(`${trip.id}-stop-${point.stop.id}@yatraflow`)}`)
      push(`DTSTAMP:${stamp}`)
      push(`DTSTART:${startsAt}`)
      if (endsAt > startsAt) push(`DTEND:${endsAt}`)
      push(`SUMMARY:${esc(`${trip.name} · ${point.synthesized ? point.title : point.stop.title}`)}`)
      if (mapUrl) {
        push(`LOCATION:${esc(point.title || point.stop.title)}`)
        push(`URL:${mapUrl}`)
      }
      push(`DESCRIPTION:${esc(description.join('\n'))}`)
      push('END:VEVENT')
    }
  }

  for (const fc of trip.fixedCommitments) {
    if (exportedCommitments.has(fc)) continue
    const time = clock(fc.time)
    if (!time) continue
    const minutes = hmToMinutes(time)
    const start = eventTime(trip.startDate, fc.dayIndex, minutes)
    if (!start) continue
    const end = eventTime(trip.startDate, fc.dayIndex, minutes + 60)
    push('BEGIN:VEVENT')
    push(`UID:${esc(`${trip.id}-fc-${fc.id}@yatraflow`)}`)
    push(`DTSTAMP:${stamp}`)
    push(`DTSTART:${start}`)
    if (end) push(`DTEND:${end}`)
    push(`SUMMARY:${esc(`${fc.type.replace('-', ' ')} · ${fc.title}`)}`)
    if (fc.notes) push(`DESCRIPTION:${esc(fc.notes)}`)
    push('END:VEVENT')
  }

  for (const flight of trip.flights ?? []) {
    if (!trip.days.some(d => d.index === flight.dayIndex)) continue
    const dep = clock(flight.departAt)
    const arr = clock(flight.arriveAt)
    if (!dep) continue
    const depMinutes = hmToMinutes(dep)
    const startsAt = eventTime(trip.startDate, flight.dayIndex, depMinutes)
    if (!startsAt) continue
    const arrMinutes = arr ? hmToMinutes(arr) : null
    const endsAt = arrMinutes == null ? '' : eventTime(
      trip.startDate, flight.dayIndex, arrMinutes + (arrMinutes <= depMinutes ? 1440 : 0),
    )
    push('BEGIN:VEVENT')
    push(`UID:${esc(`${trip.id}-flight-${flight.id}@yatraflow`)}`)
    push(`DTSTAMP:${stamp}`)
    push(`DTSTART:${startsAt}`)
    if (endsAt) push(`DTEND:${endsAt}`)
    push(`SUMMARY:${esc(`Flight ${flight.flightNumber ?? ''} · ${flight.fromAirport} → ${flight.toAirport}`)}`)
    push(`LOCATION:${esc(flight.fromAirport)}`)
    const description = [flight.airline, flight.notes].filter(Boolean).join('\n')
    if (description) push(`DESCRIPTION:${esc(description)}`)
    push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return lines.join(CRLF) + CRLF
}

/** Download helper — Blob + object URL, mirroring snapshot's downloadTripJson. */
export function downloadTripIcs(trip: Trip, legCorrections?: Record<string, LegEstimate>): void {
  const ics = buildIcs(trip, legCorrections)
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${trip.name.replace(/[^\w-]+/g, '_') || 'trip'}_yatraflow.ics`
  a.click()
  URL.revokeObjectURL(url)
}
