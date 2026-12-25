import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { PrivateUser, PublicUser, Trip, TripMember } from '../src/data/types'
import { DAY_MS } from '../src/lib/dayCount'
import {
  canConfirmTripDelete,
  filterAndSortTrips,
  formatTripUpdatedAt,
  tripDestinationSummary,
  tripOwnerDisplay,
  tripVisibilityCounts,
} from '../src/components/admin/AdminTripsTab'
import {
  buildInviteRows,
  canRemoveInviteMember,
  formatMemberRole,
  inviteMemberPreview,
  visibleInviteCount,
  INVITES_PAGE_SIZE,
  INVITES_SUBTITLE,
  INVITE_MEMBER_PREVIEW,
  INVITE_REMOVE_COPY,
} from '../src/components/admin/AdminInvitesTab'

function expectCompactStates(source: string) {
  const states = Array.from(source.matchAll(/kind="([^"]+)"\s+size="compact"/g), match => match[1])
  expect(states).toEqual(expect.arrayContaining(['failed', 'kept', 'loading', 'empty']))
}

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0)

function makePrivateUser(id: string, name: string, email = `${id}@example.com`): PrivateUser {
  return {
    id,
    kind: 'private',
    email,
    createdAt: NOW - 90 * DAY_MS,
    profile: {
      name,
      isCreator: false,
      creatorAvailable: true,
      languages: [],
      travelStyles: [],
      privacyPolicyVersion: null,
    },
  }
}

function makePublicUser(id: string, name: string): PublicUser {
  return {
    id,
    kind: 'public',
    profile: {
      name,
      isCreator: false,
      creatorAvailable: true,
    },
  }
}

function member(userId: string, role: TripMember['role'], joinedAt: number): TripMember {
  return { userId, role, joinedAt }
}

function makeTrip(overrides: Partial<Trip> & { id: string }): Trip {
  const { id, ...rest } = overrides
  const createdAt = rest.createdAt ?? NOW - 10 * DAY_MS
  const updatedAt = rest.updatedAt ?? createdAt
  return {
    id,
    name: id,
    startLocation: 'Delhi',
    destinations: ['Jaipur'],
    startDate: '2026-12-20',
    endDate: '2026-12-24',
    travellers: 2,
    transportMode: 'car',
    budgetPerPersonInr: 10000,
    travelStyle: 'balanced',
    fixedCommitments: [],
    days: [],
    expenses: [],
    members: [],
    coverEmoji: '🧭',
    visibility: 'private',
    createdAt,
    updatedAt,
    ...rest,
  }
}

