// ============ Admin profile slide-in drawer ============
import '../../styles/pages/admin-people.css'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Lock, Route, Sparkles, Trash2, Unlock, X } from 'lucide-react'
import { ConfirmDialog } from '../ui'
import { adminUserRecords } from '../../lib/adminDirectory'
import { appLink } from '../../lib/appLink'
import { formatInrShort } from '../../lib/engine'
import { buildSalesLedger } from '../../lib/earnings'
import { motionExitTiming, prefersReducedMotion } from '../../lib/motion'
import { sliceState } from '../../lib/readState'
import { ADMIN_REVENUE_LIMIT, fetchAdminRevenue } from '../../lib/unlock'
import {
  adminDeleteUser,
  adminSetCreator,
  adminSetDisabled,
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
  maskEmail,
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
  /** Called after permanent account deletion succeeds. */
  onAccountDeleted?: (userId: string) => void
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function AdminUserDetails({
  user,
  onClose,
  meId: meIdProp,
  earned: earnedProp,
  onAccountDeleted,
}: AdminUserDetailsProps) {
  const db = useDb()
  const sessionUserId = useSessionUserId()
  const meId = meIdProp === undefined ? sessionUserId : meIdProp
  const isMe = user.id === meId

  const titleId = useId()
  const drawerRef = useRef<HTMLDivElement>(null)
  const tripsSectionRef = useRef<HTMLDivElement>(null)
  const closeTimerRef = useRef<number | null>(null)
  const closingRef = useRef(false)

  const [closing, setClosing] = useState(false)
  const [confirmDisable, setConfirmDisable] = useState(false)
  const [showTrips, setShowTrips] = useState(false)
  const [showPubs, setShowPubs] = useState(false)
  const [deleteEmailInput, setDeleteEmailInput] = useState('')
  const [deleteForce, setDeleteForce] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [retryingDeleteCounts, setRetryingDeleteCounts] = useState(false)
  const [busy, setBusy] = useState(false)
  const [localEarned, setLocalEarned] = useState<{ userId: string; state: CreatorEarnedState }>(() => ({
    userId: user.id,
    state: { status: 'loading' },
  }))
  const [prevUserId, setPrevUserId] = useState(user.id)

  if (prevUserId !== user.id) {
    setPrevUserId(user.id)
    setDeleteEmailInput('')
    setDeleteForce(false)
    setDeleteError(null)
    setShowTrips(false)
    setShowPubs(false)
  }

  const earned: CreatorEarnedState = earnedProp ?? (
    localEarned.userId === user.id ? localEarned.state : { status: 'loading' }
  )

  // Fetch creator earnings when mounted standalone (e.g. from legacy UsersTab).
  useEffect(() => {
    if (earnedProp !== undefined) return
    let active = true
    fetchAdminRevenue()
      .then(sales => {
        if (!active) return
        if (sales.length >= ADMIN_REVENUE_LIMIT) {
          setLocalEarned({
            userId: user.id,
            state: { status: 'error', reason: 'Exceeds 1,000-sale read cap' },
          })
          return
        }
        const mine = sales.filter(row => row.creatorId === user.id)
        const ledger = buildSalesLedger(mine, id => id)
        setLocalEarned({
          userId: user.id,
          state: {
            status: 'ready',
            netInr: ledger.netInr,
            grossInr: ledger.grossInr,
            salesCount: ledger.rows.length,
          },
        })
      })
      .catch(() => {
        if (!active) return
        setLocalEarned({ userId: user.id, state: { status: 'error' } })
      })
    return () => { active = false }
  }, [earnedProp, user.id])

  const requestClose = useCallback(() => {
    if (closingRef.current) return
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
  const closeFromKeyboard = useCallback(() => {
    if (confirmDisable) return
    requestClose()
  }, [confirmDisable, requestClose])

  useLayoutEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const firstBtn = drawerRef.current?.querySelector<HTMLElement>('.adm-drawer-close')
      ?? drawerRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
    firstBtn?.focus({ preventScroll: true })

    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmDisable) return
      if (e.key === 'Escape') {
        e.preventDefault()
        closeFromKeyboard()
        return
      }
      if (e.key === 'Tab' && drawerRef.current) {
        const focusables = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter(el => !el.closest('[inert]'))
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = prevOverflow
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus({ preventScroll: true })
      }
    }
  }, [closeFromKeyboard, confirmDisable])

  const records = useMemo(
    () => adminUserRecords(user.id, db.trips, db.published, db.activity, db.adminAudit),
    [user.id, db.trips, db.published, db.activity, db.adminAudit],
  )
  const tripsRead = sliceState(db.sliceReads, 'trips')
  const publishedRead = sliceState(db.sliceReads, 'suggested itineraries')
  const activityRead = sliceState(db.sliceReads, 'activity')
  const auditRead = db.adminAuditFailed ? 'failed' : sliceState(db.sliceReads, 'audit')

  const owned = records.memberships.filter(({ member }) => member.role === 'owner').length
  const pubCount = records.publications.length
  const deleteCountsReady = tripsRead === 'ready' && publishedRead === 'ready'
  const isDisabled = Boolean(user.profile.isDisabled)

  const activity30d = useMemo(
    () => (activityRead === 'ready' ? buildUserActivitySeries(user.id, db.activity, 30) : []),
    [activityRead, db.activity, user.id],
  )
  const spark30d = useMemo(() => sparklineGeometry(activity30d, 330, 46, 5), [activity30d])

  const recentItems = useMemo(() => {
    const items: Array<{ id: string; text: string; at: number }> = []
    for (const row of records.activity.slice(0, 6)) {
      items.push({
        id: `act-${row.id}`,
        text: `${row.verb}${row.target ? ` ${row.target}` : ''}`,
        at: row.at,
      })
    }
    for (const row of records.audit.slice(0, 6)) {
      const role = row.actorId === user.id ? 'by account' : 'on account'
      items.push({
        id: `aud-${row.id}`,
        text: `${row.action} (${role})`,
        at: row.at,
      })
    }
    return items.sort((a, b) => b.at - a.at).slice(0, 6)
  }, [records.activity, records.audit, user.id])

  const handleOpenTrips = () => {
    setShowTrips(true)
    window.setTimeout(() => {
      tripsSectionRef.current?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    }, 0)
  }

  const emailConfirmMatches =
    user.email.trim() !== '' &&
    deleteEmailInput.trim().toLowerCase() === user.email.trim().toLowerCase()

  const earnedDisplay = (() => {
    if (earned.status === 'loading') return { value: 'Loading…', muted: true, title: undefined }
    if (earned.status === 'error') return { value: 'Unavailable', muted: true, title: earned.reason }
    if (!user.profile.isCreator && pubCount === 0 && earned.salesCount === 0) {
      return { value: '-', muted: true, title: undefined }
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
          aria-modal="true"
          aria-labelledby={titleId}
          inert={confirmDisable ? true : undefined}
        >
          <div className="adm-drawer-cover" aria-hidden="true" />

          <div className="adm-drawer-top">
            <button
              type="button"
              className="adm-drawer-close"
              aria-label="Close account details"
              onClick={requestClose}
            >
              <X size={15} aria-hidden />
            </button>
          </div>

          <div className="adm-drawer-hero">
            <AdminPeopleAvatar user={user} size="lg" />
            <div className="adm-drawer-heading">
              <h2 id={titleId} className="adm-drawer-name">{user.profile.name}</h2>
              <span className="adm-drawer-sub">
                {maskEmail(user.email)} · joined {formatJoinDate(user.createdAt)}
              </span>
            </div>
          </div>

          <div className="adm-drawer-chips">
            {isMe && <span className="adm-ppl-pill adm-ppl-pill--admin">Admin</span>}
            {user.profile.isCreator && <span className="adm-ppl-pill adm-ppl-pill--creator">✦ Creator</span>}
            <span className={`adm-ppl-pill ${isDisabled ? 'adm-ppl-pill--disabled' : 'adm-ppl-pill--active'}`}>
              <span className="adm-ppl-dot" aria-hidden="true" />
              {isDisabled ? 'Disabled' : 'Active'}
            </span>
            {user.profile.homeCity && (
              <span className="adm-ppl-pill adm-ppl-pill--neutral">{user.profile.homeCity}</span>
            )}
          </div>

          <div className="adm-drawer-stats" aria-label="Account summary">
            <div className="adm-drawer-stat">
              <span className="adm-drawer-stat-label">Trips</span>
              <span className={`adm-drawer-stat-value${tripsRead === 'ready' ? '' : ' is-muted'}`}>
                {tripsRead === 'ready' ? records.memberships.length : tripsRead === 'reading' ? 'Loading…' : 'Unavailable'}
              </span>
            </div>
            <div className="adm-drawer-stat">
              <span className="adm-drawer-stat-label">Published</span>
              <span className={`adm-drawer-stat-value${publishedRead === 'ready' ? '' : ' is-muted'}`}>
                {publishedRead === 'ready' ? pubCount : publishedRead === 'reading' ? 'Loading…' : 'Unavailable'}
              </span>
            </div>
            <div className="adm-drawer-stat">
              <span className="adm-drawer-stat-label">Earned</span>
              <span className={`adm-drawer-stat-value${earnedDisplay.muted ? ' is-muted' : ''}`} title={earnedDisplay.title}>
                {earnedDisplay.value}
              </span>
            </div>
          </div>
          {earnedDisplay.title && (
            <p className="adm-ppl-hint" role="note">Earned is unavailable: {earnedDisplay.title}.</p>
          )}

          <dl className="adm-drawer-meta">
            <div><dt>Email</dt><dd>{user.email || 'Unavailable'}</dd></div>
            <div><dt>Account ID</dt><dd>{user.id}</dd></div>
          </dl>

          {activityRead === 'ready' && spark30d.total > 0 && (
            <div className="adm-drawer-section">
              <span className="adm-drawer-section-label">Last 30 days</span>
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

          <div className="adm-drawer-section">
            <span className="adm-drawer-section-label">Recent</span>
            {(activityRead === 'reading' || auditRead === 'reading') && recentItems.length === 0 ? (
              <p className="adm-drawer-note" role="status">Loading recent activity…</p>
            ) : recentItems.length > 0 ? (
              <ul className="adm-drawer-list">
                {recentItems.map(item => (
                  <li key={item.id} className="adm-drawer-list-row">
                    <span className="adm-drawer-list-main">{item.text}</span>
                    <time className="adm-drawer-list-time" dateTime={item.at > 0 ? new Date(item.at).toISOString() : undefined}>
                      {formatRelativeTime(item.at)}
                    </time>
                  </li>
                ))}
              </ul>
            ) : (activityRead === 'failed' || auditRead === 'failed') ? (
              <p className="adm-drawer-note" role="status">Recent activity is unavailable.</p>
            ) : (
              <p className="adm-drawer-note">No recent trip or admin actions.</p>
            )}
          </div>

          <div className="adm-drawer-actions">
            <button type="button" className="adm-drawer-btn" onClick={handleOpenTrips}>
              <Route size={15} aria-hidden />
              Open trips
            </button>
            <button
              type="button"
              className="adm-drawer-btn"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void adminSetCreator(user.id, !user.profile.isCreator).finally(() => setBusy(false))
              }}
            >
              <Sparkles size={15} aria-hidden />
              {user.profile.isCreator ? 'Unmake creator' : 'Make creator'}
            </button>
            {!isMe && (
              isDisabled ? (
                <button
                  type="button"
                  className="adm-drawer-btn"
                  disabled={busy}
                  onClick={() => {
                    setBusy(true)
                    void adminSetDisabled(user.id, false).finally(() => setBusy(false))
                  }}
                >
                  <Unlock size={15} aria-hidden />
                  Re-enable
                </button>
              ) : (
                <button
                  type="button"
                  className="adm-drawer-btn adm-drawer-btn--danger-soft"
                  disabled={busy}
                  onClick={() => setConfirmDisable(true)}
                >
                  <Lock size={15} aria-hidden />
                  Disable
                </button>
              )
            )}
          </div>

          <div ref={tripsSectionRef}>
            <button
              type="button"
              className="adm-drawer-details-toggle"
              aria-expanded={showTrips}
              onClick={() => setShowTrips(v => !v)}
            >
              <span>Trips{tripsRead === 'ready' ? ` (${records.memberships.length})` : ''}</span>
              <span>{showTrips ? 'Hide' : 'Show'}</span>
            </button>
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
                      <a {...appLink(`/mytrips/${trip.id}`)}>{trip.name}</a>
                      <span>{member.role} · {trip.visibility} · joined {formatJoinDate(member.joinedAt)}</span>
                    </li>
                  ))}
                </ul>
              )
            )}

            <button
              type="button"
              className="adm-drawer-details-toggle"
              aria-expanded={showPubs}
              onClick={() => setShowPubs(v => !v)}
            >
              <span>Publications{publishedRead === 'ready' ? ` (${pubCount})` : ''}</span>
              <span>{showPubs ? 'Hide' : 'Show'}</span>
            </button>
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
                      <a {...appLink(`/pub/${row.id}`)}>{row.title}</a>
                      <span>{row.unpublishedAt ? 'Withdrawn' : 'Live'} · {row.views} views · {row.copies} forks</span>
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
                <p className="adm-drawer-danger-copy">
                  This cannot be undone. Type <strong>{user.email || 'Account email'}</strong> to confirm.
                  Deleting this account permanently deletes <strong>{owned} owned trip{owned === 1 ? '' : 's'}</strong> (plans,
                  expenses, votes, decisions, and activity), their rows in other crews&apos; trips, and their notifications.
                  {pubCount > 0 && (
                    <> Their <strong>{pubCount} published listing{pubCount === 1 ? '' : 's'}</strong> stay unless you check the box below.</>
                  )}{' '}
                  The audit log keeps a snapshot.
                </p>
              ) : (
                <p className="adm-drawer-danger-copy" role="status">
                  {tripsRead === 'failed' || publishedRead === 'failed'
                    ? 'Owned trip and published listing counts could not be read. Retry before deleting this account.'
                    : 'Loading owned trip and published listing counts before deletion.'}
                  {' '}
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={retryingDeleteCounts}
                    onClick={() => {
                      setRetryingDeleteCounts(true)
                      void Promise.all([rereadTrips(), rereadPublicSlices()]).finally(() => setRetryingDeleteCounts(false))
                    }}
                  >
                    {retryingDeleteCounts ? 'Retrying…' : 'Retry'}
                  </button>
                </p>
              )}
              {deleteCountsReady && pubCount > 0 && (
                <label className="adm-drawer-force">
                  <input
                    type="checkbox"
                    checked={deleteForce}
                    onChange={e => setDeleteForce(e.target.checked)}
                  />
                  <span>Also delete the published itinerary listings. They disappear from Explore for everyone.</span>
                </label>
              )}
              {deleteError && <p className="adm-drawer-danger-copy" role="alert">{deleteError}</p>}
              <div className="adm-drawer-confirm-row">
                <input
                  className="adm-drawer-confirm-input"
                  value={deleteEmailInput}
                  onChange={e => setDeleteEmailInput(e.target.value)}
                  placeholder={user.email || 'Email'}
                  aria-label="Type the user email to confirm deletion"
                />
                <button
                  type="button"
                  className="adm-drawer-btn adm-drawer-btn--danger"
                  disabled={busy || !deleteCountsReady || !emailConfirmMatches}
                  onClick={() => {
                    setBusy(true)
                    setDeleteError(null)
                    void adminDeleteUser(user.id, deleteForce)
                      .then(ok => {
                        if (ok) {
                          onAccountDeleted?.(user.id)
                          onClose()
                          return
                        }
                        setDeleteError('Could not delete this account. Retry after checking the error notice.')
                      })
                      .catch(err => {
                        setDeleteError(err instanceof Error ? err.message : 'Could not delete this account.')
                      })
                      .finally(() => {
                        setBusy(false)
                      })
                  }}
                >
                  <Trash2 size={15} aria-hidden />
                  Delete
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDisable}
        title={`Disable ${user.profile.name}?`}
        body="They stay able to sign in, but every table reads as denied and the app signs them back out with an explanation. Reversible from this drawer."
        confirmLabel="Disable account"
        danger
        onConfirm={() => {
          setConfirmDisable(false)
          setBusy(true)
          void adminSetDisabled(user.id, true).finally(() => setBusy(false))
        }}
        onClose={() => setConfirmDisable(false)}
      />
    </>
  )
}
