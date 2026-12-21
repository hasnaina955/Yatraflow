// ============ Masteradmin console — #/admin ============
// Gated on the JWT app_metadata role (useIsAdmin): non-admins fall through to
// the landing page, exactly like CreatorHub's creator gate. All data comes
// from the admin-widened hydration (full trips/users slices + audit log);
// every destructive button calls an audited SECURITY DEFINER RPC via the
// store. Destructive actions confirm first; trip delete confirms by typing
// the trip name (no undo — cascades take the collab layer).
import '../styles/pages/admin.css'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Search, Shield } from 'lucide-react'
import { Avatar } from '../components/ui'
import { PageHeader } from '../components/page/PageHeader'
import { SegmentedTabs } from '../components/page/SegmentedTabs'
import { useDb, useIsAdmin, useSessionUserId } from '../store/store'
import { supabase } from '../lib/supabase'
import { record } from '../lib/creatorClaim'
import { resolveClaimStatus, type ClaimListItem } from '../lib/creatorClaimAdminForm'
import type { CachedUser } from '../data/types'
import { AdminCreatorHandoffPanel } from '../components/admin/AdminCreatorHandoffPanel'
import { AdminHero, type AdminWindowDays } from '../components/admin/AdminHero'
import { AdminFunnel } from '../components/admin/AdminFunnel'
import { AdminFeed } from '../components/admin/AdminFeed'
import { AdminPeople } from '../components/admin/AdminPeople'
import { AdminStateMap } from '../components/admin/AdminStateMap'
import { AdminTopContent } from '../components/admin/AdminTopContent'
import { AdminClaimsCards } from '../components/admin/AdminClaimsCards'
import { AdminHealth } from '../components/admin/AdminHealth'
import { AdminAuditCompact } from '../components/admin/AdminAuditCompact'
import { AdminTripsTab } from '../components/admin/AdminTripsTab'
import { AdminInvitesTab } from '../components/admin/AdminInvitesTab'
import { AdminContentTab } from '../components/admin/AdminContentTab'
import { AdminAnalyticsTab } from '../components/admin/AdminAnalyticsTab'
import { AdminAuditTab } from '../components/admin/AdminAuditTab'
import type { AdminDashboardData } from '../lib/adminDashboard'
import { useAdminDashboard } from '../lib/useAdminDashboard'

type AdminTab = 'overview' | 'users' | 'trips' | 'invites' | 'content' | 'claims' | 'analytics' | 'audit'

const ADMIN_SECTIONS: [AdminTab, string][] = [
  ['overview', 'Overview'], ['users', 'Users'], ['trips', 'Trips'],
  ['invites', 'Invites'], ['content', 'Content'], ['claims', 'Creator claims'],
  ['analytics', 'Analytics'], ['audit', 'Audit log'],
]
// Each section names its own tab and the one panel it controls, so a screen
// reader can move from the button to the panel without guessing an id.
const ADMIN_TABS = ADMIN_SECTIONS.map(([key, label]) => ({
  key, label, id: `admin-tab-${key}`, controls: 'admin-panel',
}))

function adminEnvironmentLabel(): string {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname
    if (host === 'localhost' || host === '127.0.0.1') return 'Local'
  }
  return import.meta.env.MODE === 'production' ? 'Production' : import.meta.env.MODE
}

function isClaimCountRow(value: unknown): value is ClaimListItem {
  return record(value) && typeof value.id === 'string' && typeof value.target_name === 'string' &&
    (value.status === 'unclaimed' || value.status === 'claimed' || value.status === 'revoked' || value.status === 'expired') &&
    typeof value.expires_at === 'string'
}

