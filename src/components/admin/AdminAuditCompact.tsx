import { auditActionLabel } from './AdminAuditTab'
// Overview panel: the last four audit rows. It reads the same store slice and
// refresh path as the Audit tab and opens the full log through onOpenFull.
import { useEffect, useMemo, useState, type JSX } from 'react'
import { ChevronRight } from 'lucide-react'
import '../../styles/pages/admin-panels.css'
import {
  refreshAdminAuditNow,
  useAdminAudit,
  useAdminAuditFailed,
  useDb,
  type AdminAuditEntry,
} from '../../store/store'
import { sliceState } from '../../lib/readState'
import { DAY_MS } from '../../lib/dayCount'
import { staggerDelay } from '../../lib/motion'
import { StateBlock } from '../page/StateBlock'

const ROW_LIMIT = 4

function formatNote(detail: Record<string, unknown>): string {
  const parts: string[] = []
  for (const [key, value] of Object.entries(detail)) {
    if (value === null || value === undefined) continue
    const text = Array.isArray(value) ? value.join(', ') : String(value)
    if (text.length > 80) continue
    parts.push(`${key}: ${text}`)
  }
  return parts.join(' · ')
}

function formatWhen(at: number, now: number): string {
  const date = new Date(at)
  const today = new Date(now)
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  }
  const days = Math.floor((now - at) / DAY_MS)
  if (days >= 0 && days < 7) return date.toLocaleDateString([], { weekday: 'short' })
  return date.toLocaleDateString([], { day: 'numeric', month: 'short' })
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts.slice(0, 2).map(part => part[0]).join('')
  return (letters || '?').toUpperCase()
}

function targetLabel(row: AdminAuditEntry, users: Map<string, string>): string {
  if (row.targetType === 'user' && row.targetId) return users.get(row.targetId) ?? row.targetId.slice(0, 8)
  if (row.targetId) return `${row.targetType ?? 'target'} · ${row.targetId.slice(0, 8)}`
  return row.targetType ?? 'Not available'
}

export function AdminAuditCompact({ onOpenFull }: { onOpenFull: () => void }): JSX.Element {
  const audit = useAdminAudit()
  const auditFailedStore = useAdminAuditFailed()
  const db = useDb()
  const auditRead = sliceState(db.sliceReads, 'audit')
  const auditFailed = auditFailedStore || auditRead === 'failed'
  const [refreshing, setRefreshing] = useState(false)
  const [now] = useState(() => Date.now())
  const users = useMemo(() => new Map(db.users.map(user => [user.id, user.profile.name])), [db.users])
  const rows = useMemo(() => [...audit].sort((a, b) => b.at - a.at).slice(0, ROW_LIMIT), [audit])

  useEffect(() => {
    void refreshAdminAuditNow()
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshAdminAuditNow() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { document.removeEventListener('visibilitychange', onVisible) }
  }, [])

  const retry = (
    <button type="button" className="btn btn-outline btn-sm" disabled={refreshing}
      onClick={() => { setRefreshing(true); void refreshAdminAuditNow().finally(() => { setRefreshing(false) }) }}>
      {refreshing ? 'Refreshing…' : 'Retry'}
    </button>
  )

  return (
    <section className="admp-card" aria-labelledby="admp-audit-title">
      <div className="admp-card-head">
        <div className="admp-head-stack">
          <span className="admp-eyebrow">Audit log</span>
          <h2 className="admp-title" id="admp-audit-title">Recent console actions</h2>
        </div>
        <button type="button" className="admp-link-btn" onClick={onOpenFull}>
          Full log <ChevronRight size={15} aria-hidden />
        </button>
      </div>
      {auditFailed && audit.length === 0 && (
        <StateBlock kind="failed" size="compact" title="Could not load the audit log" body="Nothing was lost." actions={retry} />
      )}
      {auditFailed && audit.length > 0 && (
        <StateBlock kind="kept" size="compact" title="Could not refresh the audit log" body="Rows shown may be out of date. Nothing was lost." actions={retry} />
      )}
      {!auditFailed && audit.length === 0 && auditRead === 'reading' && (
        <StateBlock kind="loading" size="compact" title="Loading the audit log" />
      )}
      {!auditFailed && audit.length === 0 && auditRead !== 'reading' && (
        <StateBlock kind="empty" size="compact" title="No admin actions yet" body="Every console action lands here with who did it and when." />
      )}
      {rows.length > 0 && (
        <ol className="admp-audit-list">
          {rows.map((row, index) => {
            const actorName = users.get(row.actorId)
            const initials = actorName ? initialsOf(actorName) : row.actorId.slice(0, 2).toUpperCase()
            const note = formatNote(row.detail)
            return (
              <li className="admp-audit-row" key={row.id} style={{ animationDelay: staggerDelay(index) }}>
                <time className="admp-audit-time" dateTime={new Date(row.at).toISOString()}>{formatWhen(row.at, now)}</time>
                <span className="admp-audit-actor" title={actorName ?? row.actorId.slice(0, 8)}>{initials}</span>
                <span className="admp-audit-copy">
                  <span className="admp-audit-line">
                    <span className="admp-audit-code" title={row.action}>{auditActionLabel(row.action)}</span>
                    <b className="admp-audit-target">{targetLabel(row, users)}</b>
                  </span>
                  {note && <span className="admp-audit-note">{note}</span>}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
