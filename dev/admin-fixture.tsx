import './admin-sandbox'
import { supabase } from '../src/lib/supabase'
import React, { useState } from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/sora/600.css'
import '@fontsource/sora/700.css'
import '@fontsource/plus-jakarta-sans/400.css'
import '@fontsource/plus-jakarta-sans/500.css'
import '@fontsource/plus-jakarta-sans/600.css'
import '@fontsource/plus-jakarta-sans/700.css'
import '@fontsource/plus-jakarta-sans/800.css'
import '../src/styles.css'
import '../src/styles/pages/admin.css'
import { PageHeader } from '../src/components/page/PageHeader'
import { SegmentedTabs } from '../src/components/page/SegmentedTabs'
import { AdminOverviewDashboard, AdminShellChrome } from '../src/pages/AdminPage'
import { ToastZone } from '../src/components/ui'
import { seedData } from '../src/data/seed'
import type { ActivityEntry, PrivateUser, PublishedItinerary, Trip } from '../src/data/types'
import { setAdminForTest } from '../src/lib/adminSession'
import { getSnapshot, _installUsersForTest, type AdminAuditEntry } from '../src/store/store'
import type { AdminWindowDays } from '../src/components/admin/AdminHero'
import type { AdminDashboardData, DailyActive } from '../src/lib/adminDashboard'

const params = new URLSearchParams(location.search)
const THEME = params.get('theme') === 'dark' ? 'dark' : 'light'
const STATE = params.get('state') ?? 'populated'

document.documentElement.dataset.theme = THEME

const FIXTURE_DAY = 86_400_000
const FIXTURE_NOW = Date.parse('2026-12-20T18:40:00Z')
const FIXTURE_ME = 'fx-admin'

