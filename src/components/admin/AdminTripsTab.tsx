import '../../styles/pages/admin-trips-invites.css'
import { useMemo, useState, type CSSProperties, type JSX } from 'react'
import { Eye, EyeOff, Trash2 } from 'lucide-react'
import { Chip, Modal } from '../ui'
import { StateBlock } from '../page/StateBlock'
import { appLink } from '../../lib/appLink'
import { compareAdminNames } from '../../lib/adminDirectory'
import { rowsView, sliceState } from '../../lib/readState'
import {
  adminDeleteTrip,
  adminSetTripVisibility,
  privateUser,
  rereadTrips,
  useDb,
} from '../../store/store'
import type { CachedUser, Trip } from '../../data/types'
import {
  AdminFilterChips,
  AdminTabCard,
  AdminTabSearch,
  AdminTabToolbar,
  type AdminFilterChip,
} from './AdminTabPrimitives'
import { AdminListSelect } from './AdminListSelect'

export const TRIP_SORTS = [
  ['updated', 'Recently updated'],
  ['created', 'Recently created'],
  ['name', 'Name A–Z'],
  ['crew', 'Largest crew'],
] as const

export type TripSort = (typeof TRIP_SORTS)[number][0]
export type TripVisibilityFilter = 'all' | 'private' | 'public'

export interface TripVisibilityCounts {
  all: number
  private: number
  public: number
}

export interface TripOwnerDisplay {
  name: string
  email: string | null
}

const TRIP_DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

const DELETE_FAILED_COPY = 'Could not delete this trip. The trip is still listed.'

export function tripVisibilityCounts(trips: readonly Trip[]): TripVisibilityCounts {
  let publicCount = 0
  for (const trip of trips) {
    if (trip.visibility === 'public') publicCount += 1
  }
  return {
    all: trips.length,
    private: trips.length - publicCount,
    public: publicCount,
  }
}

export function filterAndSortTrips(
  trips: readonly Trip[],
  options: { q: string; vis: TripVisibilityFilter; sort: TripSort },
): Trip[] {
  const needle = options.q.trim().toLowerCase()
  return trips
    .filter(trip => options.vis === 'all' || trip.visibility === options.vis)
    .filter(trip => (
      !needle
      || `${trip.name} ${trip.startLocation} ${trip.destinations.join(' ')}`.toLowerCase().includes(needle)
    ))
    .sort((a, b) => {
      if (options.sort === 'name') {
        return compareAdminNames(a.name, b.name) || b.updatedAt - a.updatedAt
      }
      if (options.sort === 'crew') {
        return (b.members?.length ?? 0) - (a.members?.length ?? 0) || b.updatedAt - a.updatedAt
      }
      return options.sort === 'created'
        ? b.createdAt - a.createdAt
        : b.updatedAt - a.updatedAt
    })
}

export function formatTripUpdatedAt(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Unavailable'
  return TRIP_DATE_FMT.format(new Date(ms))
}

export function tripDestinationSummary(
  trip: Pick<Trip, 'startLocation' | 'destinations'>,
): string {
  return trip.destinations.join(' → ') || trip.startLocation || 'No route yet'
}

export function ownerForTrip(
  trip: Trip,
  users: readonly CachedUser[],
): CachedUser | undefined {
  const ownerId = (trip.members ?? []).find(member => member.role === 'owner')?.userId
  return ownerId ? users.find(user => user.id === ownerId) : undefined
}

export function tripOwnerDisplay(
  trip: Trip,
  users: readonly CachedUser[],
): TripOwnerDisplay {
  const owner = ownerForTrip(trip, users)
  return {
    name: owner?.profile.name.trim() || 'Not available',
    email: privateUser(owner) ? owner.email : null,
  }
}

export function canConfirmTripDelete(deleteName: string, tripName: string): boolean {
  const expected = tripName.trim()
  return expected.length > 0 && deleteName.trim() === expected
}

