import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { PublishedItinerary } from '../src/data/types'
import { isClaimRow, type ClaimRow } from '../src/lib/adminInvitations'
import { DAY_MS } from '../src/lib/dayCount'
import {
  computeContentCounts,
  filterAndSortPublications,
  formatPublicationDate,
  missingTripLabel,
  unpublishDisabledTooltip,
} from '../src/components/admin/AdminContentTab'
import {
  claimAvatarTone,
  claimExpirySummary,
  claimInitials,
  claimListSummary,
  computeClaimCounts,
  sortClaimRows,
} from '../src/components/admin/AdminCreatorHandoffPanel'

function makePub(overrides: Partial<PublishedItinerary>): PublishedItinerary {
  return {
    id: 'pub_1',
    tripId: 'trip_1',
    creatorId: 'user_1',
    title: 'Spiti loop',
    tagline: 'High altitude road trip',
    routeSummary: ['Manali', 'Kaza'],
    durationDays: 7,
    estimatedBudgetPerPersonInr: 18000,
    travelStyle: 'adventure',
    travelTips: [],
    warningsAndAssumptions: [],
    freeDayIndexes: [0],
    publishedAt: 1_700_000_000_000,
    views: 100,
    copies: 10,
    ...overrides,
  }
}

function makeClaim(overrides: Partial<ClaimRow>): ClaimRow {
  return {
    id: 'claim-1',
    target_name: 'Asha Verma',
    status: 'unclaimed',
    expires_at: new Date(Date.UTC(2027, 0, 10)).toISOString(),
    ...overrides,
  }
}

describe('AdminContentTab helpers', () => {
  const creators = new Map([
    ['u1', 'Maya Rao'],
    ['u2', 'Dev Nair'],
  ])
  const rows: PublishedItinerary[] = [
    makePub({ id: 'p1', creatorId: 'u1', title: 'Zanskar trail', publishedAt: 1000, views: 50, copies: 4 }),
    makePub({ id: 'p2', creatorId: 'u2', title: 'Alleppey backwaters', publishedAt: 3000, views: 200, copies: 18, unpublishedAt: 4000 }),
    makePub({ id: 'p3', creatorId: 'u1', title: 'Konkan coast', publishedAt: 2000, views: 200, copies: 2 }),
  ]

  it('computes live and withdrawn counts accurately', () => {
    expect(computeContentCounts(rows)).toEqual({ all: 3, live: 2, withdrawn: 1 })
    expect(computeContentCounts([])).toEqual({ all: 0, live: 0, withdrawn: 0 })
  })

  it('only reports a missing trip after a successful trip read', () => {
    expect(missingTripLabel('reading')).toBe('Loading trip…')
    expect(missingTripLabel('failed')).toBe('Trip unavailable')
    expect(missingTripLabel('ready')).toBe('Trip not found')
  })

  it('filters by status and searches title or creator without mutating input', () => {
    const snapshot = rows.map(r => r.id)
    expect(filterAndSortPublications(rows, creators, { q: '', filter: 'live', sort: 'newest' }).map(r => r.id)).toEqual(['p3', 'p1'])
    expect(filterAndSortPublications(rows, creators, { q: '', filter: 'withdrawn', sort: 'newest' }).map(r => r.id)).toEqual(['p2'])
    expect(filterAndSortPublications(rows, creators, { q: 'dev', filter: 'all', sort: 'newest' }).map(r => r.id)).toEqual(['p2'])
    expect(filterAndSortPublications(rows, creators, { q: 'konkan', filter: 'all', sort: 'newest' }).map(r => r.id)).toEqual(['p3'])
    expect(rows.map(r => r.id)).toEqual(snapshot)
  })

  it('supports all five sort modes with newest tiebreaker', () => {
    expect(filterAndSortPublications(rows, creators, { q: '', filter: 'all', sort: 'newest' }).map(r => r.id)).toEqual(['p2', 'p3', 'p1'])
    expect(filterAndSortPublications(rows, creators, { q: '', filter: 'all', sort: 'oldest' }).map(r => r.id)).toEqual(['p1', 'p3', 'p2'])
    expect(filterAndSortPublications(rows, creators, { q: '', filter: 'all', sort: 'title' }).map(r => r.id)).toEqual(['p2', 'p3', 'p1'])
    expect(filterAndSortPublications(rows, creators, { q: '', filter: 'all', sort: 'views' }).map(r => r.id)).toEqual(['p2', 'p3', 'p1'])
    expect(filterAndSortPublications(rows, creators, { q: '', filter: 'all', sort: 'forks' }).map(r => r.id)).toEqual(['p2', 'p1', 'p3'])
  })

  it('formats publication dates and withdrawn tooltips safely', () => {
    expect(formatPublicationDate(0)).toBe('Not available')
    expect(formatPublicationDate(Number.NaN)).toBe('Not available')
    const stamp = Date.UTC(2026, 6, 15)
    expect(unpublishDisabledTooltip(stamp)).toBe(
      `Already unpublished on ${new Date(stamp).toLocaleDateString()}. The creator can re-publish from their Share tab.`,
    )
  })
})

