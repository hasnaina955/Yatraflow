// ============ Masteradmin console — #/admin ============
// Gated on the JWT app_metadata role (useIsAdmin): non-admins fall through to
// the landing page, exactly like CreatorHub's creator gate. All data comes
// from the admin-widened hydration (full trips/users slices + audit log);
// every destructive button calls an audited SECURITY DEFINER RPC via the
// store. Destructive actions confirm first; trip delete confirms by typing
// the trip name (no undo — cascades take the collab layer).
import '../styles/pages/admin.css'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  BarChart3, BadgeCheck, Bell, BookOpen, ClipboardCopy, Eye, EyeOff, LayoutDashboard,
  MapPinned, RefreshCw, ScrollText, Search, ShieldAlert, Trash2, UserPlus, UserX, Users,
} from 'lucide-react'
import { PillNav } from '../components/PillNav'
import { Avatar, Chip, ConfirmDialog, EmptyState, Modal } from '../components/ui'
import { SegmentedTabs } from '../components/page/SegmentedTabs'
import { StateBlock } from '../components/page/StateBlock'
import { Surface } from '../components/page/Surface'
import { sliceState, rowsView, combinedReadState } from '../lib/readState'
import {
  useDb, useIsAdmin, useAdminAudit, useAdminAuditFailed, useSessionUserId, refreshAdminAuditNow,
  adminSetDisabled, adminSetCreator, adminSetTripVisibility, rereadTrips, rereadPublicSlices,
  adminRemoveMember, adminUnpublish, adminDeleteTrip, adminDeleteUser, privateUser, resumeSync,
} from '../store/store'
import {
  computeAdminOverview, computeGrowthSeries, computeFunnel, recentJoins,
  platformRevenue, type PlatformRevenue, type PlatformSale,
} from '../lib/adminStats'
import { fetchAdminRevenue, fetchAdminShareAttribution, type ShareAttributionRow } from '../lib/unlock'
import { nativeCopyText } from '../lib/native'
import {
  ADMIN_ATTRIBUTION_DAYS, ADMIN_ATTRIBUTION_NOTE, ADMIN_LIFETIME_NOTE,
  adminForkRatio, adminPercent, adminShareSource, adminWeekDate, formatAdminFunnelSnapshot,
} from '../lib/adminFunnelSnapshot'
import { fetchCreateFunnelEvents } from '../lib/createFunnelRead'
import { deriveCreateFunnel } from '../lib/createEvents'
import { formatInr } from '../lib/engine'
import type { Trip, CachedUser, PrivateUser, PublishedItinerary } from '../data/types'
import { appLink } from '../lib/appLink'
import { guidePath } from '../lib/guideAddress'
import { visibleRoutePlaces } from '../lib/publicPlace'
import { AdminCampaignAttribution } from '../components/admin/AdminCampaignAttribution'
import { AdminCreatorHandoffPanel } from '../components/admin/AdminCreatorHandoffPanel'
import { AdminListSelect } from '../components/admin/AdminListSelect'
import { AdminUserDetails } from '../components/admin/AdminUserDetails'
import { compareAdminNames, countOwnedTrips } from '../lib/adminDirectory'

type AdminTab = 'overview' | 'users' | 'trips' | 'invites' | 'content' | 'claims' | 'analytics' | 'audit'

const ADMIN_SECTIONS: [AdminTab, string, ReactNode][] = [
  ['overview', 'Overview', <LayoutDashboard size={16} aria-hidden />],
  ['users', 'Users', <Users size={16} aria-hidden />],
  ['trips', 'Trips', <MapPinned size={16} aria-hidden />],
  ['invites', 'Invites', <UserPlus size={16} aria-hidden />],
  ['content', 'Content', <BookOpen size={16} aria-hidden />],
  ['claims', 'Creator claims', <BadgeCheck size={16} aria-hidden />],
  ['analytics', 'Analytics', <BarChart3 size={16} aria-hidden />],
  ['audit', 'Audit log', <ScrollText size={16} aria-hidden />],
]
// Each section names its own tab and the one panel it controls, so a screen
// reader can move from the button to the panel without guessing an id.
const ADMIN_TABS = ADMIN_SECTIONS.map(([key, label, icon]) => ({
  key, label, icon, id: `admin-tab-${key}`, controls: 'admin-panel',
}))

export function AdminPage({ onNavigate }: { onNavigate: (r: string) => void }) {
  const isAdmin = useIsAdmin()
  const readyGate = useDb().ready
  const [tab, setTab] = useState<AdminTab>('overview')
  const [refreshing, setRefreshing] = useState(false)
  const loggedIn = Boolean(useSessionUserId())

  useEffect(() => { if (!loggedIn) onNavigate('/auth') }, [loggedIn, onNavigate])
  // Gate AFTER the first hydrate settles: the admin flag rides the JWT fetch
  // inside hydrate(), so gating on first paint would bounce a real admin to
  // the landing page on every hard refresh.
  useEffect(() => {
    if (readyGate && loggedIn && !isAdmin) onNavigate('/')
  }, [readyGate, loggedIn, isAdmin, onNavigate])
  if (!loggedIn || !readyGate) return null
  if (!isAdmin) return null

  const refresh = () => {
    setRefreshing(true)
    void resumeSync().finally(() => setRefreshing(false))
  }

  return (
    <div className="container yf-page form-page page-enter adm-page adm-command-center">
      <header className="adm-topbar">
        <div className="adm-brand-lockup" aria-label="YatraFlow master admin">
          <span className="adm-brand-mark" aria-hidden>Y</span>
          <span><strong>Master admin</strong><small>YatraFlow · production</small></span>
        </div>
        <nav className="adm-product-links" aria-label="YatraFlow product">
          <a {...appLink('/trips')}>My trips</a><a {...appLink('/new')}>Plan a trip</a><a {...appLink('/explore')}>Explore</a><a {...appLink('/creator-hub')}>Creator hub</a>
        </nav>
        <SegmentedTabs semantics="tablist" className="tabbar yf-tabbar adm-tabs" label="Admin sections"
          ink glider={false} items={ADMIN_TABS} value={tab} onChange={(key) => { setTab(key as AdminTab) }} />
        <div className="adm-top-actions">
          <button type="button" className="adm-command-search" aria-label="Find a person, trip or ID" onClick={() => setTab('users')}>
            <Search size={15} aria-hidden /><span>Find a person, trip or ID</span><kbd>/</kbd>
          </button>
          <button type="button" className="adm-top-refresh" disabled={refreshing} onClick={refresh}>
            <RefreshCw size={15} aria-hidden className={refreshing ? 'adm-refresh-icon is-spinning' : 'adm-refresh-icon'} />
            <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
          </button>
          <button type="button" className="adm-icon-button" aria-label="Notifications"><Bell size={16} aria-hidden /><i aria-hidden /></button>
          <span className="adm-avatar" aria-label="Signed in as Hasnain">Ha</span>
        </div>
      </header>
      <div className="adm-layout">
        <div id="admin-panel" role="tabpanel" aria-labelledby={`admin-tab-${tab}`}>
          <div className="adm-content">
            {tab === 'overview' && <OverviewTab />}
            {tab === 'users' && <UsersTab />}
            {tab === 'trips' && <TripsTab />}
            {tab === 'invites' && <InvitesTab />}
            {tab === 'content' && <ContentTab />}
            {tab === 'claims' && (
              <AdminWorkspace
                eyebrow="Creator program / handoffs"
                title="Creator claims in motion"
                description="Move promising routes from first signal to a trusted creator handoff."
                meta="Live program"
              >
                <AdminCreatorHandoffPanel />
              </AdminWorkspace>
            )}
            {tab === 'analytics' && <AnalyticsTab />}
            {tab === 'audit' && <AuditTab />}
          </div>
        </div>
      </div>
    </div>
  )
}

function AdminCell({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <td role="cell" className={className}>
      <span className="adm-cell-label" aria-hidden>{label}</span>
      <div className="adm-cell-value">{children}</div>
    </td>
  )
}

function AdminWorkspace({
  eyebrow,
  title,
  description,
  meta,
  signals,
  children,
}: {
  eyebrow: string
  title: string
  description: string
  meta: string
  signals?: { label: string; value: string; detail: string }[]
  children: ReactNode
}) {
  return (
    <section className="adm-workspace" data-admin-surface={eyebrow.toUpperCase()} aria-label={title}>
      <header className="adm-workspace-head">
        <div>
          <p className="adm-ops-kicker">{eyebrow}</p>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <span className="adm-workspace-meta"><i aria-hidden />{meta}</span>
      </header>
      {signals && <div className="adm-workspace-pulse" aria-label={`${title} pulse`}>
        {signals.map(signal => (
          <div className="adm-workspace-signal" key={signal.label}>
            <span>{signal.label}</span>
            <strong>{signal.value}</strong>
            <small>{signal.detail}</small>
          </div>
        ))}
      </div>}
      <div className="adm-workspace-body">{children}</div>
    </section>
  )
}

function AnalyticsTable({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="adm-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table className="compare-table" aria-label={label}>{children}</table>
    </div>
  )
}

