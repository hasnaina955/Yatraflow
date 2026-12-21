import '../../styles/pages/admin-trips-invites.css'
import { useMemo, useState, type CSSProperties, type JSX } from 'react'
import { Users } from 'lucide-react'
import { Chip, ConfirmDialog } from '../ui'
import { StateBlock } from '../page/StateBlock'
import { appLink } from '../../lib/appLink'
import { compareAdminNames } from '../../lib/adminDirectory'
import { recentJoins } from '../../lib/adminStats'
import { rowsView, sliceState } from '../../lib/readState'
import {
  adminRemoveMember,
  rereadTrips,
  useDb,
} from '../../store/store'
import type { CachedUser, Trip, TripMember } from '../../data/types'
import {
  AdminTabCard,
  AdminTabSearch,
  AdminTabToolbar,
} from './AdminTabPrimitives'
import { AdminListSelect } from './AdminListSelect'

export const INVITES_SUBTITLE = 'Counts include owners who joined in the last 30 days. Sent and pending invites are unavailable.'
export const INVITE_REMOVE_COPY = 'Removal blocks private trip access and replaces the invite. The trip owner cannot be removed. Transfer ownership first.'
export const INVITES_PAGE_SIZE = 50
export const INVITE_MEMBER_PREVIEW = 8

export const INVITE_SORTS = [
  ['joins', 'Most joins · 30d'],
  ['updated', 'Recently updated'],
  ['name', 'Name A–Z'],
  ['crew', 'Largest crew'],
] as const

export type InviteSort = (typeof INVITE_SORTS)[number][0]

export interface InviteRow {
  trip: Trip
  joins30d: number
}

export function buildInviteRows(
  trips: readonly Trip[],
  options: { q: string; sort: InviteSort; now?: number },
): InviteRow[] {
  const needle = options.q.trim().toLowerCase()
  const now = options.now ?? Date.now()
  return trips
    .filter(trip => !needle || trip.name.toLowerCase().includes(needle))
    .map(trip => ({ trip, joins30d: recentJoins(trip.members ?? [], now) }))
    .sort((a, b) => {
      const updated = b.trip.updatedAt - a.trip.updatedAt
      if (options.sort === 'name') {
        return compareAdminNames(a.trip.name, b.trip.name) || updated
      }
      if (options.sort === 'crew') {
        return (b.trip.members?.length ?? 0) - (a.trip.members?.length ?? 0) || updated
      }
      return options.sort === 'joins'
        ? b.joins30d - a.joins30d || updated
        : updated
    })
}

export function inviteMemberPreview(
  members: readonly TripMember[],
  expanded = false,
): { shown: readonly TripMember[]; overflow: number } {
  return {
    shown: expanded ? members : members.slice(0, INVITE_MEMBER_PREVIEW),
    overflow: expanded ? 0 : Math.max(0, members.length - INVITE_MEMBER_PREVIEW),
  }
}

export function canRemoveInviteMember(member: TripMember | undefined): boolean {
  return member?.role === 'editor' || member?.role === 'commenter' || member?.role === 'viewer'
}

export function formatMemberRole(role: TripMember['role']): string {
  if (role === 'owner') return 'Owner'
  if (role === 'editor') return 'Editor'
  if (role === 'commenter') return 'Commenter'
  return 'Viewer'
}

export function visibleInviteCount(limit: number, total: number): number {
  return Math.min(Math.max(0, limit), Math.max(0, total))
}

function InviteMembers({ trip, usersById, busy, onRemove }: {
  trip: Trip
  usersById: ReadonlyMap<string, CachedUser>
  busy: boolean
  onRemove: (user: CachedUser) => void
}): JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const members = trip.members ?? []
  if (!members.length) return <span className="admti-value admti-value--muted">No members</span>
  const preview = inviteMemberPreview(members, expanded)
  return (
    <div className="admti-member-list">
      {preview.shown.map(member => {
        const user = usersById.get(member.userId)
        const displayName = user?.profile.name.trim() || 'Unknown member'
        return (
          <div key={member.userId} className="admti-member-tag">
            <span className="admti-member-info">
              <span className="admti-member-name">{displayName}</span>
              <span className="admti-member-role">{formatMemberRole(member.role)}</span>
            </span>
            {canRemoveInviteMember(member) && (
              <button
                type="button"
                className="admti-remove-member"
                aria-label={`Remove ${displayName} from ${trip.name}`}
                disabled={busy || !user}
                onClick={() => {
                  if (user && !busy) onRemove(user)
                }}
              >
                Remove
              </button>
            )}
          </div>
        )
      })}
      {members.length > INVITE_MEMBER_PREVIEW && (
        <button
          type="button"
          className="admti-member-more"
          aria-expanded={expanded}
          aria-label={expanded
            ? `Show fewer members of ${trip.name}`
            : `Show ${preview.overflow} more members of ${trip.name}`}
          onClick={() => { setExpanded(value => !value) }}
        >
          {expanded ? 'Show fewer' : `+${preview.overflow} more`}
        </button>
      )}
    </div>
  )
}