function mkFixtureUser(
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
    createdAt: FIXTURE_NOW - joinedDaysAgo * FIXTURE_DAY,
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

const fixtureUsers: PrivateUser[] = [
  mkFixtureUser(FIXTURE_ME, 'Has9 Admin', 'has9@yatraflow.in', 1, { isCreator: true, homeCity: 'Kochi' }),
  mkFixtureUser('fx-ruchi', 'Ruchi K', 'ruchi.k@example.in', 2, { isCreator: true, homeCity: 'Bengaluru' }),
  mkFixtureUser('fx-jyothi', 'Jyothi T', 'jyothi.t@example.in', 4, { isCreator: true, homeCity: 'Mysuru' }),
  mkFixtureUser('fx-meera', 'Meera S', 'meera.s@example.in', 12, { homeCity: 'Pune' }),
  mkFixtureUser('fx-karan', 'Karan D', 'karan.d@example.in', 22, { isDisabled: true, homeCity: 'Mumbai' }),
  mkFixtureUser('fx-anand', 'Anand', 'anand@example.in', 35, { homeCity: 'Chennai' }),
]

const baseTrip = seedData.trips[0]
const fixtureTrips: Trip[] = [
  ...Array.from({ length: 14 }, (_, i) => ({
    ...baseTrip,
    id: `fx-trip-h-${i + 1}`,
    name: `Kochi route ${i + 1}`,
    members: [{ userId: FIXTURE_ME, role: 'owner' as const, joinedAt: FIXTURE_NOW - (i + 5) * FIXTURE_DAY }],
    createdAt: FIXTURE_NOW - (i + 5) * FIXTURE_DAY,
    updatedAt: FIXTURE_NOW - i * FIXTURE_DAY,
  })),
  ...Array.from({ length: 9 }, (_, i) => ({
    ...baseTrip,
    id: `fx-trip-r-${i + 1}`,
    name: `Kerala loop ${i + 1}`,
    members: [{ userId: 'fx-ruchi', role: 'owner' as const, joinedAt: FIXTURE_NOW - (i + 3) * FIXTURE_DAY }],
    createdAt: FIXTURE_NOW - (i + 3) * FIXTURE_DAY,
    updatedAt: FIXTURE_NOW - i * FIXTURE_DAY,
  })),
  ...Array.from({ length: 5 }, (_, i) => ({
    ...baseTrip,
    id: `fx-trip-j-${i + 1}`,
    name: `Coorg trail ${i + 1}`,
    members: [{ userId: 'fx-jyothi', role: 'owner' as const, joinedAt: FIXTURE_NOW - (i + 6) * FIXTURE_DAY }],
    createdAt: FIXTURE_NOW - (i + 6) * FIXTURE_DAY,
    updatedAt: FIXTURE_NOW - i * FIXTURE_DAY,
  })),
]

const basePub = seedData.published[0]
const fixturePublished: PublishedItinerary[] = [
  { ...basePub, id: 'fx-pub-1', tripId: 'fx-trip-j-1', creatorId: 'fx-jyothi', title: 'Coorg coffee-country loop', views: 6200, copies: 412, premiumPriceInr: 299, publishedAt: FIXTURE_NOW - 18 * FIXTURE_DAY },
  { ...basePub, id: 'fx-pub-2', tripId: 'fx-trip-h-1', creatorId: FIXTURE_ME, title: 'Kerala in six days', views: 5500, copies: 388, premiumPriceInr: 349, publishedAt: FIXTURE_NOW - 14 * FIXTURE_DAY },
  { ...basePub, id: 'fx-pub-3', tripId: 'fx-trip-r-1', creatorId: 'fx-ruchi', title: 'Manali — Leh, slow', views: 4900, copies: 301, premiumPriceInr: 399, publishedAt: FIXTURE_NOW - 10 * FIXTURE_DAY },
  { ...basePub, id: 'fx-pub-4', tripId: 'fx-trip-r-2', creatorId: 'fx-ruchi', title: 'Pondicherry long weekend', views: 3100, copies: 167, premiumPriceInr: undefined, publishedAt: FIXTURE_NOW - 7 * FIXTURE_DAY },
  { ...basePub, id: 'fx-pub-5', tripId: 'fx-trip-h-2', creatorId: FIXTURE_ME, title: 'Western Ghats monsoon', views: 2800, copies: 140, premiumPriceInr: 249, publishedAt: FIXTURE_NOW - 4 * FIXTURE_DAY },
]

const fixtureActivity: ActivityEntry[] = [
  { id: 'fx-act-1', tripId: 'fx-trip-r-1', actorId: 'fx-ruchi', verb: 'voted in', target: 'Kerala loop', at: FIXTURE_NOW - 60_000 },
  { id: 'fx-act-2', tripId: 'fx-trip-j-1', actorId: 'fx-jyothi', verb: 'updated a stop in', target: 'Coorg trail', at: FIXTURE_NOW - FIXTURE_DAY },
  { id: 'fx-act-3', tripId: 'fx-trip-h-1', actorId: FIXTURE_ME, verb: 'published', target: 'Kerala in six days', at: FIXTURE_NOW - 2 * FIXTURE_DAY },
  { id: 'fx-act-4', tripId: 'fx-trip-r-1', actorId: 'fx-meera', verb: 'joined', target: 'Kerala loop', at: FIXTURE_NOW - 3 * FIXTURE_DAY },
  { id: 'fx-act-5', tripId: 'fx-trip-r-1', actorId: 'fx-anand', verb: 'commented on', target: 'Kerala loop', at: FIXTURE_NOW - 5 * FIXTURE_DAY },
]

const fixtureAudit: AdminAuditEntry[] = [
  { id: 'fx-aud-1', actorId: FIXTURE_ME, action: 'user.disable', targetType: 'user', targetId: 'fx-karan', detail: { disabled: true }, at: FIXTURE_NOW - 2 * 3_600_000 },
  { id: 'fx-aud-2', actorId: FIXTURE_ME, action: 'user.set_creator', targetType: 'user', targetId: 'fx-ruchi', detail: { is_creator: true }, at: FIXTURE_NOW - 6 * FIXTURE_DAY },
  { id: 'fx-aud-3', actorId: FIXTURE_ME, action: 'trip.hide', targetType: 'trip', targetId: 'fx-trip-r-2', detail: { hidden: true }, at: FIXTURE_NOW - 9 * FIXTURE_DAY },
  { id: 'fx-aud-4', actorId: FIXTURE_ME, action: 'pub.unpublish', targetType: 'published', targetId: 'fx-pub-5', detail: { reason: 'review' }, at: FIXTURE_NOW - 12 * FIXTURE_DAY },
]

Object.assign(supabase.auth, {
  getSession: async () => ({ data: { session: { access_token: 'sample' } }, error: null }),
})
setAdminForTest(true)
const fixtureDb = getSnapshot()
fixtureDb.sessionUserId = FIXTURE_ME
fixtureDb.ready = true
fixtureDb.users = STATE === 'populated' ? fixtureUsers : []
fixtureDb.trips = STATE === 'populated' ? fixtureTrips : []
fixtureDb.published = STATE === 'populated' ? fixturePublished : []
fixtureDb.activity = STATE === 'populated' ? fixtureActivity : []
fixtureDb.adminAudit = STATE === 'populated' ? fixtureAudit : []
fixtureDb.adminAuditFailed = STATE === 'error'
fixtureDb.sliceReads = STATE === 'loading'
  ? {}
  : STATE === 'error'
    ? { 'admin profiles': 'failed', profiles: 'failed', trips: 'failed', 'suggested itineraries': 'failed', activity: 'failed', audit: 'failed' }
    : { 'admin profiles': 'ok', profiles: 'ok', trips: 'ok', 'suggested itineraries': 'ok', activity: 'ok', audit: 'ok' }

_installUsersForTest(fixtureDb.users)

function makeDailySeries(days: number): DailyActive[] {
  const baseValues = [
    812, 815, 855, 916, 850, 1009, 1072, 892, 891, 914,
    916, 949, 1138, 1152, 1061, 1018, 1059, 1036, 1071, 1207,
    1250, 1077, 1178, 1172, 1143, 1192, 1422, 1338, 1278, 1247,
  ]
  const count = days === 0 ? 30 : Math.min(days, baseValues.length)
  const slice = baseValues.slice(-count)
  const anchor = Date.parse('2026-12-20T00:00:00Z')
  return slice.map((active, idx) => {
    const dt = new Date(anchor - (slice.length - 1 - idx) * 86400000)
    return { date: dt.toISOString().slice(0, 10), active }
  })
}

function buildFixtureData(windowDays: AdminWindowDays): AdminDashboardData {
  const win = windowDays === 0 ? 'All time' : `vs last ${windowDays} days`

  if (STATE === 'loading') {
    return {
      daily: { status: 'loading' },
      kpis: { status: 'loading' },
      states: { status: 'loading' },
      topRoutes: { status: 'loading' },
      funnel: { status: 'loading' },
      feed: { status: 'loading' },
      health: { status: 'loading' },
    }
  }

  if (STATE === 'error') {
    const message = 'Synthetic read failure for fixture verification.'
    return {
      daily: { status: 'error', message },
      kpis: { status: 'error', message },
      states: { status: 'error', message },
      topRoutes: { status: 'error', message },
      funnel: { status: 'error', message },
      feed: { status: 'error', message },
      health: { status: 'error', message },
    }
  }

  if (STATE === 'untracked') {
    return {
      daily: { status: 'ready', data: [] },
      kpis: {
        status: 'ready',
        data: [
          { key: 'accounts', label: 'Accounts', value: null, delta: null, window: win },
          { key: 'trips', label: 'Trips planned', value: null, delta: null, window: win },
          { key: 'published', label: 'Published routes', value: null, delta: null, window: win },
          { key: 'views', label: 'Explore views', value: null, delta: null, window: win },
          { key: 'forks', label: 'Forks', value: null, delta: null, window: win },
          { key: 'payouts', label: 'Paid to creators', value: null, delta: null, window: win },
        ],
      },
      states: { status: 'ready', data: [] },
      topRoutes: { status: 'ready', data: [] },
      funnel: { status: 'ready', data: { steps: [] } },
      feed: { status: 'ready', data: [] },
      health: {
        status: 'ready',
        data: [
          { key: 'uptime', label: 'Uptime', value: null, note: 'Not tracked yet', status: 'untracked', pct: null },
        ],
      },
    }
  }

  const now = Date.parse('2026-12-20T18:40:00Z')
  const minsAgo = (m: number) => new Date(now - m * 60000).toISOString()

  return {
    daily: { status: 'ready', data: makeDailySeries(windowDays) },
    kpis: {
      status: 'ready',
      data: [
        { key: 'accounts', label: 'Accounts', value: '8,412', delta: '▲ 214 new', window: win },
        { key: 'trips', label: 'Trips planned', value: '3,106', delta: '▲ 12%', window: win },
        { key: 'published', label: 'Published routes', value: '182', delta: '▲ 9', window: 'this month' },
        { key: 'views', label: 'Explore views', value: '41.2k', delta: '▲ 24%', window: win },
        { key: 'forks', label: 'Forks', value: '1,930', delta: '▲ 6%', window: win },
        { key: 'payouts', label: 'Paid to creators', value: '₹1.84L', delta: '▲ 31%', window: 'gross, 30 days' },
      ],
    },
    states: {
      status: 'ready',
      data: [
        { code: 'KL', name: 'Kerala', trips: 398 },
        { code: 'HP', name: 'Himachal Pradesh', trips: 312 },
        { code: 'KA', name: 'Karnataka', trips: 274 },
        { code: 'RJ', name: 'Rajasthan', trips: 241 },
        { code: 'GA', name: 'Goa', trips: 205 },
      ],
    },
    topRoutes: {
      status: 'ready',
      data: [
        { rank: 1, title: 'Kochi → Munnar loop', region: 'Kerala', length: '5–7 days', forks: 214, publication: { id: 'route-1', routeSummary: ['', 'Kochi'] } },
        { rank: 2, title: 'Manali → Leh', region: 'Himachal, Ladakh', length: '9 days', forks: 167, publication: { id: 'route-2', routeSummary: ['', 'Manali'] } },
        { rank: 3, title: 'Bengaluru → Coorg', region: 'Karnataka', length: 'weekend', forks: 149, publication: { id: 'route-3', routeSummary: ['', 'Coorg'] } },
      ],
    },
    funnel: {
      status: 'ready',
      data: {
        steps: [
          { key: 'views', label: 'Explore views', note: 'everyone who browsed', count: 41200 },
          { key: 'look_inside', label: 'Opened Look inside', note: 'opened a route detail', count: 9870 },
          { key: 'fork', label: 'Forked a route', note: 'copied into their trips', count: 1930 },
          { key: 'paid', label: 'Unlocked (paid)', note: 'completed checkout', count: 612 },
        ],
      },
    },
    feed: {
      status: 'ready',
      data: [
        { id: 'f1', kind: 'activity', actor: 'Ruchi K', initials: 'RK', verb: 'voted in', target: 'Kerala loop', amount: null, at: minsAgo(0) },
        { id: 'f2', kind: 'money', actor: 'Jyothi T', initials: 'JT', verb: 'sold', target: 'Coorg coffee loop', amount: '₹299', at: minsAgo(2) },
        { id: 'f3', kind: 'activity', actor: 'Meera S', initials: 'MS', verb: 'forked', target: 'Manali → Leh', amount: null, at: minsAgo(6) },
        { id: 'f4', kind: 'activity', actor: 'Anand', initials: 'AN', verb: 'joined', target: 'Goa monsoon', amount: null, at: minsAgo(9) },
        { id: 'f5', kind: 'activity', actor: 'Priya V', initials: 'PV', verb: 'published', target: 'Hampi in two days', amount: null, at: minsAgo(14) },
        { id: 'f6', kind: 'system', actor: 'System', initials: 'SY', verb: 'Places quota at 62%', target: 'for December', amount: null, at: minsAgo(22) },
        { id: 'f7', kind: 'report', actor: 'Karan D', initials: 'KD', verb: 'reported', target: 'a public itinerary', amount: null, at: minsAgo(31) },
      ],
    },
    health: {
      status: 'ready',
      data: [
        { key: 'places', label: 'Google Places', value: '62%', note: 'Dec quota', status: 'ok', pct: 62 },
        { key: 'routes', label: 'Routes API', value: '18%', note: 'Dec quota', status: 'ok', pct: 18 },
      ],
    },
  }
}

const FIXTURE_TABS = [
  { key: 'overview' as const, label: 'Overview', id: 'admin-tab-overview', controls: 'admin-panel' },
  { key: 'users' as const, label: 'Users', id: 'admin-tab-users', controls: 'admin-panel' },
  { key: 'trips' as const, label: 'Trips', id: 'admin-tab-trips', controls: 'admin-panel' },
  { key: 'invites' as const, label: 'Invites', id: 'admin-tab-invites', controls: 'admin-panel' },
  { key: 'content' as const, label: 'Content', id: 'admin-tab-content', controls: 'admin-panel' },
  { key: 'claims' as const, label: 'Creator claims', id: 'admin-tab-claims', controls: 'admin-panel', count: STATE === 'populated' ? 3 : 0 },
  { key: 'analytics' as const, label: 'Analytics', id: 'admin-tab-analytics', controls: 'admin-panel' },
  { key: 'audit' as const, label: 'Audit log', id: 'admin-tab-audit', controls: 'admin-panel' },
]

function BeforeFixture() {
  const tiles: [string, string][] = [
    ['Users', '8412'], ['Trips', '3106'], ['Published itineraries', '182'], ['Explore views', '41200'],
    ['Private / public trips', '2924 / 182'], ['Forks', '1930'], ['Open suggestions', '14'], ['Open decisions', '8'],
    ['Average crew size', '3.2'], ['Activity, last 7 days (prior 7)', '248 (210)'], ['Creators', '61'], ['Disabled', '17'],
  ]
  return (
    <div className="container yf-page form-page page-enter">
      <PageHeader
        headline={{ lead: 'Master admin' }}
        lede="The audit log records console actions. Changes made in the regular workspace are outside that log."
      />
      <SegmentedTabs
        semantics="tablist"
        className="tabbar yf-tabbar adm-tabs"
        label="Admin sections"
        ink
        items={FIXTURE_TABS.map(item => ({ ...item, count: 0 }))}
        value="overview"
        onChange={() => undefined}
      />
      <div id="admin-panel" role="tabpanel" aria-labelledby="admin-tab-overview">
        <div className="adm-overview">
          <h2 className="adm-card-title">Platform overview</h2>
          <dl className="adm-metrics" aria-label="Platform counts">
            {tiles.map(([label, value], index) => (
              <div key={label} className={index < 4 ? 'adm-metric adm-metric-lead' : 'adm-metric'}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <section className="adm-activity">
            <h3 className="adm-card-subtitle">Recent trip activity</h3>
            <ul className="adm-activity-list">
              <li><span><strong>Ruchi K</strong> voted in Kerala loop</span><time>20 Dec 2026, 18:40</time></li>
              <li><span><strong>Meera S</strong> forked Manali → Leh</span><time>20 Dec 2026, 18:34</time></li>
              <li><span><strong>Anand</strong> joined Goa monsoon</span><time>20 Dec 2026, 18:31</time></li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}

function AdminFixtureApp() {
  const [windowDays, setWindowDays] = useState<AdminWindowDays>(30)
  const [search, setSearch] = useState('')
  const data = buildFixtureData(windowDays)
  const shellChrome = (
    <AdminShellChrome
      tabs={FIXTURE_TABS}
      activeTab="overview"
      onTabChange={() => undefined}
      searchValue={search}
      onSearchChange={setSearch}
      onSearchSubmit={e => { e.preventDefault() }}
      user={{ id: 'fixture-admin', kind: 'public', profile: { name: 'Has9 Admin', isCreator: true, creatorAvailable: true } }}
      environmentLabel="fixture"
    />
  )

  return (
    <div className="container yf-page form-page page-enter adm-page">
      <ToastZone />
      <div id="admin-panel" role="tabpanel" aria-labelledby="admin-tab-overview">
        <AdminOverviewDashboard
          header={shellChrome}
          data={data}
          windowDays={windowDays}
          onWindowChange={setWindowDays}
          onOpenAudit={() => undefined}
        />
      </div>
    </div>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing admin preview root')
ReactDOM.createRoot(root).render(
  <React.StrictMode>
    {STATE === 'before' ? <BeforeFixture /> : <AdminFixtureApp />}
    <div
      style={{
        display: 'table',
        margin: '16px 24px 24px auto',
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
      Dev only - synthetic admin data ({STATE})
    </div>
  </React.StrictMode>,
)
