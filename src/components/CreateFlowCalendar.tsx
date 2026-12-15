import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { selectTripDay } from '../lib/createDateRange'
import { fmtDay, isoDay } from './DateRangeCalendar'

const dayLabel = new Intl.DateTimeFormat('en-IN', { dateStyle: 'full' })

/** The guided flow keeps the dates in view while the traveller selects a range. */
export function CreateFlowCalendar({ start, end, days, error, registerRef, onChange }: {
  start: string
  end: string
  days: number
  error?: string
  registerRef: (el: HTMLButtonElement | null) => void
  onChange: (next: { startDate: string; endDate: string }) => void
}) {
  // Keep both desktop months in place when the first day is in the
  // second month. A new date from a template follows its own month.
  const [view, setView] = useState<{ anchor: string; month: Date } | null>(null)
  const month = view?.anchor === start ? view.month : start ? new Date(`${start}T12:00:00`) : new Date()
  const [hover, setHover] = useState('')
  const today = isoDay(new Date())
  function moveMonth(delta: number) {
    setHover('')
    setView({ anchor: start, month: new Date(month.getFullYear(), month.getMonth() + delta, 1) })
  }
  function pick(day: string) {
    const next = selectTripDay(start, end, day)
    setHover('')
    setView({ anchor: next.startDate, month })
    onChange(next)
  }
  const preview = end || (hover > start ? hover : '')
  return (
    <div className="gcf-dates">
      <div className="gcf-date-label" role="status" aria-atomic="true">
        <b>{!start ? 'Pick a start date' : !end ? 'Pick an end date' : start === end ? fmtDay(start) : `${fmtDay(start)} – ${fmtDay(end)}`}</b>
        {start && <span>{end ? (days === 1 ? '1 day' : `${days} days`) : `From ${fmtDay(start)}`}</span>}
      </div>
      <div className="gcf-calendar" role="group" aria-label="Trip dates" aria-describedby={error ? 'gcf-date-error' : undefined}>
        {[0, 1].map(offset => {
          const date = new Date(month.getFullYear(), month.getMonth() + offset, 1)
          const count = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
          return <div className="gcf-month" key={offset}>
            <div className="gcf-month-head">
              {offset === 0 && <button type="button" ref={registerRef} aria-label="Previous month" onClick={() => { moveMonth(-1) }}><ChevronLeft size={18} aria-hidden /></button>}
              <b aria-live="polite">{date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</b>
              <button type="button" className="gcf-month-next" aria-label={offset === 0 ? 'Next month' : 'Show later months'} onClick={() => { moveMonth(1) }}><ChevronRight size={18} aria-hidden /></button>
            </div>
            <div className="gcf-day-grid" key={isoDay(date)}>
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <span key={`w${index}`} aria-hidden>{day}</span>)}
              {Array.from({ length: date.getDay() }, (_, index) => <span key={`p${index}`} />)}
              {Array.from({ length: count }, (_, index) => {
                const day = new Date(date.getFullYear(), date.getMonth(), index + 1)
                const iso = isoDay(day)
                const edge = iso === start || iso === end
                const within = start && preview && iso > start && iso < preview
                const side = start && preview && start !== preview
                  ? iso === start ? 'start' : iso === preview ? 'end' : undefined
                  : undefined
                return <button type="button" key={iso} aria-label={dayLabel.format(day)}
                  aria-current={iso === today ? 'date' : undefined}
                  aria-pressed={edge || Boolean(start && end && within)}
                  data-side={side} className={edge ? 'edge' : within || side === 'end' ? 'in-range' : undefined}
                  onMouseEnter={() => { if (start && !end) setHover(iso) }} onMouseLeave={() => setHover('')}
                  onClick={() => pick(iso)}>{index + 1}</button>
              })}
            </div>
          </div>
        })}
      </div>
      {error && <p id="gcf-date-error" className="err-text" role="status">{error}</p>}
      {start && !end && <p className="hint-text">For a day trip, select the same date again.</p>}
    </div>
  )
}
