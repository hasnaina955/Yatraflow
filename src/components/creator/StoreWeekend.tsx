// ============ Make it your weekend: the creator storefront card (F-40, I-133) ============
// A visitor picks a start date and a party size, then copies the featured route
// with those answers. The summary shows what the copy will hold. The route figures
// come from the publication row, and a figure the row does not have is left off.
import { useEffect, useId, useState } from 'react'
import { CalendarDays, Check, GitFork, MapPin, Minus, Plus, UsersRound } from 'lucide-react'
import type { PublishedItinerary } from '../../data/types'
import { CREW_MIN } from '../../lib/crew'
import { countNoun } from '../../lib/creatorCopy'
import { formatInr } from '../../lib/engine'
import { takeForkAttribution } from '../../lib/growthAttribution'
import {
  PARTY_DEFAULT, PARTY_MAX, clampParty, copiedSpan, dateRangeLabel, endForSpan, headEstimateInr,
  isoDayOf, pickLabel, planLine, weekendStarts, type ForkPlan,
} from '../../lib/weekendPlan'
import { localMidnightMs } from '../../lib/dayCount'
import { ExploreCover } from '../explore/ExploreCover'
import { StateBlock } from '../page/StateBlock'
import { fetchPublicTrip, tripById } from '../../store/store'

