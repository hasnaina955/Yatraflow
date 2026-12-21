import { StateBlock } from '../page/StateBlock'
import type { FunnelSummary, Loadable } from '../../lib/adminDashboard'

function formatCount(n: number): string {
  return Math.round(n).toLocaleString('en-IN')
}

export function AdminFunnel({ funnel, onRetry }: { funnel: Loadable<FunnelSummary>; onRetry?: () => void }) {
  return (
    <section className="adm-dash-card adm-funnel" aria-label="Route activity">
      <div className="adm-card-head">
        <div>
          <span className="adm-kicker">Route activity</span>
          <h2 className="adm-dash-title">Views, forks and sales</h2>
        </div>
      </div>

      {funnel.status === 'loading' ? (
        <StateBlock kind="loading" size="compact" title="Loading activity" />
      ) : funnel.status === 'error' ? (
        <StateBlock kind="failed" size="compact" title="Activity unavailable" body={funnel.message}
          actions={onRetry && <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}>Try again</button>} />
      ) : funnel.data.steps.length === 0 ? (
        <StateBlock kind="empty" size="compact" title="Not tracked yet" body="Views, forks and paid unlocks appear here." />
      ) : (() => {
        const { steps } = funnel.data
        const maxCount = Math.max(...steps.map(s => s.count), 1)
        return (
          <>
            <ol className="adm-funnel-steps">
              {steps.map((step, idx) => {
                const barWidth = (step.count / maxCount) * 100
                const stepTone = idx === steps.length - 1 ? 'amber' : `teal-${Math.min(idx, 2)}`
                return (
                  <li key={step.key} className="adm-funnel-step">
                    <div className="adm-funnel-row">
                      <b className="adm-funnel-label">{step.label}</b>
                      <b className="adm-funnel-count">{formatCount(step.count)}</b>
                    </div>
                    <div className="adm-funnel-track" aria-hidden="true">
                      <div
                        className={`adm-funnel-fill adm-funnel-fill--${stepTone} adm-motion-growx`}
                        data-stagger={Math.min(idx, 5)}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                    <span className="adm-funnel-note">{step.note}</span>
                  </li>
                )
              })}
            </ol>

            <p className="adm-state-copy">Each count comes from a separate record. A buyer can unlock a route without forking it.</p>
          </>
        )
      })()}
    </section>
  )
}