export function AdminShellChrome({
  tabs,
  activeTab,
  onTabChange,
  searchValue,
  onSearchChange,
  onSearchSubmit,
  searchInputRef,
  user,
  environmentLabel,
}: {
  tabs: ReadonlyArray<{ key: AdminTab; label: string; id: string; controls: string; count?: number }>
  activeTab: AdminTab
  onTabChange: (tab: AdminTab) => void
  searchValue: string
  onSearchChange: (value: string) => void
  onSearchSubmit: (e: FormEvent) => void
  searchInputRef?: React.RefObject<HTMLInputElement | null>
  user?: CachedUser
  environmentLabel: string
}) {
  return (
    <div className="adm-shell-chrome">
      <div className="adm-shell-top">
        <div className="adm-shell-brand">
          <span className="adm-shell-mark" aria-hidden="true">
            <Shield size={18} />
          </span>
          <PageHeader
            headline={{ lead: 'Master admin' }}
            kicker="Admin · master dashboard"
            lede="The audit log records console actions. Changes made in the regular workspace are outside that log."
            meta={<span className="adm-env-line">YatraFlow · {environmentLabel}</span>}
            className="adm-shell-header"
          />
        </div>

        <div className="adm-shell-controls">
          <form className="adm-global-search" role="search" onSubmit={onSearchSubmit}>
            <Search size={15} className="adm-global-search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchValue}
              onChange={e => onSearchChange(e.target.value)}
              placeholder="Find a person or account ID"
              aria-label="Find a person or account ID"
            />
            <kbd className="adm-global-search-kbd" aria-hidden="true">/</kbd>
          </form>
          <span className="adm-shell-avatar">
            <Avatar user={user} size="sm" />
          </span>
        </div>
      </div>

      <SegmentedTabs semantics="tablist" className="tabbar yf-tabbar adm-tabs" label="Admin sections"
        ink items={tabs} value={activeTab} onChange={(key) => { onTabChange(key as AdminTab) }} />
    </div>
  )
}

export function AdminOverviewDashboard({
  header,
  data,
  windowDays,
  onWindowChange,
  onOpenAudit,
}: {
  header?: ReactNode
  data: AdminDashboardData
  windowDays: AdminWindowDays
  onWindowChange: (days: AdminWindowDays) => void
  onOpenAudit: () => void
}) {
  return (
    <div className="adm-overview-dash">
      <AdminHero
        header={header}
        windowDays={windowDays}
        onWindowChange={onWindowChange}
        daily={data.daily}
        kpis={data.kpis}
        health={data.health}
      />

      <div className="adm-grid-row adm-grid-row--primary">
        <AdminStateMap states={data.states} topRoutes={data.topRoutes} />
        <AdminFunnel funnel={data.funnel} />
        <AdminFeed feed={data.feed} />
      </div>

      <div className="adm-grid-row adm-grid-row--people">
        <AdminPeople variant="overview" />
      </div>

      <div className="adm-grid-row adm-grid-row--bottom">
        <AdminTopContent />
        <AdminClaimsCards />
        <div className="adm-grid-stack">
          <AdminHealth items={data.health} />
          <AdminAuditCompact onOpenFull={onOpenAudit} />
        </div>
      </div>
    </div>
  )
}

