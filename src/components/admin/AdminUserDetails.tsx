import { type ReactNode, useMemo } from 'react'
import { Avatar, Chip, Modal } from '../ui'
import { adminUserRecords } from '../../lib/adminDirectory'
import { appLink } from '../../lib/appLink'
import { sliceState, type ReadState } from '../../lib/readState'
import { useDb } from '../../store/store'
import type { PrivateUser } from '../../data/types'

const date = (value: number) => value > 0 ? new Date(value).toLocaleDateString() : 'Unavailable'
function RecordTime({ at }: { at: number }) {
  const value = new Date(at)
  return Number.isFinite(value.getTime()) && at > 0
    ? <time className="muted" dateTime={value.toISOString()}>{value.toLocaleString()}</time>
    : <span className="muted">Date unavailable</span>
}

function UserRecords({ title, read, total, empty, summary, children }: {
  title: string
  read: ReadState
  total: number
  empty: string
  summary?: string
  children: ReactNode
}) {
  return (
    <section className="adm-user-records">
      <h3>{title}{read === 'ready' ? ` (${total})` : ''}</h3>
      {read === 'reading' && <p role="status" className="muted">Loading records…</p>}
      {read === 'failed' && <p role="status" className="muted">
        {total ? 'Could not refresh. Showing the last loaded records.' : 'These records are unavailable.'}
      </p>}
      {summary && read === 'ready' && <p className="muted">{summary}</p>}
      {total > 0 ? <ul>{children}</ul> : read === 'ready' && <p className="muted">{empty}</p>}
    </section>
  )
}

export function AdminUserDetails({ user, onClose }: { user: PrivateUser; onClose: () => void }) {
  const db = useDb()
  const records = useMemo(() => adminUserRecords(user.id, db.trips, db.published, db.activity, db.adminAudit),
    [user.id, db.trips, db.published, db.activity, db.adminAudit])
  const trips = sliceState(db.sliceReads, 'trips')
  const published = sliceState(db.sliceReads, 'suggested itineraries')
  const activity = sliceState(db.sliceReads, 'activity')
  const audit = db.adminAuditFailed ? 'failed' : sliceState(db.sliceReads, 'audit')
  const owned = records.memberships.filter(({ member }) => member.role === 'owner').length

  return (
    <Modal open title={user.profile.name} onClose={onClose}>
      <div className="adm-user-detail">
        <div className="adm-user-identity">
          <Avatar user={user} size="sm" />
          <span className="adm-user-badges">
            <Chip tone={user.profile.isDisabled ? 'danger' : 'ok'}>{user.profile.isDisabled ? 'Disabled' : 'Enabled'}</Chip>
            {user.profile.isCreator && <Chip tone="info">Creator</Chip>}
          </span>
        </div>
        <dl>
          <div><dt>Email</dt><dd>{user.email || 'Unavailable'}</dd></div>
          <div><dt>Account ID</dt><dd>{user.id}</dd></div>
          <div><dt>Joined</dt><dd>{date(user.createdAt)}</dd></div>
          {user.profile.homeCity && <div><dt>Home city</dt><dd>{user.profile.homeCity}</dd></div>}
        </dl>
        <UserRecords title="Trips" read={trips} total={records.memberships.length} empty="No trip memberships."
          summary={records.memberships.length ? `${owned} owned · ${records.memberships.length - owned} shared` : undefined}>
          {records.memberships.map(({ trip, member }) => (
            <li key={trip.id}>
              <a {...appLink(`/mytrips/${trip.id}`)}>{trip.name}</a>
              <span className="muted">{member.role} · {trip.visibility} · Joined {date(member.joinedAt)}</span>
            </li>
          ))}
        </UserRecords>
        <UserRecords title="Publications" read={published} total={records.publications.length} empty="No published itineraries.">
          {records.publications.map(row => (
            <li key={row.id}>
              <a {...appLink(`/pub/${row.id}`)}>{row.title}</a>
              <span className="muted">{row.unpublishedAt ? 'Withdrawn' : 'Live'} · {row.views} views · {row.copies} forks</span>
            </li>
          ))}
        </UserRecords>
        <UserRecords title="Recent trip activity" read={activity} total={Math.min(records.activity.length, 10)} empty="No recorded trip activity.">
          {records.activity.slice(0, 10).map(row => (
            <li key={row.id}>
              <span>{row.verb}{row.target ? ` · ${row.target}` : ''}</span>
              <RecordTime at={row.at} />
            </li>
          ))}
        </UserRecords>
        <UserRecords title="Recent admin actions" read={audit} total={Math.min(records.audit.length, 10)} empty="No matching actions in the recent audit log.">
          {records.audit.slice(0, 10).map(row => (
            <li key={row.id}>
              <span>{row.action} · {row.actorId === user.id ? 'Performed by this account' : 'Targeted this account'}</span>
              <RecordTime at={row.at} />
            </li>
          ))}
        </UserRecords>
      </div>
    </Modal>
  )
}
