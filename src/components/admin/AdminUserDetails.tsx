// ============ Admin profile slide-in drawer ============
import '../../styles/pages/admin-people.css'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Lock, Sparkles, Trash2, Unlock, X } from 'lucide-react'
import { auditActionLabel } from './AdminAuditTab'
import { RegionArt } from '../RegionArt'
import { ConfirmDialog } from '../ui'
import { adminUserRecords } from '../../lib/adminDirectory'
import { appLink } from '../../lib/appLink'
import { formatInrShort } from '../../lib/engine'
import { buildSalesLedger } from '../../lib/earnings'
import { motionExitTiming, prefersReducedMotion } from '../../lib/motion'
import { rowsView, sliceState, type ReadState } from '../../lib/readState'
import { useAdminRevenue } from '../../lib/useAdminRevenue'
import {
  adminDeleteUser,
  readAdminDeleteImpact,
  type AdminDeleteImpact,
  adminSetCreator,
  adminSetDisabled,
  refreshAdminAuditNow,
  rereadPublicSlices,
  rereadTrips,
  useDb,
  useSessionUserId,
} from '../../store/store'
import type { PrivateUser } from '../../data/types'
import {
  AdminPeopleAvatar,
  buildUserActivitySeries,
  formatJoinDate,
  formatRelativeTime,
  sparklineGeometry,
} from './AdminPeople'

export type CreatorEarnedState =
  | { status: 'loading' }
  | { status: 'error'; reason?: string }
  | { status: 'ready'; netInr: number; grossInr: number; salesCount: number }

