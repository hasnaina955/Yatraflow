// ============ What's new page ============
// Static, crawler-readable copy: recent releases in plain words, for travellers.
// It reads no store data, so it renders for signed-out visitors too. The list
// lives in lib/updatesContent, so the page and its entries never disagree.
import { PageHeader } from '../components/page/PageHeader'
import { Surface } from '../components/page/Surface'
import { UPDATES_ENTRIES, formatUpdateDate } from '../lib/updatesContent'

export function UpdatesPage() {
  return (
    <div className="container page-enter yf-page updates-page">
      <PageHeader
        headline={{ lead: 'What’s new' }}
        lede="Recent YatraFlow releases, in plain words. The newest is first."
      />
      <div className="updates-releases">
        {UPDATES_ENTRIES.map(entry => (
          <section
            key={entry.version}
            id={`v${entry.version}`}
            className="updates-release"
            aria-labelledby={`v${entry.version}-title`}
          >
            <Surface as="article" className="updates-item">
              <p className="updates-meta">
                <span>Version {entry.version}</span>
                <time dateTime={entry.date}>{formatUpdateDate(entry.date)}</time>
              </p>
              <h2 id={`v${entry.version}-title`} className="updates-title">{entry.title}</h2>
              <ul className="updates-bullets">
                {entry.bullets.map(bullet => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            </Surface>
          </section>
        ))}
      </div>
    </div>
  )
}
