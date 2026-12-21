// Overview panel: system health. Quota items carry a pct and draw a ring;
// the rest are service rows. An item with status 'untracked' says
// "Not tracked yet" rather than showing a sample number.
import type { JSX } from 'react'
import '../../styles/pages/admin-panels.css'
import type { HealthItem, HealthStatus, Loadable } from '../../lib/adminDashboard'
import { staggerDelay } from '../../lib/motion'
import { StateBlock } from '../page/StateBlock'

const RING_RADIUS = 30
const RING_LENGTH = 2 * Math.PI * RING_RADIUS

function isRingItem(item: HealthItem): boolean {
  return item.status !== 'untracked' && item.pct !== null
}

function clampPct(pct: number): number {
  return Math.min(100, Math.max(0, pct))
}

function statusClass(status: HealthStatus): string {
  return `is-${status}`
}

function formatHealthNote(note: string, valueText: string): string {
  if (note === valueText) return ''
  if (valueText === 'Not tracked yet' && note.startsWith('Not tracked yet: ')) {
    const rest = note.slice('Not tracked yet: '.length).trim()
    return rest ? `${rest.charAt(0).toUpperCase()}${rest.slice(1)}` : ''
  }
  return note
}

export function AdminHealth({ items }: { items: Loadable<HealthItem[]> }): JSX.Element {
  return (
    <section className="admp-card admp-health" aria-labelledby="admp-health-title">
      <div className="admp-card-head">
        <div className="admp-head-stack">
          <span className="admp-eyebrow">System health</span>
          <h2 className="admp-title" id="admp-health-title">Quotas and services</h2>
        </div>
      </div>
      {items.status === 'loading' && <StateBlock kind="loading" size="compact" title="Loading health checks" />}
      {items.status === 'error' && <StateBlock kind="failed" size="compact" title="Could not load health checks" body={items.message} />}
      {items.status === 'ready' && items.data.length === 0 && (
        <StateBlock kind="empty" size="compact" title="Not tracked yet" body="Quota and service checks appear here when they are recorded." />
      )}
      {items.status === 'ready' && items.data.length > 0 && (() => {
        const rings = items.data.filter(isRingItem)
        const untracked = items.data.filter(item => item.status === 'untracked')
        const rows = items.data.filter(item => item.status !== 'untracked' && !isRingItem(item))
        return (
          <>
            {untracked.length > 0 && (
              <details className="admp-untracked">
                <summary>{untracked.length} {untracked.length === 1 ? 'check has' : 'checks have'} no monitoring data</summary>
                <p>{untracked.map(item => item.label).join(' · ')}</p>
              </details>
            )}
            {rings.length > 0 && (
              <div className="admp-rings">
                {rings.map((item, index) => {
                  const pct = clampPct(item.pct ?? 0)
                  const label = item.value !== null && item.value.length > 0 && item.value.length <= 5
                    ? item.value
                    : `${Math.round(pct)}%`
                  const offset = RING_LENGTH * (1 - pct / 100)
                  return (
                    <div className="admp-ring-item" key={item.key} style={{ animationDelay: staggerDelay(index) }}>
                      <svg
                        className={`admp-ring ${statusClass(item.status)}`}
                        width="76" height="76" viewBox="0 0 76 76" role="img"
                        aria-label={`${item.label}: ${label}`}
                      >
                        <circle className="admp-ring-track" cx="38" cy="38" r={RING_RADIUS} fill="none" strokeWidth="8" />
                        <circle
                          className="admp-ring-arc" cx="38" cy="38" r={RING_RADIUS} fill="none"
                          strokeWidth="8" strokeLinecap="round"
                          strokeDasharray={RING_LENGTH.toFixed(1)} strokeDashoffset={offset.toFixed(1)}
                          transform="rotate(-90 38 38)"
                        />
                        <text className="admp-ring-text" x="38" y="43" textAnchor="middle" fontSize="15" fontWeight="800">{label}</text>
                      </svg>
                      <span className="admp-ring-copy">
                        <b>{item.label}</b>
                        {item.note && <span>{item.note}</span>}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
            {rows.length > 0 && (
              <div className="admp-health-rows">
                {rows.map((item, index) => {
                  const valueText = item.value ?? 'Not tracked yet'
                  const noteText = formatHealthNote(item.note, valueText)
                  return (
                    <div className="admp-health-row" key={item.key} style={{ animationDelay: staggerDelay(index) }}>
                      <i className={`admp-dot ${statusClass(item.status)}`} aria-hidden="true" />
                      <span className="admp-health-copy">
                        <span className="admp-health-label">{item.label}</span>
                        {noteText && <span className="admp-health-note">{noteText}</span>}
                      </span>
                      <span className="admp-health-value">{valueText}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )
      })()}
    </section>
  )
}
