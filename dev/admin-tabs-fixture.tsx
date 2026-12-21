import React, { useState } from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/sora/500.css'
import '@fontsource/sora/600.css'
import '@fontsource/sora/700.css'
import '@fontsource/plus-jakarta-sans/400.css'
import '@fontsource/plus-jakarta-sans/500.css'
import '@fontsource/plus-jakarta-sans/600.css'
import '@fontsource/plus-jakarta-sans/700.css'
import '../src/styles.css'
import '../src/styles/pages/admin.css'
import type { ActivityEntry, PrivateUser, PublishedItinerary, Trip } from '../src/data/types'
import { seedData } from '../src/data/seed'
import { getSnapshot, type AdminAuditEntry } from '../src/store/store'
import { setAdminForTest } from '../src/lib/adminSession'
import { ToastZone } from '../src/components/ui'
import { AdminPeople } from '../src/components/admin/AdminPeople'
import {
  AdminFilterChips,
  AdminTabCard,
  AdminTabSearch,
  AdminTabToolbar,
  AdminTableFrame,
  AdminWellStat,
  type AdminFilterChip,
} from '../src/components/admin/AdminTabPrimitives'
import { AdminListSelect } from '../src/components/admin/AdminListSelect'

const params = new URLSearchParams(location.search)
const THEME = params.get('theme') === 'dark' ? 'dark' : 'light'
const INITIAL_QUERY = params.get('q') ?? ''

const DAY = 86400000
const NOW = Date.now()
const ME_ID = 'fx-admin'

function mkUser(
  id: string,
  name: string,
  email: string,
  joinedDaysAgo: number,
  opts: { isCreator?: boolean; isDisabled?: boolean; homeCity?: string } = {},
): PrivateUser {
  return {
    id,
    kind: 'private',
    email,
    createdAt: NOW - joinedDaysAgo * DAY,
    profile: {
      name,
      isCreator: Boolean(opts.isCreator),
      isDisabled: Boolean(opts.isDisabled),
      creatorAvailable: !opts.isDisabled,
      homeCity: opts.homeCity,
      languages: ['en'],
      travelStyles: ['balanced'],
    },
  }
}

const sampleUsers: PrivateUser[] = [
  mkUser(ME_ID, 'Has9', 'has9@yatraflow.in', 1, { isCreator: true, homeCity: 'Kochi' }),
  mkUser('fx-ruchi', 'Ruchi K', 'ruchi.k@example.in', 2, { isCreator: true, homeCity: 'Bengaluru' }),
  mkUser('fx-jyothi', 'Jyothi T', 'jyothi.t@example.in', 4, { isCreator: true, homeCity: 'Mysuru' }),
  mkUser('fx-meera', 'Meera S', 'meera.s@example.in', 12, { homeCity: 'Pune' }),
  mkUser('fx-karan', 'Karan D', 'karan.d@example.in', 22, { isDisabled: true, homeCity: 'Mumbai' }),
  mkUser('fx-anand', 'Anand', 'anand@example.in', 35, { homeCity: 'Chennai' }),
]

const baseTrip = seedData.trips[0]
function mkTripsFor(ownerId: string, count: number, prefix: string): Trip[] {
  return Array.from({ length: count }, (_, i) => ({
    ...baseTrip,
    id: `${prefix}-${i + 1}`,
    name: `${prefix.replace('fx-', '').toUpperCase()} route ${i + 1}`,
    members: [{ userId: ownerId, role: 'owner', joinedAt: NOW - (i + 5) * DAY }],
    createdAt: NOW - (i + 5) * DAY,
    updatedAt: NOW - i * DAY,
  }))
}

const sampleTrips: Trip[] = [
  ...mkTripsFor(ME_ID, 8, 'fx-has9'),
  ...mkTripsFor('fx-ruchi', 6, 'fx-ruchi'),
  ...mkTripsFor('fx-jyothi', 4, 'fx-jyothi'),
  ...mkTripsFor('fx-meera', 2, 'fx-meera'),
]

const basePub = seedData.published[0]
const samplePublished: PublishedItinerary[] = [
  { ...basePub, id: 'fx-pub-1', tripId: 'fx-ruchi-1', creatorId: 'fx-ruchi', title: 'Kerala backwaters loop', views: 4200, copies: 214, publishedAt: NOW - 12 * DAY },
  { ...basePub, id: 'fx-pub-2', tripId: 'fx-ruchi-2', creatorId: 'fx-ruchi', title: 'Hampi in two days', views: 2100, copies: 98, publishedAt: NOW - 4 * DAY },
]

const sampleActivity: ActivityEntry[] = [
  { id: 'fx-act-1', tripId: 'fx-ruchi-1', actorId: 'fx-ruchi', verb: 'Updated a stop in', target: 'Kerala loop', at: NOW - DAY },
  { id: 'fx-act-2', tripId: 'fx-ruchi-1', actorId: ME_ID, verb: 'Raised a vote in', target: 'Kerala loop', at: NOW - 2 * DAY },
]