describe('AdminTripsTab pure helpers', () => {
  const trips = [
    makeTrip({
      id: 'alpha',
      name: 'Alpha',
      visibility: 'public',
      startLocation: 'Delhi',
      destinations: ['Jaipur'],
      createdAt: NOW - 3 * DAY_MS,
      updatedAt: NOW - 1 * DAY_MS,
      members: [
        member('owner-a', 'owner', NOW - 20 * DAY_MS),
        member('crew-a1', 'editor', NOW - 10 * DAY_MS),
        member('crew-a2', 'viewer', NOW - 5 * DAY_MS),
      ],
    }),
    makeTrip({
      id: 'beta',
      name: 'beta',
      visibility: 'private',
      startLocation: 'Mumbai',
      destinations: ['Goa'],
      createdAt: NOW - 1 * DAY_MS,
      updatedAt: NOW - 2 * DAY_MS,
      members: [member('owner-b', 'owner', NOW - 15 * DAY_MS)],
    }),
    makeTrip({
      id: 'gamma',
      name: 'Gamma',
      visibility: 'public',
      startLocation: 'Kochi',
      destinations: ['Munnar'],
      createdAt: NOW - 2 * DAY_MS,
      updatedAt: NOW - 3 * DAY_MS,
      members: [
        member('owner-g', 'owner', NOW - 25 * DAY_MS),
        member('crew-g1', 'editor', NOW - 8 * DAY_MS),
      ],
    }),
  ]

  it('counts real visibility totals', () => {
    expect(tripVisibilityCounts(trips)).toEqual({ all: 3, private: 1, public: 2 })
    expect(tripVisibilityCounts([])).toEqual({ all: 0, private: 0, public: 0 })
  })

  it('filters by visibility and by trip name, start or destination', () => {
    expect(filterAndSortTrips(trips, { q: '', vis: 'private', sort: 'updated' }).map(t => t.id))
      .toEqual(['beta'])
    expect(filterAndSortTrips(trips, { q: '  GOA ', vis: 'all', sort: 'updated' }).map(t => t.id))
      .toEqual(['beta'])
    expect(filterAndSortTrips(trips, { q: 'delhi', vis: 'all', sort: 'updated' }).map(t => t.id))
      .toEqual(['alpha'])
    expect(filterAndSortTrips(trips, { q: 'MUNNAR', vis: 'all', sort: 'updated' }).map(t => t.id))
      .toEqual(['gamma'])
    expect(filterAndSortTrips(trips, { q: 'not found', vis: 'all', sort: 'updated' }))
      .toEqual([])
  })

  it('sorts by updated, created, name and crew without mutating input', () => {
    const original = trips.map(t => t.id)
    expect(filterAndSortTrips(trips, { q: '', vis: 'all', sort: 'updated' }).map(t => t.id))
      .toEqual(['alpha', 'beta', 'gamma'])
    expect(filterAndSortTrips(trips, { q: '', vis: 'all', sort: 'created' }).map(t => t.id))
      .toEqual(['beta', 'gamma', 'alpha'])
    expect(filterAndSortTrips(trips, { q: '', vis: 'all', sort: 'name' }).map(t => t.id))
      .toEqual(['alpha', 'beta', 'gamma'])
    expect(filterAndSortTrips(trips, { q: '', vis: 'all', sort: 'crew' }).map(t => t.id))
      .toEqual(['alpha', 'gamma', 'beta'])
    expect(trips.map(t => t.id)).toEqual(original)
  })

  it('formats updated dates and route summaries honestly', () => {
    expect(formatTripUpdatedAt(Date.UTC(2026, 11, 20))).toBe('20 Dec 2026')
    expect(formatTripUpdatedAt(0)).toBe('Unavailable')
    expect(formatTripUpdatedAt(Number.NaN)).toBe('Unavailable')
    expect(tripDestinationSummary({ startLocation: 'Delhi', destinations: ['Jaipur', 'Goa'] }))
      .toBe('Jaipur → Goa')
    expect(tripDestinationSummary({ startLocation: 'Delhi', destinations: [] })).toBe('Delhi')
    expect(tripDestinationSummary({ startLocation: '', destinations: [] })).toBe('No route yet')
  })

  it('shows owner name and email only through the private-row guard', () => {
    const privateOwner = makePrivateUser('owner-a', 'Asha Rao', 'asha@example.com')
    const publicOwner = makePublicUser('owner-b', 'Public Owner')
    const ownerTrip = makeTrip({
      id: 'owner-test',
      members: [member('owner-a', 'owner', NOW)],
    })
    const publicTrip = makeTrip({
      id: 'public-owner-test',
      members: [member('owner-b', 'owner', NOW)],
    })
    expect(tripOwnerDisplay(ownerTrip, [privateOwner])).toEqual({
      name: 'Asha Rao',
      email: 'asha@example.com',
    })
    expect(tripOwnerDisplay(publicTrip, [publicOwner])).toEqual({
      name: 'Public Owner',
      email: null,
    })
    expect(tripOwnerDisplay(makeTrip({ id: 'missing-owner' }), [])).toEqual({
      name: 'Not available',
      email: null,
    })
  })

  it('requires the exact trimmed trip name for delete confirmation', () => {
    expect(canConfirmTripDelete('  Goa Trip  ', ' Goa Trip ')).toBe(true)
    expect(canConfirmTripDelete('goa trip', 'Goa Trip')).toBe(false)
    expect(canConfirmTripDelete('Goa', 'Goa Trip')).toBe(false)
    expect(canConfirmTripDelete('', 'Goa Trip')).toBe(false)
    expect(canConfirmTripDelete('   ', '   ')).toBe(false)
  })
})