export function AdminPage({ onNavigate }: { onNavigate: (r: string) => void }) {
  const isAdmin = useIsAdmin()
  const db = useDb()
  const readyGate = db.ready
  const sessionUserId = useSessionUserId()
  const loggedIn = Boolean(sessionUserId)
  const [tab, setTab] = useState<AdminTab>('overview')
  const [windowDays, setWindowDays] = useState<AdminWindowDays>(30)
  const [globalQuery, setGlobalQuery] = useState('')
  const [usersSeedQuery, setUsersSeedQuery] = useState<{ q: string; seq: number }>({ q: '', seq: 0 })
  const [pendingClaimsCount, setPendingClaimsCount] = useState<number>(0)
  const [claimsRefreshSeq, setClaimsRefreshSeq] = useState<number>(0)
  const refreshClaimsCount = useCallback(() => {
    setClaimsRefreshSeq(prev => prev + 1)
  }, [])
  const searchRef = useRef<HTMLInputElement>(null)
  const dashboard = useAdminDashboard(windowDays, tab === 'overview' && loggedIn && readyGate && isAdmin)
  const currentUser = useMemo(
    () => db.users.find(user => user.id === sessionUserId),
    [db.users, sessionUserId],
  )
  const envLabel = useMemo(() => adminEnvironmentLabel(), [])

  useEffect(() => { if (!loggedIn) onNavigate('/auth') }, [loggedIn, onNavigate])
  // Gate AFTER the first hydrate settles: the admin flag rides the JWT fetch
  // inside hydrate(), so gating on first paint would bounce a real admin to
  // the landing page on every hard refresh.
  useEffect(() => {
    if (readyGate && loggedIn && !isAdmin) onNavigate('/')
  }, [readyGate, loggedIn, isAdmin, onNavigate])

  useEffect(() => {
    if (!loggedIn || !readyGate || !isAdmin) return
    const controller = new AbortController()
    async function loadClaimsCount() {
      try {
        const { data, error } = await supabase.auth.getSession()
        if (error || !data.session) return
        const response = await fetch('/api/admin-creator-claims', {
          headers: { authorization: `Bearer ${data.session.access_token}` },
          signal: controller.signal,
          cache: 'no-store',
        })
        if (!response.ok) return
        const body: unknown = await response.json()
        if (!Array.isArray(body) || !body.every(isClaimCountRow)) return
        const waiting = body.filter(row => resolveClaimStatus(row) === 'unclaimed').length
        if (!controller.signal.aborted) setPendingClaimsCount(waiting)
      } catch {
        // Leave badge hidden if claims endpoint is unreachable.
      }
    }
    void loadClaimsCount()
    return () => controller.abort()
  }, [loggedIn, readyGate, isAdmin, claimsRefreshSeq])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      const target = event.target as HTMLElement | null
      if (target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable ||
        target.closest('[role="dialog"]')
      )) return
      event.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const tabs = useMemo(
    () => ADMIN_TABS.map(item => (
      item.key === 'claims' && pendingClaimsCount > 0
        ? { ...item, count: pendingClaimsCount }
        : item
    )),
    [pendingClaimsCount],
  )

  const handleGlobalSearchSubmit = useCallback((event: FormEvent) => {
    event.preventDefault()
    const next = globalQuery.trim()
    if (!next) return
    setUsersSeedQuery(prev => ({ q: next, seq: prev.seq + 1 }))
    setTab('users')
  }, [globalQuery])

  if (!loggedIn || !readyGate) return null
  if (!isAdmin) return null

  const shellChrome = (
    <AdminShellChrome
      tabs={tabs}
      activeTab={tab}
      onTabChange={setTab}
      searchValue={globalQuery}
      onSearchChange={setGlobalQuery}
      onSearchSubmit={handleGlobalSearchSubmit}
      searchInputRef={searchRef}
      user={currentUser}
      environmentLabel={envLabel}
    />
  )

  return (
    <div className="container yf-page form-page page-enter adm-page">
      {tab !== 'overview' && (
        <div className="adm-shell-band">
          {shellChrome}
        </div>
      )}
      <div id="admin-panel" role="tabpanel" aria-labelledby={`admin-tab-${tab}`}>
        {tab === 'overview' && (
          <AdminOverviewDashboard
            header={shellChrome}
            data={dashboard}
            windowDays={windowDays}
            onWindowChange={setWindowDays}
            onOpenAudit={() => setTab('audit')}
          />
        )}
        {tab === 'users' && <AdminPeople key={usersSeedQuery.seq} variant="full" initialQuery={usersSeedQuery.q} />}
        {tab === 'trips' && <AdminTripsTab />}
        {tab === 'invites' && <AdminInvitesTab />}
        {tab === 'content' && <AdminContentTab />}
        {tab === 'claims' && <AdminCreatorHandoffPanel onClaimsChanged={refreshClaimsCount} />}
        {tab === 'analytics' && <AdminAnalyticsTab />}
        {tab === 'audit' && <AdminAuditTab />}
      </div>
    </div>
  )
}
