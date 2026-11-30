// ============ Native app home (shell only) ============
// The website's "/" is a marketing landing — hero, Plan Bench calculator,
// ticker, CTAs. Right for a first-time visitor in a browser; wrong inside
// the installed app, where the user is signed in and wants their trips, not
// a sales pitch. In the native shell the "/" route becomes a task-first
// home: greeting, quick actions, live/upcoming trips first, then the rest —
// the layout grammar of an Android app (one column, big touch rows, no
// columns that collapse awkwardly at 360px).
//
// This component never mounts on the web: App.tsx picks it only when
// isNative && me, so the landing page's SEO/marketing job stays untouched.

import { useState } from 'react'
import { InlineIcon } from '../components/icons'
import { Bell, Clock, Compass, Plus, Sparkles, TriangleAlert, Users, Wallet } from 'lucide-react'
import type { Trip } from '../data/types'
import { useUsers, useSessionUserId, useNotifications, useSliceReads, tripsForUser, rereadTrips } from '../store/store'
import { collectWarnings, computeTotals, fmtDur, formatInrShort } from '../lib/engine'
import { sliceState } from '../lib/readState'
import { liveTripNextStop } from '../lib/homeNextStop'
import { formatHM, useTimeFormat } from '../lib/timefmt'
import { StateBlock } from '../components/page/StateBlock'
import { PageHeader } from '../components/page/PageHeader'
import { Avatar } from '../components/ui'
import { TripArt, TripArtSprite } from '../components/trips/TripArt'
import { RegionArt } from '../components/RegionArt'
import { homeCoverFor } from '../lib/homeCover'
import { countdownText, heroPlace, regionFor, statusOf } from '../lib/tripsPage'
import { dayStrip } from '../lib/tripDayStrip'
import { DayStrip } from '../components/trips/DayStrip'
import { JoinInviteCard } from '../components/home/JoinInviteCard'
import { StartFromRoute } from '../components/home/StartFromRoute'
import { useBoughtFrom } from '../components/home/useBoughtFrom'
import { capHomeSections, splitHomeTrips } from '../lib/homeSections'
import { createFunnelOn } from '../lib/featureFlags'

