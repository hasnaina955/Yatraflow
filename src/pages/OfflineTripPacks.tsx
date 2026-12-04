import { useId, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Download, MapPin, Trash2, Wallet } from 'lucide-react'
import { appLink } from '../lib/appLink'
import { formatHM, useTimeFormat } from '../lib/timefmt'
import { PACKS_PATH, packPath, readTripPacks, removeTripPack, type TripPack } from '../lib/tripPacks'
import { PageHeader } from '../components/page/PageHeader'
import { SegmentedTabs } from '../components/page/SegmentedTabs'
import { StateBlock } from '../components/page/StateBlock'
import { MyTripsGreeting } from '../components/trips/MyTripsGreeting'
import { ConfirmDialog } from '../components/ui'

const savedDate = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
const dayDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'UTC' })
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })

function getDayDate(startDate: string, number: number): string | null {
  const date = new Date(startDate + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + number - 1)
  return Number.isFinite(date.valueOf()) ? dayDate.format(date) : null
}

function Itinerary({ pack }: { pack: TripPack }) {
  const [selected, setSelected] = useState(String(pack.days[0]?.number ?? ''))
  const tabsId = useId()
  const timeFormat = useTimeFormat()
  const day = pack.days.find(item => String(item.number) === selected) ?? pack.days[0]
  const date = day && getDayDate(pack.startDate, day.number)
  return <>
    <PageHeader headline={{ lead: pack.title }} lede={pack.route.join(' → ')} className="offline-pack-heading"
      meta={<div className="offline-pack-meta">
        <span className="chip chip-outline"><Download size={14} aria-hidden />Offline copy · Read-only</span>
        <span className="small muted">Saved {savedDate.format(pack.savedAt)}</span>
      </div>} />
    {pack.partial && <p className="small muted">Some days were not available when you saved this trip.</p>}
    {day ? <>
      <SegmentedTabs semantics="tablist" className="tabbar tabbar-sunken offline-pack-days" label="Saved days"
        items={pack.days.map(item => ({ key: String(item.number), label: `Day ${item.number}`, id: `${tabsId}-${item.number}`, controls: `${tabsId}-panel` }))}
        value={String(day.number)} onChange={setSelected} />
      <section className="offline-pack-day" role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${day.number}`}>
        <div>
          <p className="eyebrow">Day {day.number}{date ? ` · ${date}` : ''}</p>
          <h2 className="mt-section-title">{day.title}</h2>
          {day.startsAt && <p className="muted small">Planned start: {formatHM(day.startsAt, timeFormat)}</p>}
        </div>
        {day.stops.length ? <ol className="offline-pack-stops">{day.stops.map((stop, index) => <li key={index} className="tl-row">
          <div className="tl-gutter">
            {stop.arrive && <span className="tl-time tl-arr"><span className="sr-only">Arrival: </span>{formatHM(stop.arrive, timeFormat)}</span>}
            <span className="tl-line" aria-hidden="true" />
            <span className="tl-rail-num" aria-hidden="true">{index + 1}</span>
          </div>
          <div className="stop-card">
            <div className="stop-main">
              <span className="stop-tile tile-other" aria-hidden="true"><MapPin size={18} aria-hidden /></span>
              <div className="stop-body"><strong className="stop-title">{stop.title}</strong>
                {stop.location && stop.location !== stop.title && <p className="stop-meta">{stop.location}</p>}
                {stop.depart && stop.depart !== stop.arrive && <p className="stop-meta">Leave {formatHM(stop.depart, timeFormat)}</p>}
              </div>
            </div>
          </div>
        </li>)}</ol> : <p className="muted">No stops were planned for this day.</p>}
      </section>
    </> : <p className="muted">No days are saved for this trip.</p>}
    <div className="card offline-pack-budget">
      <Wallet size={17} aria-hidden /> <span>Trip budget estimate</span>
      <strong>{pack.budget === null ? 'Not available' : rupees.format(pack.budget)}</strong>
    </div>
    <p className="small muted">Reconnect for changes and maps.</p>
  </>
}

/** Keep this reader in the app shell. A cold offline visit cannot fetch a lazy route. */
export function OfflineTripPacksPage({ ownerId, tripId, online }: { ownerId?: string; tripId?: string; online: boolean }) {
  const [notice, setNotice] = useState('')
  const [pendingRemove, setPendingRemove] = useState<TripPack | null>(null)
  if (!ownerId) return <div className="container yf-page page-enter offline-pack-page">
    <StateBlock kind="empty" titleLevel="h1" title="Sign in to open saved trips" body="Use the account that saved these trips on this device."
      actions={online ? <a className="btn btn-primary" {...appLink('/auth')}>Sign in</a> : undefined} />
  </div>
  const content = readTripPacks(ownerId)
  const pack = tripId ? content.packs.find(item => item.tripId === tripId) : undefined

  function remove() {
    if (!ownerId || !pendingRemove) return
    setNotice(removeTripPack(ownerId, pendingRemove.tripId)
      ? 'Offline copy removed. Your original trip is unchanged.'
      : 'Could not remove the offline copy. Try again.')
  }

  return <div className="container yf-page trips-page page-enter offline-pack-page">
    {tripId ? <a className="btn btn-quiet" {...appLink(PACKS_PATH)}><ChevronLeft size={17} aria-hidden />Saved offline</a>
      : <MyTripsGreeting dateLabel="Your travel plans" title="My trips"
        counts={online ? 'Copies saved on this device' : 'You’re offline. You can still open your saved trips.'}
        primary={null}
        secondary={<nav className="offline-pack-actions" aria-label="My trips views">
          {online && <a className="btn btn-secondary" {...appLink('/trips')}>All trips</a>}
          <span className="chip chip-teal" aria-current="page"><Download size={14} aria-hidden />Saved offline</span>
        </nav>} />}
    {notice && <p role="status">{notice}</p>}
    {content.status === 'failed' ? <StateBlock kind="failed" title="Could not read saved trips" body="Check that this browser allows local storage, then reload." />
      : tripId ? (pack ? <Itinerary key={tripId} pack={pack} /> : <StateBlock kind="empty" title="No offline copy for this trip" body="Open the trip online and select Save for offline." />)
        : content.packs.length ? <div className="mt-catalog"><div className="mt-grid">
          {content.packs.map(item => <article key={item.tripId} className="mt-card">
            <div className="mt-card-main">
              <div className="mt-card-body">
                <span className="chip chip-teal offline-pack-stamp"><Check size={14} aria-hidden />{item.partial ? 'Partly saved' : 'Saved on this device'}</span>
                <h2 className="mt-card-title"><a className="mt-card-link" {...appLink(packPath(item.tripId))}>{item.title}</a></h2>
                {item.route.length > 0 && <p className="mt-meta">{item.route.join(' → ')}</p>}
                <p className="mt-meta">Saved {savedDate.format(item.savedAt)} · {item.days.length} days</p>
              </div>
              <div className="mt-card-foot offline-pack-card-actions">
                <a className="mt-task" {...appLink(packPath(item.tripId))}>Open offline copy<ChevronRight size={16} aria-hidden /></a>
                <button type="button" className="icon-btn mt-del" aria-label={`Remove copy of ${item.title}`} onClick={() => setPendingRemove(item)}><Trash2 size={16} aria-hidden /></button>
              </div>
            </div>
          </article>)}
        </div></div> : <StateBlock kind="empty" title="No saved trips yet" body="Open a trip you own while online and select Save for offline." />}
    <ConfirmDialog open={!!pendingRemove} title="Remove offline copy?" body="This removes the copy from this device. Your original trip stays in My trips." confirmLabel="Remove copy" danger onConfirm={remove} onClose={() => setPendingRemove(null)} />
  </div>
}
