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
import type { AdminWindowDays } from '../src/components/admin/AdminHero'
import type { AdminDashboardData, DailyActive } from '../src/lib/adminDashboard'

const params = new URLSearchParams(location.search)
const THEME = params.get('theme') === 'dark' ? 'dark' : 'light'
const STATE = params.get('state') ?? 'populated'

document.documentElement.dataset.theme = THEME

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
      funnel: { status: 'ready', data: { steps: [], weakestKey: null } },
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
        { rank: 1, title: 'Kochi → Munnar loop', region: 'Kerala', length: '5–7 days', trips: 214 },
        { rank: 2, title: 'Manali → Leh', region: 'Himachal, Ladakh', length: '9 days', trips: 167 },
        { rank: 3, title: 'Bengaluru → Coorg', region: 'Karnataka', length: 'weekend', trips: 149 },
      ],
    },
    funnel: {
      status: 'ready',
      data: {
        steps: [
          { key: 'views', label: 'Explore views', note: 'everyone who browsed', count: 41200, pctOfPrevious: null },
          { key: 'look_inside', label: 'Opened Look inside', note: 'opened a route detail', count: 9870, pctOfPrevious: 24.0 },
          { key: 'fork', label: 'Forked a route', note: 'copied into their trips', count: 1930, pctOfPrevious: 19.6 },
          { key: 'paid', label: 'Unlocked (paid)', note: 'completed checkout', count: 612, pctOfPrevious: 31.7 },
        ],
        weakestKey: 'fork',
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
      onSearchSubmit={e => e.preventDefault()}
      user={{ id: 'fixture-admin', kind: 'public', profile: { name: 'Has9 Admin', isCreator: true, creatorAvailable: true } }}
      environmentLabel="fixture"
    />
  )

  return (
    <div className="container yf-page form-page page-enter adm-page">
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

ReactDOM.createRoot(document.getElementById('root')!).render(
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
