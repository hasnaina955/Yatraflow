import { useEffect, useMemo, useState, type JSX } from 'react'
import { RefreshCw, ShieldAlert } from 'lucide-react'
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

const ACTION_LABELS = new Map([
  ['user.disable', 'Disabled account'],
  ['user.enable', 'Enabled account'],
  ['user.set_creator', 'Changed creator access'],
  ['user.delete', 'Deleted account'],
  ['trip.set_visibility', 'Changed trip visibility'],
  ['trip.remove_member', 'Removed trip member'],
  ['trip.delete', 'Deleted trip'],
  ['trip.purge', 'Permanently deleted trip'],
  ['publication.unpublish', 'Unpublished plan'],
  ['pub.unpublish', 'Unpublished plan'],
  ['creator_claim.create', 'Created creator claim'],
  ['creator_claim.revoke', 'Revoked creator claim'],
])

export function auditActionLabel(action: string): string {
  return ACTION_LABELS.get(action) ?? action.replace(/[._]+/g, ' ').replace(/^./, initial => initial.toUpperCase())
}

export function formatAuditDetail(detail: Record<string, unknown>): string {
  return Object.entries(detail).map(([key, value]) =>
    `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`,
  ).join(' · ') || 'Not available'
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

function auditTargetName(
  row: AdminAuditEntry, users: ReadonlyMap<string, string>, trips: ReadonlyMap<string, string>,
): string | undefined {
  if (row.targetType === 'user' && row.targetId) return users.get(row.targetId)
  if (row.targetType === 'trip') {
    if (typeof row.detail.name === 'string' && row.detail.name.trim()) return row.detail.name
    if (row.targetId) return trips.get(row.targetId)
  }
  return undefined
}

export function filterAndSortAudit(
  audit: readonly AdminAuditEntry[],
  users: ReadonlyMap<string, string>,
  q: string,
  sort: AuditSort,
  trips: ReadonlyMap<string, string> = new Map(),
): AdminAuditEntry[] {
  const needle = q.trim().toLowerCase()
  return audit
    .filter(row => {
      if (!needle) return true
      return [
        row.action, auditActionLabel(row.action), row.id, row.actorId, users.get(row.actorId), row.targetType,
        row.targetId, auditTargetName(row, users, trips), formatAuditDetail(row.detail),
      ].some(value => value?.toLowerCase().includes(needle))
    })
    .sort((a, b) => {
      if (sort === 'action') return compareAdminNames(auditActionLabel(a.action), auditActionLabel(b.action)) || b.at - a.at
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
  const trips = useMemo(() => new Map(db.trips.map(trip => [trip.id, trip.name])), [db.trips])
  const actorName = (id: string) => users.get(id) || id.slice(0, 8)
  const rows = useMemo(() => filterAndSortAudit(audit, users, q, sort, trips), [audit, q, sort, users, trips])
  const refreshAudit = () => {
    setRefreshing(true)
    void refreshAdminAuditNow().finally(() => { setRefreshing(false) })
  }

  useEffect(() => {
    void refreshAdminAuditNow()
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshAdminAuditNow() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { document.removeEventListener('visibilitychange', onVisible) }
  }, [])

  return (
    <AdminTabCard
      className="admaa-audit-card"
      eyebrow="Audit log"
      title="Admin action log"
      actions={(
        <button
          type="button"
          className="btn btn-outline btn-sm admaa-audit-action"
          disabled={refreshing}
          onClick={refreshAudit}
          aria-label="Refresh log"
        >
          <RefreshCw size={15} aria-hidden="true" />
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      )}
    >
      <AdminTabToolbar className="admaa-audit-toolbar">
        <AdminTabSearch
          value={q}
          onChange={setQ}
          placeholder="Action, name or ID"
          ariaLabel="Search audit log"
        />
        <AdminListSelect
          label="Sort by"
          name="Sort audit log"
          value={sort}
          options={auditSorts}
          onChange={setSort}
        />
      </AdminTabToolbar>

      {audit.length > 0 && (
        <p className="admt-count admaa-count" role="status">
          Recent actions · {rows.length} of {audit.length}
        </p>
      )}

      {auditFailed && (
        <StateBlock
          kind={audit.length > 0 ? 'kept' : 'failed'}
          size="compact"
          role="status"
          title="The audit log couldn't be read."
          body={audit.length ? 'Rows shown below may be out of date. Nothing was lost.' : 'Try again to load recent actions.'}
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
            : 'This log shows who made a change in the console and when.'}
        />
      ) : rows.length > 0 ? (
        <>
          <div className="admt-row-cols admaa-audit-cols" aria-hidden="true">
            <span>When</span>
            <span>Actor</span>
            <span>Action and target</span>
            <span>Record</span>
          </div>
          <ol className="admt-rows admaa-audit-list" aria-label="Audit log">
            {rows.map((entry, index) => {
              const actor = actorName(entry.actorId)
              const when = new Date(entry.at)
              const target = auditTargetName(entry, users, trips) || formatAuditTarget(entry)
              const action = auditActionLabel(entry.action)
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
                      {when.toLocaleString('en-GB', {
                        day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
                      })}
                    </time>
                  </div>
                  <div className="admaa-audit-actor">
                    <span className="admaa-audit-avatar" aria-hidden="true">{auditInitials(actor)}</span>
                    <span className="admaa-audit-actor-name">{actor}</span>
                  </div>
                  <div className="admaa-audit-main">
                    <strong>{action}</strong>
                    <span className="admaa-audit-target">{target}</span>
                  </div>
                  <details className="admaa-details admaa-audit-detail">
                    <summary>Details<span className="sr-only"> · {action} · {target}</span></summary>
                    <dl>
                      <dt>Action</dt><dd><code>{entry.action}</code></dd>
                      <dt>Detail</dt><dd>{formatAuditDetail(entry.detail)}</dd>
                      <dt>Actor ID</dt><dd>{entry.actorId}</dd>
                      <dt>Target type</dt><dd>{entry.targetType ?? 'Not available'}</dd>
                      <dt>Target ID</dt><dd>{entry.targetId ?? 'Not available'}</dd>
                      <dt>Record ID</dt><dd>{entry.id}</dd>
                    </dl>
                  </details>
                </li>
              )
            })}
          </ol>
        </>
      ) : null}
    </AdminTabCard>
  )
}