describe('AdminCreatorHandoffPanel helpers', () => {
  const now = Date.UTC(2026, 11, 21, 12, 0, 0)

  it('limits the invitation count to the API window even when no rows match', () => {
    expect(claimListSummary(1, 1)).toBe('Showing 1 of 1 invitation.')
    expect(claimListSummary(3, 99)).toBe('Showing 3 of 99 invitations.')
    expect(claimListSummary(100, 100)).toBe('Showing 100 of the newest 100 invitations.')
    expect(claimListSummary(0, 100)).toBe('Showing 0 of the newest 100 invitations.')
  })

  it('validates minimal and full claim rows and rejects malformed ones', () => {
    expect(isClaimRow(makeClaim({}))).toBe(true)
    expect(isClaimRow(makeClaim({
      target_avatar_url: 'https://example.com/a.jpg',
      outreach_note: 'Follow up after edit',
      created_at: '2026-12-01T00:00:00Z',
    }))).toBe(true)
    expect(isClaimRow(makeClaim({ target_avatar_url: null, outreach_note: null, created_at: null }))).toBe(true)
    expect(isClaimRow(null)).toBe(false)
    expect(isClaimRow(makeClaim({ status: 'pending' as ClaimRow['status'] }))).toBe(false)
    expect(isClaimRow(makeClaim({ outreach_note: 42 as unknown as string }))).toBe(false)
  })

  it('computes status counts including expired unclaimed invitations', () => {
    const rows: ClaimRow[] = [
      makeClaim({ id: '1', status: 'unclaimed', expires_at: new Date(now + 5 * DAY_MS).toISOString() }),
      makeClaim({ id: '2', status: 'unclaimed', expires_at: new Date(now - DAY_MS).toISOString() }),
      makeClaim({ id: '3', status: 'claimed', expires_at: new Date(now + DAY_MS).toISOString() }),
      makeClaim({ id: '4', status: 'revoked', expires_at: new Date(now + DAY_MS).toISOString() }),
    ]
    expect(computeClaimCounts(rows, now)).toEqual({
      all: 4,
      unclaimed: 1,
      claimed: 1,
      expired: 1,
      revoked: 1,
    })
  })

  it('sorts claim rows by recent, expiry, and creator name', () => {
    const rows: ClaimRow[] = [
      makeClaim({ id: 'c', target_name: 'Zara', expires_at: '2027-03-01T00:00:00Z' }),
      makeClaim({ id: 'a', target_name: 'Arun', expires_at: '2027-02-01T00:00:00Z' }),
      makeClaim({ id: 'b', target_name: 'Bela', expires_at: '2027-01-01T00:00:00Z' }),
    ]
    expect(sortClaimRows(rows, 'recent').map(r => r.id)).toEqual(['c', 'a', 'b'])
    expect(sortClaimRows(rows, 'expiry').map(r => r.id)).toEqual(['b', 'a', 'c'])
    expect(sortClaimRows(rows, 'name').map(r => r.id)).toEqual(['a', 'b', 'c'])
  })

  it('derives deterministic initials, avatar tones, and expiry labels using DAY_MS', () => {
    expect(claimInitials('Asha Verma')).toBe('AV')
    expect(claimInitials('Has9')).toBe('HA')
    expect(claimInitials('  ')).toBe('?')
    const tone = claimAvatarTone('Asha Verma')
    expect(tone).toBeGreaterThanOrEqual(0)
    expect(tone).toBeLessThan(6)
    expect(claimAvatarTone('Asha Verma')).toBe(tone)

    const inThreeDays = makeClaim({ expires_at: new Date(now + 3 * DAY_MS).toISOString() })
    const inOneDay = makeClaim({ expires_at: new Date(now + DAY_MS).toISOString() })
    const claimed = makeClaim({ status: 'claimed', expires_at: new Date(now + 3 * DAY_MS).toISOString() })
    expect(claimExpirySummary(inThreeDays, now)).toContain('Expires in 3 days')
    expect(claimExpirySummary(inOneDay, now)).toContain('Expires in 1 day')
    expect(claimExpirySummary(claimed, now)).toBe(`Link expiry ${new Date(now + 3 * DAY_MS).toLocaleDateString()}`)
    const past = makeClaim({ expires_at: new Date(now - DAY_MS).toISOString() })
    expect(claimExpirySummary(past, now)).toBe(`Expired ${new Date(now - DAY_MS).toLocaleDateString()}`)
    expect(claimExpirySummary(makeClaim({ expires_at: 'invalid' }), now)).toBe('Expiry unavailable')
  })
})