describe('AdminInvitesTab pure helpers', () => {
  const trips = [
    makeTrip({
      id: 'old',
      name: 'Old Trip',
      updatedAt: NOW - 1 * DAY_MS,
      members: [member('old-owner', 'owner', NOW - 40 * DAY_MS)],
    }),
    makeTrip({
      id: 'active',
      name: 'Active Trip',
      updatedAt: NOW - 4 * DAY_MS,
      members: [
        member('active-owner', 'owner', NOW - 20 * DAY_MS),
        member('active-editor', 'editor', NOW - 5 * DAY_MS),
      ],
    }),
    makeTrip({
      id: 'recent',
      name: 'Recent Trip',
      updatedAt: NOW - 2 * DAY_MS,
      members: [
        member('recent-owner', 'owner', NOW - 10 * DAY_MS),
        member('recent-editor', 'editor', NOW - 2 * DAY_MS),
        member('recent-old', 'viewer', NOW - 31 * DAY_MS),
      ],
    }),
  ]

  it('ranks by recent joins in the last 30 days, then updated time', () => {
    const rows = buildInviteRows(trips, { q: '', sort: 'joins', now: NOW })
    expect(rows.map(row => [row.trip.id, row.joins30d])).toEqual([
      ['recent', 2],
      ['active', 2],
      ['old', 0],
    ])
  })

  it('supports updated, name and crew sorting and name search', () => {
    expect(buildInviteRows(trips, { q: '', sort: 'updated', now: NOW }).map(r => r.trip.id))
      .toEqual(['old', 'recent', 'active'])
    expect(buildInviteRows(trips, { q: '', sort: 'name', now: NOW }).map(r => r.trip.id))
      .toEqual(['active', 'old', 'recent'])
    expect(buildInviteRows(trips, { q: '', sort: 'crew', now: NOW }).map(r => r.trip.id))
      .toEqual(['recent', 'active', 'old'])
    expect(buildInviteRows(trips, { q: ' ACTIVE ', sort: 'joins', now: NOW }).map(r => r.trip.id))
      .toEqual(['active'])
    expect(buildInviteRows(trips, { q: 'missing', sort: 'joins', now: NOW })).toEqual([])
  })

  it('keeps the 30-day boundary inclusive and excludes older joins', () => {
    const boundaryTrip = makeTrip({
      id: 'boundary',
      members: [
        member('boundary-in', 'owner', NOW - 30 * DAY_MS),
        member('boundary-out', 'editor', NOW - 30 * DAY_MS - 1),
      ],
    })
    expect(buildInviteRows([boundaryTrip], { q: '', sort: 'joins', now: NOW })[0]?.joins30d)
      .toBe(1)
  })

  it('previews eight members and expands to include every remaining member in order', () => {
    const members = Array.from({ length: 10 }, (_, index) => (
      member(`u${index}`, 'editor', NOW - index * DAY_MS)
    ))
    members[8] = member('late-owner', 'owner', NOW)
    const preview = inviteMemberPreview(members)
    expect(preview.shown).toEqual(members.slice(0, INVITE_MEMBER_PREVIEW))
    expect(preview.overflow).toBe(2)
    const expanded = inviteMemberPreview(members, true)
    expect(expanded).toEqual({ shown: members, overflow: 0 })
    expect(canRemoveInviteMember(expanded.shown[8])).toBe(false)
    expect(canRemoveInviteMember(expanded.shown[9])).toBe(true)
    expect(inviteMemberPreview(members, false)).toEqual(preview)
    expect(inviteMemberPreview(members.slice(0, 8)).overflow).toBe(0)
    expect(inviteMemberPreview([])).toEqual({ shown: [], overflow: 0 })
  })

  it('excludes owners and missing members from removal', () => {
    expect(canRemoveInviteMember(undefined)).toBe(false)
    expect(canRemoveInviteMember(member('owner', 'owner', NOW))).toBe(false)
    for (const role of ['editor', 'commenter', 'viewer'] as const) {
      expect(canRemoveInviteMember(member('crew', role, NOW))).toBe(true)
    }
  })

  it('formats member roles and visible count caps', () => {
    expect(formatMemberRole('owner')).toBe('Owner')
    expect(formatMemberRole('editor')).toBe('Editor')
    expect(formatMemberRole('commenter')).toBe('Commenter')
    expect(formatMemberRole('viewer')).toBe('Viewer')
    expect(visibleInviteCount(INVITES_PAGE_SIZE, 120)).toBe(50)
    expect(visibleInviteCount(INVITES_PAGE_SIZE, 20)).toBe(20)
    expect(visibleInviteCount(100, 120)).toBe(100)
  })

  it('pins the honest subtitle, page cap and removal copy', () => {
    expect(INVITES_PAGE_SIZE).toBe(50)
    expect(INVITE_MEMBER_PREVIEW).toBe(8)
    expect(INVITES_SUBTITLE).toBe(
      'Counts include owners who joined in the last 30 days. Sent and pending invites are unavailable.',
    )
    expect(INVITE_REMOVE_COPY).toBe(
      'Removal blocks private trip access and replaces the invite. The trip owner cannot be removed. Transfer ownership first.',
    )
    expect(INVITE_REMOVE_COPY).toContain('Transfer ownership first')
  })
})

