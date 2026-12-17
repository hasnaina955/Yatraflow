import { CalendarDays, Clock, Lock, MapPin, TriangleAlert, Utensils } from 'lucide-react'
import { PillNav } from '../../../components/PillNav'
import type { FixedCommitment } from '../../../data/types'
import { commitmentDeadline, hmToMinutes } from '../../../lib/engine'
import { validHM } from '../../../lib/timefmt'
import type { ItineraryWindowRow } from '../../../components/map/MapWorkspaceChrome'

/** Keep the first real deadline on the selected day. Booking order is not time order. */
export function firstMapDeadline(locks: readonly FixedCommitment[], dayIndex: number) {
  let first: { title: string; hasBoarding: boolean; minute: number } | null = null
  for (const lock of locks) {
    if (lock.dayIndex !== dayIndex) continue
    const { time, hasBoarding } = commitmentDeadline(lock)
    const hm = validHM(time)
    if (!hm) continue
    const minute = hmToMinutes(hm)
    if (!first || minute < first.minute) first = { title: lock.title, hasBoarding, minute }
  }
  return first
}

export function MapPlanNav({ active, issues, alert, dayTarget = 'rail-needs', onDay, onPlaces, onIssues }: {
  active: 'day' | 'places' | 'issues'
  dayTarget?: 'rail-needs' | 'map-day-plan'
  issues: number | null
  alert: string | null
  onDay: () => void
  onPlaces: () => void
  onIssues: () => void
}) {
  const problem = alert != null || !!issues
  const label = alert ? 'Check route' : issues ? `${issues} issue${issues === 1 ? '' : 's'}` : 'Route check'
  return <PillNav className="mv2-plan-nav" role="group" aria-label="Map planning panels" activeKey={active}>
    <button type="button" aria-controls={dayTarget} data-pill-key="day" aria-pressed={active === 'day'} onClick={onDay}>Day plan</button>
    <button type="button" aria-controls="rail-see" data-pill-key="places" aria-pressed={active === 'places'} onClick={onPlaces}>Places</button>
    <button type="button" aria-controls="rail-see" data-pill-key="issues" aria-pressed={active === 'issues'} data-alert={problem || undefined}
      title={alert ?? undefined} aria-description={alert ?? undefined} onClick={onIssues}>
      {problem && <TriangleAlert size={15} aria-hidden />}{label}
    </button>
  </PillNav>
}

export function MapPlanSummary({ gap, meal, deadline, clock, day, stopCount, onFind, onDay }: {
  gap?: ItineraryWindowRow | undefined
  meal: boolean
  deadline: ReturnType<typeof firstMapDeadline>
  clock: (minute: number) => string
  day: number
  stopCount: number
  onFind: () => void
  onDay: () => void
}) {
  return <div className="mv2-summary">
    {gap && <div className="mv2-summary-row">
      <span className="mv2-summary-icon is-gap">{meal ? <Utensils size={17} /> : <Clock size={17} />}</span>
      <span><strong>{gap.label}</strong><small>{clock(gap.startMin)} – {clock(gap.endMin)}</small></span>
      <button type="button" className="btn btn-primary" onClick={onFind}>{meal ? `Find ${gap.label.toLowerCase()}` : 'Find places'}</button>
    </div>}
    {deadline && <div className="mv2-summary-row">
      <span className="mv2-summary-icon"><CalendarDays size={17} /></span>
      <span><strong>{deadline.title}</strong><small>{deadline.hasBoarding ? 'Board by ' : 'Fixed time · '}{clock(deadline.minute)}</small></span>
      <span className="mv2-summary-lock"><Lock size={13} aria-hidden />Fixed</span>
    </div>}
    {!gap && !deadline && <div className="mv2-summary-row">
      <span className="mv2-summary-icon"><MapPin size={17} /></span>
      <span><strong>Day {day}</strong><small>{stopCount ? `${stopCount} planned stop${stopCount === 1 ? '' : 's'}` : 'No stops planned'}</small></span>
      <button type="button" className="btn btn-primary" onClick={stopCount ? onDay : onFind}>{stopCount ? 'View plan' : 'Find places'}</button>
    </div>}
  </div>
}
