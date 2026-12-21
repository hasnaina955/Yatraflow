import { useEffect, useMemo, useState, type JSX } from 'react'
import { ShieldAlert } from 'lucide-react'
import { compareAdminNames } from '../../lib/adminDirectory'
import { staggerDelay } from '../../lib/motion'
import { sliceState } from '../../lib/readState'
import {
  refreshAdminAuditNow, useAdminAudit, useAdminAuditFailed, useDb,
  type AdminAuditEntry,
} from '../../store/store'
import { StateBlock } from '../page/StateBlock'
import { AdminListSelect } from './AdminListSelect'
import { AdminTabCard, AdminTabSearch, AdminTabToolbar } from './AdminTabPrimitives'
import '../../styles/pages/admin-analytics-audit.css'

export const auditSorts = [
  ['newest', 'Newest first'],
  ['oldest', 'Oldest first'],
  ['action', 'Action A–Z'],
] as const

export type AuditSort = (typeof auditSorts)[number][0]

export function formatAuditDetail(detail: Record<string, unknown>): string {
  const parts: string[] = []
  for (const [key, value] of Object.entries(detail)) {
    if (value === null || value === undefined) continue
    const text = Array.isArray(value) ? value.join(', ') : String(value)
    if (text.length > 80) continue
    parts.push(`${key}: ${text}`)
  }
  return parts.join(' · ') || 'Not available'
}

export function formatAuditTarget(row: Pick<AdminAuditEntry, 'targetType' | 'targetId'>): string {
  return `${row.targetType ?? 'Not available'}${row.targetId ? ` · ${row.targetId.slice(0, 8)}` : ''}`
}

export function auditInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

export function filterAndSortAudit(
  audit: readonly AdminAuditEntry[],
  users: ReadonlyMap<string, string>,
  q: string,
  sort: AuditSort,
): AdminAuditEntry[] {
  const needle = q.trim().toLowerCase()
  return audit
    .filter(row => {
      const target = row.targetType === 'user' && row.targetId ? users.get(row.targetId) : ''
      return !needle || [row.action, row.actorId, users.get(row.actorId), row.targetType, row.targetId, target]
        .some(value => value?.toLowerCase().includes(needle))
    })
    .sort((a, b) => {
      if (sort === 'action') return compareAdminNames(a.action, b.action) || b.at - a.at
      return sort === 'oldest' ? a.at - b.at : b.at - a.at
    })
}

export function AdminAuditTab(): JSX.Element {
  const audit = useAdminAudit()
  const db = useDb()
  const auditRead = sliceState(db.sliceReads, 'audit')
  const auditFailed = useAdminAuditFailed() || auditRead === 'failed'
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<AuditSort>('newest')
  const [refreshing, setRefreshing] = useState(false)
  const users = useMemo(() => new Map(db.users.map(user => [user.id, user.profile.name])), [db.users])
  const actorName = (id: string) => users.get(id) ?? id.slice(0, 8)
  const rows = useMemo(() => filterAndSortAudit(audit, users, q, sort), [audit, q, sort, users])
  const refreshAudit = () => {
    setRefreshing(true)
    void refreshAdminAuditNow().finally(() => setRefreshing(false))
  }

  useEffect(() => {
    void refreshAdminAuditNow()
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshAdminAuditNow() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  return (
    <AdminTabCard className="admaa-audit-card" eyebrow="Audit log" title="Admin action log">
      <AdminTabToolbar className="admaa-audit-toolbar">
        <AdminTabSearch
          value={q}
          onChange={setQ}
          placeholder="Action, actor, or target"
          ariaLabel="Search audit log"
        />
        <AdminListSelect
          label="Sort by"
          name="Sort audit log"
          value={sort}
          options={auditSorts}
          onChange={setSort}
        />
        <button
          type="button"
          className="btn btn-outline admaa-audit-action"
          disabled={refreshing}
          onClick={refreshAudit}
        >
          {refreshing ? 'Refreshing…' : 'Refresh log'}
        </button>
      </AdminTabToolbar>

      {audit.length > 0 && (
        <p className="admt-count admaa-count" role="status">
          {rows.length} of {audit.length} recent actions
        </p>
      )}

      {auditFailed && (
        <StateBlock
          kind={audit.length > 0 ? 'kept' : 'failed'}
          size="compact"
          role="status"
          title="The audit log couldn't be read."
          body="Rows shown below may be out of date. Nothing was lost."
          actions={(
            <button
              type="button"
              className="btn btn-outline btn-sm admaa-audit-action"
              disabled={refreshing}
              onClick={refreshAudit}
            >
              {refreshing ? 'Refreshing…' : 'Retry'}
            </button>
          )}
        />
      )}

      {audit.length === 0 && auditRead === 'reading' && !auditFailed ? (
        <StateBlock kind="loading" size="compact" title="Loading the audit log…" />
      ) : rows.length === 0 && (!auditFailed || audit.length > 0) ? (
        <StateBlock
          kind="empty"
          size="compact"
          icon={<ShieldAlert size={38} aria-hidden="true" />}
          title={audit.length ? 'No matching actions' : 'No admin actions yet'}
          body={audit.length
            ? 'Clear the search to see the recent log.'
            : 'Every disable, visibility flip, removal, unpublish and delete lands here with who did it and when.'}
        />
      ) : rows.length > 0 ? (
        <>
          <div className="admt-row-cols admaa-audit-cols" aria-hidden="true">
            <span>When</span>
            <span>Actor</span>
            <span>Action and target</span>
            <span>Detail</span>
          </div>
          <ol className="admt-rows admaa-audit-list" aria-label="Audit log">
            {rows.map((entry, index) => {
              const actor = actorName(entry.actorId)
              const when = new Date(entry.at)
              return (
                <li
                  key={entry.id}
                  className="admt-row admaa-audit-row"
                  style={{ animationDelay: staggerDelay(index) }}
                >
                  <div className="admaa-audit-when">
                    <time
                      className="admaa-audit-time"
                      dateTime={Number.isFinite(entry.at) ? when.toISOString() : undefined}
                    >
                      {when.toLocaleString()}
                    </time>
                  </div>
                  <div className="admaa-audit-actor">
                    <span className="admaa-audit-avatar" aria-hidden="true">{auditInitials(actor)}</span>
                    <span className="admaa-audit-actor-name">{actor}</span>
                  </div>
                  <div className="admaa-audit-main">
                    <code className="admaa-audit-action-pill">{entry.action}</code>
                    <span className="admaa-audit-target">{formatAuditTarget(entry)}</span>
                  </div>
                  <div className="admaa-audit-detail">{formatAuditDetail(entry.detail)}</div>
                </li>
              )
            })}
          </ol>
        </>
      ) : null}
    </AdminTabCard>
  )
}