describe('Admin Trips and Invites source contracts', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const tripsSource = read('../src/components/admin/AdminTripsTab.tsx')
  const invitesSource = read('../src/components/admin/AdminInvitesTab.tsx')
  const css = read('../src/styles/pages/admin-trips-invites.css')

  it('keeps the Trips tab on the shared primitives, toolbar, chips and sorts', () => {
    expect(tripsSource).toContain("from './AdminTabPrimitives'")
    expect(tripsSource).toContain('<AdminTabCard eyebrow="Trips" title="Planned trips" className="admti-card">')
    expect(tripsSource).toContain('<AdminTabToolbar className="admti-toolbar">')
    expect(tripsSource).toContain('<AdminTabSearch')
    expect(tripsSource).toContain('<AdminFilterChips')
    expect(tripsSource).toContain('<AdminListSelect')
    expect(tripsSource).toContain("label: 'All'")
    expect(tripsSource).toContain("label: 'Private'")
    expect(tripsSource).toContain("label: 'Public'")
    expect(tripsSource).toContain('tripVisibilityCounts(db.trips)')
    for (const key of ['updated', 'created', 'name', 'crew']) {
      expect(tripsSource).toContain(`['${key}',`)
    }
  })

  it('keeps the Trips read states, retry and empty distinction honest', () => {
    expect(tripsSource).toContain(
      "const tripsView = rowsView(sliceState(db.sliceReads, 'trips'), trips.length)",
    )
    expect(tripsSource).toContain('void rereadTrips().finally(() => { setReadRetrying(false) })')
    expectCompactStates(tripsSource)
    expect(tripsSource).toContain("db.trips.length === 0 ? 'No trips yet' : 'No trips match'")
    expect(tripsSource).toContain('body="Nothing has been lost."')
    expect(tripsSource).toContain('body="Showing the last loaded rows."')
  })

  it('keeps the Trips row link, owner guard, visibility RPC and busy guards', () => {
    expect(tripsSource).toContain('{...appLink(`/mytrips/${trip.id}`)}')
    expect(tripsSource).toContain('privateUser(owner) ? owner.email : null')
    expect(tripsSource).toContain(
      "adminSetTripVisibility(trip.id, trip.visibility === 'public' ? 'private' : 'public')",
    )
    expect(tripsSource).toContain('if (busy) return')
    expect(tripsSource).toContain('disabled={busy}')
    expect(tripsSource).toContain('aria-label={`Delete ${trip.name}`}')
  })

  it('keeps type-to-confirm delete and reports false or rejected deletes in the modal', () => {
    expect(tripsSource).toContain('canConfirmTripDelete(deleteName, deleteTarget.name)')
    expect(tripsSource).toContain('deleteName.trim() === expected')
    expect(tripsSource).toContain('expected.length > 0')
    expect(tripsSource).toContain('This action is permanent.')
    expect(tripsSource).toContain('aria-label="Type the trip name to confirm"')
    expect(tripsSource).toContain('<Modal')
    const confirmDelete = tripsSource.slice(
      tripsSource.indexOf('const confirmDelete'),
      tripsSource.indexOf('const retryAction'),
    )
    expect(confirmDelete).toContain('setBusy(true)')
    expect(confirmDelete).toContain('setDeleteBusy(true)')
    expect(confirmDelete).toContain('void adminDeleteTrip(id)')
    expect(confirmDelete).toContain('.then(ok =>')
    expect(confirmDelete).toContain('if (!ok)')
    expect(confirmDelete).toContain('.catch(() =>')
    expect(confirmDelete.match(/setDeleteError\(DELETE_FAILED_COPY\)/g)?.length).toBeGreaterThanOrEqual(2)
    expect(confirmDelete.indexOf('setDeleteTarget(null)')).toBeGreaterThan(
      confirmDelete.indexOf('adminDeleteTrip(id)'),
    )
  })

  it('keeps the Invites tab on the shared primitives, subtitle and sort options', () => {
    expect(invitesSource).toContain("from './AdminTabPrimitives'")
    expect(invitesSource).toMatch(
      /<AdminTabCard[\s\S]*?eyebrow="Invites"[\s\S]*?title="Recent crew joins"[\s\S]*?subtitle=\{INVITES_SUBTITLE\}/,
    )
    expect(invitesSource).toContain('<AdminTabToolbar className="admti-toolbar">')
    expect(invitesSource).toContain('<AdminTabSearch')
    expect(invitesSource).toContain('<AdminListSelect')
    for (const key of ['joins', 'updated', 'name', 'crew']) {
      expect(invitesSource).toContain(`['${key}',`)
    }
  })

  it('keeps recentJoins ranking, the 50-row cap, Show more and eight-member preview', () => {
    expect(invitesSource).toContain("import { recentJoins } from '../../lib/adminStats'")
    expect(invitesSource).toContain('recentJoins(trip.members ?? [], now)')
    expect(invitesSource).toContain('useState(INVITES_PAGE_SIZE)')
    expect(invitesSource).toContain('rows.slice(0, limit)')
    expect(invitesSource).toContain('setLimit(value => value + INVITES_PAGE_SIZE)')
    expect(invitesSource).toContain('Show more trips')
    expect(invitesSource).toContain('members.slice(0, INVITE_MEMBER_PREVIEW)')
    expect(invitesSource).toContain('preview.shown.map')
    expect(invitesSource).toContain('inviteMemberPreview(members, expanded)')
    expect(invitesSource).toContain('members.length > INVITE_MEMBER_PREVIEW')
    expect(invitesSource).toContain('aria-expanded={expanded}')
    expect(invitesSource).toContain('setExpanded(value => !value)')
    expect(invitesSource.match(/setLimit\(INVITES_PAGE_SIZE\)/g)?.length).toBeGreaterThanOrEqual(2)
  })

  it('keeps the Invites read states, retry and empty distinction honest', () => {
    expect(invitesSource).toContain(
      "const tripsView = rowsView(sliceState(db.sliceReads, 'trips'), rows.length)",
    )
    expect(invitesSource).toContain('void rereadTrips().finally(() => { setReadRetrying(false) })')
    expectCompactStates(invitesSource)
    expect(invitesSource).toContain("db.trips.length === 0 ? 'No trips yet' : 'No trips match'")
    expect(invitesSource).toContain('body="Nothing has been lost."')
    expect(invitesSource).toContain('body="Showing the last loaded rows."')
  })

  it('keeps the member-removal dialog, pinned copy and RPC wiring', () => {
    expect(invitesSource).toContain('<ConfirmDialog')
    expect(invitesSource).toContain('body={INVITE_REMOVE_COPY}')
    expect(invitesSource).toContain('confirmLabel="Remove member"')
    expect(invitesSource).toContain('danger')
    expect(invitesSource).toContain(
      "export const INVITE_REMOVE_COPY = 'Removal blocks private trip access and replaces the invite. The trip owner cannot be removed. Transfer ownership first.'",
    )
    expect(invitesSource).toContain('from “${confirmKick?.trip.name')
    expect(invitesSource).toContain('className="admti-member-role">{formatMemberRole(member.role)}')
    expect(invitesSource).toContain('canRemoveInviteMember(member) && (')
    expect(invitesSource).toContain('if (!canRemoveInviteMember(member) || !usersById.has(user.id)) return')
    expect(invitesSource).toMatch(/className="admti-remove-member"[\s\S]*?>\s+Remove\s+<\/button>/)
    expect(invitesSource).not.toContain('ShieldAlert')
    expect(invitesSource).toContain('adminRemoveMember(trip.id, user.id)')
    expect(invitesSource).toContain('if (!confirmKick || busy) return')
    expect(invitesSource).toContain('disabled={busy || !user}')
    expect(invitesSource).toContain('.catch(() => false)')
    expect(invitesSource).toContain('.finally(() => { setBusy(false) })')
    expect(invitesSource).toContain('`Remove ${displayName} from ${trip.name}`')
    expect(invitesSource).toContain('{...appLink(`/mytrips/${trip.id}`)}')
  })

  it('styles both tabs with theme tokens, motion tokens, reduced motion and responsive breakpoints', () => {
    expect(css).toContain("@import './admin-tabs.css';")
    expect(css).toContain('var(--pw-')
    expect(css).toContain('var(--elev-2)')
    expect(css).toContain('var(--motion-fast)')
    expect(css).toContain('var(--motion-slow)')
    expect(css).toContain('var(--motion-instant)')
    expect(css).toContain('var(--ease-paper)')
    expect(css).not.toMatch(/\b\d+(?:\.\d+)?(?:ms|s)\b/i)
    expect(css).toContain('@media (max-width: 1020px)')
    expect(css).toContain('@media (max-width: 760px)')
    expect(css).toContain('@media (prefers-reduced-motion: reduce)')
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation: none/)
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*transition: none/)
    expect(css).toContain('overflow-wrap: anywhere')
    expect(css).toContain('min-width: 0')
  })

  it('keeps the phone remove-member target at 44px in clean flex flow', () => {
    const phone = css.slice(
      css.indexOf('@media (max-width: 760px)'),
      css.indexOf('@media (prefers-reduced-motion: reduce)'),
    )
    expect(phone).toMatch(
      /\.admti-member-tag \.admti-remove-member\s*\{[^}]*min-width:\s*44px[^}]*min-height:\s*44px/s,
    )
    const removeRule = css.match(/\.admti-remove-member\s*\{[^}]*\}/)?.[0] ?? ''
    expect(removeRule).toContain('flex: 0 0 auto')
    expect(removeRule).not.toContain('position: absolute')
  })

  it('keeps the action column wide enough and groups related fields on narrow screens', () => {
    expect(css).toContain('64px 96px 116px 172px')
    expect(css).toContain('"trip owner visibility"')
    expect(css).toContain('"trip trip visibility"')
    expect(css).toContain('"crew updated updated"')
    expect(css).toContain('"joins crew"')
  })
})