function AdminNetworkField({ growth, values, ready, rangeLabel }: { growth: ReturnType<typeof computeGrowthSeries>; values: string[]; ready: boolean; rangeLabel?: string }) {
  const width = 760
  const height = 430
  const max = Math.max(1, ...growth.map(point => point.signups))
  const pulsePoints = growth.map((point, index) => {
    const x = 36 + (index / Math.max(growth.length - 1, 1)) * 688
    const y = 352 - (point.signups / max) * 82
    return `${x},${y}`
  }).join(' ')
  const latest = growth[growth.length - 1]
  const nodes = [
    { label: 'People', value: values[0], x: 104, y: 190 },
    { label: 'Plans', value: values[1], x: 294, y: 98 },
    { label: 'Publish', value: values[2], x: 484, y: 218 },
    { label: 'Discover', value: values[3], x: 672, y: 120 },
  ]
  return (
    <div className="adm-network-field">
      <div className="adm-network-field-head"><span>Daily active network</span><span>{rangeLabel ?? '12-week trajectory'}</span></div>
      <svg className="adm-network-svg" viewBox={`0 0 ${width} ${height}`} role="img"
        aria-label="Visual network of people, plans, published routes and Explore discovery">
        <defs>
          <linearGradient id="adm-network-route" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#65F1DD" />
            <stop offset="52%" stopColor="#B9FF68" />
            <stop offset="100%" stopColor="#FFB45C" />
          </linearGradient>
          <linearGradient id="adm-network-pulse" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#65F1DD" stopOpacity=".15" />
            <stop offset="100%" stopColor="#B9FF68" stopOpacity=".8" />
          </linearGradient>
        </defs>
        <g className="adm-network-contours" aria-hidden>
          <path d="M 20 116 C 126 34, 210 62, 314 28 S 534 60, 740 16" />
          <path d="M 4 160 C 136 72, 230 108, 340 68 S 556 94, 756 50" />
          <path d="M 10 254 C 138 186, 204 222, 324 174 S 544 196, 760 144" />
          <path d="M 0 314 C 136 244, 228 294, 354 238 S 574 264, 760 208" />
          <path d="M 0 384 C 162 318, 236 360, 392 298 S 598 330, 760 268" />
        </g>
        <g className="adm-network-routes" fill="none" stroke="url(#adm-network-route)">
          <path d="M 104 190 C 160 188, 202 116, 294 98 S 408 184, 484 218 S 594 194, 672 120" />
          <path d="M 104 190 C 188 252, 236 258, 294 98 S 426 126, 484 218 S 594 270, 672 120" />
          <path d="M 104 190 C 180 136, 234 152, 294 98 S 408 250, 484 218 S 588 136, 672 120" />
        </g>
        <g className="adm-network-pulse" aria-hidden>
          <polyline points={ready ? pulsePoints : ''} />
          <text x="36" y="388">{growth[0] ? adminWeekDate(growth[0].week) : ''}</text>
          <text x="380" y="388" textAnchor="middle">{growth[Math.floor(growth.length / 2)] ? adminWeekDate(growth[Math.floor(growth.length / 2)].week) : ''}</text>
          <text x="724" y="388" textAnchor="end">{latest ? adminWeekDate(latest.week) : ''}</text>
        </g>
        {nodes.map((node, index) => (
          <g key={node.label} className={`adm-network-node adm-network-node-${index}`} transform={`translate(${node.x} ${node.y})`}>
            <circle className="adm-network-node-halo" r="23" />
            <circle className="adm-network-node-core" r="5" />
            <text className="adm-network-node-value" y="-32" textAnchor="middle">{ready ? node.value : 'N/A'}</text>
            <text className="adm-network-node-label" y="39" textAnchor="middle">{node.label}</text>
          </g>
        ))}
      </svg>
      <div className="adm-network-field-foot"><span><i aria-hidden /> Active network</span><strong>{ready && latest ? `${latest.signups} new people this week` : 'Waiting for live data'}</strong></div>
    </div>
  )
}

function AdminFunnelRibbon({ values, ready }: { values: string[]; ready: boolean }) {
  const stages = [
    { label: 'Arrive', detail: 'people', value: values[0] },
    { label: 'Plan', detail: 'journeys', value: values[1] },
    { label: 'Publish', detail: 'routes', value: values[2] },
    { label: 'Travel outward', detail: 'discovery views', value: values[3] },
  ]
  return (
    <div className="adm-funnel-ribbon" aria-label="Journey progression from people to discovery">
      {stages.map((stage, index) => (
        <div className={`adm-funnel-step adm-funnel-step-${index}`} key={stage.label}>
          <div className="adm-funnel-step-top"><span>0{index + 1}</span><small>{stage.label}</small></div>
          <div className="adm-funnel-bar"><span /></div>
          <strong>{ready ? stage.value : 'N/A'}</strong>
          <em>{stage.detail}</em>
        </div>
      ))}
    </div>
  )
}