export function AdminTripsTab(): JSX.Element {
  const db = useDb()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<TripSort>('updated')
  const [vis, setVis] = useState<TripVisibilityFilter>('all')
  const [busy, setBusy] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Trip | null>(null)
  const [deleteName, setDeleteName] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [readRetrying, setReadRetrying] = useState(false)

  const trips = useMemo(
    () => filterAndSortTrips(db.trips, { q, vis, sort }),
    [db.trips, q, vis, sort],
  )
  const counts = useMemo(() => tripVisibilityCounts(db.trips), [db.trips])
  const tripsView = rowsView(sliceState(db.sliceReads, 'trips'), trips.length)
  const showCounts = tripsView !== 'failed' && tripsView !== 'reading'
  const visibilityItems = useMemo<ReadonlyArray<AdminFilterChip<TripVisibilityFilter>>>(() => [
    { key: 'all', label: 'All', count: showCounts ? counts.all : undefined },
    { key: 'private', label: 'Private', count: showCounts ? counts.private : undefined },
    { key: 'public', label: 'Public', count: showCounts ? counts.public : undefined },
  ], [counts, showCounts])
  const deleteNameMatches = deleteTarget
    ? canConfirmTripDelete(deleteName, deleteTarget.name)
    : false

  const retryTrips = () => {
    if (readRetrying) return
    setReadRetrying(true)
    void rereadTrips().finally(() => { setReadRetrying(false) })
  }

  const toggleVisibility = (trip: Trip) => {
    if (busy) return
    setBusy(true)
    void adminSetTripVisibility(trip.id, trip.visibility === 'public' ? 'private' : 'public')
      .catch(() => false)
      .finally(() => { setBusy(false) })
  }

  const openDelete = (trip: Trip) => {
    if (busy) return
    setDeleteTarget(trip)
    setDeleteName('')
    setDeleteError(null)
  }

  const closeDelete = () => {
    if (deleteBusy) return
    setDeleteTarget(null)
    setDeleteName('')
    setDeleteError(null)
  }

  const confirmDelete = () => {
    if (!deleteTarget || busy || deleteBusy || !deleteNameMatches) return
    const id = deleteTarget.id
    const latest = db.trips.find(trip => trip.id === id)
    if (tripsView !== 'rows' || !latest || latest.name !== deleteTarget.name) {
      setDeleteError('The trip changed or could not be verified. Close this dialog and check the trip again.')
      return
    }
    setBusy(true)
    setDeleteBusy(true)
    setDeleteError(null)
    void adminDeleteTrip(id)
      .then(ok => {
        if (!ok) {
          setDeleteError(DELETE_FAILED_COPY)
          return
        }
        setDeleteTarget(null)
        setDeleteName('')
      })
      .catch(() => {
        setDeleteError(DELETE_FAILED_COPY)
      })
      .finally(() => {
        setBusy(false)
        setDeleteBusy(false)
      })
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
    <AdminTabCard eyebrow="Trips" title="Planned trips" className="admti-card">
      <AdminTabToolbar className="admti-toolbar">
        <AdminTabSearch
          value={q}
          onChange={setQ}
          placeholder="Search trips"
          ariaLabel="Search trips"
        />
        <AdminFilterChips
          label="Visibility filter"
          items={visibilityItems}
          value={vis}
          onChange={setVis}
        />
        <div className="admti-sort">
          <AdminListSelect
            label="Sort by"
            name="Sort trips"
            value={sort}
            options={TRIP_SORTS}
            onChange={setSort}
          />
        </div>
      </AdminTabToolbar>

      {showCounts && (
        <p className="admt-count admti-count" role="status">
          {`${trips.length} of ${db.trips.length} trips`}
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
          title={db.trips.length === 0 ? 'No trips yet' : 'No trips match'}
          body={db.trips.length === 0
            ? 'Trips appear here after people create them.'
            : 'Clear the search or pick another visibility.'}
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
          <div className="admt-row-cols admti-trip-cols" aria-hidden="true">
            <span>Trip</span>
            <span>Owner</span>
            <span>Crew</span>
            <span>Visibility</span>
            <span>Updated</span>
            <span>Actions</span>
          </div>
          <div className="admt-rows" role="list" aria-label="Trips">
            {trips.map((trip, index) => {
              const owner = tripOwnerDisplay(trip, db.users)
              const crewCount = trip.members?.length ?? 0
              const isPublic = trip.visibility === 'public'
              const step = Math.min(index, 6)
              return (
                <div
                  key={trip.id}
                  role="listitem"
                  className="admt-row admti-trip-row"
                  style={{ '--admti-step': step } as CSSProperties}
                >
                  <div className="admti-cell admti-cell--trip">
                    <span className="admti-cell-label">Trip</span>
                    <a className="admti-trip-link" {...appLink(`/mytrips/${trip.id}`)}>
                      {trip.name}
                    </a>
                    <span className="admti-meta">
                      {trip.days.length} {trip.days.length === 1 ? 'day' : 'days'} · {tripDestinationSummary(trip)}
                    </span>
                  </div>
                  <div className="admti-cell admti-cell--owner">
                    <span className="admti-cell-label">Owner</span>
                    <span className="admti-owner-name">{owner.name}</span>
                    {owner.email && <span className="admti-owner-email">{owner.email}</span>}
                  </div>
                  <div className="admti-cell admti-cell--crew">
                    <span className="admti-cell-label">Crew</span>
                    <span className="admti-value">{crewCount}</span>
                  </div>
                  <div className="admti-cell admti-cell--visibility">
                    <span className="admti-cell-label">Visibility</span>
                    <span className="admti-visibility">
                      <Chip tone={isPublic ? 'ok' : 'info'}>{isPublic ? 'Public' : 'Private'}</Chip>
                    </span>
                  </div>
                  <div className="admti-cell admti-cell--updated">
                    <span className="admti-cell-label">Updated</span>
                    <span className="admti-value admti-value--muted">
                      {formatTripUpdatedAt(trip.updatedAt)}
                    </span>
                  </div>
                  <div className="admti-cell admti-cell--actions">
                    <span className="admti-cell-label">Actions</span>
                    <div className="admti-actions">
                      <button
                        type="button"
                        className="btn btn-outline btn-sm admti-action-btn"
                        disabled={busy}
                        aria-label={`${isPublic ? 'Make private' : 'Make public'} · ${trip.name}`}
                        onClick={() => { toggleVisibility(trip) }}
                      >
                        {isPublic ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                        {isPublic ? 'Make private' : 'Make public'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm admti-icon-btn"
                        disabled={busy}
                        aria-label={`Delete ${trip.name}`}
                        title={`Delete ${trip.name}`}
                        onClick={() => { openDelete(trip) }}
                      >
                        <Trash2 size={14} aria-hidden />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      <Modal
        open={!!deleteTarget}
        onClose={closeDelete}
        title={`Delete “${deleteTarget?.name ?? ''}”?`}
      >
        <p className="admt-note admti-modal-copy">
          This action is permanent. The trip, votes, decisions, activity and publication are deleted.
          The audit log keeps a snapshot. Type the trip name to confirm.
        </p>
        <input
          className="input admti-delete-input"
          value={deleteName}
          onChange={event => { setDeleteName(event.target.value) }}
          placeholder={deleteTarget?.name ?? 'Trip name'}
          aria-label="Type the trip name to confirm"
          disabled={deleteBusy}
        />
        {deleteError && <p className="admti-modal-error" role="alert">{deleteError}</p>}
        <div className="confirm-actions admti-modal-actions">
          <button
            type="button"
            className="btn btn-sm btn-danger"
            disabled={!deleteNameMatches || busy || deleteBusy}
            onClick={confirmDelete}
          >
            {deleteBusy ? 'Deleting…' : 'Delete trip'}
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={deleteBusy}
            onClick={closeDelete}
          >
            Cancel
          </button>
        </div>
      </Modal>
    </AdminTabCard>
  )
}