/** Exported for the pin test: the greeting is a pure read of the clock. */
export function greeting(): string {
  const h = new Date().getHours()
  if (h < 5) return 'Late night planning'
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

/** Live = today falls inside the date range; upcoming = starts in the future.
 *  Exported for the pin test: the phase is a pure read of the trip's dates. */
export function tripPhase(t: Pick<Trip, 'startDate' | 'endDate'>, now = new Date()): 'live' | 'upcoming' | 'other' {
  const status = statusOf({ startDate: t.startDate, endDate: t.endDate || t.startDate }, now)
  return status === 'live' || status === 'upcoming' ? status : 'other'
}

export function NativeHomeSkeleton({ retrying = false }: { retrying?: boolean }) {
  return <div className="nh-skeletons" role="status" aria-label={retrying ? 'Trying again' : 'Loading trips'}><span /><span /><span /></div>
}

/** Native start-up gate: the home skeleton inside the home page frame, so launch never shows a bare Loading block. */
export function NativeHomeStartupPage() {
  return <div className="app-home yf-page page-enter"><NativeHomeSkeleton /></div>
}

function HomeTripRow({ trip, onNavigate, boughtFrom }: { trip: Trip; onNavigate: (r: string) => void; boughtFrom?: string | null }) {
  const phase = tripPhase(trip)
  const totals = computeTotals(trip)
  const crew = (trip.members ?? []).length
  const cover = homeCoverFor(trip)
  return (
    <button className="nh-trip-row yf-surface" onClick={() => onNavigate(`/trip/${trip.id}`)}>
      {/* The region motif is the row's thumb. A trip with its own cover image
          keeps that image, so the art never hides a cover the planner set. */}
      <span className="nh-trip-thumb">
        {cover.kind === 'user'
          ? <img className="nh-trip-cover" src={cover.url} alt="" loading="lazy" />
          : cover.kind === 'emoji'
            ? <span className="nh-trip-emoji">{cover.emoji}</span>
            : (
              <RegionArt
                id={cover.kind === 'art' ? cover.id : null}
                ratio="1:1"
                sizes="48px"
                scrim={false}
                fallback={<TripArt region={regionFor(trip)} />}
              />
            )}
      </span>
      <span className="nh-trip-body">
        <span className="nh-trip-name">{trip.name}</span>
        <span className="nh-trip-meta">
          {phase === 'live'
            ? <><span className="nh-live-dot" />Live now</>
            : phase === 'upcoming'
              ? <>Starts {new Date(Date.parse(trip.startDate!)).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</>
              : <>{trip.days.length} days</>}
          <span aria-hidden>·</span>
          <span><InlineIcon icon={Wallet} size={12} gap={2} />~{formatInrShort(totals.costPerPersonInr)}/person</span>
          {crew > 1 && (
            <><span aria-hidden>·</span><span><InlineIcon icon={Users} size={12} gap={2} />{crew}</span></>
          )}
        </span>
        {/* 27d: where the trip came from. Only a trip forked from a plan this user bought. */}
        {boughtFrom && <span className="nh-trip-bought">{boughtFrom}</span>}
      </span>
    </button>
  )
}

function LiveTripHero({ trip, scheduleReady, onNavigate }: { trip: Trip; scheduleReady: boolean; onNavigate: (r: string) => void }) {
  const timeFormat = useTimeFormat()
  const now = new Date()
  const countdown = countdownText({ ...trip, endDate: trip.endDate || trip.startDate }, now)
  const next = scheduleReady ? liveTripNextStop(trip, now) : null
  const nextName = next ? (next.stop.title || next.stop.locationName) : ''
  const cover = homeCoverFor(trip)
  return (
    <section className="nh-hero yf-surface" aria-label={`Live trip: ${trip.name}`}>
      <div className="nh-hero-cover">
        {cover.kind === 'user'
          ? <img src={cover.url} alt="" />
          : cover.kind === 'emoji'
            ? <span className="nh-hero-emoji" aria-hidden="true">{cover.emoji}</span>
            : (
              <RegionArt
                id={cover.kind === 'art' ? cover.id : null}
                ratio="21:9"
                sizes="(min-width: 672px) 608px, calc(100vw - 32px)"
                eager
                fallback={<TripArt region={regionFor(trip)} />}
              />
            )}
        <span className="nh-hero-live mt-tag--live"><span className="mt-tag-dot" />Live now{countdown && ` · ${countdown}`}</span>
      </div>
      <div className="nh-hero-body">
        <h2>{trip.name}</h2>
        {heroPlace(trip) && <p>{heroPlace(trip)}</p>}
        {next && (
          <div className="nh-hero-next">
            <Clock size={16} aria-hidden />
            <div className="nh-hero-next-body">
              <strong className="nh-hero-next-title">{next.tomorrow ? 'Tomorrow' : 'Next'} · {nextName}</strong>
              <span className="nh-hero-next-meta">
                {formatHM(next.plannedTime, timeFormat)}
                {next.driveMinutes != null ? ` · ${fmtDur(next.driveMinutes)} drive` : ''}
              </span>
            </div>
          </div>
        )}
        <DayStrip cells={dayStrip(trip, collectWarnings(trip))} />
        <button className="btn btn-primary nh-hero-open" onClick={() => onNavigate(`/trip/${trip.id}`)}>Open trip</button>
      </div>
    </section>
  )
}

export function NativeHomePage({ me, onNavigate }: {
  me: { id: string; profile: { name: string } }
  onNavigate: (r: string) => void
}) {

  const users = useUsers()
  const meId = useSessionUserId()
  const notifs = useNotifications()
  const unread = notifs.filter(n => !n.read).length
  // #704: the page says what the trips read did. It never infers success from
  // an empty array. The store publishes the trips verdict, failed memberships included.
  const sliceReads = useSliceReads()
  const tripsRead = sliceState(sliceReads, 'trips')
  // #704: Try again is disabled while the re-read runs, so one press starts one read.
  const [retrying, setRetrying] = useState(false)
  const retryTrips = () => {
    if (retrying) return
    setRetrying(true)
    void rereadTrips().finally(() => { setRetrying(false) })
  }

  // Same membership rule as the trips page. Read on every render, not memoised:
  // every hydrate writes sliceReads, so the page re-renders and a retry shows its rows.
  const trips = tripsForUser(meId)
  const firstName = me.profile.name.split(' ')[0]
  // The live trip leads as the hero; of two live trips, the one edited last.
  const liveTrip = trips
    .filter(t => tripPhase(t) === 'live')
    .sort((a, b) => b.updatedAt - a.updatedAt)[0]
  // 27c: the rest split into Upcoming (live or starting today or later, nearest
  // first) and Earlier (ended, newest first). The rule is `lib/homeSections`.
  const sections = capHomeSections(splitHomeTrips(trips.filter(t => t.id !== liveTrip?.id)), 6)
  // 27d: "Bought from <creator>". Reads entitlements only when a trip was forked.
  const boughtFrom = useBoughtFrom(trips, meId)

  return (
    <div className="app-home yf-page page-enter">
      <TripArtSprite />
      {/* R21: this page keeps a Sora h1, so the shared header's serif title is
          scoped back to the display family in the appended CSS. */}
      <PageHeader
        className="app-home-header"
        headline={{ lead: `${greeting()},`, accent: firstName }}
        lede={(trips.length > 0 || tripsRead === 'ready') && (
          <span className="muted small">
            {trips.length === 0
              ? 'Nothing planned yet. Your first trip is one tap away.'
              : trips.length === 1
                ? 'One trip on your bench.'
                : `${trips.length} trips on your bench.`}
          </span>
        )}
        actions={(
          <div className="app-home-avatar-row">
            {unread > 0 && (
              <button className="app-home-bell" onClick={() => onNavigate('/profile')} aria-label={`${unread} unread notifications`}>
                <Bell size={17} aria-hidden />
                <span className="app-home-bell-count">{unread}</span>
              </button>
            )}
            <Avatar user={{ profile: { name: me.profile.name, avatarUrl: users.find(u => u.id === meId)?.profile.avatarUrl } }} size="lg" />
          </div>
        )}
      />

      {/* Primary actions — the two things an app home must do instantly. They
          take the page skin, so they match the rest of the shell's buttons. */}
      <div className="nh-actions">
        <button className="btn btn-primary nh-action" onClick={() => onNavigate('/new')}>
          <Plus size={20} aria-hidden />
          <span>Plan a trip</span>
        </button>
        <button className="btn btn-outline nh-action" onClick={() => onNavigate('/explore')}>
          <Compass size={20} aria-hidden />
          <span>Explore</span>
        </button>
      </div>

      {/* #704: the three read states differ. The empty copy shows only after a read that succeeded. */}
      {trips.length === 0 && (tripsRead === 'reading' || retrying) && (
        <NativeHomeSkeleton retrying={retrying} />
      )}
      {trips.length === 0 && tripsRead === 'failed' && !retrying && (
        <StateBlock
          kind="failed"
          icon={<TriangleAlert size={26} aria-hidden />}
          title="Couldn’t load trips"
          body="The request failed. That does not mean you have no trips."
          actions={<button className="btn btn-primary" onClick={retryTrips} disabled={retrying}>{retrying ? 'Trying…' : 'Try again'}</button>}
        />
      )}
      {/* 27e: with the create form's route templates on, the empty Home offers
          them as prefilled starts. With them off, the plain empty state stays. */}
      {trips.length === 0 && tripsRead === 'ready' && !retrying && createFunnelOn('templates') && (
        <StartFromRoute onNavigate={onNavigate} />
      )}
      {trips.length === 0 && tripsRead === 'ready' && !retrying && !createFunnelOn('templates') && (
        <StateBlock
          kind="empty"
          icon={<Sparkles size={26} aria-hidden />}
          title="No trips yet."
          body="Start from scratch, or browse what other travellers have published in Explore."
          actions={<button className="btn btn-primary" onClick={() => onNavigate('/new')}>Plan a trip</button>}
        />
      )}
      {trips.length > 0 && (
        <>
          {tripsRead === 'failed' && (
            <p className="small muted" role="status">Couldn’t refresh your trips. Showing what was loaded. <button className="btn btn-outline btn-sm" onClick={retryTrips} disabled={retrying}>{retrying ? 'Trying…' : 'Try again'}</button></p>
          )}
          {liveTrip && <LiveTripHero trip={liveTrip} scheduleReady={tripsRead === 'ready' && !retrying} onNavigate={onNavigate} />}
          {sections.upcoming.length > 0 && (
            <section className="nh-group-block" aria-labelledby="nh-upcoming">
              <h2 className="nh-group" id="nh-upcoming">Upcoming</h2>
              <div className="nh-trips">
                {sections.upcoming.map(t => <HomeTripRow key={t.id} trip={t} onNavigate={onNavigate} boughtFrom={boughtFrom(t)} />)}
              </div>
            </section>
          )}
          {sections.earlier.length > 0 && (
            <section className="nh-group-block" aria-labelledby="nh-earlier">
              <h2 className="nh-group" id="nh-earlier">Earlier</h2>
              <div className="nh-trips">
                {sections.earlier.map(t => <HomeTripRow key={t.id} trip={t} onNavigate={onNavigate} boughtFrom={boughtFrom(t)} />)}
              </div>
            </section>
          )}
          {sections.hidden > 0 && (
            <button className="btn btn-outline nh-more" onClick={() => onNavigate('/trips')}>
              All {trips.length} trips
            </button>
          )}
        </>
      )}

      {/* 27f: a friend's invite, pasted or typed. Shown whatever the trips read
          said: joining does not depend on the trips list. */}
      <JoinInviteCard onNavigate={onNavigate} />
    </div>
  )
}
