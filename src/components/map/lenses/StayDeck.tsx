// Presentational stay deck. It draws lens data and calls callbacks.
// It reads no store, no map and no provider. The caller supplies every value.
import { useState } from 'react'
import { STAY_RINGS, stayPickStartMin, type StayPick, type StayPicksResult, type StayWindow } from '../../../pages/trip/map/stayLens'
import type { LensPhase } from '../../../lib/mapLensContracts'
import type { PlaceHit } from '../../../lib/geocode'
import { clockHM } from '../../../lib/clockOverlay'
import { formatHM, useTimeFormat, type TimeFormat } from '../../../lib/timefmt'
import { Car, Footprints } from 'lucide-react'
import { CatIcon } from '../../icons'
import { LensDeckHeader } from './LensDeckHeader'
import { LensPhaseNote } from './LensPhaseNote'
import { LensPlaceCard, selectedCardIndex, type LensCostCell } from './LensPlaceCard'
import { pickFactChips } from '../placeCardFacts'

export const STAY_PHASE_TEXT: Record<LensPhase, string> = {
  unscanned: 'Stay · Choose a window',
  scanning: 'Stay · Searching…',
  failed: 'Stay search · Failed',
  quota: 'Place search · Limit reached',
  empty: 'Stay · No open places in this window',
  ready: '',
}

const NEEDS_BASE_TEXT = "Stay · Choose a base"

export type RingId = (typeof STAY_RINGS)[number]['id']

/** The picks inside the active reach ring. Walk keeps a walkable pick. */
export function stayPicksInRing(picks: readonly StayPick[], ringId: RingId): StayPick[] {
  return picks.filter(pick => ringId === 'walk-15'
    ? pick.reach.walkMin <= 15
    : pick.reach.driveMin <= 30)
}

/** True when the walk ring is empty and the wider drive ring holds a pick. */
export function stayWidenOffer(picks: readonly StayPick[], ringId: RingId): boolean {
  if (ringId !== 'walk-15') return false
  return stayPicksInRing(picks, 'drive-30').length > 0
}

export interface StayRingOption {
  id: RingId
  mode: 'walk' | 'drive'
  label: string
  ariaLabel: string
}

/** The two reach choices. The visible words are short; the name is spoken. */
export function stayRingOptions(): StayRingOption[] {
  return STAY_RINGS.map(ring => ({
    id: ring.id,
    mode: ring.mode,
    label: `≤${ring.minutes} min`,
    ariaLabel: `Within ${ring.minutes} minutes ${ring.mode}`,
  }))
}

/** The deck kicker. The free window appears only when both ends are known. */
export function stayDeckKicker(
  window: { startMin: number; endMin: number } | null | undefined,
  clock: (min: number) => string,
): string {
  if (window == null || !Number.isFinite(window.startMin) || !Number.isFinite(window.endMin)) {
    return 'Around the stay'
  }
  if (window.endMin <= window.startMin) return 'Around the stay'
  return `Stay free time · ${clock(window.startMin)}–${clock(window.endMin)}`
}

/** The deck title. A known count names the picks; every other state names the base. */
export function stayDeckTitle(count: number | null, baseName: string | null): string {
  const base = (baseName?.trim() ?? '').replace(/^(check[- ]?in)\s*[·:]\s*/i, '')
  if (base === '') return 'Around the stay'
  if (count == null || !Number.isFinite(count) || count <= 0) return `Around ${base}`
  return `${count} pick${count === 1 ? '' : 's'} near ${base}`
}

/** The primary action label. The time shows only when the window is known. */
export function stayAddLabel(
  dayNumber: number,
  startMin: number | null,
  clock: (min: number) => string,
): string {
  if (!Number.isFinite(dayNumber)) return 'Add'
  const day = `Add to Day ${dayNumber}`
  return startMin == null ? day : `${day} · ${clock(startMin)}`
}