export function AdminInvitesTab(): JSX.Element {
  const db = useDb()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<InviteSort>('joins')
  const [limit, setLimit] = useState(INVITES_PAGE_SIZE)
  const [busy, setBusy] = useState(false)
  const [confirmKick, setConfirmKick] = useState<{ trip: Trip; user: CachedUser } | null>(null)
  const [readRetrying, setReadRetrying] = useState(false)

  const rows = useMemo(
    () => buildInviteRows(db.trips, { q, sort }),
    [db.trips, q, sort],
  )
  const usersById = useMemo(
    () => new Map<string, CachedUser>(db.users.map(user => [user.id, user])),
    [db.users],
  )
  const tripsView = rowsView(sliceState(db.sliceReads, 'trips'), rows.length)
  const showCount = tripsView === 'rows' || tripsView === 'kept'

  const retryTrips = () => {
    if (readRetrying) return
    setReadRetrying(true)
    void rereadTrips().finally(() => { setReadRetrying(false) })
  }

  const handleSearch = (value: string) => {
    setQ(value)
    setLimit(INVITES_PAGE_SIZE)
  }

  const handleSort = (value: InviteSort) => {
    setSort(value)
    setLimit(INVITES_PAGE_SIZE)
  }

  const confirmRemove = () => {
    if (!confirmKick || busy) return
    const { trip, user } = confirmKick
    const currentTrip = db.trips.find(row => row.id === trip.id)
    const member = currentTrip?.members?.find(row => row.userId === user.id)
    if (!canRemoveInviteMember(member) || !usersById.has(user.id)) return
    setBusy(true)
    void adminRemoveMember(trip.id, user.id)
      .catch(() => false)
      .finally(() => { setBusy(false) })
  }

  const retryAction = (
    <button
      type="button"
      className="btn btn-outline btn-sm admti-retry-btn"
      disabled={readRetrying}
      onClick={retryTrips}
    >
      {readRetrying ? 'Trying…' : 'Try again'}
    </button>
  )

  return (
    <AdminTabCard
      eyebrow="Invites"
      title="Recent crew joins"
      subtitle={INVITES_SUBTITLE}
      className="admti-card"
    >
      <AdminTabToolbar className="admti-toolbar">
        <AdminTabSearch
          value={q}
          onChange={handleSearch}
          placeholder="Search by trip name"
          ariaLabel="Search invites by trip"
        />
        <div className="admti-sort">
          <AdminListSelect
            label="Sort by"
            name="Sort invites"
            value={sort}
            options={INVITE_SORTS}
            onChange={handleSort}
          />
        </div>
      </AdminTabToolbar>

      {showCount && (
        <p className="admt-count admti-count" role="status">
          {`${visibleInviteCount(limit, rows.length)} of ${rows.length} matching trips`}
        </p>
      )}

      {tripsView === 'failed' ? (
        <StateBlock
          kind="failed"
          size="compact"
          title="Could not load trips."
          body="Nothing has been lost."
          actions={retryAction}
        />
      ) : tripsView === 'reading' ? (
        <StateBlock kind="loading" size="compact" title="Loading trips…" />
      ) : tripsView === 'empty' ? (
        <StateBlock
          kind="empty"
          size="compact"
          icon={<Users size={28} aria-hidden />}
          title={db.trips.length === 0 ? 'No trips yet' : 'No trips match'}
          body={db.trips.length === 0
            ? 'Crew members appear here after people create trips.'
            : 'Clear the search to see all trips.'}
        />
      ) : (
        <>
          {tripsView === 'kept' && (
            <StateBlock
              kind="kept"
              size="compact"
              title="Could not refresh trips."
              body="Showing the last loaded rows."
              actions={retryAction}
            />
          )}
          <div className="admt-row-cols admti-invite-cols" aria-hidden="true">
            <span>Trip</span>
            <span>Joins in 30 days</span>
            <span>Crew</span>
            <span>Members</span>
          </div>
          <div className="admt-rows" role="list" aria-label="Invite ranking">
            {rows.slice(0, limit).map(({ trip, joins30d }, index) => {
              const members = trip.members ?? []
              const isPublic = trip.visibility === 'public'
              const step = Math.min(index, 6)
              return (
                <div
                  key={trip.id}
                  role="listitem"
                  className="admt-row admti-invite-row"
                  style={{ '--admti-step': step } as CSSProperties}
                >
                  <div className="admti-cell admti-cell--trip">
                    <span className="admti-cell-label">Trip</span>
                    <a className="admti-trip-link" {...appLink(`/mytrips/${trip.id}`)}>
                      {trip.name}
                    </a>
                    <span className="admti-inline-meta">
                      <Chip tone={isPublic ? 'ok' : 'info'}>{isPublic ? 'Public' : 'Private'}</Chip>
                    </span>
                  </div>
                  <div className="admti-cell admti-cell--joins">
                    <span className="admti-cell-label">Joins in 30 days</span>
                    <span className="admti-value">{joins30d}</span>
                  </div>
                  <div className="admti-cell admti-cell--crew">
                    <span className="admti-cell-label">Crew</span>
                    <span className="admti-value">{members.length}</span>
                  </div>
                  <div className="admti-cell admti-cell--members">
                    <span className="admti-cell-label">Members</span>
                    <InviteMembers
                      trip={trip}
                      usersById={usersById}
                      busy={busy}
                      onRemove={user => { setConfirmKick({ trip, user }) }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
          {rows.length > limit && (
            <button
              type="button"
              className="btn btn-outline admti-show-more"
              onClick={() => { setLimit(value => value + INVITES_PAGE_SIZE) }}
            >
              Show more trips
            </button>
          )}
        </>
      )}

      <ConfirmDialog
        open={!!confirmKick}
        title={`Remove ${confirmKick?.user.profile.name.trim() || 'this member'} from “${confirmKick?.trip.name ?? ''}”?`}
        body={INVITE_REMOVE_COPY}
        confirmLabel="Remove member"
        danger
        onConfirm={confirmRemove}
        onClose={() => { setConfirmKick(null) }}
      />
    </AdminTabCard>
  )
}
