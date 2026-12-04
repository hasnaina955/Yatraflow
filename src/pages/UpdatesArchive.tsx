import { ARCHIVED_RELEASES, EARLY_MILESTONES, type ArchivedRelease } from '../lib/updatesArchive'
import { formatUpdateDate, formatUpdateMonth, updateMonthKey } from '../lib/updatesContent'

const archiveMonths = new Map<string, ArchivedRelease[]>()
for (const release of ARCHIVED_RELEASES) {
  const key = updateMonthKey(release.date)
  const releases = archiveMonths.get(key)
  if (releases) releases.push(release)
  else archiveMonths.set(key, [release])
}

export function UpdatesArchive() {
  return (
    <>
      <section id="release-archive" className="updates-archive" aria-labelledby="release-archive-title">
        <h2 id="release-archive-title" className="updates-archive-title">Release archive</h2>
        <p>Read the highlights from each older release.</p>
        <nav aria-label="Archive months">
          <ul className="updates-archive-links">
            {[...archiveMonths].map(([key, releases]) => (
              <li key={key}>
                <a className="btn btn-outline btn-sm" href={`#archive-${key}`}>
                  {formatUpdateMonth(releases[0].date)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {[...archiveMonths].map(([key, releases]) => (
          <section key={key} id={`archive-${key}`} className="updates-archive-month" aria-labelledby={`archive-${key}-title`}>
            <div className="updates-archive-month-head">
              <h3 id={`archive-${key}-title`}>{formatUpdateMonth(releases[0].date)}</h3>
              <span>{releases.length} releases</span>
            </div>
            <ol className="updates-archive-list">
              {releases.map(release => (
                <li key={release.version} id={`v${release.version}`} className="updates-archive-row">
                  <div className="updates-archive-meta">
                    <a className="updates-version" href={`#v${release.version}`} aria-label={`Link to version ${release.version}`}>
                      {release.version}
                    </a>
                    <time dateTime={release.date}>{formatUpdateDate(release.date)}</time>
                  </div>
                  <div>
                    <strong>{release.title}</strong>
                    <p>{release.summary}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </section>
      <section id="early-milestones" className="updates-archive" aria-labelledby="early-milestones-title">
        <h2 id="early-milestones-title" className="updates-archive-title">Early milestones</h2>
        <p>The first releases are grouped into periods because not all of them have individual release notes.</p>
        <ol className="updates-archive-list">
          {EARLY_MILESTONES.map(milestone => (
            <li key={milestone.id} className="updates-archive-row">
              <div className="updates-archive-meta">
                <span className="updates-version">{milestone.versions}</span>
                <span>{milestone.period}</span>
              </div>
              <div>
                <strong>{milestone.title}</strong>
                <p>{milestone.summary}</p>
              </div>
            </li>
          ))}
        </ol>
        <a className="btn btn-ghost btn-sm updates-archive-back" href="#latest-updates">Back to latest updates</a>
      </section>
    </>
  )
}
