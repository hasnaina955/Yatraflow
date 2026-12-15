import { ChevronDown, LockKeyhole, Route } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Trip } from '../data/types'
import { RegionArt } from './RegionArt'

function stopCount(count: number) {
  return count === 1 ? '1 stop' : `${count} stops`
}

/** Snapshot links can come from anyone. Never load a photo or any other
 * resource named in the payload, even when it looks like a YatraFlow URL. */
export function SharedTripPreview({ trip, signedOut, actions }: { trip: Trip; signedOut: boolean; actions: ReactNode }) {
  const days = trip.days.length
  const stops = trip.days.reduce((sum, day) => sum + day.stops.length, 0)
  const destinations = trip.destinations.filter(Boolean)
  return (
    <article className="snapshot-preview" aria-labelledby="snapshot-name">
      <header className="snapshot-hero">
        <div className="snapshot-art">
          <RegionArt id="road-1" ratio="16:9" sizes="(min-width: 960px) 480px, 90vw" fallback={null} eager />
        </div>
        <div className="snapshot-caption">
          <span className="snapshot-kicker"><Route size={16} aria-hidden />Shared itinerary</span>
          <h1 id="snapshot-name">{trip.name || 'A shared trip'}</h1>
          {destinations.length > 0 && <p>{destinations.join(' → ')}</p>}
          <span className="snapshot-facts">{days} {days === 1 ? 'day' : 'days'} · {stopCount(stops)}</span>
        </div>
      </header>
      <aside className="snapshot-save">
        <h2>Make it yours</h2>
        <p>{signedOut
          ? 'Log in, then reopen this link to save an editable copy in My trips.'
          : 'Import a copy to edit in My trips. The original plan stays the same.'}</p>
        {actions}
        <div className="snapshot-privacy">
          <LockKeyhole size={16} aria-hidden />
          <div>
            <p>Anyone with this link can read the plan. The sender cannot revoke it.</p>
            <details>
              <summary>How this link works <ChevronDown size={16} aria-hidden /></summary>
              <p>The plan is inside the link. Your browser keeps the part after <code>#</code> on this device when it requests the page. Importing saves a copy to your account.</p>
              <p>Older links put the plan in the page address. The server received it on the first request. Your browser can send it again on this site.</p>
              <p>Forwarding the full address, even in a report, shares the plan.</p>
            </details>
          </div>
        </div>
      </aside>
      {days > 0 && (
        <section className="snapshot-days" aria-labelledby="snapshot-days">
          <h2 id="snapshot-days">Day by day</h2>
          {trip.days.map((day, index) => {
            const count = day.stops.length
            const title = day.title?.trim() || day.stops[0]?.title || 'Open day'
            const heading = (
              <>
                <span className="snapshot-number"><span className="sr-only">Day </span>{index + 1}</span>
                <span><b>{title}</b><small>{count ? stopCount(count) : 'No stops planned'}</small></span>
              </>
            )
            return count ? (
              <details key={day.index}>
                <summary>{heading}<ChevronDown size={18} aria-hidden /></summary>
                <ol>{day.stops.map(stop => <li key={stop.orderInDay}>{stop.title || stop.locationName}</li>)}</ol>
              </details>
            ) : (
              <div className="snapshot-open" key={day.index}>{heading}</div>
            )
          })}
        </section>
      )}
    </article>
  )
}
