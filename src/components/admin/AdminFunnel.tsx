import { Sparkles } from 'lucide-react'
import { StateBlock } from '../page/StateBlock'
import type { FunnelSummary, Loadable } from '../../lib/adminDashboard'

function formatCount(n: number): string {
  return Math.round(n).toLocaleString('en-IN')
}

export function AdminFunnel({ funnel }: { funnel: Loadable<FunnelSummary> }) {
  return (
    <section className="adm-dash-card adm-funnel" aria-label="Buyer funnel">
      <div className="adm-card-head">
        <div>
          <span className="adm-kicker">Buyer funnel</span>
          <h2 className="adm-dash-title">Browse → fork → pay</h2>
        </div>
      </div>

      {funnel.status === 'loading' ? (
        <StateBlock kind="loading" size="compact" title="Loading funnel" />
      ) : funnel.status === 'error' ? (
        <StateBlock kind="failed" size="compact" title="Funnel unavailable" body={funnel.message} />
      ) : funnel.data.steps.length === 0 ? (
        <StateBlock kind="empty" size="compact" title="Not tracked yet" body="Funnel steps appear here after routes record views." />
      ) : (() => {
        const { steps, weakestKey } = funnel.data
        const maxCount = Math.max(...steps.map(s => s.count), 1)
        const weakIdx = weakestKey ? steps.findIndex(s => s.key === weakestKey) : -1
        const weakStep = weakIdx >= 0 ? steps[weakIdx] : null
        const prevStep = weakIdx > 0 ? steps[weakIdx - 1] : null

        return (
          <>
            <ol className="adm-funnel-steps">
              {steps.map((step, idx) => {
                const rawPct = (step.count / maxCount) * 100
                const barWidth = step.count > 0 ? Math.max(8, Math.min(100, rawPct)) : 0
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
                    <span className="adm-funnel-note">
                      {step.pctOfPrevious !== null
                        ? (step.note.startsWith('Latest ')
                            ? `${step.pctOfPrevious.toFixed(1)}% of previous · ${step.note}`
                            : `${step.pctOfPrevious.toFixed(1)}% of previous`)
                        : step.note}
                    </span>
                  </li>
                )
              })}
            </ol>

            {weakStep ? (
              <div className="adm-funnel-callout" role="note">
                <Sparkles size={16} className="adm-funnel-callout-icon" aria-hidden="true" />
                <span>
                  <b>{prevStep ? `${prevStep.label} → ${weakStep.label}` : weakStep.label} is the weak step.</b>
                  {weakStep.pctOfPrevious !== null ? ` ${weakStep.pctOfPrevious.toFixed(1)}% conversion from previous step.` : ''}
                </span>
              </div>
            ) : null}
          </>
        )
      })()}
    </section>
  )
}
