// ============ DateRangeCalendar — the Create-Trip range calendar, shared ============
// Extracted from CreateTrip (where it replaced two raw date inputs) so every
// date surface wears the same popup: one-month grid, capsule range banding,
// hover preview, outside-click/Esc close. Batch: "the calendar look should be
// everywhere there is a calendar popup" (#107 follow-up, on main).
import { useCallback, useEffect, useId, useState } from 'react'
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useAnchoredPopover } from '../hooks/useAnchoredPopover'
import { usePresence } from '../hooks/usePresence'
import { selectTripDay } from '../lib/createDateRange'
import { Field } from './ui'

const CAL_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const CAL_WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

/** yyyy-mm-dd in local time — toISOString would drift by a day on IST evenings. */
export function isoDay(d: Date): string {
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`)
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function fmtDay(iso: string): string {
  if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(iso)) return ''
  const [, m, d] = iso.split('-').map(Number)
  return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${d} ${CAL_MONTHS[m - 1]}` : ''
}

/** A copied trip has a fixed duration. Its owner supplies the same date
 * calculation for the calendar preview and the itinerary. */
interface FixedTrip {
  minDate: string
  endForStart: (day: string) => string | null
  triggerClassName: string
  selected: boolean
}

/** Select both ends, or just the start for a fixed trip. */
export function DateRangeCalendar({ start, end, error, hint, label = 'Trip dates', disabled, registerRef, fixedTrip, onChange }: {
  start: string
  end: string
  error?: string
  hint?: string
  label?: string
  disabled?: boolean
  fixedTrip?: FixedTrip
  registerRef?: (el: HTMLButtonElement | null) => void
  onChange: (next: { startDate: string; endDate: string }) => void
}) {
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const [view, setView] = useState(() => {
    const t = new Date()
    return { y: t.getFullYear(), m: t.getMonth() }
  })
  const dialogId = useId()
  const { mounted, leaving } = usePresence(open, '--motion-fast')
  const { wrapRef, popupRef } = useAnchoredPopover<HTMLDivElement>(open, setOpen, {
    minWidth: 336, maxWidth: 336, align: fixedTrip ? 'end' : 'start', leaving,
  })

  const close = useCallback(() => {
    setOpen(false)
    wrapRef.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [wrapRef])

  // At the first available month the previous button becomes disabled and
  // focus can return to the document. Escape must still close the calendar.
  useEffect(() => {
    if (!open) return
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('keydown', escape) }
  }, [open, close])

  function toggle() {
    if (disabled) return
    setHover(null)
    const anchor = start || end || fixedTrip?.minDate
    if (anchor) {
      const [y, m] = anchor.split('-').map(Number)
      setView({ y, m: m - 1 })
    }
    setOpen(o => !o)
  }

  function pick(day: string) {
    if (!fixedTrip) {
      onChange(selectTripDay(start, end, day))
      return
    }
    const endDate = fixedTrip.endForStart(day)
    if (!endDate || day < fixedTrip.minDate) return
    onChange({ startDate: day, endDate })
    close()
  }

  function shiftMonth(delta: number) {
    setHover(null)
    setView(v => {
      const d = new Date(v.y, v.m + delta, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  }

  const lead = new Date(view.y, view.m, 1).getDay()
  const lastDate = new Date(view.y, view.m + 1, 0).getDate()
  const today = isoDay(new Date())
  const atMinimum = fixedTrip && isoDay(new Date(view.y, view.m, 1)).slice(0, 7) <= fixedTrip.minDate.slice(0, 7)
  const startPreview = fixedTrip && hover ? hover : start
  const endPreview = fixedTrip && hover
    ? fixedTrip.endForStart(hover)
    : end || (start && hover && hover > start ? hover : '')
  const cells: Array<number | null> = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: lastDate }, (_, i) => i + 1),
  ]
  const triggerLabel = start && end ? `${fmtDay(start)} – ${fmtDay(end)}` : start ? `${fmtDay(start)} – pick end day` : 'Choose your dates'

  const control = (
    <div className="cal-wrap" ref={wrapRef}>
      <button type="button" className={fixedTrip?.triggerClassName ?? 'input cal-trigger'}
        aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? dialogId : undefined}
        aria-label={fixedTrip?.selected ? `Change dates, ${label}` : label}
        aria-pressed={fixedTrip?.selected} disabled={disabled} ref={registerRef} onClick={toggle}>
        <Calendar size={fixedTrip ? 17 : 14} aria-hidden />
        {fixedTrip ? label : <>
          <span className={start && end ? undefined : 'muted'}>{triggerLabel}</span>
          <ChevronDown size={14} className="cal-caret" aria-hidden />
        </>}
      </button>
      {mounted && (
        <div ref={popupRef} id={dialogId} popover="manual" className={`cal-pop popover${leaving ? ' is-closing' : ''}`} role="dialog"
          aria-hidden={leaving || undefined} inert={leaving || undefined}
          aria-label={fixedTrip ? 'Pick a start date' : 'Pick trip dates'}>
          <div className="cal-head">
            <button type="button" className="cal-nav" aria-label="Previous month" disabled={atMinimum} onClick={() => { shiftMonth(-1) }}><ChevronLeft size={14} aria-hidden /></button>
            <b aria-live="polite">{CAL_MONTHS[view.m]} {view.y}</b>
            <button type="button" className="cal-nav" aria-label="Next month" onClick={() => { shiftMonth(1) }}><ChevronRight size={14} aria-hidden /></button>
          </div>
          <div className="cal-grid">
            {CAL_WEEKDAYS.map((w, i) => <span key={`wd${i}`} className="cal-wd" aria-hidden>{w}</span>)}
            {cells.map((d, i) => {
              if (d == null) return <span key={`pad${i}`} />
              const iso = `${view.y}-${String(view.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
              const past = fixedTrip && iso < fixedTrip.minDate
              const isStart = iso === startPreview
              const isEnd = iso === endPreview
              const edge = isStart || isEnd
              // Range reads as one capsule: the start day rounds left and the
              // end day rounds right, the band between them stays square.
              const cls = `${edge ? ' edge' : ''}${isStart ? ' edge-start' : ''}${isEnd ? ' edge-end' : ''}${!edge && endPreview && iso > startPreview && iso < endPreview ? ' in-range' : ''}${iso === today ? ' today' : ''}`
              return (
                <button key={iso} type="button" className={`cal-day${cls}`} aria-label={iso}
                  disabled={past} aria-pressed={iso === start || (iso > start && iso <= end)}
                  onFocus={() => { setHover(iso) }} onBlur={() => { setHover(null) }}
                  onMouseEnter={() => { if (!past) setHover(iso) }} onMouseLeave={() => { setHover(null) }}
                  onClick={() => { pick(iso) }}>{d}</button>
              )
            })}
          </div>
          <p className="cal-hint">{fixedTrip && endPreview
            ? `Trip dates · ${fmtDay(startPreview)}${endPreview === startPreview ? '' : ' – ' + fmtDay(endPreview)}`
            : start && !end ? 'Now pick the last day of the trip.' : 'Tap a start day, then an end day.'}</p>
        </div>
      )}
    </div>
  )
  return fixedTrip ? control : <Field label={label} hint={hint} error={error}>{control}</Field>
}