export interface AdminUserDetailsProps {
  user: PrivateUser
  onClose: () => void
  /** Signed-in admin account ID. Defaults to useSessionUserId(). */
  meId?: string | null
  /** Optional pre-fetched creator earnings state from AdminPeople. */
  earned?: CreatorEarnedState
  onRetryRevenue?: () => void
  accountCurrent?: boolean
  /** Called after permanent account deletion succeeds. */
  onAccountDeleted?: (userId: string) => void
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const HISTORY_LIMIT = 10

type HistoryItem = { id: string; text: string; at: number }
type Operation = 'creator' | 'disable' | 'enable' | 'delete' | 'activity' | 'audit' | 'counts' | 'profile'

export function recentAccountHistory(records: Pick<ReturnType<typeof adminUserRecords>, 'activity' | 'audit'>, userId: string) {
  // adminUserRecords orders each source independently, newest first.
  return {
    activity: records.activity.slice(0, HISTORY_LIMIT).map(row => ({
      id: row.id,
      text: `${row.verb}${row.target ? ` ${row.target}` : ''}`,
      at: row.at,
    })),
    audit: records.audit.slice(0, HISTORY_LIMIT).map(row => ({
      id: row.id,
      text: `${auditActionLabel(row.action)} · ${row.actorId === userId ? 'By this account' : 'On this account'}`,
      at: row.at,
    })),
  }
}

function AccountHistory({ label, read, items, busy, retrying, onRetry }: {
  label: string
  read: ReadState
  items: HistoryItem[]
  busy: boolean
  retrying: boolean
  onRetry: () => void
}) {
  const view = rowsView(read, items.length)
  const [expanded, setExpanded] = useState(false)
  return (
    <section className="adm-drawer-section" aria-label={label}>
      <h3 className="adm-drawer-section-label">{label}</h3>
      {read === 'reading' && (
        <p role="status" className="adm-drawer-note">{items.length ? 'Refreshing… Showing the last results.' : 'Loading…'}</p>
      )}
      {read === 'failed' && (
        <div className="adm-ppl-read-note">
          <p role="status" className="adm-drawer-note">
            {view === 'kept' ? 'Refresh failed. Showing the last results.' : `Could not load ${label.toLowerCase()}.`}
          </p>
          <button type="button" className="adm-drawer-btn" disabled={busy} onClick={onRetry}
            aria-label={`Retry ${label.toLowerCase()}`}>
            {retrying ? 'Trying…' : 'Try again'}
          </button>
        </div>
      )}
      {view === 'empty' && <p className="adm-drawer-note">No {label.toLowerCase()} in the loaded records.</p>}
      {items.length > 0 && (
        <ul className="adm-drawer-list">
          {items.slice(0, expanded ? items.length : 3).map(item => (
            <li key={item.id} className="adm-drawer-list-row">
              <span className="adm-drawer-list-main">{item.text}</span>
              <time className="adm-drawer-list-time" dateTime={item.at > 0 ? new Date(item.at).toISOString() : undefined}>
                {formatRelativeTime(item.at)}
              </time>
            </li>
          ))}
        </ul>
      )}
      {items.length > 3 && (
        <button className="btn btn-ghost btn-sm" type="button" aria-expanded={expanded}
          onClick={() => { setExpanded(value => !value) }}>
          {expanded ? 'Show less' : `Show all ${items.length} entries`}
        </button>
      )}
    </section>
  )
}

export function AdminUserDetails({
  user,
  onClose,
  meId: meIdProp,
  earned: earnedProp,
  onRetryRevenue,
  accountCurrent = true,
  onAccountDeleted,
}: AdminUserDetailsProps) {
  const db = useDb()
  const sessionUserId = useSessionUserId()
  const meId = meIdProp === undefined ? sessionUserId : meIdProp
  const isMe = user.id === meId

  const titleId = useId()
  const drawerRef = useRef<HTMLDivElement>(null)
  const operationRef = useRef<Operation | null>(null)
  const deleteStatusRef = useRef<HTMLParagraphElement>(null)
  const closeTimerRef = useRef<number | null>(null)
  const closingRef = useRef(false)

  const [closing, setClosing] = useState(false)
  const [confirmDisable, setConfirmDisable] = useState(false)
  const [showTrips, setShowTrips] = useState(false)
  const [showPubs, setShowPubs] = useState(false)
  const [deleteEmailInput, setDeleteEmailInput] = useState('')
  const [deleteForce, setDeleteForce] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const busy = operation !== null || closing
  const deleting = operation === 'delete'

  useLayoutEffect(() => {
    if (deleting || deleteError) deleteStatusRef.current?.focus()
  }, [deleting, deleteError])

  // Share the cached revenue read when mounted standalone (no earned prop).
  const revenue = useAdminRevenue(earnedProp === undefined)

  const earned = useMemo<CreatorEarnedState>(() => {
    if (earnedProp !== undefined) return earnedProp
    if (revenue.status === 'loading') return { status: 'loading' }
    if (revenue.status === 'error') return { status: 'error', reason: revenue.message }
    if (revenue.truncated) {
      return { status: 'error', reason: 'Exceeds 1,000-sale read cap' }
    }
    const mine = revenue.rows.filter(row => row.creatorId === user.id)
    const ledger = buildSalesLedger(mine, id => id)
    return {
      status: 'ready',
      netInr: ledger.netInr,
      grossInr: ledger.grossInr,
      salesCount: ledger.rows.length,
    }
  }, [earnedProp, revenue, user.id])

  const requestClose = useCallback(() => {
    if (closingRef.current || operationRef.current === 'delete') return
    closingRef.current = true
    if (prefersReducedMotion()) {
      onClose()
      return
    }
    setClosing(true)
    const { duration } = motionExitTiming('--motion-med')
    closeTimerRef.current = window.setTimeout(() => {
      onClose()
    }, duration)
  }, [onClose])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    }
  }, [])

  // Focus trap, Escape close, body scroll lock, and return focus on unmount.
  useLayoutEffect(() => {
    const previouslyFocused = document.activeElement
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const firstBtn = drawerRef.current?.querySelector<HTMLElement>('.adm-drawer-close')
      ?? drawerRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
    firstBtn?.focus({ preventScroll: true })

    return () => {
      document.body.style.overflow = prevOverflow
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true })
      }
    }
  }, [])

  useLayoutEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmDisable) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        requestClose()
        return
      }
      if (e.key === 'Tab' && drawerRef.current) {
        const focusables = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter(el => !el.closest('[inert]'))
        if (!focusables.length) {
          e.preventDefault()
          drawerRef.current.focus({ preventScroll: true })
          return
        }
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (!focusables.some(el => el === document.activeElement)) {
          e.preventDefault()
          ;(e.shiftKey ? last : first).focus()
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => { window.removeEventListener('keydown', onKeyDown, true) }
  }, [confirmDisable, requestClose])

  const records = useMemo(
    () => adminUserRecords(user.id, db.trips, db.published, db.activity, db.adminAudit),
    [user.id, db.trips, db.published, db.activity, db.adminAudit],
  )
  const tripsRead = sliceState(db.sliceReads, 'trips')
  const publishedRead = sliceState(db.sliceReads, 'suggested itineraries')
  const activityRead = sliceState(db.sliceReads, 'activity')
  const auditRead = db.adminAuditFailed ? 'failed' : sliceState(db.sliceReads, 'audit')

  const pubCount = records.publications.length
  const [reviewSeq, setReviewSeq] = useState(0)
  const impactKey = JSON.stringify([user.id, user.email, reviewSeq, accountCurrent,
    records.memberships.filter(row => row.member.role === 'owner').map(row => row.trip.id).sort(),
    records.publications.map(row => row.id).sort()])
  const [review, setReview] = useState<{ key: string; value: AdminDeleteImpact | null }>()
  useEffect(() => {
    if (isMe || !accountCurrent) return
    let live = true
    void readAdminDeleteImpact(user.id).then(value => {
      if (live) setReview({ key: impactKey, value })
    })
    return () => { live = false }
  }, [accountCurrent, isMe, user.id, impactKey])
  const checked = review?.key === impactKey ? review.value : undefined
  const deletePubCount = checked?.publications.length ?? 0
  const deleteCountsReady = tripsRead === 'ready' && publishedRead === 'ready' && !!checked
  const isDisabled = Boolean(user.profile.isDisabled)

  const activity30d = useMemo(
    () => (activityRead === 'ready' ? buildUserActivitySeries(user.id, db.activity, 30) : []),
    [activityRead, db.activity, user.id],
  )
  const spark30d = useMemo(() => sparklineGeometry(activity30d, 330, 46, 5), [activity30d])

  const recent = useMemo(() => recentAccountHistory(records, user.id), [records, user.id])

  // Bind confirmation to the current impact. A changed set of listings needs fresh consent.
  const impact = JSON.stringify([impactKey, checked, deleteCountsReady])
  const [confirmedImpact, setConfirmedImpact] = useState(impact)
  if (!deleting && confirmedImpact !== impact) {
    setConfirmedImpact(impact)
    setDeleteEmailInput('')
    setDeleteForce(false)
  }

  async function runOperation(kind: Operation, action: () => Promise<boolean> | Promise<void>) {
    if (operationRef.current || closingRef.current) return
    operationRef.current = kind
    setOperation(kind)
    setActionError(null)
    setDeleteError(null)
    try {
      const result = await action()
      if (kind === 'delete' && result === true) {
        onAccountDeleted?.(user.id)
        onClose()
      } else if (result === false) {
        if (kind === 'delete') {
          setReviewSeq(seq => seq + 1)
          setDeleteError('Could not delete this account. Check the error notice and review the account before you try again.')
        } else setActionError('Could not update this account. Check the error notice and try again.')
      }
    } catch {
      if (kind === 'delete') setDeleteError('Could not confirm deletion. Refresh the account before you try again.')
      else setActionError('Could not complete the request. Try again.')
    } finally {
      operationRef.current = null
      setOperation(null)
    }
  }

  const retryCounts = () => void runOperation('counts', async () => {
    // The signed-in trips read also fetches publications, memberships and activity.
    if (tripsRead === 'failed') await rereadTrips()
    else if (publishedRead === 'failed') await rereadPublicSlices()
    setReviewSeq(seq => seq + 1)
  })

  const emailConfirmMatches =
    user.email.trim() !== '' &&
    deleteEmailInput.trim().toLowerCase() === user.email.trim().toLowerCase()

  const canDelete = !busy && accountCurrent && !isMe && Boolean(meId) && deleteCountsReady &&
    emailConfirmMatches && (deletePubCount === 0 || deleteForce)

  const earnedDisplay = (() => {
    if (earned.status === 'loading') return { value: 'Loading…', muted: true, title: undefined }
    if (earned.status === 'error') return { value: 'Unavailable', muted: true, title: earned.reason }
    if (!user.profile.isCreator && pubCount === 0 && earned.salesCount === 0) {
      return { value: 'N/A', muted: true, title: undefined }
    }
    return { value: formatInrShort(earned.netInr), muted: false, title: undefined }
  })()

  return (
    <>
      <div
        className={`adm-drawer-backdrop${closing ? ' is-closing' : ''}`}
        onMouseDown={e => { if (e.target === e.currentTarget) requestClose() }}
      >
        <div
          ref={drawerRef}
          className="adm-drawer"
          role="dialog"
          tabIndex={-1}
          aria-modal="true"
          aria-labelledby={titleId}
          inert={confirmDisable ? true : undefined}
        >
          <div className="adm-drawer-cover" aria-hidden="true">
            <RegionArt id="coorg-1" ratio="4:1" sizes="(max-width: 600px) 100vw, 420px" fallback={null} eager />
          </div>

          <div className="adm-drawer-top">
            <button
              type="button"
              className="adm-drawer-close"
              aria-label="Close account details"
              disabled={deleting}
              onClick={requestClose}
            >
              <X size={18} aria-hidden />
            </button>
          </div>

          <div className="adm-drawer-hero">
            <AdminPeopleAvatar user={user} size="lg" />
            <div className="adm-drawer-heading">
              <h2 id={titleId} className="adm-drawer-name">{user.profile.name}</h2>
              <span className="adm-drawer-sub">
                {user.email || 'Email unavailable'}
              </span>
            </div>
          </div>

          <div className="adm-drawer-chips">
            {isMe && <span className="adm-ppl-pill adm-ppl-pill--admin">Admin</span>}
            {user.profile.isCreator && <span className="adm-ppl-pill adm-ppl-pill--creator"><Sparkles size={12} aria-hidden />Creator</span>}
            <span className={`adm-ppl-pill ${isDisabled ? 'adm-ppl-pill--disabled' : 'adm-ppl-pill--active'}`}>
              <span className="adm-ppl-dot" aria-hidden="true" />
              {isDisabled ? 'Disabled' : 'Active'}
            </span>
            {user.profile.homeCity && (
              <span className="adm-ppl-pill adm-ppl-pill--neutral">{user.profile.homeCity}</span>
            )}
          </div>

          <dl className="adm-drawer-meta">
            <div><dt>Joined</dt><dd>{formatJoinDate(user.createdAt)}</dd></div>
            <div><dt>Account ID</dt><dd>{user.id}</dd></div>
          </dl>

          <div className="adm-drawer-stats" aria-label="Account summary">
            <div className="adm-drawer-stat">
              <span className="adm-drawer-stat-label">Trips</span>
              <span className={`adm-drawer-stat-value${tripsRead === 'ready' ? '' : ' is-muted'}`}>
                {tripsRead === 'ready' ? records.memberships.length : tripsRead === 'reading' ? 'Loading…' : 'Unavailable'}
              </span>
            </div>
            <div className="adm-drawer-stat">
              <span className="adm-drawer-stat-label">Listings</span>
              <span className={`adm-drawer-stat-value${publishedRead === 'ready' ? '' : ' is-muted'}`}>
                {publishedRead === 'ready' ? pubCount : publishedRead === 'reading' ? 'Loading…' : 'Unavailable'}
              </span>
            </div>
            <div className="adm-drawer-stat">
              <span className="adm-drawer-stat-label">Net earned</span>
              <span className={`adm-drawer-stat-value${earnedDisplay.muted ? ' is-muted' : ''}`} title={earnedDisplay.title}>
                {earnedDisplay.value}
              </span>
            </div>
          </div>
          {earned.status === 'error' && (
            <div className="adm-ppl-read-note">
              <p className="adm-ppl-hint" role="status">{earned.reason || 'Could not load earnings.'}</p>
              <button type="button" className="adm-drawer-btn" disabled={busy} onClick={onRetryRevenue ?? revenue.retry}>Retry earnings</button>
            </div>
          )}

          {!accountCurrent && !deleting && (
            <div className="adm-ppl-read-note">
              <p className="adm-drawer-note" role="alert">These account details may be out of date. Refresh before you make changes.</p>
              <button className="adm-drawer-btn" type="button" disabled={busy}
                onClick={() => void runOperation('profile', rereadTrips)}>
                {operation === 'profile' ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
          )}

          <div className="adm-drawer-actions">
            <button
              type="button"
              className="adm-drawer-btn"
              disabled={busy || !accountCurrent}
              onClick={() => void runOperation('creator', () => adminSetCreator(user.id, !user.profile.isCreator))}
            >
              <Sparkles size={15} aria-hidden />
              {operation === 'creator' ? 'Saving…' : user.profile.isCreator ? 'Remove creator role' : 'Make creator'}
            </button>
            {!isMe && (
              <button
                type="button"
                className={`adm-drawer-btn${isDisabled ? '' : ' adm-drawer-btn--danger-soft'}`}
                disabled={busy || !accountCurrent || !meId}
                onClick={() => {
                  if (isDisabled) void runOperation('enable', () => adminSetDisabled(user.id, false))
                  else setConfirmDisable(true)
                }}
              >
                {isDisabled ? <Unlock size={15} aria-hidden /> : <Lock size={15} aria-hidden />}
                {operation === 'disable' ? 'Disabling…' : operation === 'enable' ? 'Enabling…' : isDisabled ? 'Re-enable' : 'Disable'}
              </button>
            )}
          </div>
          {actionError && <p className="adm-drawer-note" role="alert">{actionError}</p>}

          {activityRead === 'ready' && spark30d.total > 0 && (
            <div className="adm-drawer-section">
              <span className="adm-drawer-section-label">Trip activity · Last 30 days</span>
              <svg
                className="adm-ppl-spark adm-ppl-spark--drawer"
                viewBox="0 0 330 46"
                role="img"
                aria-label={`${spark30d.total} actions in the last 30 days`}
              >
                <path className="adm-ppl-spark-area" d={spark30d.area} />
                <path className="adm-ppl-spark-line" pathLength={1} d={spark30d.line} />
                <circle className="adm-ppl-spark-dot" cx={spark30d.lastX} cy={spark30d.lastY} r="3.5" />
              </svg>
            </div>
          )}

          <AccountHistory label="Recent trip activity" read={activityRead} items={recent.activity}
            busy={busy} retrying={operation === 'activity'} onRetry={() => void runOperation('activity', rereadTrips)} />
          <AccountHistory label="Recent admin actions" read={auditRead} items={recent.audit}
            busy={busy} retrying={operation === 'audit'} onRetry={() => void runOperation('audit', refreshAdminAuditNow)} />

          <div inert={deleting}>
            <button
              type="button"
              className="adm-drawer-details-toggle"
              aria-expanded={showTrips}
              onClick={() => { setShowTrips(v => !v) }}
            >
              <span>Trips{tripsRead === 'ready' ? ` (${records.memberships.length})` : ''}</span>
              <ChevronDown size={17} aria-hidden />
            </button>
            {showTrips && tripsRead === 'failed' && records.memberships.length > 0 && (
              <p className="adm-drawer-note" role="status">Refresh failed. Showing the last trip records.</p>
            )}
            {showTrips && (
              tripsRead === 'reading' ? (
                <p className="adm-drawer-note" role="status">Loading trips…</p>
              ) : tripsRead === 'failed' && records.memberships.length === 0 ? (
                <p className="adm-drawer-note" role="status">Trips are unavailable.</p>
              ) : records.memberships.length === 0 ? (
                <p className="adm-drawer-note">No trip memberships.</p>
              ) : (
                <ul className="adm-drawer-records">
                  {records.memberships.map(({ trip, member }) => (
                    <li key={trip.id}>
                      <a {...appLink(`/mytrips/${trip.id}`)}>
                        {trip.name}
                        <span>{member.role} · {trip.visibility} · joined {formatJoinDate(member.joinedAt)}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )
            )}

            <button
              type="button"
              className="adm-drawer-details-toggle"
              aria-expanded={showPubs}
              onClick={() => { setShowPubs(v => !v) }}
            >
              <span>Publications{publishedRead === 'ready' ? ` (${pubCount})` : ''}</span>
              <ChevronDown size={17} aria-hidden />
            </button>
            {showPubs && publishedRead === 'failed' && pubCount > 0 && (
              <p className="adm-drawer-note" role="status">Refresh failed. Showing the last publication records.</p>
            )}
            {showPubs && (
              publishedRead === 'reading' ? (
                <p className="adm-drawer-note" role="status">Loading publications…</p>
              ) : publishedRead === 'failed' && pubCount === 0 ? (
                <p className="adm-drawer-note" role="status">Publications are unavailable.</p>
              ) : pubCount === 0 ? (
                <p className="adm-drawer-note">No published itineraries.</p>
              ) : (
                <ul className="adm-drawer-records">
                  {records.publications.map(row => (
                    <li key={row.id}>
                      <a {...appLink(`/pub/${row.id}`)}>
                        {row.title}
                        <span>{row.unpublishedAt ? 'Withdrawn' : 'Live'} · {row.views} views · {row.copies} forks</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )
            )}
          </div>

          {!isMe && (
            <div className="adm-drawer-danger">
              <span className="adm-drawer-danger-title">Delete this account</span>
              {deleteCountsReady ? (
                <>
                  <p className="adm-drawer-danger-copy">
                    This permanently deletes the account and all its trips, including those in Trash.
                    We found <strong>{checked.ownedTrips.length} owned trip{checked.ownedTrips.length === 1 ? '' : 's'}</strong>. Everyone loses those plans, expenses, votes and activity.
                  </p>
                  <p className="adm-drawer-danger-copy">
                    Other owners keep their trips. This removes the user’s memberships, suggestions, decisions, activity and notifications.
                    The audit log keeps a record of the deletion.
                  </p>
                </>
              ) : tripsRead === 'failed' || publishedRead === 'failed' || checked === null ? (
                <div className="adm-ppl-read-note">
                  <p className="adm-drawer-danger-copy" role="status">Could not load trip or publication counts. Try again before you delete the account.</p>
                  <button type="button" className="adm-drawer-btn" disabled={busy} onClick={retryCounts}>
                    {operation === 'counts' ? 'Trying…' : 'Try again'}
                  </button>
                </div>
              ) : (
                <p className="adm-drawer-danger-copy" role="status">Loading trip and publication counts…</p>
              )}
              {deleteCountsReady && deletePubCount > 0 && (
                <>
                  <p className="adm-drawer-danger-copy">
                    We found {deletePubCount} publication{deletePubCount === 1 ? '' : 's'}, including withdrawn ones. Linked orders or unlocks can block deletion.
                  </p>
                  <label className="adm-drawer-force">
                    <input
                      type="checkbox"
                      disabled={busy || !accountCurrent}
                      checked={deleteForce}
                      onChange={e => { setDeleteForce(e.target.checked) }}
                    />
                    <span>Delete all publications with this account.</span>
                  </label>
                </>
              )}
              {deleteError && <p ref={deleteStatusRef} tabIndex={-1} className="adm-drawer-danger-copy" role="alert">{deleteError}</p>}
              {deleting && (
                <p ref={deleteStatusRef} tabIndex={-1} className="adm-drawer-danger-copy" role="status">
                  Deleting this account… Wait for confirmation.
                </p>
              )}
              <label className="adm-drawer-danger-copy" htmlFor={`${titleId}-email`}>
                {user.email.trim() ? <>Type <strong>{user.email}</strong> to confirm. You cannot undo this.</> : 'Deletion requires an account email.'}
              </label>
              <div className="adm-drawer-confirm-row">
                <input
                  id={`${titleId}-email`}
                  className="adm-drawer-confirm-input"
                  type="email"
                  autoComplete="off"
                  disabled={busy || !accountCurrent || !deleteCountsReady || !user.email.trim()}
                  value={deleteEmailInput}
                  onChange={e => { setDeleteEmailInput(e.target.value) }}
                  placeholder="Account email"
                  aria-label="Type the user email to confirm deletion"
                />
                <button
                  type="button"
                  className="adm-drawer-btn adm-drawer-btn--danger"
                  disabled={!canDelete}
                  onClick={() => {
                    if (!canDelete) return
                    void runOperation('delete', () => adminDeleteUser(user.id, deleteForce, checked))
                  }}
                >
                  <Trash2 size={15} aria-hidden />
                  {deleting ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDisable}
        title={`Disable ${user.profile.name}?`}
        body="This blocks access to YatraFlow and signs the user out. Their trips and account data stay in place. You can restore access here."
        confirmLabel="Disable account"
        danger
        onConfirm={() => {
          if (accountCurrent && !isMe && meId && !isDisabled) void runOperation('disable', () => adminSetDisabled(user.id, true))
        }}
        onClose={() => { setConfirmDisable(false) }}
      />
    </>
  )
}
