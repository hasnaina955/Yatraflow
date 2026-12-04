// ============ What's new page ============
// Static, crawler-readable release history in plain words, for travellers.
// It reads no store data, so it renders for signed-out visitors too. The list
// lives in lib/updatesContent, so the page and its entries never disagree.
// The newest release is a featured card. Older releases sit on the canvas along
// a timeline spine. On a desktop a jump rail lists the months, each with a count.
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, Plus, type LucideIcon } from 'lucide-react'
import { PageHeader } from '../components/page/PageHeader'
import { appLink } from '../lib/appLink'
import { feedbackHref } from '../lib/feedback'
import { watchSectionHash } from '../lib/sectionNavigation'
import { ARCHIVED_RELEASES } from '../lib/updatesArchive'
import { UpdatesArchive } from './UpdatesArchive'
import {
  UPDATE_KIND_LABEL,
  UPDATES_ENTRIES,
  formatUpdateDate,
  groupUpdatesByMonth,
  updateMonthKey,
  type UpdateKind,
} from '../lib/updatesContent'

const MONTHS = groupUpdatesByMonth(UPDATES_ENTRIES)

const KIND_ICON: Record<UpdateKind, LucideIcon> = {
  new: Plus,
  better: ArrowUpRight,
  fixed: Check,
}

function releaseCount(count: number): string {
  return `${count} ${count === 1 ? 'release' : 'releases'}`
}

export function UpdatesPage() {
  const pageRef = useRef<HTMLDivElement>(null)
  // feedbackHref() reads the live route, so it runs in a browser only. A server
  // render or a node test has no location, and gets a link with no address.
  const [feedback] = useState(() => (typeof location === 'undefined' ? undefined : feedbackHref()))
  const [activeMonth, setActiveMonth] = useState(MONTHS[0]?.key ?? '')

  // Scroll spy: the month of the release that sits in the reading band is the active month.
  useEffect(() => {
    const page = pageRef.current
    if (!page) return
    const ids = [...page.querySelectorAll<HTMLElement>('.updates-release, .updates-releases, .updates-archive, .updates-archive-month, .updates-archive-row[id]')].map(el => el.id)
    const stopWatching = watchSectionHash(ids, () => {})
    if (typeof IntersectionObserver === 'undefined') return stopWatching
    const observer = new IntersectionObserver(
      observed => {
        for (const item of observed) {
          const key = item.target instanceof HTMLElement ? item.target.dataset.month : undefined
          if (item.isIntersecting && key) setActiveMonth(key)
        }
      },
      { rootMargin: '-30% 0px -60% 0px' },
    )
    page.querySelectorAll<HTMLElement>('[data-month]').forEach(el => observer.observe(el))
    return () => {
      observer.disconnect()
      stopWatching()
    }
  }, [])

  return (
    <div className="container page-enter yf-page updates-page" ref={pageRef}>
      <PageHeader
        headline={{ lead: 'What’s new' }}
        lede="Follow YatraFlow from the first trip planner to the latest release."
        meta={(
          <nav aria-label="Release history" className="updates-history-nav">
            <a className="btn btn-outline btn-sm" href="#release-archive">Browse the archive</a>
            <a className="btn btn-ghost btn-sm" href="#early-milestones">Early milestones</a>
          </nav>
        )}
        actions={(
          <p className="updates-count">
            <span className="updates-count-dot" aria-hidden="true" />
            {releaseCount(UPDATES_ENTRIES.length + ARCHIVED_RELEASES.length)}
          </p>
        )}
      />

      <div className="updates-layout">
        <nav className="updates-rail" aria-label="Jump to">
          <p className="updates-rail-label" aria-hidden="true">Jump to</p>
          <ul className="updates-months">
            {MONTHS.map(month => {
              const active = month.key === activeMonth
              return (
                <li key={month.key}>
                  <a
                    className={active ? 'updates-month updates-month--active' : 'updates-month'}
                    href={`#v${month.firstVersion}`}
                    aria-current={active ? 'true' : undefined}
                  >
                    <span>{month.label}</span>
                    <span className="updates-month-count">{month.count}</span>
                  </a>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="updates-timeline">
          <div id="latest-updates" className="updates-releases">
            {UPDATES_ENTRIES.map((entry, index) => {
              const featured = index === 0
              const titleId = `v${entry.version}-title`
              return (
                <section
                  key={entry.version}
                  id={`v${entry.version}`}
                  className={featured ? 'updates-release updates-release--featured' : 'updates-release'}
                  data-month={updateMonthKey(entry.date)}
                  aria-labelledby={titleId}
                >
                  <div className="updates-track">
                    <time className="updates-date" dateTime={entry.date}>{formatUpdateDate(entry.date)}</time>
                    <span className="updates-version"><span className="sr-only">Version </span>{entry.version}</span>
                  </div>
                  <span className="updates-spine" aria-hidden="true">
                    <span className="updates-node" />
                  </span>
                  <article className={featured ? 'updates-item updates-item--featured' : 'updates-item'}>
                    {featured ? (
                      <p className="updates-latest">
                        <span className="updates-latest-dot" aria-hidden="true" />
                        Latest
                      </p>
                    ) : null}
                    <h2 id={titleId} className="updates-title">{entry.title}</h2>
                    <ul className="updates-bullets">
                      {entry.bullets.map(bullet => {
                        const Icon = KIND_ICON[bullet.kind]
                        return (
                          <li key={bullet.text} className="updates-bullet">
                            <span className={`updates-chip updates-chip--${bullet.kind}`}>
                              <Icon aria-hidden="true" size={12} strokeWidth={2.4} />
                              {UPDATE_KIND_LABEL[bullet.kind]}
                            </span>
                            {bullet.text}
                          </li>
                        )
                      })}
                    </ul>
                  </article>
                </section>
              )
            })}
          </div>

          <UpdatesArchive />

          <aside className="updates-close" aria-labelledby="updates-close-title">
            <div>
              <p id="updates-close-title" className="updates-close-title">Questions or feedback?</p>
              <p className="updates-close-sub">Read how planning works or send a note to the team.</p>
            </div>
            <div className="updates-close-actions">
              <a className="btn btn-outline btn-sm" {...appLink('/faq')}>FAQ</a>
              <a className="btn btn-ghost btn-sm" href={feedback}>Send feedback</a>
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}