function AdminMissionMetric({ label, value, detail, tone }: { label: string; value: string; detail: string; tone: 'teal' | 'lime' | 'orange' }) {
  return (
    <div className={`adm-mission-metric adm-mission-metric-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  )
}

function AdminKpiStrip({ overview, visualValue }: { overview: ReturnType<typeof computeAdminOverview>; visualValue: (value: string) => string }) {
  const metrics = [
    ['Accounts', String(overview.totalUsers), 'private directory'],
    ['Trips planned', String(overview.totalTrips), 'all active plans'],
    ['Published routes', String(overview.publishedCount), 'visible on Explore'],
    ['Explore views', String(overview.totalViews), 'all-time route views'],
    ['Forks', String(overview.totalCopies), 'routes copied into plans'],
    ['Creator-ready', String(overview.creators), 'profiles with a route signal'],
  ]
  return <section className="adm-kpi-strip" aria-label="Platform key figures">
    {metrics.map(([label, value, detail]) => <article className="adm-kpi" key={label}>
      <span>{label}</span><strong>{visualValue(value)}</strong><small>{detail}</small>
    </article>)}
  </section>
}

function AdminTravelPulse({ published, openDecisions, openSuggestions, ready }: { published: PublishedItinerary[]; openDecisions: number; openSuggestions: number; ready: boolean }) {
  const liveRoutes = published.filter(route => !route.unpublishedAt)
  const stateCounts = new Map<string, number>()
  liveRoutes.forEach(route => (route.stateCodes ?? []).forEach(code => {
    const shortCode = code.split('-').pop() ?? code
    stateCounts.set(shortCode, (stateCounts.get(shortCode) ?? 0) + 1)
  }))
  const states = [...stateCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  const routes = [...liveRoutes].sort((a, b) => b.views - a.views).slice(0, 4)
  const maxViews = Math.max(1, ...routes.map(route => route.views))
  return <section className="adm-travel-pulse" aria-label="Travel activity and operational signals">
    <div className="adm-travel-surface">
      <div className="adm-panel-head"><div><p className="adm-ops-kicker">Discovery surface</p><h3>Where YatraFlow is travelling.</h3></div><span>Live routes · {ready ? liveRoutes.length : 'N/A'}</span></div>
      <div className="adm-state-field" aria-label="Most active route states">
        {states.length ? states.map(([code, count], index) => <span key={code} className={`adm-state-node adm-state-node-${index} adm-state-node-size-${Math.min(4, Math.max(1, count))}`}><b>{code}</b><small>{count}</small></span>) : <p className="muted">State coverage will appear when published routes include route regions.</p>}
      </div>
      <div className="adm-state-footer"><span>Most represented regions</span><strong>{states.slice(0, 4).map(([code]) => code).join(' · ') || 'Waiting for route data'}</strong></div>
    </div>
    <div className="adm-route-surface">
      <div className="adm-panel-head"><div><p className="adm-ops-kicker">Top routes</p><h3>What people are opening.</h3></div><span>30 days</span></div>
      <div className="adm-route-list">{routes.length ? routes.map(route => <article className="adm-route-row" key={route.id}><div className="adm-route-row-copy"><strong>{route.title}</strong><span>{route.routeSummary.slice(0, 3).join(' → ') || 'Route summary unavailable'}</span></div><div className="adm-route-bar"><i className={`adm-route-bar-level-${Math.max(1, Math.ceil((route.views / maxViews) * 5))}`} /></div><b>{route.views.toLocaleString()}</b></article>) : <p className="muted">No published routes yet.</p>}</div>
      <div className="adm-signal-queue"><span><i className="adm-signal-dot coral" /> {ready ? openDecisions : 'N/A'} open decisions</span><span><i className="adm-signal-dot orange" /> {ready ? openSuggestions : 'N/A'} suggestions waiting</span></div>
    </div>
  </section>
}

function OverviewTab() {
  const db = useDb()
  const o = useMemo(() => computeAdminOverview(
    db.users, db.trips, db.suggestions, db.decisions, db.published, db.activity,
  ), [db])
  // Every tile below derives from the hydrated cache, so a failed feed makes
  // its figures unknown, not zero. One verdict over the six feeding slices.
  //
  // #800 F1: `Users`, `Creators` and `Disabled` count PRIVATE rows, so the
  // private bulk read (`admin profiles`) feeds them too. A public catalogue that
  // succeeded while the private read failed must not certify these figures.
  const feedsRead = combinedReadState(
    ['profiles', 'admin profiles', 'trips', 'suggested itineraries', 'suggestions', 'decisions', 'activity']
      .map(s => sliceState(db.sliceReads, s)),
  )
  const [readRetrying, setReadRetrying] = useState(false)
  const [range, setRange] = useState<'7 days' | '30 days' | '90 days' | 'All'>('30 days')
  const growthWeeks = range === '7 days' ? 4 : range === '30 days' ? 5 : range === '90 days' ? 13 : 12
  const growth = useMemo(() => computeGrowthSeries(db.users, db.trips, growthWeeks), [db.users, db.trips, growthWeeks])
  const recent = useMemo(() => [...db.activity].sort((a, b) => b.at - a.at).slice(0, 5), [db.activity])
  const activityRead = sliceState(db.sliceReads, 'activity')
  const visualValue = (value: string) => feedsRead === 'ready' ? value : feedsRead === 'reading' ? 'Loading…' : 'Unavailable'
  return (
    <div className="adm-overview adm-overview-mission">
      {feedsRead === 'failed' && (
        <StateBlock kind="failed" size="compact" title="Couldn’t load overview figures."
          body="Nothing has been lost."
          actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying}
            onClick={() => { setReadRetrying(true); void rereadTrips().finally(() => setReadRetrying(false)) }}>
            {readRetrying ? 'Trying…' : 'Try again'}
          </button>} />
      )}
      <section className="adm-mission-hero" aria-labelledby="adm-mission-title">
        <div className="adm-mission-head">
          <div>
            <p className="adm-ops-kicker">YatraFlow / operations</p>
            <h2 id="adm-mission-title">Mission control for <em>YatraFlow in motion.</em></h2>
            <p>See whether the platform is healthy, growing and turning private plans into public discovery.</p>
          </div>
          <div className="adm-mission-live"><span aria-hidden /><strong>All systems normal</strong><small>Live admin data · refreshes automatically</small></div>
        </div>
        <div className="adm-mission-main">
          <div className="adm-mission-chart-column">
            <div className="adm-range-pills" role="group" aria-label="Chart range">
              {(['7 days', '30 days', '90 days', 'All'] as const).map(option => <button key={option} type="button" className={range === option ? 'is-active' : ''} onClick={() => setRange(option)}>{option}</button>)}
            </div>
            <AdminNetworkField growth={growth} ready={feedsRead === 'ready'} rangeLabel={range} values={[String(o.totalUsers), String(o.totalTrips), String(o.publishedCount), String(o.totalViews)]} />
          </div>
          <aside className="adm-mission-rail" aria-label="Platform pulse">
            <AdminMissionMetric tone="teal" label="People in motion" value={visualValue(String(o.totalUsers))} detail="accounts shaping the network" />
            <AdminMissionMetric tone="lime" label="Journeys alive" value={visualValue(String(o.totalTrips))} detail="plans moving through the system" />
            <AdminMissionMetric tone="orange" label="Discovery surface" value={visualValue(String(o.totalViews))} detail={`${visualValue(String(o.publishedCount))} routes open to Explore`} />
            <p className="adm-mission-rail-note">The console follows the movement between private planning and public discovery.</p>
          </aside>
        </div>
        <div className="adm-mission-footer"><span>Collaboration <b>{visualValue(o.avgMembersPerTrip.toFixed(1))}</b> per journey</span><span>Open decisions <b>{visualValue(String(o.openDecisions))}</b></span><span>Active creators <b>{visualValue(String(o.creators))}</b></span></div>
        <p className="adm-mission-boundary">The audit log records console actions. Changes made in the regular workspace are outside that log.</p>
      </section>
      <AdminKpiStrip overview={o} visualValue={visualValue} />
      <AdminTravelPulse published={db.published} openDecisions={o.openDecisions} openSuggestions={o.openSuggestions} ready={feedsRead === 'ready'} />
      <section className="adm-funnel-section" aria-labelledby="adm-funnel-title">
        <div className="adm-mission-section-head"><div><p className="adm-ops-kicker">The pathway</p><h3 id="adm-funnel-title">Every journey leaves a trace.</h3></div><span>From arrival to discovery</span></div>
        <AdminFunnelRibbon ready={feedsRead === 'ready'} values={[String(o.totalUsers), String(o.totalTrips), String(o.publishedCount), String(o.totalViews)]} />
      </section>
      <section className="adm-stream-section" aria-labelledby="adm-stream-title">
        <div className="adm-mission-section-head"><div><p className="adm-ops-kicker">Live stream</p><h3 id="adm-stream-title">The latest movement.</h3></div><span>{recent.length} recent events</span></div>
        {activityRead === 'reading' && <p className="muted" role="status">Loading trip activity…</p>}
        {activityRead === 'failed' && <p className="muted" role="status">Trip activity is unavailable.</p>}
        {activityRead === 'ready' && (recent.length ? (
          <ul className="adm-activity-feed">
            {recent.map(entry => (
              <li key={entry.id}>
                <span className="adm-feed-dot" aria-hidden />
                <div><strong>{db.users.find(user => user.id === entry.actorId)?.profile.name ?? 'Unknown account'}</strong><span>{entry.verb}{entry.target ? ` ${entry.target}` : ''}</span></div>
                <time dateTime={new Date(entry.at).toISOString()}>{new Date(entry.at).toLocaleString()}</time>
              </li>
            ))}
          </ul>
        ) : <p className="muted">No recent trip activity.</p>)}
      </section>
    </div>
  )
}

const userSorts = [['newest', 'Newest accounts'], ['oldest', 'Oldest accounts'], ['name', 'Name A–Z'], ['trips', 'Most owned trips']] as const
const userFilters = [['all', 'All accounts'], ['enabled', 'Enabled'], ['disabled', 'Disabled'], ['creator', 'Creators']] as const
const tripSorts = [['updated', 'Recently updated'], ['created', 'Recently created'], ['name', 'Name A–Z'], ['crew', 'Largest crew']] as const
const inviteSorts = [['joins', 'Most joins in 30 days'], ['updated', 'Recently updated'], ['name', 'Name A–Z'], ['crew', 'Largest crew']] as const
const contentSorts = [['newest', 'Newest publications'], ['oldest', 'Oldest publications'], ['title', 'Title A–Z'], ['views', 'Most views'], ['forks', 'Most forks']] as const
const contentFilters = [['all', 'All publications'], ['live', 'Live'], ['withdrawn', 'Withdrawn']] as const
const auditSorts = [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['action', 'Action A–Z']] as const
type Choice<Options extends ReadonlyArray<readonly [string, string]>> = Options[number][0]

function UsersTab() {
  const db = useDb()
  const meId = useSessionUserId()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Choice<typeof userSorts>>('newest')
  const [filter, setFilter] = useState<Choice<typeof userFilters>>('all')
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const closeDetails = useCallback(() => setSelectedUserId(null), [])
  const [confirmDisable, setConfirmDisable] = useState<CachedUser | null>(null)
  // Type-to-confirm delete (same pattern as the Trips tab's trip deletion —
  // ConfirmDialog has no child slot, so this is a Modal). `force` is the
  // second explicit opt-in the RPC demands before destroying published
  // Explore listings; it only becomes checkable inside the modal.
  const [deleteTarget, setDeleteTarget] = useState<CachedUser | null>(null)
  const [deleteName, setDeleteName] = useState('')
  const [deleteForce, setDeleteForce] = useState(false)
  const [busy, setBusy] = useState(false)
  // #800: the delete flow types the target's EMAIL to confirm, which lives only
  // on a private row. `deleteTarget` is chosen from the console's user table, and
  // that table only renders private rows (an admin hydrates them directly), so
  // this narrowed local is the one place the address is read.
  const deleteTargetEmail = privateUser(deleteTarget) ? deleteTarget.email : ''
  const accounts = useMemo(() => db.users.filter(privateUser), [db.users])
  const ownedCounts = useMemo(() => countOwnedTrips(db.trips), [db.trips])
  const maxOwnedTrips = useMemo(() => Math.max(1, ...Array.from(ownedCounts.values())), [ownedCounts])
  const tripsReady = sliceState(db.sliceReads, 'trips') === 'ready'
  const users = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return accounts.filter(account => {
      const disabled = Boolean(account.profile.isDisabled)
      if (filter === 'enabled' && disabled) return false
      if (filter === 'disabled' && !disabled) return false
      if (filter === 'creator' && !account.profile.isCreator) return false
      return !needle || `${account.profile.name} ${account.email} ${account.id}`.toLowerCase().includes(needle)
    }).sort((a, b) => {
      if (sort === 'name') return compareAdminNames(a.profile.name, b.profile.name) || b.createdAt - a.createdAt
      if (sort === 'oldest') return a.createdAt - b.createdAt
      if (sort === 'trips' && tripsReady) {
        return (ownedCounts.get(b.id) ?? 0) - (ownedCounts.get(a.id) ?? 0) || b.createdAt - a.createdAt
      }
      return b.createdAt - a.createdAt
    })
  }, [accounts, filter, ownedCounts, q, sort, tripsReady])
  const selectedUser = accounts.find(account => account.id === selectedUserId)
  // Only the private account read can certify an empty directory.
  const adminProfilesRead = sliceState(db.sliceReads, 'admin profiles')
  const usersView = rowsView(adminProfilesRead, users.length)
  const userPulseValue = adminProfilesRead === 'ready' ? String(accounts.length) : adminProfilesRead === 'reading' ? 'Loading…' : 'Unavailable'
  const creatorPulseValue = adminProfilesRead === 'ready' ? String(accounts.filter(account => account.profile.isCreator).length) : 'N/A'
  const [readRetrying, setReadRetrying] = useState(false)
  const retryUsers = () => {
    setReadRetrying(true)
    void resumeSync().finally(() => setReadRetrying(false))
  }

  return (
    <AdminWorkspace eyebrow="DIRECTORY / PEOPLE" title="People in the network" description="Review access, creator status and account health." meta="DIRECTORY LIVE"
      signals={[{ label: 'Accounts', value: userPulseValue, detail: 'private directory' }, { label: 'Creators', value: creatorPulseValue, detail: 'creator-ready profiles' }, { label: 'View', value: usersView === 'rows' ? 'Ready' : usersView, detail: 'current read state' }]}>
      <div className="adm-operation">
      <h2 className="adm-card-title">Users</h2>
      <div className="adm-list-toolbar">
        <input className="input adm-list-search" type="search" value={q} onChange={e => setQ(e.target.value)}
          placeholder="Name, email, or account ID" aria-label="Search users" />
        <AdminListSelect label="Status" name="Filter users" value={filter} options={userFilters} onChange={setFilter} />
        <AdminListSelect label="Sort by" name="Sort users" value={sort} options={userSorts} onChange={setSort} />
      </div>
      {sort === 'trips' && !tripsReady && <p className="hint-text">Trip counts are unavailable. Showing newest accounts first.</p>}
      {usersView !== 'failed' && usersView !== 'reading' && (
        <p className="adm-list-count" role="status">{users.length} of {accounts.length} users</p>
      )}
      {usersView === 'kept' && (
        <StateBlock kind="kept" size="compact" title="Couldn’t refresh users." body="Showing the last loaded rows."
          actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying} onClick={retryUsers}>
            {readRetrying ? 'Trying…' : 'Try again'}
          </button>} />
      )}
      {usersView === 'failed' ? (
        <StateBlock kind="failed" size="compact" title="Couldn’t load users." body="Nothing has been lost."
          actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying} onClick={retryUsers}>
            {readRetrying ? 'Trying…' : 'Try again'}
          </button>} />
      ) : usersView === 'reading' ? (
        <StateBlock kind="loading" size="compact" title="Loading users…" />
      ) : usersView === 'empty' ? (
        <EmptyState icon={<Users size={38} aria-hidden />} title="No users match" body="Clear the search or change the status filter." />
      ) : (
        <table className="compare-table adm-records" role="table" aria-label="Users">
          <thead role="rowgroup"><tr role="row"><th role="columnheader">Account</th><th role="columnheader" className="num">Owned trips</th><th role="columnheader">Flags</th><th role="columnheader">Joined</th><th role="columnheader">Actions</th></tr></thead>
          <tbody role="rowgroup">
            {users.map(u => (
              <tr role="row" key={u.id} style={u.profile.isDisabled ? { opacity: 0.6 } : undefined}>
                <AdminCell label="Account">
                  <span className="adm-user-identity">
                    <Avatar user={u} size="sm" />
                    <span>
                      <button type="button" className="adm-user-link" aria-label={`View account details for ${u.profile.name}`}
                        onClick={() => setSelectedUserId(u.id)}>
                        {u.profile.name}
                      </button>
                      <span className="muted small">{u.email}</span>
                    </span>
                  </span>
                </AdminCell>
                <AdminCell label="Owned trips" className="num">{tripsReady ? (() => {
                  const owned = ownedCounts.get(u.id) ?? 0
              const level = Math.max(1, Math.ceil((owned / maxOwnedTrips) * 5))
              return <span className="adm-trip-progress"><i className={`adm-trip-progress-level-${level}`} /><b>{owned}</b></span>
                })() : 'Unavailable'}</AdminCell>
                <AdminCell label="Flags">
                  <span className="adm-user-badges">
                    {u.profile.isCreator && <Chip tone="ok">Creator</Chip>}
                    {u.profile.isDisabled && <Chip tone="danger">Disabled</Chip>}
                    {u.id === meId && <Chip tone="info">You</Chip>}
                  </span>
                </AdminCell>
                <AdminCell label="Joined" className="small muted">{new Date(u.createdAt).toLocaleDateString()}</AdminCell>
                <AdminCell label="Actions">
                  <span className="adm-user-actions">
                    <button className="btn btn-outline btn-sm" disabled={busy}
                      onClick={() => { setBusy(true); void adminSetCreator(u.id, !u.profile.isCreator).finally(() => setBusy(false)) }}>
                      {u.profile.isCreator ? 'Unmake creator' : 'Make creator'}
                    </button>
                    {u.id !== meId && (
                      u.profile.isDisabled ? (
                        <button className="btn btn-outline btn-sm" disabled={busy}
                          onClick={() => { setBusy(true); void adminSetDisabled(u.id, false).finally(() => setBusy(false)) }}>
                          Re-enable
                        </button>
                      ) : (
                        <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => setConfirmDisable(u)}>
                          Disable
                        </button>
                      )
                    )}
                    {u.id !== meId && (
                      <button className="btn btn-outline btn-sm" disabled={busy}
                        aria-label={`Delete ${u.profile.name} permanently`}
                        onClick={() => { setDeleteTarget(u); setDeleteName(''); setDeleteForce(false) }}>
                        <UserX size={13} aria-hidden />
                      </button>
                    )}
                  </span>
                </AdminCell>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {selectedUser && <AdminUserDetails user={selectedUser} onClose={closeDetails} />}
      <ConfirmDialog
        open={!!confirmDisable}
        title={`Disable ${confirmDisable?.profile.name ?? ''}?`}
        body="They stay able to sign in, but every table reads as denied and the app signs them back out with an explanation. Reversible from this same table."
        confirmLabel="Disable account"
        danger
        onConfirm={() => {
          if (!confirmDisable) return
          const target = confirmDisable
          setConfirmDisable(null)
          setBusy(true)
          void adminSetDisabled(target.id, true).finally(() => setBusy(false))
        }}
        onClose={() => setConfirmDisable(null)}
      />
      {/* Type-to-confirm PERMANENT delete — no undo: the FK cascades take the
          account, every owned trip (plan + collab layer), authored rows in
          other crews' trips, and (force only) public Explore listings. The
          audit log keeps a snapshot row. */}
      <Modal open={!!deleteTarget} onClose={() => setDeleteTarget(null)}
        title={`Delete ${deleteTarget?.profile.name ?? ''} permanently?`}>
        <p className="muted adm-user-delete-warning">
          This cannot be undone. Deleting <strong>{deleteTargetEmail}</strong> removes
          every trip they own (plans, expenses, votes, decisions, activity), their rows in other
          crews' trips, and their notifications. The audit log keeps a snapshot.
        </p>
        {(() => {
          const pubs = deleteTarget ? db.published.filter(p => p.creatorId === deleteTarget.id).length : 0
          const owned = deleteTarget ? ownedCounts.get(deleteTarget.id) ?? 0 : 0
          return (
            <p className="muted small">
              {owned} owned trip{owned === 1 ? '' : 's'}
              {pubs > 0 && <> · <strong>{pubs} published listing{pubs === 1 ? '' : 's'}</strong></>}
            </p>
          )
        })()}
        {(() => {
          const pubs = deleteTarget ? db.published.filter(p => p.creatorId === deleteTarget.id).length : 0
          return pubs > 0 ? (
            <label className="adm-force-delete-choice yf-check">
              <input className="adm-force-delete-checkbox" type="checkbox" checked={deleteForce} onChange={e => setDeleteForce(e.target.checked)}
              />
              <span className="small">
                Also delete the published itinerary(ies). They are public on Explore and will
                disappear for everyone. The RPC refuses the deletion without this.
              </span>
            </label>
          ) : null
        })()}
        <input className="input adm-user-delete-confirm" value={deleteName} onChange={e => setDeleteName(e.target.value)}
          placeholder={deleteTargetEmail || 'Email'} aria-label="Type the user's email to confirm" />
        <div className="confirm-actions">
          <button
            className="btn btn-sm btn-danger"
            disabled={busy || deleteName.trim().toLowerCase() !== deleteTargetEmail.trim().toLowerCase() || deleteTargetEmail.trim() === ''}
            onClick={() => {
              if (!deleteTarget) return
              const target = deleteTarget
              setDeleteTarget(null)
              setBusy(true)
              void adminDeleteUser(target.id, deleteForce).finally(() => setBusy(false))
            }}
          >Delete user forever</button>
          <button className="btn btn-outline btn-sm" onClick={() => setDeleteTarget(null)}>Cancel</button>
        </div>
      </Modal>
      </div>
    </AdminWorkspace>
  )
}

function TripsTab() {
  const db = useDb()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Choice<typeof tripSorts>>('updated')
  const [vis, setVis] = useState<'all' | 'private' | 'public'>('all')
  const [busy, setBusy] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Trip | null>(null)
  const [deleteName, setDeleteName] = useState('')
  const trips = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return db.trips
      .filter(t => (vis === 'all' || t.visibility === vis))
      .filter(t => !needle || `${t.name} ${t.startLocation} ${t.destinations.join(' ')}`.toLowerCase().includes(needle))
      .sort((a, b) => {
        if (sort === 'name') return compareAdminNames(a.name, b.name) || b.updatedAt - a.updatedAt
        if (sort === 'crew') return (b.members?.length ?? 0) - (a.members?.length ?? 0) || b.updatedAt - a.updatedAt
        return sort === 'created' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt
      })
  }, [db.trips, q, sort, vis])
  const ownerOf = (t: Trip) => db.users.find(u => u.id === (t.members ?? []).find(m => m.role === 'owner')?.userId)
  // Same rule as the user list: a failed trips read is failed, even with a
  // search typed, and kept rows stay on screen with their note.
  const tripsView = rowsView(sliceState(db.sliceReads, 'trips'), trips.length)
  const publicTrips = db.trips.filter(trip => trip.visibility === 'public').length
  const crewAverage = db.trips.length ? (db.trips.reduce((sum, trip) => sum + (trip.members?.length ?? 0), 0) / db.trips.length).toFixed(1) : '0'
  const [readRetrying, setReadRetrying] = useState(false)
  const retryTrips = () => {
    setReadRetrying(true)
    void rereadTrips().finally(() => setReadRetrying(false))
  }

  return (
    <AdminWorkspace eyebrow="JOURNEY INVENTORY" title="Journeys in motion" description="See the private plans carrying the network forward." meta="TRIPS LIVE"
      signals={[{ label: 'Journeys', value: tripsView === 'rows' || tripsView === 'kept' ? String(db.trips.length) : tripsView === 'reading' ? 'Loading…' : 'Unavailable', detail: 'hydrated plans' }, { label: 'Public', value: String(publicTrips), detail: 'routes visible to Explore' }, { label: 'Crew size', value: crewAverage, detail: 'members per journey' }]}>
      <div className="adm-operation">
      <h2 className="adm-card-title">Trips</h2>
      <div className="adm-list-toolbar adm-trip-filter-toolbar">
        <input className="input adm-list-search" type="search" value={q} onChange={e => setQ(e.target.value)}
          placeholder="Search trips…" aria-label="Search trips" />
        <PillNav className="filter-pillbar" role="group" aria-label="Visibility filter" activeKey={vis}>
          {([['all', 'All'], ['private', 'Private'], ['public', 'Public']] as const).map(([k, label]) => (
            <button key={k} type="button" data-pill-key={k} className={`clickable-chip chip${vis === k ? ' on-teal' : ''}`}
              onClick={() => setVis(k)} aria-pressed={vis === k}>{label}</button>
          ))}
        </PillNav>
        <AdminListSelect label="Sort by" name="Sort trips" value={sort} options={tripSorts} onChange={setSort} />
      </div>
      {tripsView !== 'failed' && tripsView !== 'reading' && (
        <p className="adm-list-count" role="status">{trips.length} of {db.trips.length} trips</p>
      )}
      {tripsView === 'failed' ? (
        <StateBlock kind="failed" size="compact" title="Couldn’t load trips." body="Nothing has been lost."
          actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying} onClick={retryTrips}>
            {readRetrying ? 'Trying…' : 'Try again'}
          </button>} />
      ) : tripsView === 'reading' ? (
        <StateBlock kind="loading" size="compact" title="Loading trips…" />
      ) : tripsView === 'empty' ? (
        <EmptyState icon={<Eye size={38} aria-hidden />} title="No trips match" body="Clear the search or visibility filter." />
      ) : (
        <>
          {tripsView === 'kept' && (
            <StateBlock kind="kept" size="compact" title="Couldn’t refresh trips." body="Showing the last loaded rows."
              actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying} onClick={retryTrips}>
                {readRetrying ? 'Trying…' : 'Try again'}
              </button>} />
          )}
          <table className="compare-table adm-records" role="table" aria-label="Trips">
        <thead role="rowgroup"><tr role="row"><th role="columnheader">Trip</th><th role="columnheader">Owner</th><th role="columnheader" className="num">Crew</th><th role="columnheader">Visibility</th><th role="columnheader">Updated</th><th role="columnheader">Actions</th></tr></thead>
        <tbody role="rowgroup">
          {trips.map(t => (
            <tr role="row" key={t.id}>
              <AdminCell label="Trip"><a {...appLink(`/mytrips/${t.id}`)}>{t.name}</a><br /><span className="muted small">{t.days.length}d · {t.destinations.join(' → ') || t.startLocation}</span></AdminCell>
              <AdminCell label="Owner" className="small">{ownerOf(t)?.profile.name ?? 'Not available'}{privateUser(ownerOf(t)) && <><br /><span className="muted small">{(ownerOf(t) as PrivateUser).email}</span></>}</AdminCell>
              <AdminCell label="Crew" className="num">{t.members?.length ?? 0}</AdminCell>
              <AdminCell label="Visibility"><Chip tone={t.visibility === 'public' ? 'ok' : 'info'}>{t.visibility}</Chip></AdminCell>
              <AdminCell label="Updated" className="small muted">{new Date(t.updatedAt).toLocaleDateString()}</AdminCell>
              <AdminCell label="Actions">
                <span className="adm-trip-actions">
                  <button className="btn btn-outline btn-sm" disabled={busy}
                    onClick={() => { setBusy(true); void adminSetTripVisibility(t.id, t.visibility === 'public' ? 'private' : 'public').finally(() => setBusy(false)) }}>
                    {t.visibility === 'public' ? <><EyeOff size={13} aria-hidden /> Make private</> : <><Eye size={13} aria-hidden /> Make public</>}
                  </button>
                  <button className="btn btn-danger btn-sm" disabled={busy} aria-label={`Delete ${t.name}`}
                    onClick={() => { setDeleteTarget(t); setDeleteName('') }}>
                    <Trash2 size={13} aria-hidden />
                  </button>
                </span>
              </AdminCell>
            </tr>
          ))}
        </tbody>
      </table>
        </>
      )}
      {/* Type-to-confirm delete: ConfirmDialog has no child slot, so the
          destructive modal is a Modal with the same .confirm-actions row.
          The input auto-focuses (Modal aims at the first input); the Delete
          button stays disabled until the typed name matches exactly. */}
      <Modal open={!!deleteTarget} onClose={() => setDeleteTarget(null)}
        title={`Delete “${deleteTarget?.name ?? ''}”?`}>
        <p className="muted adm-trip-delete-warning">
          This is permanent. The trip, its votes, decisions, activity and publication go with it
          (the audit log keeps a snapshot). Type the trip name to confirm.
        </p>
        <input className="input adm-trip-delete-confirm" value={deleteName} onChange={e => setDeleteName(e.target.value)}
          placeholder={deleteTarget?.name ?? 'Trip name'} aria-label="Type the trip name to confirm"
           />
        <div className="confirm-actions">
          <button
            className="btn btn-sm btn-danger"
            disabled={deleteName.trim() !== (deleteTarget?.name ?? '').trim() || (deleteTarget?.name.trim() ?? '') === ''}
            onClick={() => {
              if (!deleteTarget) return
              const id = deleteTarget.id
              setDeleteTarget(null)
              setBusy(true)
              void adminDeleteTrip(id).finally(() => setBusy(false))
            }}
          >Delete trip</button>
          <button className="btn btn-outline btn-sm" onClick={() => setDeleteTarget(null)}>Cancel</button>
        </div>
      </Modal>
      </div>
    </AdminWorkspace>
  )
}

function InvitesTab() {
  const db = useDb()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Choice<typeof inviteSorts>>('joins')
  const [limit, setLimit] = useState(50)
  const [busy, setBusy] = useState(false)
  const [confirmKick, setConfirmKick] = useState<{ trip: Trip; user: CachedUser } | null>(null)
  // No invite-link table exists (links are capability URLs: #/invite/:tripId),
  // so member-join velocity IS the invite signal — rank by joins in 30d.
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return db.trips
      .filter(trip => !needle || trip.name.toLowerCase().includes(needle))
      .map(trip => ({ trip, joins30d: recentJoins(trip.members ?? []) }))
      .sort((a, b) => {
        const updated = b.trip.updatedAt - a.trip.updatedAt
        if (sort === 'name') return compareAdminNames(a.trip.name, b.trip.name) || updated
        if (sort === 'crew') return (b.trip.members?.length ?? 0) - (a.trip.members?.length ?? 0) || updated
        return sort === 'joins' ? b.joins30d - a.joins30d || updated : updated
      })
  }, [db.trips, q, sort])
  const nameOf = (id: string) => db.users.find(u => u.id === id)
  // The invite ranking reads trips: no trips read, no ranking.
  const tripsView = rowsView(sliceState(db.sliceReads, 'trips'), rows.length)
  const [readRetrying, setReadRetrying] = useState(false)
  const joinPulse = rows.reduce((sum, row) => sum + row.joins30d, 0)
  const averageCrew = rows.length ? (rows.reduce((sum, row) => sum + (row.trip.members?.length ?? 0), 0) / rows.length).toFixed(1) : '0'

  return (
    <AdminWorkspace eyebrow="Collaboration / invites" title="Crew velocity" description="Follow where people are joining the same journey." meta="Join signals"
      signals={[{ label: 'Journeys', value: tripsView === 'rows' || tripsView === 'kept' ? String(rows.length) : 'N/A', detail: 'with join signals' }, { label: 'Joins', value: tripsView === 'rows' || tripsView === 'kept' ? String(joinPulse) : 'N/A', detail: 'in the last 30 days' }, { label: 'Rank', value: sort === 'joins' ? 'Velocity' : 'Curated', detail: 'current ordering' }]}>
      <div className="adm-operation">
      <h2 className="adm-card-title">Invites</h2>
      <p className="hint-text adm-invite-ranking-intro">
        Joins count current members who joined in the last 30 days.
      </p>
      <div className="adm-invite-flow" aria-label="Invite activity flow">
        <div><span>Journeys with signals</span><strong>{tripsView === 'rows' || tripsView === 'kept' ? rows.length : 'N/A'}</strong></div>
        <i aria-hidden />
        <div><span>Recent joins</span><strong>{tripsView === 'rows' || tripsView === 'kept' ? joinPulse : 'N/A'}</strong></div>
        <i aria-hidden />
        <div><span>Average crew</span><strong>{averageCrew}</strong></div>
      </div>
      <div className="adm-list-toolbar">
        <input className="input adm-list-search" type="search" value={q}
          onChange={e => { setQ(e.target.value); setLimit(50) }}
          placeholder="Search by trip name" aria-label="Search invites by trip" />
        <AdminListSelect label="Sort by" name="Sort invites" value={sort} options={inviteSorts}
          onChange={value => { setSort(value); setLimit(50) }} />
      </div>
      {(tripsView === 'rows' || tripsView === 'kept') && (
        <p className="adm-list-count" role="status">{Math.min(limit, rows.length)} of {rows.length} matching trips</p>
      )}
      {tripsView === 'failed' ? (
        <StateBlock kind="failed" size="compact" title="Couldn’t load trips." body="Nothing has been lost."
          actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying}
            onClick={() => { setReadRetrying(true); void rereadTrips().finally(() => setReadRetrying(false)) }}>
            {readRetrying ? 'Trying…' : 'Try again'}
          </button>} />
      ) : tripsView === 'reading' ? (
        <StateBlock kind="loading" size="compact" title="Loading trips…" />
      ) : tripsView === 'empty' ? (
        <EmptyState icon={<Users size={38} aria-hidden />} title={q.trim() ? 'No trips match' : 'No trips yet'}
          body={q.trim() ? 'Clear the search to see all trips.' : 'Invite activity appears here once trips exist.'} />
      ) : (
        <>
          {tripsView === 'kept' && (
            <StateBlock kind="kept" size="compact" title="Couldn’t refresh trips." body="Showing the last loaded rows."
              actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying}
                onClick={() => { setReadRetrying(true); void rereadTrips().finally(() => setReadRetrying(false)) }}>
                {readRetrying ? 'Trying…' : 'Try again'}
              </button>} />
          )}
          <table className="compare-table adm-records" role="table" aria-label="Invites">
        <thead role="rowgroup"><tr role="row"><th role="columnheader">Trip</th><th role="columnheader" className="num">Joins 30d</th><th role="columnheader" className="num">Crew</th><th role="columnheader">Members</th></tr></thead>
        <tbody role="rowgroup">
          {rows.slice(0, limit).map(({ trip: t, joins30d }) => (
            <tr role="row" key={t.id}>
              <AdminCell label="Trip"><a {...appLink(`/mytrips/${t.id}`)}>{t.name}</a><br /><span className="muted small">{t.visibility}</span></AdminCell>
              <AdminCell label="Joins in 30 days" className="num">{joins30d}</AdminCell>
              <AdminCell label="Crew" className="num">{t.members?.length ?? 0}</AdminCell>
              <AdminCell label="Members">
                <span className="adm-invite-members">
                  {(t.members ?? []).slice(0, 8).map(m => {
                    const u = nameOf(m.userId)
                    return (
                      <span key={m.userId} className="chip adm-member-tag" title={`${u?.profile.name ?? m.userId} · ${m.role}`}>
                        {u?.profile.name ?? 'Unknown'}
                        <button className="icon-btn adm-remove-member-button"
                          aria-label={`Remove ${u?.profile.name ?? 'member'} from ${t.name}`}
                          disabled={busy}
                          onClick={() => u && setConfirmKick({ trip: t, user: u })}>
                          <ShieldAlert size={13} aria-hidden />
                        </button>
                      </span>
                    )
                  })}
                  {(t.members?.length ?? 0) > 8 && <span className="small muted num">+{(t.members?.length ?? 0) - 8}</span>}
                </span>
              </AdminCell>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > limit && <button type="button" className="btn btn-outline adm-list-more"
        onClick={() => setLimit(value => value + 50)}>Show more trips</button>}
        </>
      )}
      <ConfirmDialog
        open={!!confirmKick}
        title={`Remove ${confirmKick?.user.profile.name ?? ''}?`}
        body="Removal blocks private trip access and replaces the invite. The trip owner cannot be removed. Transfer ownership first."
        confirmLabel="Remove member"
        danger
        onConfirm={() => {
          if (!confirmKick) return
          const { trip, user } = confirmKick
          setConfirmKick(null)
          setBusy(true)
          void adminRemoveMember(trip.id, user.id).finally(() => setBusy(false))
        }}
        onClose={() => setConfirmKick(null)}
      />
      </div>
    </AdminWorkspace>
  )
}

function ContentTab() {
  const db = useDb()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Choice<typeof contentSorts>>('newest')
  const [filter, setFilter] = useState<Choice<typeof contentFilters>>('all')
  const [busy, setBusy] = useState(false)
  const [confirmUnpub, setConfirmUnpub] = useState<Trip | null>(null)
  const creatorNames = useMemo(() => new Map(db.users.map(user => [user.id, user.profile.name])), [db.users])
  const pubs = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return db.published
      .filter(row => filter === 'all' || (filter === 'withdrawn') === Boolean(row.unpublishedAt))
      .filter(row => !needle || `${row.title} ${creatorNames.get(row.creatorId) ?? ''}`.toLowerCase().includes(needle))
      .sort((a, b) => {
        const newest = b.publishedAt - a.publishedAt
        if (sort === 'title') return compareAdminNames(a.title, b.title) || newest
        if (sort === 'views') return b.views - a.views || newest
        if (sort === 'forks') return b.copies - a.copies || newest
        return sort === 'oldest' ? -newest : newest
      })
  }, [creatorNames, db.published, filter, q, sort])
  const tripOf = (tripId: string) => db.trips.find(t => t.id === tripId)
  // A failed published read keeps its rows; only a read that succeeded with
  // none may say nothing is published here.
  const pubsView = rowsView(sliceState(db.sliceReads, 'suggested itineraries'), pubs.length)
  const [readRetrying, setReadRetrying] = useState(false)
  const livePubs = db.published.filter(publication => !publication.unpublishedAt).length
  const contentViews = db.published.reduce((sum, publication) => sum + publication.views, 0)

  return (
    <AdminWorkspace eyebrow="Public surface" title="Routes travelling outward" description="Curate what reaches Explore and protect the history behind every route." meta="Explore live"
      signals={[{ label: 'Publications', value: pubsView === 'rows' || pubsView === 'kept' ? String(db.published.length) : 'N/A', detail: 'published history' }, { label: 'Live', value: String(livePubs), detail: 'currently in Explore' }, { label: 'Views', value: contentViews.toLocaleString(), detail: 'all-time discovery' }]}>
      <div className="adm-operation">
      <h2 className="adm-card-title">Published itineraries</h2>
      {/* #561 — the hint described the DELETE-based unpublish that died with
          #350, and contradicted its own dialog below. It now states the shipped
          policy — parity with ShareTab's and the creator hub's copy. */}
      <p className="hint-text adm-published-content-intro">
        Every published itinerary: live and withdrawn. Unpublishing takes a plan off Explore and stops it
        selling. The trip itself is not touched, the creator keeps its sales history, and anyone who already
        unlocked it keeps the full plan.
      </p>
      <div className="adm-list-toolbar">
        <input className="input adm-list-search" type="search" value={q} onChange={e => setQ(e.target.value)}
          placeholder="Itinerary title or creator" aria-label="Search publications" />
        <AdminListSelect label="Status" name="Filter publications" value={filter} options={contentFilters} onChange={setFilter} />
        <AdminListSelect label="Sort by" name="Sort publications" value={sort} options={contentSorts} onChange={setSort} />
      </div>
      {(pubsView === 'rows' || pubsView === 'kept') && (
        <p className="adm-list-count" role="status">{pubs.length} of {db.published.length} publications</p>
      )}
      {pubsView === 'failed' ? (
        <StateBlock kind="failed" size="compact" title="Couldn’t load published itineraries." body="Nothing has been lost."
          actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying}
            onClick={() => { setReadRetrying(true); void rereadPublicSlices().finally(() => setReadRetrying(false)) }}>
            {readRetrying ? 'Trying…' : 'Try again'}
          </button>} />
      ) : pubsView === 'reading' ? (
        <StateBlock kind="loading" size="compact" title="Loading published itineraries…" />
      ) : pubsView === 'empty' ? (
        <EmptyState icon={<Eye size={38} aria-hidden />} title={db.published.length ? 'No publications match' : 'Nothing published'}
          body={db.published.length ? 'Clear the search or change the status filter.' : 'Published itineraries appear here for moderation.'} />
      ) : (
        <>
          {pubsView === 'kept' && (
            <StateBlock kind="kept" size="compact" title="Couldn’t refresh published itineraries." body="Showing the ones that loaded."
              actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying}
                onClick={() => { setReadRetrying(true); void rereadPublicSlices().finally(() => setReadRetrying(false)) }}>
                {readRetrying ? 'Trying…' : 'Try again'}
              </button>} />
          )}
          <div className="adm-content-showcase" aria-label="Publication performance preview">
            {pubs.slice(0, 3).map(publication => <article className="adm-publication-card" key={publication.id}>
              <div className="adm-publication-cover">{publication.coverImageUrl && <img src={publication.coverImageUrl} alt="" loading="lazy" />}</div>
              <div className="adm-publication-copy"><span>{publication.unpublishedAt ? 'Withdrawn' : 'Live in Explore'}</span><strong>{publication.title}</strong><small>{publication.views.toLocaleString()} views · {publication.copies.toLocaleString()} forks</small></div>
            </article>)}
          </div>
          <table className="compare-table adm-records" role="table" aria-label="Published itineraries">
          <thead role="rowgroup"><tr role="row"><th role="columnheader">Itinerary</th><th role="columnheader">State</th><th role="columnheader">Creator</th><th role="columnheader" className="num">Views</th><th role="columnheader" className="num">Forks</th><th role="columnheader">Published</th><th role="columnheader">Actions</th></tr></thead>
          <tbody role="rowgroup">
            {pubs.map(p => {
              const creator = creatorNames.get(p.creatorId)
              return (
                <tr role="row" key={p.id}>
                  <AdminCell label="Itinerary"><a {...appLink(guidePath(p.id, p.title))}>{p.title}</a><br /><span className="muted small">{visibleRoutePlaces(p.routeSummary).join(' → ')}</span></AdminCell>
                  {/* #561 — live vs withdrawn, labelled not filtered: #350's
                      whole point is that the history survives, and a withdrawn
                      row is exactly the row an operator is looking for. */}
                  <AdminCell label="State" className="small">
                    {p.unpublishedAt
                      ? <Chip tone="info">Unpublished {new Date(p.unpublishedAt).toLocaleDateString()}</Chip>
                      : <Chip tone="ok">Live</Chip>}
                  </AdminCell>
                  <AdminCell label="Creator" className="small">{creator ?? 'Not available'}</AdminCell>
                  <AdminCell label="Views" className="num">{p.views}</AdminCell>
                  <AdminCell label="Forks" className="num">{p.copies}</AdminCell>
                  <AdminCell label="Published" className="small muted">{new Date(p.publishedAt).toLocaleDateString()}</AdminCell>
                  <AdminCell label="Actions">
                    {tripOf(p.tripId) ? (
                      p.unpublishedAt ? (
                        // #561 — an action that re-stamps an already-stamped row
                        // reads as a working button that changed nothing. It is
                        // still idempotent server-side; it is just not offered
                        // twice, and the tooltip says what already happened.
                        <button className="btn btn-outline btn-sm" disabled
                          title={`Already unpublished on ${new Date(p.unpublishedAt).toLocaleDateString()}. The creator can re-publish from their Share tab.`}>
                          Unpublish
                        </button>
                      ) : (
                        <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => setConfirmUnpub(tripOf(p.tripId)!)}>Unpublish</button>
                      )
                    ) : (
                      <span className="small muted">Trip gone</span>
                    )}
                  </AdminCell>
                </tr>
              )
            })}
          </tbody>
        </table>
        </>
      )}
      <ConfirmDialog
        open={!!confirmUnpub}
        title={`Unpublish “${confirmUnpub?.name ?? ''}”?`}
        body="It leaves Explore and stops selling. The trip itself is not touched, the creator keeps its sales history, and anyone who already unlocked it keeps the full plan. The creator can re-publish from their Share tab."
        confirmLabel="Unpublish"
        danger
        onConfirm={() => {
          if (!confirmUnpub) return
          const id = confirmUnpub.id
          setConfirmUnpub(null)
          setBusy(true)
          void adminUnpublish(id).finally(() => setBusy(false))
        }}
        onClose={() => setConfirmUnpub(null)}
      />
      </div>
    </AdminWorkspace>
  )
}

/** Reading the sales ledger: the read is async and can fail, and a console
 *  that renders ₹0 for a failed read has told the operator something false. */
type RevenueState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; rows: PlatformSale[] }

function AnalyticsTab() {
  const db = useDb()
  const funnel = useMemo(() => computeFunnel(db.users, db.trips, db.published), [db])
  const growth = useMemo(() => computeGrowthSeries(db.users, db.trips, 12), [db.users, db.trips])
  const [revenue, setRevenue] = useState<RevenueState>({ phase: 'loading' })
  const [attempt, setAttempt] = useState(0)
  // #230 — share attribution: how readers ARRIVED. pub_events is scoped by
  // RLS to its creator (and now the admin RPC), so like revenue this is its
  // own network read — with the same empty-vs-error rule: a failed read
  // renders Retry, never a friendly zero that reads as "no shares".
  const [attr, setAttr] = useState<{ phase: 'loading' | 'ready' | 'error'; rows?: ShareAttributionRow[]; message?: string }>({ phase: 'loading' })
  const [attrAttempt, setAttrAttempt] = useState(0)
  useEffect(() => {
    let live = true
    fetchAdminShareAttribution(ADMIN_ATTRIBUTION_DAYS)
      .then(rows => { if (live) setAttr({ phase: 'ready', rows }) })
      .catch((err: unknown) => {
        if (!live) return
        const message = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err)
        setAttr({ phase: 'error', message })
      })
    return () => { live = false }
  }, [attrAttempt])
  // #428: the create funnel's dated event log. Same empty-vs-error rule as the
  // revenue read — a failed read renders a Retry, never a friendly zero.
  const [cf, setCf] = useState<{ phase: 'loading' | 'ready' | 'error'; message?: string }>({ phase: 'loading' })
  const [cfAttempt, setCfAttempt] = useState(0)
  const [cfRows, setCfRows] = useState<Parameters<typeof deriveCreateFunnel>[0]>([])
  useEffect(() => {
    let live = true
    fetchCreateFunnelEvents()
      .then(rows => { if (live) { setCfRows(rows); setCf({ phase: 'ready' }) } })
      .catch((err: unknown) => {
        if (!live) return
        const message = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err)
        setCf({ phase: 'error', message })
      })
    return () => { live = false }
  }, [cfAttempt])
  const cfStats = useMemo(
    () => (cf.phase === 'ready' ? deriveCreateFunnel(cfRows) : null),
    [cf, cfRows],
  )
  const creatorName = (id: string) => db.users.find(u => u.id === id)?.profile.name ?? id.slice(0, 8)
  // The per-publication breakdown needs publication TITLES, and it can normally
  // have them: `published read` is open to everyone, and a soft-unpublished plan
  // KEEPS its row (#350 — that is precisely what preserves its buyers' access
  // and the creator's history), so the cache still resolves it. A row that is
  // genuinely gone — the reserved permanent-delete path — keeps its id as the
  // label rather than leaving the row nameless.
  const pubTitle = useMemo(() => {
    const titles = new Map(db.published.map(p => [p.id, p.title]))
    return (pubId: string) => titles.get(pubId) ?? pubId
  }, [db.published])
  // Entitlements are not in the hydrated cache — they are owner-scoped by RLS —
  // so unlike every other figure on this tab the revenue read is a network call
  // through the admin-gated RPC. It rejects rather than degrading to [], which
  // is why this has a real error state instead of an empty one.
  useEffect(() => {
    let live = true
    fetchAdminRevenue()
      .then(rows => { if (live) setRevenue({ phase: 'ready', rows }) })
      .catch((err: unknown) => {
        if (!live) return
        const message = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err)
        setRevenue({ phase: 'error', message })
      })
    return () => { live = false }
  }, [attempt])
  // Derived from the fetched rows rather than folded into the fetch: the titles
  // come from the hydrated cache, which changes on its own, and a breakdown frozen
  // at fetch time would label a plan with whatever its title happened to be then.
  const books = useMemo<PlatformRevenue | null>(
    () => (revenue.phase === 'ready' ? platformRevenue(revenue.rows, pubTitle) : null),
    [revenue, pubTitle],
  )
  const maxBar = Math.max(1, ...growth.map(g => Math.max(g.signups, g.trips)))
  const pct = adminPercent
  // The funnel tiles, the raw totals and the growth series all come from the
  // hydrated cache, so a failed feed makes them unknown, not 0.0%. The three
  // network reads below carry their own loading and error branches.
  const feedsRead = combinedReadState(
    ['profiles', 'admin profiles', 'trips', 'suggested itineraries'].map(s => sliceState(db.sliceReads, s)),
  )
  const [readRetrying, setReadRetrying] = useState(false)
  const [copyState, setCopyState] = useState<{ kind: 'idle' | 'copying' | 'copied' } | { kind: 'fallback'; text: string }>({ kind: 'idle' })
  const retryFeeds = () => {
    setReadRetrying(true)
    void resumeSync().finally(() => setReadRetrying(false))
  }
  const retryAttribution = () => {
    setAttr({ phase: 'loading' })
    setAttrAttempt(a => a + 1)
  }
  const retryRevenue = () => {
    setRevenue({ phase: 'loading' })
    setAttempt(a => a + 1)
  }
  const retryCreateFunnel = () => {
    setCf({ phase: 'loading' })
    setCfAttempt(a => a + 1)
  }
  const cacheFigure = (value: string) => (
    feedsRead === 'ready' ? value : feedsRead === 'reading' ? 'Loading…' : 'Unavailable'
  )
  const views = db.published.reduce((sum, publication) => sum + publication.views, 0)
  const forks = db.published.reduce((sum, publication) => sum + publication.copies, 0)
  const snapshotReady = feedsRead === 'ready' || attr.phase === 'ready'

  async function copySnapshot() {
    const text = formatAdminFunnelSnapshot({
      capturedAt: Date.now(),
      lifetime: feedsRead === 'ready' ? { views, forks } : null,
      growth: feedsRead === 'ready' ? growth : null,
      attribution: attr.phase === 'ready' ? attr.rows ?? [] : null,
    })
    setCopyState({ kind: 'copying' })
    const copied = await nativeCopyText(text)
    setCopyState(copied ? { kind: 'copied' } : { kind: 'fallback', text })
  }

  return (
    <AdminWorkspace eyebrow="TELEMETRY / SIGNALS" title="Read the network" description="Trace the movement from first arrival to a route shared outward." meta="SIGNALS LIVE"
      signals={[{ label: 'Activation', value: cacheFigure(pct(funnel.activationPct)), detail: 'accounts owning a trip' }, { label: 'Discovery', value: cacheFigure(String(views)), detail: 'Explore views recorded' }, { label: 'Attribution', value: attr.phase === 'ready' ? 'Ready' : attr.phase === 'loading' ? 'Reading…' : 'Unavailable', detail: 'share route signal' }]}>
      <div className="adm-analytics">
      <div className="adm-section-head">
        <h2 className="adm-card-title">Lifetime funnel activity</h2>
        <button type="button" className="btn btn-primary adm-copy" disabled={!snapshotReady || copyState.kind === 'copying'}
          onClick={() => void copySnapshot()}>
          <ClipboardCopy size={16} aria-hidden /> Copy funnel snapshot
        </button>
      </div>
      <span className="adm-copy-status" role="status">
        {copyState.kind === 'copied' && 'Funnel snapshot copied.'}
        {copyState.kind === 'fallback' && 'Clipboard unavailable. Select and copy the snapshot below.'}
      </span>
      {copyState.kind === 'fallback' && (
        <textarea aria-label="Funnel snapshot" className="textarea adm-snapshot" rows={6} value={copyState.text} readOnly />
      )}
      {feedsRead === 'failed' && (
        <StateBlock kind="failed" size="compact" title="Couldn’t load the cached figures."
          body="The reads below are unaffected. Nothing has been lost."
          actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying} onClick={retryFeeds}>
            {readRetrying ? 'Trying…' : 'Try again'}
          </button>} />
      )}
      <div className="creator-stats" role="group" aria-label="Funnels">
        <div className="stat-tile"><div className="stat-label">Accounts owning any trip</div><div className="stat-value">{cacheFigure(pct(funnel.activationPct))}</div></div>
        <div className="stat-tile"><div className="stat-label">Trips with two member IDs</div><div className="stat-value">{cacheFigure(pct(funnel.collabPct))}</div></div>
        <div className="stat-tile"><div className="stat-label">Trips published</div><div className="stat-value">{cacheFigure(pct(funnel.publishPct))}</div></div>
        <div className="stat-tile"><div className="stat-label">Fork/view activity ratio</div><div className="stat-value">{cacheFigure(adminForkRatio(views, forks))}</div></div>
      </div>
      <p className="hint-text adm-funnel-raw-totals">
        Raw: {cacheFigure(String(views))} views · {cacheFigure(String(forks))} forks.
        {' '}{ADMIN_LIFETIME_NOTE} Membership alone does not prove a collaborative action.
      </p>
      <Surface as="section" className="adm-section">
      <h2 className="adm-card-title">Growth: last 12 weeks</h2>
      {feedsRead === 'reading' && <StateBlock kind="loading" size="compact" title="Loading growth…" />}
      {feedsRead === 'failed' && (
        <StateBlock kind="kept" size="compact" title="Couldn’t refresh growth." body="Weekly counts are unavailable."
          actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying} onClick={retryFeeds}>
            {readRetrying ? 'Trying…' : 'Try again'}
          </button>} />
      )}
      {feedsRead === 'ready' && (
        <>
      <AnalyticsTable label="Growth: last 12 weeks">
        <thead><tr><th>Week of</th><th className="num">Signups</th><th className="num">Trips</th><th>Trend</th></tr></thead>
        <tbody>
          {growth.map(g => (
            <tr key={g.week}>
              <td className="small">{adminWeekDate(g.week)}</td>
              <td className="num">{g.signups}</td>
              <td className="num">{g.trips}</td>
              <td>
                <span className="adm-signup-trip-bars" aria-hidden>
                  <span className="adm-signup-bar" style={{ height: Math.max(2, Math.round((g.signups / maxBar) * 18)) }} />
                  <span className="adm-trip-bar" style={{ height: Math.max(2, Math.round((g.trips / maxBar) * 18)) }} />
                </span>
                <span className="sr-only">{g.signups} signups, {g.trips} trips</span>
              </td>
            </tr>
          ))}
        </tbody>
      </AnalyticsTable>
      <p className="hint-text adm-signup-trip-chart-legend">
        Weeks start on Monday (UTC). Teal shows signups. Saffron shows trips.
      </p>
        </>
      )}
      </Surface>

      <Surface as="section" className="adm-section">
      <h2 className="adm-card-title">Share attribution · Last {ADMIN_ATTRIBUTION_DAYS} days</h2>
      {attr.phase === 'loading' && <p className="hint-text">Reading the funnel log…</p>}
      {attr.phase === 'error' && (
        <>
          <p className="hint-text">
            The funnel log could not be read. {attr.message}. This section shows nothing rather
            than a zero it cannot vouch for.
          </p>
          <button type="button" className="btn btn-outline btn-sm adm-attribution-retry" onClick={retryAttribution}>
            Retry
          </button>
        </>
      )}
      {attr.phase === 'ready' && (attr.rows ?? []).length === 0 && (
        <p className="hint-text">
          No recorded traffic yet. This fills in from the first view of a shared link.
        </p>
      )}
      {attr.phase === 'ready' && (attr.rows ?? []).length > 0 && (
        <>
          <AnalyticsTable label="Share attribution: how readers arrived">
            <thead><tr><th>Route in</th><th className="num">Views</th><th className="num">Forks</th><th className="num">Fork/view ratio</th><th>Last seen</th></tr></thead>
            <tbody>
              {(attr.rows ?? []).map(row => (
                <tr key={row.source}>
                  <td>{adminShareSource(row.source)}</td>
                  <td className="num">{row.views}</td>
                  <td className="num">{row.forks}</td>
                  <td className="num">{adminForkRatio(row.views, row.forks)}</td>
                  <td className="small">{row.lastAt ? new Date(row.lastAt).toLocaleDateString() : 'Not available'}</td>
                </tr>
              ))}
            </tbody>
          </AnalyticsTable>
          <p className="hint-text adm-attribution-explanation">
            Route in is the link tag or the surface where a fork started. Missing tags remain unattributed.
            {' '}{ADMIN_ATTRIBUTION_NOTE} Missing events can affect counts. Ratios can exceed 100%.
          </p>
        </>
      )}
      </Surface>

      <AdminCampaignAttribution />

      <Surface as="section" className="adm-section">
      <h2 className="adm-card-title">Revenue</h2>
      {revenue.phase === 'loading' && <p className="hint-text">Reading the sales ledger…</p>}
      {revenue.phase === 'error' && (
        <>
          <p className="hint-text">
            The sales ledger could not be read. {revenue.message}. The numbers below are the
            books as the database reports them, so this tab shows nothing rather than a zero it
            cannot vouch for.
          </p>
          <button type="button" className="btn btn-outline btn-sm adm-attribution-retry" onClick={retryRevenue}>
            Retry
          </button>
        </>
      )}
      {revenue.phase === 'ready' && books && (books.sales.rows.length === 0 ? (
        <p className="hint-text">
          No sales yet. This fills in as soon as someone buys a priced publication.
        </p>
      ) : (
        <>
          <div className="creator-stats" role="group" aria-label="Platform revenue">
            <div className="stat-tile"><div className="stat-label">Gross</div><div className="stat-value">{formatInr(books.sales.grossInr)}</div></div>
            <div className="stat-tile"><div className="stat-label">Platform fee</div><div className="stat-value">{formatInr(books.sales.feeInr)}</div></div>
            <div className="stat-tile"><div className="stat-label">Creator net</div><div className="stat-value">{formatInr(books.sales.netInr)}</div></div>
            <div className="stat-tile"><div className="stat-label">Sales</div><div className="stat-value">{books.sales.rows.length}</div></div>
          </div>
          <AnalyticsTable label="Platform revenue by week">
            <thead><tr><th>Week of</th><th className="num">Sales</th><th className="num">Gross</th><th className="num">Fee</th><th className="num">Net</th></tr></thead>
            <tbody>
              {books.periods.map(p => (
                <tr key={p.runAt}>
                  <td className="small">{new Date(p.runAt).toLocaleDateString()}</td>
                  <td className="num">{p.salesCount}</td>
                  <td className="num">{formatInr(p.grossInr)}</td>
                  <td className="num">{formatInr(p.feeInr)}</td>
                  <td className="num">{formatInr(p.netInr)}</td>
                </tr>
              ))}
            </tbody>
          </AnalyticsTable>
          <p className="hint-text adm-payout-explanation">
            Weeks are the payout runs creators are told about. The fee is the 15% / 10% ladder
            charged to each of {books.creators} {books.creators === 1 ? 'creator' : 'creators'}
            {' '}separately. The tier follows a creator's own lifetime gross, so it is not one
            ladder over the platform total. Figures cover current unlocks: a refunded sale is
            revoked, so refunded money leaves these totals.
          </p>

          {/* R13: the 18px step is off the spacing ladder. It separates the two revenue tables. */}
          <h3 className="adm-card-subtitle" style={{ marginTop: 18 }}>By publication</h3>
          <AnalyticsTable label="Revenue by publication">
            <thead><tr><th>Plan</th><th>Creator</th><th className="num">Sales</th><th className="num">Gross</th><th className="num">Fee</th><th className="num">Net</th></tr></thead>
            <tbody>
              {books.publications.map(p => (
                <tr key={p.pubId}>
                  <td className="small">{p.title}</td>
                  <td className="small">{creatorName(p.creatorId)}</td>
                  <td className="num">{p.salesCount}</td>
                  <td className="num">{formatInr(p.grossInr)}</td>
                  <td className="num">{formatInr(p.feeInr)}</td>
                  <td className="num">{formatInr(p.netInr)}</td>
                </tr>
              ))}
            </tbody>
          </AnalyticsTable>
          <p className="hint-text adm-payout-explanation">
            The same rows as the weekly table, grouped by plan instead of by date, and they add up
            to the tiles above. Each fee is its own sale's slice of that creator's ladder, not a
            rate applied to a plan's total. A plan nobody bought is absent rather than a ₹0 row.
          </p>
        </>
      ))}
      </Surface>

      <Surface as="section" className="adm-section">
      <h2 className="adm-card-title">Create funnel: last 30 days</h2>
      {cf.phase === 'loading' && <p className="hint-text">Reading the funnel log…</p>}
      {cf.phase === 'error' && (
        <>
          <p className="hint-text">
            The funnel log could not be read. {cf.message}. This tab shows nothing rather
            than a zero it cannot vouch for.
          </p>
          <button type="button" className="btn btn-outline btn-sm adm-cancellation-retry" onClick={retryCreateFunnel}>
            Retry
          </button>
        </>
      )}
      {cf.phase === 'ready' && cfStats && (
        <>
          <div className="creator-stats" role="group" aria-label="Create funnel">
            <div className="stat-tile"><div className="stat-label">Start events</div><div className="stat-value">{cfStats.counts.started}</div></div>
            <div className="stat-tile"><div className="stat-label">Distinct submitted trip IDs</div><div className="stat-value">{cfStats.submittedTrips}</div></div>
            <div className="stat-tile"><div className="stat-label">Submit/start event ratio</div><div className="stat-value">{cfStats.counts.started ? pct(cfStats.conversionPct) : 'Not available'}</div></div>
            <div className="stat-tile"><div className="stat-label">Drafts resumed</div><div className="stat-value">{cfStats.counts.draft_resumed}</div></div>
          </div>
          <AnalyticsTable label="Create funnel events, last 30 days">
            <thead><tr><th>Event</th><th className="num">Count</th></tr></thead>
            <tbody>
              {(Object.entries(cfStats.counts) as [string, number][]).filter(([, n]) => n > 0).map(([ev, n]) => (
                <tr key={ev}><td className="small">{ev === 'moment_invite_sent' ? 'Share destination opened' : ev}</td><td className="num">{n}</td></tr>
              ))}
            </tbody>
          </AnalyticsTable>
          <p className="hint-text adm-cancellation-funnel-explanation">
            Top abandonment stage: {cfStats.topAbandonStage ?? 'Not available'}.
            {cfStats.templates.length > 0 && ` Template picks: ${cfStats.templates.slice(0, 5).map(t => `${t.templateId} (${t.picks})`).join(', ')}.`}
            {' '}The abandoned event is best-effort (mobile kills page beacons), so it is
            directional. Never read it as an exact denominator.
            {' '}Events can repeat or fail. The ratio does not measure linked sessions or authoritative trip activation.
            {' '}The legacy moment_invite_sent event means a share destination opened, not that a person joined.
          </p>
        </>
      )}
      </Surface>
      </div>
    </AdminWorkspace>
  )
}

function AuditTab() {
  const audit = useAdminAudit()
  const db = useDb()
  const auditRead = sliceState(db.sliceReads, 'audit')
  const auditFailed = useAdminAuditFailed() || auditRead === 'failed'
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Choice<typeof auditSorts>>('newest')
  const [refreshing, setRefreshing] = useState(false)
  const users = useMemo(() => new Map(db.users.map(user => [user.id, user.profile.name])), [db.users])
  const actorName = (id: string) => users.get(id) ?? id.slice(0, 8)
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return audit
      .filter(row => {
        const target = row.targetType === 'user' && row.targetId ? users.get(row.targetId) : ''
        return !needle || [row.action, row.actorId, users.get(row.actorId), row.targetType, row.targetId, target]
          .some(value => value?.toLowerCase().includes(needle))
      })
      .sort((a, b) => {
        if (sort === 'action') return compareAdminNames(a.action, b.action) || b.at - a.at
        return sort === 'oldest' ? a.at - b.at : b.at - a.at
      })
  }, [audit, q, sort, users])
  const refreshAudit = () => {
    setRefreshing(true)
    void refreshAdminAuditNow().finally(() => setRefreshing(false))
  }
  // #367: focus-poll — the realtime channel carries live rows, but a socket
  // gap (laptop sleep) is replayed for trips only, so returning to the tab
  // re-reads. A failed read surfaces a Retry instead of the friendly empty
  // copy: an empty log and a broken read must not render identically.
  useEffect(() => {
    void refreshAdminAuditNow()
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshAdminAuditNow() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])
  return (
    <AdminWorkspace eyebrow="TRUST / AUDIT" title="Every intervention leaves a trace" description="Review the decisions that shape access, visibility and trust." meta="AUDIT LIVE"
      signals={[{ label: 'Recent actions', value: auditFailed ? 'N/A' : String(audit.length), detail: 'retained audit rows' }, { label: 'Filtered', value: String(rows.length), detail: 'matching this view' }, { label: 'Read', value: auditFailed ? 'Attention' : auditRead === 'reading' ? 'Reading…' : 'Healthy', detail: 'audit feed state' }]}>
      <div className="adm-operation">
      <h2 className="adm-card-title">Audit log</h2>
      <div className="adm-list-toolbar">
        <input className="input adm-list-search" type="search" value={q} onChange={e => setQ(e.target.value)}
          placeholder="Action, actor, or target" aria-label="Search audit log" />
        <AdminListSelect label="Sort by" name="Sort audit log" value={sort} options={auditSorts} onChange={setSort} />
        <button type="button" className="btn btn-outline" disabled={refreshing} onClick={refreshAudit}>
          {refreshing ? 'Refreshing…' : 'Refresh log'}
        </button>
      </div>
      {audit.length > 0 && <p className="adm-list-count" role="status">{rows.length} of {audit.length} recent actions</p>}
      {auditFailed && (
        <div className="warn-item sev-mid adm-audit-failure-notice" role="status" >
          <span className="warn-icon"><ShieldAlert size={13} aria-hidden /></span>
          <div className="adm-audit-failure-copy">
            <div className="warn-title">The audit log couldn't be read.</div>
            <div className="warn-fix">Rows shown below may be out of date. Nothing was lost.</div>
          </div>
          <button type="button" className="btn btn-outline" disabled={refreshing} onClick={refreshAudit}>Retry</button>
        </div>
      )}
      {/* #367: an empty log and a broken read must not render identically. Over
          a failure the notice above is the answer; "no admin actions yet" would
          say the console is clean when it simply could not be read. */}
      {audit.length === 0 && auditRead === 'reading' && !auditFailed ? (
        <StateBlock kind="loading" size="compact" title="Loading the audit log…" />
      ) : rows.length === 0 && (!auditFailed || audit.length > 0) ? (
        <EmptyState icon={<ShieldAlert size={38} aria-hidden />} title={audit.length ? 'No matching actions' : 'No admin actions yet'}
          body={audit.length ? 'Clear the search to see the recent log.'
            : 'Every disable, visibility flip, removal, unpublish and delete lands here with who did it and when.'} />
      ) : rows.length > 0 ? (
        <table className="compare-table adm-records" role="table" aria-label="Audit log">
          <thead role="rowgroup"><tr role="row"><th role="columnheader">When</th><th role="columnheader">Actor</th><th role="columnheader">Action</th><th role="columnheader">Target</th><th role="columnheader">Detail</th></tr></thead>
          <tbody role="rowgroup">
            {rows.map(e => (
              <tr role="row" key={e.id}>
                <AdminCell label="When" className="small muted">{new Date(e.at).toLocaleString()}</AdminCell>
                <AdminCell label="Actor" className="small">{actorName(e.actorId)}</AdminCell>
                <AdminCell label="Action"><Chip tone="info">{e.action}</Chip></AdminCell>
                <AdminCell label="Target" className="small muted">{e.targetType ?? 'Not available'}{e.targetId ? ` · ${e.targetId.slice(0, 8)}` : ''}</AdminCell>
                <AdminCell label="Detail" className="small muted">{formatAuditDetail(e.detail)}</AdminCell>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      </div>
    </AdminWorkspace>
  )
}

function formatAuditDetail(detail: Record<string, unknown>): string {
  const parts: string[] = []
  for (const [k, v] of Object.entries(detail)) {
    if (v === null || v === undefined) continue
    const s = Array.isArray(v) ? v.join(', ') : String(v)
    if (s.length > 80) continue // keep the row readable; full JSON lives in the DB
    parts.push(`${k}: ${s}`)
  }
  return parts.join(' · ') || 'Not available'
}