describe('s3 source and stylesheet contracts', () => {
  const contentSrc = readFileSync('src/components/admin/AdminContentTab.tsx', 'utf8').replace(/\r\n/g, '\n')
  const claimsSrc = readFileSync('src/components/admin/AdminCreatorHandoffPanel.tsx', 'utf8').replace(/\r\n/g, '\n')
  const overviewSrc = readFileSync('src/components/admin/AdminClaimsCards.tsx', 'utf8').replace(/\r\n/g, '\n')
  const cssSrc = readFileSync('src/styles/pages/admin-content-claims.css', 'utf8').replace(/\r\n/g, '\n')

  it('preserves pinned #561 copy and read-state guards in AdminContentTab', () => {
    expect(contentSrc).not.toContain('flips the trip back to private')
    expect(contentSrc).toContain('takes a plan off Explore and stops it')
    expect(contentSrc).toContain('{p.unpublishedAt')
    expect(contentSrc).toContain('<Chip tone="info">Unpublished ')
    expect(contentSrc).toContain('<Chip tone="ok">Live</Chip>')
    expect(contentSrc).toContain('pubs.map(p => {')
    expect(contentSrc).toContain('title={`Already unpublished on ')
    expect(contentSrc).toContain('Already unpublished on ${new Date(p.unpublishedAt)')
    expect(contentSrc).toContain("sliceState(db.sliceReads, 'suggested itineraries')")
    expect(contentSrc).toContain('rereadPublicSlices()')
    expect(contentSrc).toContain("sliceState(db.sliceReads, 'trips')")
    expect(contentSrc).toContain('missingTripLabel(tripsRead)')
    expect(contentSrc).toContain('rereadTrips()')
    expect(contentSrc).toContain('adminUnpublish(id)')
    expect(contentSrc).toContain('appLink(guidePath(p.id, p.title))')
    expect(contentSrc).toContain('visibleRoutePlaces(p.routeSummary)')
  })

  it('keeps the list available before opening the invitation form', () => {
    expect(claimsSrc).toContain('const [creating, setCreating] = useState(false)')
    expect(claimsSrc).toContain('aria-expanded={creating}')
    expect(claimsSrc).toContain('aria-controls="adm-claims-create"')
    expect(claimsSrc).toContain('creating && !generatedUrl && (')
    expect(claimsSrc).toContain('<details className="admcc-options">')
    expect(claimsSrc).toContain('disabled={Boolean(blockReason)}')
    expect(claimsSrc).toContain('claimListSummary(rows.length, loadedRows.length)')
  })

  it('refreshes the header on manual list reads and confirmed revocations', () => {
    expect(claimsSrc).toMatch(/function refreshList\(\) \{[^}]*setList\(\{ kind: 'loading' \}\)[\s\S]*?onClaimsChanged\?\.\(\)/)
    expect(claimsSrc).toContain('onClick={refreshList}')
    expect(overviewSrc).toMatch(/body\.revoked !== true[^\n]+\n\s*setRevoked\(true\)\s*refreshList\(\)\s*onClaimsChanged\?\.\(\)/)
    expect(overviewSrc).toContain('rows.length >= CLAIM_LIST_LIMIT')
    expect(overviewSrc).toContain('unclaimed in the newest ${CLAIM_LIST_LIMIT} invitations')
  })

  it('preserves claims API contract, callback, Revoke guard, and omits unsupported review actions', () => {
    expect(claimsSrc).toContain('onClaimsChanged?: () => void')
    expect(claimsSrc).toContain("method: 'POST'")
    expect(claimsSrc).toContain("method: 'DELETE'")
    expect(claimsSrc).toContain('onClaimsChanged?.()')
    const buttonLine = claimsSrc.split('\n').find(line => line.includes('>Revoke</button>'))
    expect(buttonLine).toContain("rowStatus(row) === 'unclaimed'")
    expect(buttonLine).toContain("rowStatus(row) === 'expired'")
    expect(buttonLine).not.toMatch(/'(claimed|revoked)'/)
    expect(claimsSrc).not.toMatch(/>\s*(Approve|Ask for more|Decline)\s*</)
  })

  it('uses motion tokens only, reduced-motion opt-out, and responsive breakpoints in CSS', () => {
    expect(cssSrc).not.toMatch(/\b\d+ms\b/)
    expect(cssSrc).toContain('@media (prefers-reduced-motion: reduce)')
    expect(cssSrc).toContain('@media (max-width: 1020px)')
    expect(cssSrc).toContain('@media (max-width: 760px)')
    expect(cssSrc).toContain('.admcc-content-row')
    expect(cssSrc).toContain('.admcc-claim-row')
  })
})