/** A visit length as the boards say it: "45 min", "1 h", "1 h 30". Unknown gives null. */
export function visitMinText(min: number | null | undefined): string | null {
  if (min == null || !Number.isFinite(min) || min <= 0) return null
  const whole = Math.round(min)
  if (whole < 60) return `${whole} min`
  const hours = Math.floor(whole / 60)
  const rest = whole % 60
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, '0')}`
}

/** The three strip cells of one pick, in board order: the walk there, the visit,
 *  and the clock the group is back. An unknown fact hides its cell. */
export function stayCells(pick: StayPick, clock: (min: number) => string): LensCostCell[] {
  const fit = pick.fit
  return [
    { key: 'walk', label: 'Walk', value: `${pick.reach.walkMin} min` },
    { key: 'visit', label: 'Visit', value: visitMinText(pick.visitMin ?? pick.row.row.visitMin) },
    { key: 'back', label: 'Back by', value: fit == null ? null : clock(fit.backMin) },
  ]
}

export interface StayDeckProps {
  /** The day number for the Add label. One-based. */
  dayNumber: number
  dayLabel: string
  baseName: string | null
  windows: StayWindow[]
  activeWindowId: string | null
  onWindow(id: string): void
  result: StayPicksResult
  ringId: RingId
  onRing(id: RingId): void
  onOpenPick(pick: StayPick): void
  /** The writer receives the pick's own start inside the free window. */
  onAddPick(pick: StayPick, startMin: number | null): void
  /** The Keep action. Absent hides the heart. */
  onShortlist?: (hit: PlaceHit) => void
  /** True draws the kept heart. */
  shortlistedOf?: (hit: PlaceHit) => boolean
  onSetStay(): void
  clock(min: number): string
  /** The swap action of a pick. Null means the pick has no planned stop to replace. */
  swapOf?: (hit: PlaceHit) => (() => void) | null
  /** The fold handler. Absent uses the Map tab fold button. */
  onClose?: () => void
  /** The search retry. Absent draws a failed note with no Retry button. */
  onRetry?: () => void
}

/** The minute a place closes, from its own reported hours. Null is unknown. */
export function closeMinute(hit: { closeTime?: string | null }): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hit.closeTime?.trim() ?? '')
  if (match == null) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null
  return hour * 60 + minute
}

/** "open till 9:00 PM" in the reader's clock. An unknown close keeps it out. */
export function stayHoursText(
  hit: { closeTime?: string | null },
  format: TimeFormat,
): string | null {
  const close = closeMinute(hit)
  return close == null ? null : `Open till ${formatHM(clockHM(close), format)}`
}

/** "4 min walk" inside the walk ring, else "8 min drive". Unknown gives null. */
export function stayReachText(
  reach: { walkMin?: number | null; driveMin?: number | null } | null | undefined,
): string | null {
  if (reach == null) return null
  if (typeof reach.walkMin === 'number' && Number.isFinite(reach.walkMin) && reach.walkMin <= 15) {
    return `${reach.walkMin} min walk`
  }
  if (typeof reach.driveMin === 'number' && Number.isFinite(reach.driveMin)) {
    return `${reach.driveMin} min drive`
  }
  return null
}

/** One row of the "also in this window" list. A tap opens that pick in the deck. */
function AlsoRow({ pick, timeFormat, onChoose, shortlisted }: { pick: StayPick; timeFormat: TimeFormat; onChoose: () => void; shortlisted: boolean }) {
  const hit = pick.row.row.hit
  const hours = stayHoursText(hit, timeFormat)
  const reach = stayReachText(pick.reach)
  const line = [shortlisted ? 'Shortlisted' : null, reach, hours].filter(part => part != null && part !== '').join(' · ')
  return <button type="button" className="mv2-lens-also-row" onClick={onChoose}>
    {pick.letter != null && <span className="mv2-lens-also-letter">{pick.letter}</span>}
    <span className="mv2-lens-also-icon"><CatIcon category={hit.category} size={13} /></span>
    <span className="mv2-lens-also-copy">
      <span className="mv2-lens-also-name">{hit.name}</span>
      <span className="mv2-lens-also-line">{line}</span>
    </span>
  </button>
}

export function StayDeck(props: StayDeckProps) {
  const {
    dayNumber, dayLabel, baseName, windows, activeWindowId, onWindow, result, ringId,
    onRing, onOpenPick, onAddPick, onShortlist, shortlistedOf, onSetStay, clock, onClose, swapOf,
  } = props
  const [chosen, setChosen] = useState<string | null>(null)
  const timeFormat = useTimeFormat()
  const readyPicks = result.kind === 'ready' ? stayPicksInRing(result.picks, ringId) : []
  const count = readyPicks.length
  const activeWindow = windows.find(window => window.id === activeWindowId) ?? null
  // Each card offers its own start: the window opens after the fixed booking,
  // and the walk to the place sets the clock. No start outside the window.
  const startOf = (pick: StayPick): number | null =>
    activeWindow == null ? null : stayPickStartMin(activeWindow, pick.reach.walkMin)
  // The board opens one pick in full and lists the others under "Also in this
  // window". A tap on a listed pick opens it here. The first pick opens first.
  const selectedAt = selectedCardIndex(readyPicks.map(pick => String(pick.row.row.hit.id)), chosen)
  const openPick = selectedAt >= 0 ? readyPicks[selectedAt] : null
  const others = readyPicks.filter((_, index) => index !== selectedAt)
  const alsoPicks = others.filter(pick => pick.fit?.fits === true)
  const otherPicks = others.filter(pick => pick.fit?.fits !== true)
  const alsoCount = result.kind === 'ready' ? result.alsoCount : 0
  const hiddenByRing = result.kind === 'ready' ? result.picks.length - readyPicks.length : 0
  const widen = result.kind === 'ready' && readyPicks.length === 0 && stayWidenOffer(result.picks, ringId)
  return <section className="mv2-lens-deck" aria-label="Around the stay">
    <LensDeckHeader
      kicker={stayDeckKicker(activeWindow, clock)}
      title={stayDeckTitle(result.kind === 'ready' ? count : null, baseName)}
      sub={dayLabel}
      onClose={onClose}
    />
    {windows.length > 0 && <div className="mv2-lens-chips">
      {windows.map(window => {
        const label = `${window.label} ${clock(window.startMin)}–${clock(window.endMin)}`
        return <button type="button" key={window.id} className="mv2-lens-chip"
          aria-pressed={window.id === activeWindowId} onClick={() => onWindow(window.id)}>{label}</button>
      })}
    </div>}
    <div className="mv2-lens-ring" role="radiogroup" aria-label="Reach from the stay">
      {stayRingOptions().map(ring => {
        const Icon = ring.mode === 'walk' ? Footprints : Car
        return <button type="button" key={ring.id} role="radio"
          aria-checked={ring.id === ringId} aria-label={ring.ariaLabel} className="mv2-lens-ring-btn"
          onClick={() => onRing(ring.id)}><Icon size={14} aria-hidden />{ring.label}</button>
      })}
    </div>
    {result.kind === 'needs-base' && <div className="mv2-lens-body-state">
      <LensPhaseNote phase="unscanned">{NEEDS_BASE_TEXT}</LensPhaseNote>
      <button type="button" className="btn btn-primary mv2-lens-set" onClick={onSetStay}>Set tonight's stay</button>
    </div>}
    {result.kind === 'phase' && result.phase !== 'ready' && <LensPhaseNote phase={result.phase} {...(props.onRetry == null ? {} : { onRetry: props.onRetry })}>{STAY_PHASE_TEXT[result.phase]}</LensPhaseNote>}
    {result.kind === 'ready' && readyPicks.length === 0 && <div className="mv2-lens-body-state">
      <LensPhaseNote phase="empty">{STAY_PHASE_TEXT.empty}</LensPhaseNote>
      {widen && <button type="button" className="btn btn-ghost mv2-lens-widen" onClick={() => onRing('drive-30')}>Try ≤30 min drive</button>}
    </div>}
    {result.kind === 'ready' && openPick != null && <>
      <ul className="mv2-lens-cards">
        {(() => {
          const pick = openPick
          const hit = pick.row.row.hit
          const reasons = [
            ...pickFactChips({ reason: pick.row.row.reason, hit, format: timeFormat }),
          ]
          const swap = swapOf?.(hit) ?? null
          return <li key={pick.letter ?? String(hit.id)} className="mv2-lens-card">
            <LensPlaceCard
              open
              letter={pick.letter}
              hit={hit}
              photos={hit.photos}
              category={hit.category}
              name={hit.name}
              reasons={reasons}
              cells={stayCells(pick, clock)}
              fitLine={pick.fitText}
              addLabel={stayAddLabel(dayNumber, startOf(pick), clock)}
              onOpen={() => onOpenPick(pick)}
              onAdd={() => onAddPick(pick, startOf(pick))}
              {...(onShortlist == null ? {} : {
                onShortlist: () => onShortlist(hit),
                shortlisted: shortlistedOf?.(hit) ?? false,
              })}
              {...(swap == null ? {} : { onSwap: swap })}
              selected
            />
          </li>
        })()}
      </ul>
      {activeWindow != null && <div className="mv2-lens-also-block">
        <p className="mv2-section-label mv2-lens-also">Also in this window</p>
        {alsoPicks.length === 0 && <p className="mv2-lens-more">No other picks in this window.</p>}
        {alsoPicks.map(pick => <AlsoRow key={pick.row.row.hit.id} pick={pick} timeFormat={timeFormat}
          shortlisted={shortlistedOf?.(pick.row.row.hit) ?? false}
          onChoose={() => setChosen(String(pick.row.row.hit.id))} />)}
      </div>}
      {(otherPicks.length > 0 || (alsoCount > 0 && hiddenByRing === 0)) && <div className="mv2-lens-also-block">
        <p className="mv2-section-label mv2-lens-also">More places in reach</p>
        {otherPicks.map(pick => <AlsoRow key={pick.row.row.hit.id} pick={pick} timeFormat={timeFormat}
          shortlisted={shortlistedOf?.(pick.row.row.hit) ?? false}
          onChoose={() => setChosen(String(pick.row.row.hit.id))} />)}
        {others.length === 0 && <p className="mv2-lens-more">More: {alsoCount}</p>}
      </div>}
    </>}
  </section>
}