export function StoreWeekend({ pub, creatorName, signedIn, onCopy }: {
  pub: PublishedItinerary
  creatorName: string
  signedIn: boolean
  onCopy: (plan: ForkPlan) => void
}) {
  const whenId = useId()
  const partyId = useId()
  const otherId = useId()
  const [today] = useState(() => new Date())
  const todayIso = isoDayOf(today)
  const [picks] = useState(() => weekendStarts(today))
  // Answers kept through sign-in refill the form. A date that has already passed is not offered again.
  const [kept] = useState<ForkPlan | null>(() => {
    const plan = takeForkAttribution(pub.id, false)?.plan ?? null
    return plan && plan.startDate >= todayIso ? plan : null
  })
  const [start, setStart] = useState(() => kept?.startDate ?? picks[0])
  const [otherOpen, setOtherOpen] = useState(() => kept !== null && !picks.includes(kept.startDate))
  const [party, setParty] = useState(() => (kept ? clampParty(kept.travellers) : PARTY_DEFAULT))

  const [source, setSource] = useState(() => tripById(pub.tripId) ?? null)
  const [attempt, setAttempt] = useState(0)
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null)
  useEffect(() => {
    if (source) return
    const ac = new AbortController()
    void fetchPublicTrip(pub.id, ac.signal).then(trip => {
      if (ac.signal.aborted) return
      if (trip) setSource(trip)
      else setFailedAttempt(attempt)
    }).catch(() => { if (!ac.signal.aborted) setFailedAttempt(attempt) })
    return () => { ac.abort() }
  }, [pub.id, source, attempt])
  if (!source) return <div className="container cr-store-ticket-read">
    {failedAttempt === attempt
      ? <StateBlock kind="failed" size="compact" title="Route dates unavailable"
          actions={<button type="button" className="btn btn-outline" onClick={() => setAttempt(n => n + 1)}>Try again</button>} />
      : <StateBlock kind="loading" size="compact" title="Loading route dates…" />}
  </div>
  const span = copiedSpan(source)
  const end = span === null ? null : endForSpan(start, span)
  if (span === null || end === null) return null
  const isWeekend = span <= 4
  const kickerLabel = isWeekend ? 'Make it your weekend' : 'Make this route yours'
  const town = typeof pub.routeSummary?.[0] === 'string' ? pub.routeSummary[0].trim() || null : null
  const plan = planLine(pub.premiumPriceInr)
  const head = headEstimateInr(pub.estimatedBudgetPerPersonInr)
  const partyLabel = countNoun(party, 'person', 'people')
  const dates = dateRangeLabel(start, end)
  const ticketDates = `${dates} · ${countNoun(span, 'day')}`

  const copyRoute = () => { onCopy({ startDate: start, travellers: party, startTown: town }) }
  const takeOtherDate = (value: string) => {
    if (localMidnightMs(value) !== null && value >= todayIso) setStart(value)
  }

  const customDates = !picks.includes(start)
  return (
    <section className="container" aria-label={kickerLabel}>
      <div className="cr-store-weekend">
        <div className="cr-weekend-form">
          <header>
            <span className="cr-weekend-kicker">{kickerLabel}</span>
            <h2 className="cr-weekend-title">{pub.title}</h2>
          </header>
          <div className="cr-weekend-field" role="group" aria-labelledby={whenId}>
            <span className="cr-weekend-label" id={whenId}>Trip dates</span>
            <div className="cr-weekend-when-row">
              {picks.map(p => (
                <button key={p} type="button" className="cr-weekend-pick" aria-pressed={!otherOpen && start === p}
                  onClick={() => { setStart(p); setOtherOpen(false) }}>
                  <span className="cr-weekend-check" aria-hidden="true"><Check size={12} strokeWidth={3} /></span>
                  {pickLabel(p, endForSpan(p, span) ?? p)}
                </button>
              ))}
              <button type="button" className="cr-weekend-pick" aria-pressed={otherOpen || customDates}
                aria-label={customDates ? `Change dates, ${dates}` : undefined}
                aria-expanded={otherOpen} aria-controls={otherId}
                onClick={() => { setOtherOpen(open => !open) }}>
                <CalendarDays size={17} aria-hidden />
                {customDates ? dates : 'Other dates'}
              </button>
            </div>
            <div id={otherId} hidden={!otherOpen}>
              {otherOpen && (
                <label className="cr-weekend-other">
                  <span className="cr-weekend-label">Start date</span>
                  <input type="date" className="cr-weekend-date" min={todayIso} value={start}
                    onChange={e => { takeOtherDate(e.target.value) }} />
                </label>
              )}
            </div>
          </div>

          <div className="cr-weekend-meta-grid">
            <div className="cr-weekend-field cr-weekend-party">
              <span className="cr-weekend-label" id={partyId}>Travellers</span>
              <div className="cr-weekend-stepper" role="group" aria-labelledby={partyId}>
                <button type="button" className="cr-weekend-step" aria-label="Fewer people"
                  disabled={party <= CREW_MIN} onClick={() => { setParty(n => clampParty(n - 1)) }}>
                  <Minus size={18} aria-hidden />
                </button>
                <output className="cr-weekend-count" aria-live="polite">{partyLabel}</output>
                <button type="button" className="cr-weekend-step" aria-label="More people"
                  disabled={party >= PARTY_MAX} onClick={() => { setParty(n => clampParty(n + 1)) }}>
                  <Plus size={18} aria-hidden />
                </button>
              </div>
              <span className="cr-weekend-note">Invite others after you copy the route.</span>
            </div>
            <div className="cr-weekend-field cr-weekend-origin">
              <span className="cr-weekend-label">Starting point</span>
              <div className="cr-weekend-from">
                <MapPin size={18} aria-hidden />
                {town ?? 'Not named'}
              </div>
              {town && <span className="cr-weekend-note">From {creatorName}’s route</span>}
            </div>
          </div>
        </div>

        <aside className="cr-weekend-ticket" aria-label="Trip summary">
          {pub.coverImageUrl && (
            <div className="cr-weekend-ticket-cover">
              <ExploreCover pub={pub} sizes="(max-width: 640px) calc(100vw - 28px), (max-width: 960px) 38vw, 410px" />
            </div>
          )}
          <div className="cr-weekend-ticket-body">
            <div className="cr-weekend-details">
              <span aria-live="polite"><CalendarDays size={17} aria-hidden />{ticketDates}</span>
              <span><UsersRound size={17} aria-hidden />{partyLabel}</span>
            </div>
            {(plan || head !== null) && (
              <dl className="cr-weekend-ticket-rows">
                {plan && (
                  <div>
                    <dt>Guide price</dt>
                    <dd>{plan.kind === 'free' ? 'Free' : formatInr(plan.inr)}</dd>
                  </div>
                )}
                {head !== null && <div><dt>Trip estimate per person</dt><dd>{formatInr(head)}</dd></div>}
              </dl>
            )}
            {head !== null && <span className="cr-weekend-note">Estimate by {creatorName}. No bookings included.</span>}
          </div>
        </aside>

        <div className="cr-weekend-copy-row">
          <button type="button" className="btn btn-primary btn-lg cr-weekend-copy" onClick={copyRoute}>
            <GitFork size={17} aria-hidden />
            Copy to my trips
          </button>
          {!signedIn && <span className="cr-weekend-note">Sign in to copy. We’ll keep your choices.</span>}
        </div>
      </div>
    </section>
  )
}