const sampleAudit: AdminAuditEntry[] = [
  { id: 'fx-aud-1', actorId: ME_ID, action: 'user.disable', targetType: 'user', targetId: 'fx-karan', detail: { disabled: true }, at: NOW - 2 * 3600000 },
]

setAdminForTest(true)
const db = getSnapshot()
db.sessionUserId = ME_ID
db.ready = true
db.users = sampleUsers
db.trips = sampleTrips
db.published = samplePublished
db.activity = sampleActivity
db.adminAudit = sampleAudit
db.adminAuditFailed = false
db.sliceReads = {
  'admin profiles': 'ok',
  profiles: 'ok',
  trips: 'ok',
  'suggested itineraries': 'ok',
  activity: 'ok',
  audit: 'ok',
}

document.documentElement.dataset.theme = THEME

type FilterKey = 'all' | 'active' | 'pending'
const FILTER_CHIPS: ReadonlyArray<AdminFilterChip<FilterKey>> = [
  { key: 'all', label: 'All items', count: 12 },
  { key: 'active', label: 'Active', count: 9 },
  { key: 'pending', label: 'Pending', count: 3 },
]

const SORT_OPTIONS = [
  ['newest', 'Newest first'],
  ['oldest', 'Oldest first'],
] as const

function FixtureShell() {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<FilterKey>('all')
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest')

  return (
    <main className="container yf-page adm-page" style={{ maxWidth: 1280, margin: '0 auto', padding: '24px 16px 48px' }}>
      <ToastZone />
      <div className="admt-stack">
        <AdminTabCard
          id="fx-primitives"
          eyebrow="Shared primitives"
          title="Admin tab layout kit"
          badge="Slice 1"
          subtitle="Cards, pill toolbars, filter chips, well stats, rounded row lists, and scroll-safe tables."
        >
          <AdminTabToolbar>
            <AdminTabSearch
              value={search}
              onChange={setSearch}
              placeholder="Search sample items"
              ariaLabel="Search sample items"
            />
            <AdminListSelect label="Sort" name="Sort sample items" value={sort} options={SORT_OPTIONS} onChange={setSort} />
          </AdminTabToolbar>
          <AdminFilterChips label="Sample filters" items={FILTER_CHIPS} value={filter} onChange={setFilter} />

          <div className="admt-stats">
            <AdminWellStat label="Total views" value="41,200" note="All time" />
            <AdminWellStat label="Routes live" value="182" note="Last 30 days" />
            <AdminWellStat label="Conversion" value="4.7%" note="Fork to unlock" />
            <AdminWellStat label="Cap status" value="Unavailable" note="Read cap hit" muted />
          </div>

          <p className="admt-count">Showing 2 of 2 sample rows</p>
          <div className="admt-row-cols">Sample route · Status · Updated</div>
          <div className="admt-rows">
            <div className="admt-row">
              <strong>Kerala backwaters loop</strong>
              <p className="admt-note">Live route with 214 forks and 4,200 Explore views.</p>
            </div>
            <div className="admt-row">
              <strong>Hampi in two days</strong>
              <p className="admt-note">Live route with 98 forks and 2,100 Explore views.</p>
            </div>
          </div>

          <AdminTableFrame label="Weekly numeric breakdown">
            <table className="compare-table" aria-label="Weekly numeric breakdown">
              <thead>
                <tr>
                  <th>Week</th>
                  <th className="num">Signups</th>
                  <th className="num">Trips</th>
                  <th className="num">Forks</th>
                  <th className="num">Unlocks</th>
                  <th className="num">Gross INR</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>2026-12-14</td>
                  <td className="num">42</td>
                  <td className="num">28</td>
                  <td className="num">19</td>
                  <td className="num">4</td>
                  <td className="num">₹1,196</td>
                </tr>
                <tr>
                  <td>2026-12-07</td>
                  <td className="num">35</td>
                  <td className="num">22</td>
                  <td className="num">14</td>
                  <td className="num">3</td>
                  <td className="num">₹897</td>
                </tr>
              </tbody>
            </table>
          </AdminTableFrame>
        </AdminTabCard>

        <AdminPeople variant="full" initialQuery={INITIAL_QUERY} />
      </div>
      <div
        style={{
          position: 'fixed',
          left: 12,
          bottom: 12,
          zIndex: 2147483647,
          padding: '6px 10px',
          borderRadius: 999,
          background: '#0C1420',
          color: '#FCFEFD',
          font: '700 11px/1.2 "Plus Jakarta Sans", sans-serif',
          letterSpacing: '.08em',
          textTransform: 'uppercase',
          pointerEvents: 'none',
        }}
      >
        Dev only - synthetic admin data
      </div>
    </main>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <FixtureShell />
  </React.StrictMode>,
)
