import type { JourneyRow } from '../../../lib/journeyProjection'
import { isSameEntity } from '../../../lib/placeIdentity'

type WindowMinutes = readonly [number, number]

export interface WindowPick {
  row: JourneyRow
  window: WindowMinutes | null
  fits: boolean
}

export interface AlsoPickDetail {
  letter?: string | null
  reach?: string | null
  hours?: string | null
  shortlisted?: boolean
}

/** Join only the known parts of an "Also in this window" detail line. */
export function alsoPickLine(detail: AlsoPickDetail | null | undefined): string | null {
  if (detail == null) return null
  const line = [detail.shortlisted ? 'Shortlisted' : null, detail.reach, detail.hours]
    .filter((part): part is string => part != null && part.trim() !== '')
    .join(' · ')
  return line === '' ? null : line
}

function knownWindow(window: WindowMinutes | null): window is WindowMinutes {
  return window != null && Number.isFinite(window[0]) && Number.isFinite(window[1]) && window[1] > window[0]
}

/** The open card uses the add preview clock when the engine can place this pick. */
export function gapWindowPick(row: JourneyRow, previewArrival?: number | null): WindowPick {
  const window = row.windowMin
  const fits = previewArrival == null ? row.inWindow === true
    : knownWindow(window) && previewArrival >= window[0] && previewArrival <= window[1]
  return { row, window, fits }
}

/** A meal label needs a food pick and a confirmed fit in the named meal window. */
export function mealFitLabel(pick: WindowPick | null): string | null {
  if (pick == null || !pick.fits || !knownWindow(pick.window) || pick.row.hit.category !== 'food') return null
  const key = pick.row.slotKey
  return key === 'breakfast' || key === 'lunch' || key === 'dinner' ? `Fits ${key}` : null
}

/** A null result means the open place has no known window. An empty list means it has no other picks. */
export function alsoInWindow(selected: WindowPick | null, candidates: readonly WindowPick[], inScope: (row: JourneyRow) => boolean): JourneyRow[] | null {
  if (selected == null || !knownWindow(selected.window) || selected.row.dayIndex == null || selected.row.slotKey == null) return null
  const { row, window } = selected
  const others: JourneyRow[] = []
  for (const pick of candidates) {
    const candidate = pick.row
    if (!pick.fits || candidate.stopId != null || candidate.tripId !== row.tripId || candidate.dayIndex !== row.dayIndex
      || candidate.slotKey !== row.slotKey || !knownWindow(pick.window) || pick.window[0] !== window[0] || pick.window[1] !== window[1]
      || !inScope(candidate) || isSameEntity(row.hit, candidate.hit) || others.some(other => isSameEntity(other.hit, candidate.hit))) continue
    others.push(candidate)
  }
  return others
}
