import { useId, useState } from 'react'
import { ArrowUpRight, ChevronDown, ChevronRight, ListTree } from 'lucide-react'
import type { ItineraryDay, Trip } from '../../data/types'
import { useDayCover } from '../../hooks/useDayCover'
import type { DayCardFacts } from '../../lib/dayCards'
import { scheduleRowsById } from '../../lib/engine'
import { formatHM, type TimeFormat } from '../../lib/timefmt'
import type { DayCell } from '../../lib/tripDayStrip'
import { CoverMedia } from '../CoverMedia'
import { CatIcon } from '../icons'

/** A day and its stop list have separate targets. A preview never
 * changes the saved Timeline accordion or the order of the stops. */
export function OverviewDayCard({ trip, day, cell, date, title, route, meta, stops, facts, timeFormat, onOpen, onStop }: {
  trip: Trip
  day: ItineraryDay
  cell: DayCell
  date: Date | null
  title: string
  route: string
  meta: string
  stops: ItineraryDay['stops']
  facts?: DayCardFacts
  timeFormat: TimeFormat
  onOpen?: () => void
  onStop?: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [visited, setVisited] = useState(false)
  const listId = useId()
  const cover = useDayCover(day, trip)
  const schedule = visited && facts ? scheduleRowsById(facts.sim) : null
  const dayName = `Day ${cell.dayNumber}`
  const heading = <>
    <span className="ovw-day-date">
      <CoverMedia plan={cover} ratio="84:60" sizes="76px" className="ovw-day-scene" emojiClassName="ovw-day-scene" />
      {date ? <>
        <span>{date.toLocaleDateString('en-IN', { weekday: 'short' })}</span>
        <b>{date.getDate()}</b>
        <small>{date.toLocaleDateString('en-IN', { month: 'short' })}</small>
      </> : <><span>Day</span><b>{cell.dayNumber}</b></>}
    </span>
    <span className="ovw-day-body">
      <span className="ovw-day-kicker">
        {date && <b>{dayName}</b>}
        <span className={`ovw-day-status is-${cell.tone}`}><i aria-hidden="true" />{cell.label}</span>
      </span>
      <strong>{title}</strong>
      {meta && <span className="ovw-day-meta">{meta}</span>}
    </span>
    {onOpen && <><ArrowUpRight size={18} aria-hidden /><span className="sr-only">Open in Timeline</span></>}
  </>
  return (
    <div className="ovw-day-entry">
      {onOpen
        ? <button type="button" className="ovw-day-card" onClick={onOpen}>{heading}</button>
        : <div className="ovw-day-card">{heading}</div>}
      {stops.length > 0 && <>
        <button className="ovw-stop-toggle" type="button" aria-expanded={expanded} aria-controls={listId}
          onClick={() => { setVisited(true); setExpanded(value => !value) }}>
          <ListTree size={17} aria-hidden />
          <span>{stops.length} {stops.length === 1 ? 'stop' : 'stops'}<span className="sr-only"> on {dayName}</span></span>
          {facts && <span className="ovw-stop-window">{formatHM(facts.journey.startTime, timeFormat)} – {formatHM(facts.sim.endsAt, timeFormat)}</span>}
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={listId} className="ovw-stop-preview" inert={!expanded}>
          <div>
            {visited && <>
              {route !== title && route !== dayName && <span className="ovw-stop-route">{route}</span>}
              <ol aria-label={`Stops on ${dayName}`}>
                {stops.map(stop => {
                  const row = schedule?.get(stop.id)
                  const label = <>
                    <span className="ovw-stop-symbol"><CatIcon category={stop.category} size={16} /></span>
                    <span>{stop.title}</span>
                    {row && <time>{formatHM(row.arrive, timeFormat)}</time>}
                    {onStop && <ChevronRight size={16} aria-hidden />}
                  </>
                  return <li key={stop.id}>{onStop
                    ? <button type="button" onClick={() => onStop(stop.id)}>{label}</button>
                    : <span>{label}</span>}</li>
                })}
              </ol>
            </>}
          </div>
        </div>
      </>}
    </div>
  )
}
