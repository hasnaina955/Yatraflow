// ============ My trips — greeting header ============
// A date label, "Good morning, <first name>", an honest counts line, and the
// page actions. It replaces the shared hero on My trips only. The page passes
// the buttons in, so each button keeps its handler there. The h1 is the page
// title.
import type { ReactNode } from 'react'
import { Search } from 'lucide-react'
import { TripTools } from './TripTools'

export function MyTripsGreeting({ dateLabel, title, counts, primary, secondary, phone, onFind }: {
  dateLabel: string
  title: string
  /** The counts line. Empty or null hides it, so a loading read never shows a row of zeros. */
  counts: string | null
  /** The one main button. */
  primary: ReactNode
  phone?: boolean
  onFind?: () => void
  /** Quiet buttons that sit beside it. */
  secondary: ReactNode
}) {
  return (
    <header className="mt-greet">
      <div className="mt-greet-copy">
        <span className="mt-greet-date">{dateLabel}</span>
        <h1 className="mt-greet-title">{title}</h1>
        {counts && <p className="mt-greet-counts">{counts}</p>}
      </div>
      <div className="mt-greet-actions">
        {phone && primary}
        {onFind && (
          <button type="button" className="btn btn-secondary mt-greet-find" aria-label="Search trips" onClick={onFind}>
            <Search size={18} aria-hidden /><span>Search</span>
          </button>
        )}
        {phone === undefined ? secondary : <TripTools phone={phone} label="More">{secondary}</TripTools>}
        {!phone && primary}
      </div>
    </header>
  )
}
