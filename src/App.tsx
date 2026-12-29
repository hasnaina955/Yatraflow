// ============ YatraFlow app shell ============
// Hash-based routing so the built app works from any static host or file://.
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { InlineIcon } from './components/icons'
import { useInstallAction } from './components/useInstallAction'
import { createPortal } from 'react-dom'
import {
  BadgeCheck, Bell, Calculator, CircleHelp, Compass, Download, Import, Inbox, Link2, Mail, Menu, Moon, Plus,
  Settings, Sun, Tent, X,
} from 'lucide-react'
import { Analytics } from '@vercel/analytics/react'
import {
  browserNotifEnabled, browserNotifPermission, fireBrowserNotification,
  shouldBrowserNotify,
} from './lib/browserNotifications'
import type { Notification, Trip } from './data/types'
import { useDb, currentUser, privateUser, useUsers, useNotifications, useVisibleTripIds, usePublished, useSessionUserId, useIdentityGeneration, captureJoinRequestScope, canComment, roleOf, useSliceReads, logout, markAllNotificationsRead, tripById, joinViaInvite, reloadJoinedTrip, importTripPersisted, retryImportTrip, init, resumeSync, useCatalogueReady, useStoreReady, readSharedTrip, fetchTripByInviteCode, viewerIsMemberOf, collectUnclaimedCovers, completeNativeOAuthCallback, privacyDismissScope } from './store/store'
import type { InvitePreviewIdentity } from './lib/inviteLookup'
import { requestTripJoin } from './lib/joinRequests'
import { authNext } from './lib/authNext'
import { keepsTripList, type TripListReturn } from './lib/tripListReturn'
import { keepsExplore, type CreatorReturn, type ExploreReturn } from './lib/exploreReturn'
import { Avatar, BrandMark, ToastZone, useClickOutside, toast, usePhoneWidth } from './components/ui'
import { BottomNav } from './components/BottomNav'
import { PhoneAccountPopover, PhoneDrawer, PhoneTopHeader } from './components/PhoneChrome'
import { UniversalAdd } from './components/UniversalAdd'
import { OfflineTripPacksPage } from './pages/OfflineTripPacks'
import { isOnline, serverOnline, subscribeConnection } from './lib/tripPacks'
import { offlinePackOwner, subscribeBrowserStorage } from './lib/offlinePackOwner'
import { OfflineBanner } from './components/OfflineBanner'
import { PrivacyAcceptancePrompt } from './components/PrivacyAcceptancePrompt'
import { UpdateNotice } from './components/UpdateNotice'
import { PillNav } from './components/PillNav'
import { SharedTripPreview } from './components/SharedTripPreview'
import { decodeTripSnapshot } from './lib/snapshot'
import { analyticsBeforeSend } from './lib/analyticsPrivacy'
import { scrollBehavior } from './lib/motion'
import { usePresence } from './hooks/usePresence'
import { canonicalPath, isPrivateRoute, pageMeta, routeParts } from './lib/pageTitle'
import { PUBLIC_ORIGIN } from './lib/shareUrl'
import { CREATE_SEGMENT, CREATE_PATH, ROUTED_SEGMENTS, needsSignupForCreate, signupThenCreatePath, tripPanelKey } from './lib/routes'
import { extractGuideId, isPrivateTripId, isPublicGuideAddress, legacyTripRedirectPath } from './lib/guideAddress'
import { canPreviewCalcSearch, stashCalcPrefillFromSearch, prefillFromSearch, calcAuthPath } from './lib/calcPrefill'
import { normalizeInviteCode, inviteRoute } from './lib/inviteCode'
import {
  recipientInviteCopy, inviteConfirmCopy, expiredInviteCopy, alreadyMemberCopy,
  paidGuidePriceFor, invitesStopCount, inviteReadOnlyFacts,
} from './lib/inviteLandingCopy'
import { createFunnelOn } from './lib/featureFlags'
import { createPanelKey } from './lib/tripTemplates'
import { currentQuery, currentRoute, isReplacingRoute, navigate, onRouteChange, replaceRoute, settleLegacyHash } from './lib/router'
import { appLink, shouldHandleAppLink } from './lib/appLink'
import { App as CapApp } from '@capacitor/app'
import { isNative } from './lib/native'
import { supabaseSessionKey } from './lib/supabase'
import { captureUtm, claimFirstTouch } from './lib/utmCapture'
import { browserLocalStorage, storedSessionHint } from './lib/storedSession'
import { holdLandingForSession, signedInWebHomeRedirect } from './lib/signedInHome'
import { apkUpdateCheck, bootApkUpdates } from './lib/apkUpdateRuntime'
import { feedbackHref } from './lib/feedback'
import { FooterCrew } from './components/FooterCrew'
import { paintThemeColor, setTheme, useTheme } from './lib/theme'
import { closeOverlayLayer, hideSplash, registerAndroidBack, registerOAuthDeepLink, setNativeTheme } from './lib/appShell'
import { closeOpenAddMenu, tripScopeOf, useAddSnapshot } from './lib/universalAddStore'
import { tripIdOfRoute } from './lib/universalAdd'
import { showTabBar, signedInChromeLikely, tabBarHide } from './lib/phoneChrome'
import { useBodyLocked, useKeyboardUp } from './lib/useOverlaySignals'
import { sliceState, rowsView, type RowsView } from './lib/readState'
import { needsProfileLookup, profileLookupState, profileLookupBlocksRoute, type ProfileLookupState } from './lib/profileLookup'
import { StateBlock } from './components/page/StateBlock'
import { PageHeader } from './components/page/PageHeader'
import { Mascot } from './components/mascot/Mascot'
import { LandingPage } from './pages/Landing'
import { NativeHomePage, NativeHomeStartupPage } from './pages/NativeHome'
import {
  sharedSnapshotState, inviteGateState, gateMachine, dispatchGateEvent, setGateOwner, ownedBy, disposeGateMount,
  subscribeGateState, gateMachineVersion,
  type JoinResult,
  inviteDestination, inviteLoginNext, inviteSignupNext, invitePreview,
  joinMachine, joinAllowsNavigation, nextAttemptId,
  createAttemptOwner, retireAttemptOwner, attemptOwnerLive,
  type JoinEvent, type JoinPlan, type JoinAction, type AttemptOwner,
} from './lib/inviteGateStates'
// Route-level code splitting: the landing page and offline pack reader stay
// in the main chunk. The workspace and its map/editor subtree load on first visit.
const TripsListPage = lazy(() => import('./pages/TripsList').then(m => ({ default: m.TripsListPage })))
const TripWorkspace = lazy(() => import('./pages/TripWorkspace').then(m => ({ default: m.TripWorkspace })))
const TripCreatedPage = lazy(() => import('./pages/TripCreated').then(m => ({ default: m.TripCreatedPage })))
const ExplorePage = lazy(() => import('./pages/Explore').then(m => ({ default: m.ExplorePage })))
const AuthPage = lazy(() => import('./pages/Auth').then(m => ({ default: m.AuthPage })))
const CalcPreviewPage = lazy(() => import('./pages/CalcPreview').then(m => ({ default: m.CalcPreviewPage })))
const CreateTripPage = lazy(() => import('./pages/CreateTrip').then(m => ({ default: m.CreateTripPage })))
const PublicItineraryPage = lazy(() => import('./pages/PublicItinerary').then(m => ({ default: m.PublicItineraryPage })))
const ProfilePage = lazy(() => import('./pages/Profile').then(m => ({ default: m.ProfilePage })))
const PurchasesPage = lazy(() => import('./pages/Purchases').then(m => ({ default: m.PurchasesPage })))
const CreatorPage = lazy(() => import('./pages/CreatorPage').then(m => ({ default: m.CreatorPage })))
const CreatorRankingsPage = lazy(() => import('./pages/CreatorRankings').then(m => ({ default: m.CreatorRankingsPage })))
// Gated route: only shown in the nav when the account has creator mode on.
const CreatorHubPage = lazy(() => import('./pages/CreatorHubPage').then(m => ({ default: m.CreatorHubPage })))
// Profile links to the console for masteradmins. The page checks the JWT role.
const AdminPage = lazy(() => import('./pages/AdminPage').then(m => ({ default: m.AdminPage })))
const ClaimProfilePage = lazy(() => import('./pages/ClaimProfilePage').then(m => ({ default: m.ClaimProfilePage })))
const DMCAPage = lazy(() => import('./pages/DMCAPage').then(m => ({ default: m.DMCAPage })))
const PrivacyPage = lazy(() => import('./pages/PrivacyPage').then(m => ({ default: m.PrivacyPage })))
const TermsPage = lazy(() => import('./pages/TermsPage').then(m => ({ default: m.TermsPage })))
const RefundPage = lazy(() => import('./pages/RefundPage').then(m => ({ default: m.RefundPage })))
const ContactPage = lazy(() => import('./pages/ContactPage').then(m => ({ default: m.ContactPage })))
const ShippingPage = lazy(() => import('./pages/ShippingPage').then(m => ({ default: m.ShippingPage })))
const DeleteAccountPage = lazy(() => import('./pages/DeleteAccountPage').then(m => ({ default: m.DeleteAccountPage })))
const FaqPage = lazy(() => import('./pages/FaqPage').then(m => ({ default: m.FaqPage })))
const UpdatesPage = lazy(() => import('./pages/UpdatesPage').then(m => ({ default: m.UpdatesPage })))
const HowItWorksPage = lazy(() => import('./pages/HowItWorksPage').then(m => ({ default: m.HowItWorksPage })))
const AboutPage = lazy(() => import('./pages/AboutPage').then(m => ({ default: m.AboutPage })))
// The creator pitch page is public, so a DM or comment reply links it directly.
// It reads one session flag to pick the storefront CTA, so it waits for the
// hydrate like every other store-backed route.
const ForCreatorsPage = lazy(() => import('./pages/ForCreatorsPage').then(m => ({ default: m.ForCreatorsPage })))

/** Suspense fallback for the lazy routes - the same loading block the ready-gate shows. The `page-enter` root gives the block the shared entrance. The `route-fallback` root stays invisible for a short grace period. It also holds a page's height. A fast load then shows no loader and no footer jump. */
const lazyRouteFallback = <div className="container page-enter route-fallback"><StateBlock kind="loading" titleLevel="h2" art={<Mascot pose="loading" size={112} />} title="Loading…" /></div>

export { needsProfileLookup, profileLookupState, profileLookupBlocksRoute, type ProfileLookupState } from './lib/profileLookup'

/** Route segments that answer for a signed-out visitor. They stay reachable when
 *  the signed-in account's private read fails. */
const GUEST_ROUTE_SEGMENTS = new Set(['pub', 'creator', 'explore', 'creators', 'for-creators'])

/** Routes that are static copy: they read no store data, so they paint before
 *  the hydrate settles instead of showing the loading block. The build prerenders
 *  all eleven of them (scripts/prerender-static-pages.mjs), so the loader must not
 *  replace their text after boot. */
const STATIC_COPY_SEGMENTS = new Set(['faq', 'how-it-works', 'about', 'for-creators', 'updates', 'privacy', 'terms', 'refund', 'contact', 'shipping', 'delete-account'])

export function notificationPanelModel(
  sliceReads: Record<string, 'ok' | 'failed'>,
  notifications: Notification[],
  sessionUserId: string | null,
  visibleTripIds?: ReadonlySet<string>,
): { rows: Notification[]; view: RowsView } {
  const rows = sessionUserId
    ? notifications.filter(notification => notification.userId === sessionUserId
      && (!notification.tripId || !visibleTripIds || visibleTripIds.has(notification.tripId)))
      .sort((a, b) => b.at - a.at)
    : []
  // hydrate reads notifications by trip, so an account with no trips issues no
  // notifications read and the slice stays unreported. A trips verdict beside
  // that gap is the answer: no trips, so no trip notifications. Without a trips
  // verdict the read is still pending, and that stays "reading".
  const noTripScope = !('notifications' in sliceReads) && sliceState(sliceReads, 'trips') === 'ready'
  const read = noTripScope ? 'ready' : sliceState(sliceReads, 'notifications')
  return { rows, view: rowsView(read, rows.length) }
}

/** Re-issue the private profile read (#800 F1). A reload re-runs hydrate, but a
 *  reload is not what the notice promises: it reloads the whole app, loses the
 *  scroll position and any in-progress draft, and — worst — it re-reads the
 *  PUBLIC catalogue too, which is the read that already succeeded. `resumeSync`
 *  re-issues the same authorized reads under the same generation, so the retry
 *  actually reaches the read that failed.
 *
 *  The promise is returned so a caller can await the retry it triggered. */
export function retryProfileLookup(): Promise<void> {
  return import('./store/store')
    .then(store => store.resumeSync())
    .catch(() => { window.location.reload() })
}

export function ProfileLookupNotice({ state }: { state: ProfileLookupState }) {
  if (state === 'ready' || state === 'anonymous') return null
  if (state === 'reading') {
    return <StateBlock kind="loading" title="Loading your profile…" titleLevel="h2" />
  }
  if (state === 'failed') {
    return (
      <StateBlock
        kind="failed"
        title="Your profile could not load."
        titleLevel="h2"
        actions={<button className="btn btn-primary btn-sm" onClick={() => { void retryProfileLookup() }}>Try again</button>}
      />
    )
  }
  return (
    <StateBlock
      kind="empty"
      title="Your profile is not available."
      body="The profile read completed without a matching account."
      titleLevel="h2"
    />
  )
}

function ProfileLookupPage({ state }: { state: ProfileLookupState }) {
  return (
    <div className="container page-enter yf-page">
      <ProfileLookupNotice state={state} />
    </div>
  )
}

function SignedOutTripPage({ route, navigate }: { route: string; navigate: (to: string) => void }) {
  return (
    <div className="container page-enter yf-page">
      <StateBlock
        kind="empty"
        titleLevel="h1"
        title="Sign in to open this trip"
        actions={
          <button
            className="btn btn-primary"
            onClick={() => navigate(`/auth?next=${encodeURIComponent(authNext(route.split('?')[0]))}`)}
          >
            Sign in
          </button>
        }
      />
    </div>
  )
}

export function NotificationReadNotice({ view, onRetry }: { view: RowsView; onRetry: () => void }) {
  if (view === 'rows' || view === 'empty') return null
  if (view === 'reading') {
    return <StateBlock kind="loading" size="compact" title="Loading notifications…" />
  }
  if (view === 'failed') {
    return (
      <StateBlock
        kind="failed"
        size="compact"
        title="Couldn’t load notifications."
        actions={<button className="btn btn-primary btn-sm" onClick={onRetry}>Try again</button>}
      />
    )
  }
  return (
    <StateBlock
      kind="kept"
      size="compact"
      title="Refresh failed. The app shows your last notifications."
      actions={<button className="btn btn-primary btn-sm" onClick={onRetry}>Try again</button>}
    />
  )
}

export function NotificationPanelContent({
  model,
  showAll,
  onRetry,
  onOpenTrip,
}: {
  model: { rows: Notification[]; view: RowsView }
  showAll: boolean
  onRetry: () => void
  onOpenTrip: (tripId: string) => void
}) {
  const { rows, view } = model
  return (
    <div style={{ maxHeight: showAll ? 'min(60vh, calc(100vh - 150px))' : 320, overflowY: 'auto', overscrollBehavior: 'contain' }}>
      {view === 'empty' && (
        <p className="muted small" style={{ padding: 16, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Inbox size={14} aria-hidden />You’re all caught up
        </p>
      )}
      <NotificationReadNotice view={view} onRetry={onRetry} />
      {(showAll ? rows : rows.slice(0, 12)).map(notification => {
        const tripId = notification.tripId
        return (
          <div key={notification.id} className={`notif-item ${notification.read ? '' : 'unread'}`}>
            <span>{notification.text}</span>
            {tripId && <button className="btn btn-ghost btn-sm" onClick={() => { onOpenTrip(tripId) }}>View</button>}
          </div>
        )
      })}
    </div>
  )
}

// Keep one canonical owner outside the keyed page. A guide record can arrive
// after the route effect, or replace an old slug in the address bar. This slice
// lets the link follow that record without subscribing App to every publication.
function CanonicalLink({ route }: { route: string }) {
  const publications = usePublished()
  const parts = routeParts(route)
  const id = parts.length === 2
    ? parts[0] === 'trip' ? extractGuideId(parts[1]) : parts[0] === 'pub' ? parts[1] : null
    : null
  const publication = id ? publications.find(candidate => candidate.id === id) : undefined
  const canonicalTo = canonicalPath(parts, publication)
  useEffect(() => {
    const canonical = document.head.querySelector('link[rel="canonical"]')
    const ogUrl = document.head.querySelector('meta[property="og:url"]')
    if (canonicalTo !== null) {
      const link = canonical ?? document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'canonical' }))
      const address = `${PUBLIC_ORIGIN}${canonicalTo}`
      link.setAttribute('href', address)
      const meta = ogUrl ?? document.head.appendChild(document.createElement('meta'))
      meta.setAttribute('property', 'og:url')
      meta.setAttribute('content', address)
    } else {
      canonical?.remove()
      ogUrl?.remove()
    }
  }, [canonicalTo])
  return null
}

export default function App() {
  // Slice subscriptions: the shell re-renders only when profiles, the session
  // or notifications change - a trip edit no longer re-renders the entire
  // page tree through App.
  const users = useUsers()
  const sessionUserId = useSessionUserId()
  const notifications = useNotifications()
  const sliceReads = useSliceReads()
  const visibleTripIds = useVisibleTripIds()
  // Same semantics as currentUser(): the profile whose id matches sessionUserId.
  // Narrowed to the PRIVATE row, because the account menu below shows the signed-in
  // user's own email — which exists only there (#800).
  const me = useMemo(() => {
    const found = users.find(u => u.id === sessionUserId)
    return found && privateUser(found) ? found : null
  }, [users, sessionUserId])
  const profileState = profileLookupState(sessionUserId, !!me, sliceReads)
  const [utmReady, setUtmReady] = useState(false)
  useEffect(() => {
    if (!isNative) captureUtm(setUtmReady)
  }, [])
  useEffect(() => {
    if (!isNative && utmReady && me && sessionUserId) void claimFirstTouch(sessionUserId)
  }, [utmReady, me, sessionUserId])
  const notificationPanel = useMemo(
    () => notificationPanelModel(sliceReads, notifications, sessionUserId, visibleTripIds),
    [sliceReads, notifications, sessionUserId, visibleTripIds],
  )
  // The route lives in the address bar now (web): the initial state settles
  // any legacy hash address first — a bookmark from the hash era, a card
  // handler's `/#/pub/<id>` hand-off, a native share intent opened on web —
  // so the first render already renders the promoted route.
  const [route, setRoute] = useState(() => settleLegacyHash() ?? currentRoute())
  // Theme is shared (src/lib/theme.ts) so the web topnav toggle and the
  // Profile card in the Android shell stay in sync - setTheme applies the
  // DOM + persistence + status bar and notifies both render trees.
  const dark = useTheme()
  const [notifOpen, setNotifOpen] = useState(false)
  const notifPresence = usePresence(notifOpen, '--motion-fast')
  // #84: the panel capped at 12 with no way to reach older items - silently
  // lossy. "Show all" expands the list in place; it resets when the popover
  // closes so the bell always opens on the recent view.
  const [notifShowAll, setNotifShowAll] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuPresence = usePresence(menuOpen, '--motion-fast')
  const [mobileNav, setMobileNav] = useState(false)
  const [segment, target] = routeParts(route)
  const guideId = segment === 'trip' ? extractGuideId(target) : segment === 'pub' ? target : null
  const demand = guideId ? `guide:${guideId}` as const
    : STATIC_COPY_SEGMENTS.has(segment) || segment === 'auth' || segment === 'dmca' || (!segment && !isNative)
      ? 'session' : ['explore', 'creators', 'creator'].includes(segment) ? 'browse' : 'all'
  const catalogueReady = useCatalogueReady(demand)
  const ready = useStoreReady()
  // Two paths show the signed-out nav, and both are needed. With no stored session,
  // the reader is signed out for certain, so the items show at once. With a stored
  // session, the reader may be signed in. A reload would show the items before
  // hydrate reads the session, so they wait for `ready`, and then show only when no
  // user is signed in. The hint is read once at mount.
  const [storedSession] = useState(() => storedSessionHint(browserLocalStorage(), supabaseSessionKey ?? ''))
  const showSignedOutNav = storedSession === 'absent' || ready
  const signedInShell = signedInChromeLikely({
    hasProfile: !!me,
    sessionUserId,
    ready,
    storedSession,
  })
  // Row 27a: phone web (the shared 720px rule, lib/phoneChrome.ts) gets the
  // same bottom tab bar as native, with the universal Add in its centre slot.
  // Desktop web gets neither.
  const phoneWeb = usePhoneWidth() && !isNative
  const showPhoneChrome = phoneWeb && signedInShell
  const guestWeb = showSignedOutNav && !me && !sessionUserId && !isNative
  const guestPhone = guestWeb && phoneWeb
  // The footer's Start a trip scene is for signed-out visitors. It stays off pages
  // that already ask for one step: sign in, create, join and account deletion.
  const showFooterCrew = guestWeb && !['auth', CREATE_SEGMENT, 'join', 'delete-account'].includes(segment)
  const appInstall = useInstallAction()
  const guestMenuRef = useRef<HTMLDivElement>(null)
  const [phoneScrolled, setPhoneScrolled] = useState(false)
  const mobileNavBtnRef = useRef<HTMLButtonElement>(null)
  const phoneAvatarBtnRef = useRef<HTMLButtonElement>(null)
  const addSnapshot = useAddSnapshot()
  const bodyLocked = useBodyLocked()
  const keyboardUp = useKeyboardUp()
  const [notifRef, notifPopRef] = useClickOutside(() => setNotifOpen(false))
  const [menuRef, userMenuRef] = useClickOutside(() => setMenuOpen(false))
  // Both popovers portal to document.body: nested inside .topnav (which has
  // its own backdrop-filter), their backdrop blur would only sample the nav's
  // own interior - the page behind stayed sharp. Portaled panels need
  // position: fixed, so capture the trigger's viewport rect at open time.
  const [notifPos, setNotifPos] = useState({ top: 0, right: 0 })
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 })
  const syncNotifPos = () => {
    const el = notifRef.current
    if (el) {
      const r = el.getBoundingClientRect()
      const popW = Math.min(360, window.innerWidth * 0.92)
      const right = Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - popW - 8))
      setNotifPos({ top: r.bottom + 8, right })
    }
  }
  const syncMenuPos = () => {
    const el = menuRef.current
    if (el) { const r = el.getBoundingClientRect(); setMenuPos({ top: r.bottom + 8, right: window.innerWidth - r.right }) }
  }

  useEffect(() => {
    // One subscription for every route change: this module's navigate (one
    // pushState on the web), the browser's Back/Forward, and the native
    // shell's hash changes — the seam lives in lib/router.
    return onRouteChange((event?: Event) => {
      const nextRoute = currentRoute()
      // Fragment history belongs to the page's section links.
      if (event?.type === 'popstate' && nextRoute === route) return
      setRoute(nextRoute)
      setMobileNav(false)
      // A new page can interrupt a smooth scroll and inherit the old page's offset.
      if (!isReplacingRoute()) window.scrollTo({ top: 0, behavior: nextRoute === route ? scrollBehavior() : 'instant' })
    })
  }, [route])

  useEffect(() => {
    if (!showPhoneChrome) return
    const read = () => setPhoneScrolled(window.scrollY > 18)
    const frame = requestAnimationFrame(read)
    window.addEventListener('scroll', read, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', read)
    }
  }, [showPhoneChrome, route])

  // Boot the store once: subscribes to Supabase auth changes and hydrates the
  // session's data into the cache. Without this, `me` stays null forever and
  // every route falls through to the landing page. Idempotent inside the store.
  useEffect(() => {
    // On a copy page only an explicit inbox request needs the account lists.
    init(demand === 'session' && notifOpen ? 'all' : demand)
  }, [demand, notifOpen])

  // Apply the persisted theme to the document on first paint (the HTML ships
  // without data-theme). Changes go through setTheme(); this only seeds the
  // initial value so the app never flashes the wrong theme on boot.
  useEffect(() => {
    const root = document.documentElement
    if (root.dataset.theme !== (dark ? 'dark' : 'light')) {
      root.dataset.theme = dark ? 'dark' : 'light'
      paintThemeColor(dark)
      void setNativeTheme(dark)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Native shell boot: hide the launch splash once the store has hydrated
  // (the same ready-gate below flips) or after 2.5s worst case, and own the
  // Android back button (overlays close first, then hash history, then exit).
  useEffect(() => { void hideSplash() }, [])
  // Foreground resume: the OS froze the WebView while backgrounded, so the
  // realtime socket is dead without an event. One full re-hydrate refetches
  // notifications/trips and re-subscribes. Web needs nothing like this.
  useEffect(() => {
    if (!isNative) return
    const handle = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) { void resumeSync().catch(() => {}) }
    })
    return () => { handle.then(h => h.remove()).catch(() => {}) }
  }, [])
  // APK update checks: one automatic check at native startup, and one each time
  // the app returns to the foreground. The core rate-limits automatic checks to
  // one a day, so a resume inside that window costs no request, and a StrictMode
  // double mount cannot start two: the runtime boots once, and a second check
  // joins the request already in flight. Web mounts nothing.
  useEffect(() => {
    if (!isNative) return
    let live = true
    void bootApkUpdates()
      .then(() => { if (live) void apkUpdateCheck() })
      .catch(() => {})
    const handle = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void apkUpdateCheck()
    })
    return () => {
      live = false
      void handle.then(h => h.remove()).catch(() => {})
    }
  }, [])
  useEffect(() => {
    if (!isNative) return
    return registerOAuthDeepLink(url => {
      void completeNativeOAuthCallback(url).then(result => {
        if (!result.handled) return
        if (!result.ok) {
          toast(result.error ?? 'Google sign-in failed.', 'err')
          return
        }
        navigate(result.next ?? '/trips')
      })
    })
  }, [])
  useEffect(() => {
    const off = registerAndroidBack({
      closeOverlay: () => closeOverlayLayer(
        closeOpenAddMenu,
        mobileNav || notifOpen || menuOpen,
        () => { setMobileNav(false); setNotifOpen(false); setMenuOpen(false) },
      ),
    })
    return off
  }, [mobileNav, notifOpen, menuOpen])

  // Theme radiate via View Transitions - the real UI morphs in both themes.
  // Two hard-won rules make this flawless:
  //  1. Suppress backdrop-filter for the transition's lifetime: Chromium
  //     renders glass inside VT snapshots WITHOUT its backdrop, so any glass
  //     layer turns the captured page into a flat gray veil. Unblurred glass
  //     for ~600ms is imperceptible; the veil is not.
  //  2. Drive the clip-path from CSS keyframes selected by a class that is set
  //     BEFORE startViewTransition - the animation exists from the snapshot
  //     tree's first frame (no JS-attach gap → no pre-flash) and `fill: both`
  //     holds the end state until teardown (no end flash).
  // Dark → light: the new light view radiates OUT of the icon (slow → zap).
  // Light → dark: the old light view collapses INTO the icon (fast → settle).
  // The landing page runs continuous CSS animations (atmosphere blobs, route
  // line draw, ticker, odometer). A full-page View-Transition snapshots the DOM,
  // so all of that scenery visibly freezes for the ~700 ms the snapshot plays.
  // Swap instantly there - no radiate - keeping the homepage alive; the radiate
  // stays for the calmer in-app pages. (Also fixes the mobile eruption point,
  // which was only ever observed on the landing route.)
  function toggleTheme(e: MouseEvent<HTMLButtonElement>) {
    // Landing page: skip View Transition entirely to avoid freezing continuous CSS animations
    if (route === '/' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTheme(!dark); return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    const root = document.documentElement
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
    root.style.setProperty('--vt-x', `${x}px`)
    root.style.setProperty('--vt-y', `${y}px`)
    root.style.setProperty('--vt-r', `${radius}px`)
    const goingLight = dark
    root.classList.remove('vt-radiate-out', 'vt-radiate-in')
    root.classList.add(goingLight ? 'vt-radiate-out' : 'vt-radiate-in')
    root.classList.add('vt-active') // backdrop-filter suppression window
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> }
    }
    if (!doc.startViewTransition) { // old browsers: skip straight to the swap
      root.classList.remove('vt-radiate-out', 'vt-radiate-in', 'vt-active')
      setTheme(!dark); return
    }
    const vt = doc.startViewTransition(() => setTheme(!dark))
    vt.finished.finally(() => {
      root.classList.remove('vt-radiate-out', 'vt-radiate-in', 'vt-active')
      root.style.removeProperty('--vt-x'); root.style.removeProperty('--vt-y'); root.style.removeProperty('--vt-r')
    }).catch(() => { /* nothing to clean up further */ })
  }

  // Portaled panels sit at the end of <body>: without an explicit focus grab,
  // Tab from the trigger would skip the menu and wander into the page instead.
  useEffect(() => {
    if (notifOpen) notifPopRef.current?.focus({ preventScroll: true })
    if (menuOpen) userMenuRef.current?.focus({ preventScroll: true })
  }, [notifOpen, menuOpen, notifPopRef, userMenuRef])

  // On close, hand focus back to the trigger so keyboard users aren't stranded
  // at the end of <body> (the close paths are Escape, outside-click and the
  // menu items themselves - all leave the trigger as the right landing spot).
  const prevNotifOpen = useRef(false)
  const prevMenuOpen = useRef(false)
  useEffect(() => {
    if (prevNotifOpen.current && !notifOpen) {
      ;(notifRef.current ?? mobileNavBtnRef.current)?.focus({ preventScroll: true })
      setNotifShowAll(false)
    }
    prevNotifOpen.current = notifOpen
    if (prevMenuOpen.current && !menuOpen && !showPhoneChrome) menuRef.current?.focus({ preventScroll: true })
    prevMenuOpen.current = menuOpen
  }, [notifOpen, menuOpen, notifRef, menuRef, showPhoneChrome])

  // This menu is a disclosure. Tabbing into the page, tapping away or
  // switching to the full navigation must close it.
  useEffect(() => {
    if (!mobileNav || !guestWeb) return
    const outside = (event: Event) => {
      if (!(event.target instanceof Node)) return
      if (mobileNavBtnRef.current?.contains(event.target) || guestMenuRef.current?.contains(event.target)) return
      setMobileNav(false)
    }
    const desktop = window.matchMedia('(min-width: 861px)')
    const close = () => setMobileNav(false)
    if (mobileNavBtnRef.current?.matches(':focus-visible')) {
      guestMenuRef.current?.querySelector('a')?.focus({ preventScroll: true })
    }
    desktop.addEventListener?.('change', close)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      desktop.removeEventListener?.('change', close)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [mobileNav, guestWeb])

  // Escape closes any open popover (UI audit F-10) - outside-click alone
  // leaves keyboard users stranded.
  useEffect(() => {
    if (!mobileNav && !notifOpen && !menuOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (mobileNav && guestWeb) mobileNavBtnRef.current?.focus({ preventScroll: true })
      setMobileNav(false); setNotifOpen(false); setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileNav, notifOpen, menuOpen, guestWeb])

  // route shapes: /, /auth, /trips, /new, /trip/:id, /explore, /pub/:slug, /creator/:id, /creator-hub, /join/:code, /invite/:tripId (legacy), /admin, /share/<payload>, /profile
  // Query strings (e.g. /auth?mode=signup) ride on parts[0]; strip them so the
  // segment still matches the switch. Pages read their own params from the
  // address via lib/router's currentQuery().
  const parts = routeParts(route)
  // Keep one return address in memory, separate from browser history and
  // persisted preferences. Never carry a private search between sessions.
  const listSession = `${useIdentityGeneration()}:${sessionUserId}`
  const [listReturn, setListReturn] = useState<TripListReturn | null>(null)
  if (listReturn && !keepsTripList(listReturn, listSession, parts)) setListReturn(null)
  function rememberTrip(saved: Omit<TripListReturn, 'session'>) {
    setListReturn({ ...saved, session: listSession })
  }
  const [exploreReturn, setExploreReturn] = useState<ExploreReturn | null>(null)
  // Explore replaces its filters without notifying the shell. The address
  // bar holds the latest query, even if a native hash event is still pending.
  if (exploreReturn && !keepsExplore(exploreReturn, listSession, currentRoute())) setExploreReturn(null)
  function rememberGuide(saved: Omit<ExploreReturn, 'session'>) {
    setExploreReturn({ ...saved, session: listSession })
  }
  const [creatorReturn, setCreatorReturn] = useState<CreatorReturn | null>(null)
  if (creatorReturn && !keepsExplore(creatorReturn, listSession, currentRoute())) setCreatorReturn(null)
  function rememberCreatorGuide(saved: Omit<CreatorReturn, 'session'>) {
    setCreatorReturn({ ...saved, session: listSession })
  }
  function navigateFromGuide(to: string) {
    navigate(to === '/explore' && exploreReturn ? exploreReturn.from : to)
  }
  // A guided step and the one-time template input change the address while
  // keeping the live form mounted (createPanelKey). In-trip tab switches share
  // one trip panel key (tripPanelKey) so switching tabs keeps the workspace
  // mounted. Other query values still identify a new page.
  const routePanelKey = parts[0] === CREATE_SEGMENT
    ? createPanelKey(route, createFunnelOn('guided'))
    : tripPanelKey(route)

  // One title per route. `index.html` carries a single static title, so every
  // route shared it: four open tabs all read the same thing, and a bookmark of
  // one itinerary was indistinguishable from a bookmark of the site. Routes
  // Whose name lives in the store (`/trip/…`, `/pub/…`, `/creator/…`) get a
  // generic title here and are refined by the page that already holds the
  // record - App deliberately slices its subscriptions, and reading the trips
  // table just to label a tab would undo that.
  // The same title feeds the route-change live region below: without it a
  // screen-reader user crossing routes hears nothing (no focus move happens
  // on navigation, and the new page's headings are not announced on their
  // own), so the title is the cheapest honest announcement of "where you
  // are now". Reviewed 2026-09-23 (entry-path interface review, finding 3).
  const [routeAnnounce, setRouteAnnounce] = useState('')
  useEffect(() => {
    const meta = pageMeta(routeParts(route))
    document.title = meta.title
    setRouteAnnounce(meta.title)
    // A page that carries its own description swaps it in; every other route
    // restores the site description index.html ships, kept on the element the
    // first time a page overrides it.
    const tag = document.querySelector('meta[name="description"]')
    if (tag) {
      const original = tag.getAttribute('data-site-description')
      if (meta.description) {
        if (original === null) tag.setAttribute('data-site-description', tag.getAttribute('content') ?? '')
        tag.setAttribute('content', meta.description)
      } else if (original !== null) {
        tag.setAttribute('content', original)
      }
    }
    // Private pages are noindex. The server sends the same header for these paths
    // (vercel.json), so a crawler that does not run script sees it too.
    const robotsTag = document.querySelector('meta[name="robots"]')
    if (isPrivateRoute(routeParts(route))) {
      const robots = robotsTag ?? document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'robots' }))
      robots.setAttribute('content', routeParts(route)[0] === 'claim' ? 'noindex, nofollow, noarchive' : 'noindex')
    } else {
      robotsTag?.remove()
    }
  }, [route])

  let page: React.ReactNode

  // Before the first hydrate settles, every "empty" is a lie: a deep link to
  // #/trip/... used to flash Landing, "No trips yet" rendered before data, and
  // invite links showed "broken" mid-load. One gate at the router fixes all
  // three - auth and share links don't read the cache, so they stay live.
  // The landing route stays live too: LandingPage (and the Plan Bench inside
  // it) never reads the store, and route "/" renders LandingPage after the
  // gate regardless of who is signed in - so rendering it immediately shows
  // exactly what the post-gate frame would be, instead of a spinner that
  // swaps to the full page (the landing load shift, Lighthouse CLS 0.997).

  // A signed-out visitor who opens the create route goes to signup and comes
  // back to it once the account exists. This route used to render the landing
  // page, which was a silent dead end (#1140): the Plan Bench CTA and the hero
  // CTA both looked alive, and the trip prefill the bench had just stashed was
  // never read, because the create page never mounted. The address is replaced
  // rather than pushed, so Back does not bounce off the same redirect twice.
  //
  // The call waits for `ready`: the session is restored asynchronously, so
  // until the hydrate settles every signed-in visitor still reads as signed
  // out, and redirecting then threw a reloading user with a valid session onto
  // the signup form. `needsSignupForCreate` owns that gate.
  const calcPreviewArrival = ready && sessionUserId === null && parts[0] === CREATE_SEGMENT && canPreviewCalcSearch(currentQuery().toString())
  const signedOutCreate = needsSignupForCreate(ready, sessionUserId, parts[0]) && !calcPreviewArrival
  const previewPrefill = prefillFromSearch(currentQuery().toString())
  const inviteTarget = parts[0] === 'join' || parts[0] === 'invite' ? parts[1] : undefined
  const loginPath = inviteTarget ? inviteLoginNext(inviteTarget, parts[0] === 'invite') : '/auth'
  const signupPath = inviteTarget ? inviteSignupNext(inviteTarget, parts[0] === 'invite') : '/auth?mode=signup'
  const previewLoginPath = previewPrefill?.calc ? calcAuthPath(previewPrefill, 'login') : '/auth'
  const previewSignupPath = previewPrefill?.calc ? calcAuthPath(previewPrefill, 'signup') : signupThenCreatePath()
  function handlePreviewAuthClick(event: MouseEvent<HTMLAnchorElement>) {
    if (!calcPreviewArrival) return
    if (!shouldHandleAppLink(event, event.currentTarget.target, event.currentTarget.hasAttribute('download'))) return
    stashCalcPrefillFromSearch(currentQuery().toString())
  }
  useEffect(() => {
    if (!signedOutCreate) return
    // A calculator CTA carries the visitor's estimate in the query; keep it
    // for the create form before the redirect drops the address.
    stashCalcPrefillFromSearch(currentQuery().toString())
    replaceRoute(signupThenCreatePath())
    // The shell's route state must follow the address just replaced, and the
    // router's change subscription cannot help: replaceRoute fires no listener
    // on purpose, so a page's own view preference cannot re-run the shell.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoute(currentRoute())
  }, [signedOutCreate])

  // Legacy `/trip/<uuid>[/<tab>]` workspace URLs move to `/mytrips/<uuid>[/<tab>]`.
  const legacyTripRedirect = legacyTripRedirectPath(
    route.split('?')[0].split('#')[0],
    route.includes('?') ? route.slice(route.indexOf('?')) : '',
  )
  useEffect(() => {
    if (!legacyTripRedirect) return
    replaceRoute(legacyTripRedirect)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoute(currentRoute())
  }, [legacyTripRedirect])

  // #673: a signed-in reader opening `/` on the website goes straight to their
  // trips. The address is replaced, so Back never bounces through `/`.
  const signedInHomeRedirect = signedInWebHomeRedirect({ native: isNative, bareRoute: !segment, signedIn: !!me })
  useEffect(() => {
    if (!signedInHomeRedirect) return
    replaceRoute(signedInHomeRedirect)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoute(currentRoute())
  }, [signedInHomeRedirect])

  // Splash hides on the same ready flip (or 2.5s worst case) so the launch
  // image never lingers behind the loading block.
  useEffect(() => {
    if (!ready) { const t = setTimeout(() => void hideSplash(), 2500); return () => clearTimeout(t) }
    void hideSplash()
  }, [ready])
  // Collect any share-link cover still pointing at someone else's host. Taking
  // ownership at publish time is a write-path fix, so rows published before it
  // shipped — and any publish whose copy failed, which keeps the third-party URL
  // by design — would otherwise keep pointing at Wikimedia forever. Idempotent:
  // with nothing to collect it reads the cache and returns.
  useEffect(() => {
    if (!ready || !sessionUserId || !catalogueReady || demand !== 'all') return
    void collectUnclaimedCovers().catch(() => {})
  }, [ready, sessionUserId, catalogueReady, demand])
  // Same filter+sort as notificationsFor(), but derived from the subscribed
  // notifications slice so the bell stays live without a full-cache subscription.
  const notifs = notificationPanel.rows
  const unread = notifs.filter(n => !n.read).length
  function retryNotifications() { void resumeSync() }
  const notifPopover = me && notifPresence.mounted ? createPortal(
    <div
      className={`notif-pop popover${notifPresence.leaving ? ' is-closing' : ''}`}
      id="notif-pop"
      ref={notifPopRef}
      tabIndex={-1}
      aria-hidden={notifPresence.leaving || undefined}
      inert={notifPresence.leaving || undefined}
      data-phone-notif={showPhoneChrome ? 'true' : undefined}
      style={{ top: notifPos.top, right: notifPos.right }}
    >
      <div className="row-between" style={{ padding: '10px 14px', borderBottom: '1px solid var(--line)' }}>
        <b>Notifications</b>
        {unread > 0 && <button className="btn btn-ghost btn-sm" onClick={() => markAllNotificationsRead(me.id)}>Mark all read</button>}
      </div>
      <NotificationPanelContent
        model={notificationPanel}
        showAll={notifShowAll}
        onRetry={retryNotifications}
        onOpenTrip={tripId => { setNotifOpen(false); navigate(`/mytrips/${tripId}`) }}
      />
      {/* #84: the old panel truncated at 12 with no recovery path.
          Honest count + in-place expansion; the list is already
          fully loaded in the store, so this is pure disclosure. */}
      {notifs.length > 12 && (
        <button className="notif-showall" onClick={() => setNotifShowAll(v => !v)}>
          {notifShowAll ? 'Show recent only' : `Show all ${notifs.length} notifications`}
        </button>
      )}
    </div>,
    document.body,
  ) : null
  const notificationBell = me ? (
    <div style={{ position: 'relative' }} ref={notifRef}>
      <button className="icon-btn" onClick={() => { syncNotifPos(); setNotifOpen(o => !o) }} aria-label={`Notifications (${unread} unread)`} aria-expanded={notifOpen} aria-controls="notif-pop">
        <Bell size={18} aria-hidden />{unread > 0 && <span className="notif-badge">{unread}</span>}
      </button>
    </div>
  ) : null

  const online = useSyncExternalStore(subscribeConnection, isOnline, serverOnline)
  const localPackOwner = useSyncExternalStore(subscribeBrowserStorage, () => offlinePackOwner(browserLocalStorage(), supabaseSessionKey), () => null)
  const packOwner = online ? sessionUserId : localPackOwner
  const bareRoute = parts[0] === undefined || parts[0] === ''
  // #673: with a stored session, `/` waits for hydrate rather than flash the
  // landing at a reader who is about to be sent to /trips.
  const holdLanding = holdLandingForSession({ native: isNative, bareRoute, ready, storedSession })
  const showOfflinePack = packOwner && !isNative && (
    (parts[0] === 'trips' && parts[1] === 'offline')
    || (!online && (bareRoute || parts[0] === 'trips'))
  )
  // The web paints its landing instantly while the store hydrates (no spinner
  // in front of the marketing home). The shell never shows that page - not
  // even as a flash before hydration completes: a signed-in user opening the
  // app must see the loading block (under the splash), then their app home -
  // never the website's home. That ready-gate exclusion used to be
  // unconditional, so every launch flashed the marketing landing + its
  // website chrome before NativeHome arrived.
  if (parts[0] === 'claim' && /^\/claim\/?$/.test(route.split('?')[0].split('#')[0])) {
    page = <Suspense fallback={lazyRouteFallback}><ClaimProfilePage /></Suspense>
  } else if (showOfflinePack) {
    page = <OfflineTripPacksPage key={packOwner} ownerId={packOwner} tripId={parts[2]} online={online} />
  } else if ((ready || !online) && !packOwner && parts[0] === 'trips' && parts[1] === 'offline') {
    page = <OfflineTripPacksPage online={online} />
  } else if (!ready && parts[0] !== 'auth' && parts[0] !== 'share' && !STATIC_COPY_SEGMENTS.has(parts[0] ?? '') && (!bareRoute || isNative || holdLanding)) {
    if (isNative && bareRoute) page = <NativeHomeStartupPage />
    else page = lazyRouteFallback
  } else if (!catalogueReady && parts[0] !== 'share') {
    page = lazyRouteFallback
  } else if (parts[0] === 'share' && parts[1]) {
    page = <SharedTripPage key={parts[1]} payload={parts[1]} onNavigate={navigate} />
  } else if (parts[0] === 'join' && parts[1]) {
    page = <InviteGate codeOrTripId={parts[1]} onNavigate={navigate} />
  } else if (parts[0] === 'invite' && parts[1]) {
    // Legacy UUID links (#/invite/<tripId>) from before invite codes shipped.
    // Keep working: the gate accepts a raw trip id too.
    page = <InviteGate codeOrTripId={parts[1]} onNavigate={navigate} />
  } else if (parts[0] === 'faq') {
    // Static copy: it answers for signed-out visitors and signed-in ones, so it
    // sits pre-switch beside share/join/invite.
    page = <Suspense fallback={lazyRouteFallback}><FaqPage /></Suspense>
  } else if (parts[0] === 'how-it-works') {
    page = <Suspense fallback={lazyRouteFallback}><HowItWorksPage /></Suspense>
  } else if (parts[0] === 'updates') {
    // Static copy: it reads no store data, so it answers for signed-out visitors too.
    page = <Suspense fallback={lazyRouteFallback}><UpdatesPage /></Suspense>
  } else if (parts[0] === 'dmca') {
    // A policy page answers for signed-out visitors too, so it sits pre-switch
    // beside share/join/invite rather than inside the signed-in switch.
    page = <Suspense fallback={lazyRouteFallback}><DMCAPage /></Suspense>
  } else if (parts[0] === 'privacy') {
    // The privacy policy answers for signed-out visitors too, so it sits pre-switch.
    page = <Suspense fallback={lazyRouteFallback}><PrivacyPage /></Suspense>
  } else if (parts[0] === 'terms') {
    // The legal pages answer for signed-out visitors too, so they sit pre-switch.
    page = <Suspense fallback={lazyRouteFallback}><TermsPage /></Suspense>
  } else if (parts[0] === 'refund') {
    page = <Suspense fallback={lazyRouteFallback}><RefundPage /></Suspense>
  } else if (parts[0] === 'contact') {
    page = <Suspense fallback={lazyRouteFallback}><ContactPage /></Suspense>
  } else if (parts[0] === 'shipping') {
    page = <Suspense fallback={lazyRouteFallback}><ShippingPage /></Suspense>
  } else if (parts[0] === 'delete-account') {
    page = <Suspense fallback={lazyRouteFallback}><DeleteAccountPage /></Suspense>
  } else if (parts[0] === 'about') {
    // The story page is marketing copy for a visitor who has not signed up, so
    // it sits beside dmca, pre-switch, and answers for both audiences.
    page = <Suspense fallback={lazyRouteFallback}><AboutPage /></Suspense>
  } else if (!me) {
    // public pages stay accessible logged-out; everything else funnels to auth/landing
    if (parts[0] === 'pub' && parts[1]) page = <Suspense fallback={lazyRouteFallback}><PublicItineraryPage key={parts[1]} slug={parts[1]} onNavigate={navigateFromGuide} creatorBack={creatorReturn?.from} /></Suspense>
    else if (parts[0] === 'trip' && parts[1] && isPublicGuideAddress(parts[1])) {
      const pubId = extractGuideId(parts[1])!
      page = <Suspense fallback={lazyRouteFallback}><PublicItineraryPage key={pubId} slug={pubId} onNavigate={navigateFromGuide} creatorBack={creatorReturn?.from} /></Suspense>
    }
    else if (parts[0] === 'creator' && parts[1]) page = <Suspense fallback={lazyRouteFallback}><CreatorPage key={listSession} initial={creatorReturn} onOpenGuide={rememberCreatorGuide} creatorId={parts[1]} onNavigate={navigate} /></Suspense>
    else if (parts[0] === 'explore') page = <Suspense fallback={lazyRouteFallback}><ExplorePage key={listSession} onNavigate={navigate} initial={exploreReturn} onOpenGuide={rememberGuide} /></Suspense>
    else if (parts[0] === 'creators' && parts[1]) page = <Suspense fallback={lazyRouteFallback}><CreatorPage key={listSession} initial={creatorReturn} onOpenGuide={rememberCreatorGuide} creatorId={parts[1]} onNavigate={navigate} /></Suspense>
    else if (parts[0] === 'creators') page = <Suspense fallback={lazyRouteFallback}><CreatorRankingsPage /></Suspense>
    // A creator's DM answer must open for a signed-out reader, so this page
    // sits beside explore rather than inside the signed-in switch.
    else if (parts[0] === 'for-creators') page = <Suspense fallback={lazyRouteFallback}><ForCreatorsPage /></Suspense>
    else if (parts[0] === 'auth' && !sessionUserId) page = <Suspense fallback={lazyRouteFallback}><AuthPage onNavigate={navigate} /></Suspense>
    else if (profileLookupBlocksRoute(sessionUserId, !!me, profileState, bareRoute, isNative)) page = <ProfileLookupPage state={profileState} />
    else if ((parts[0] === 'mytrips' && parts[1]) || (parts[0] === 'trip' && parts[1] && isPrivateTripId(parts[1]))) page = <SignedOutTripPage route={route} navigate={navigate} />
    // Signed-out calculator arrivals with a known slug see a client-only preview
    // before signup (Wave 2 D1). Unknown slugs fail closed to signup above.
    else if (parts[0] === CREATE_SEGMENT && !sessionUserId) {
      page = calcPreviewArrival
        ? <Suspense fallback={lazyRouteFallback}><CalcPreviewPage onNavigate={navigate} /></Suspense>
        : lazyRouteFallback
    }
    else page = <LandingPage onNavigate={navigate} />
  } else if (!GUEST_ROUTE_SEGMENTS.has(parts[0] ?? '')
    && !(parts[0] === 'trip' && isPublicGuideAddress(parts[1]))
    && profileLookupBlocksRoute(sessionUserId, !!me, profileState, bareRoute, isNative)) {
    // A failed private read KEEPS the account's row — it is not silently
    // downgraded to a public card — so `me` is non-null and this branch runs. The
    // notice and its Try again must still be reachable here; a gate consulted only
    // inside the `!me` branch above could never see this case. Guest-accessible
    // segments stay reachable, exactly as they do for an account with no row.
    page = <ProfileLookupPage state={profileState} />
  } else {
    const head = parts[0]
    switch (!head || ROUTED_SEGMENTS.includes(head) ? head : null) {
      case undefined:
      case '':
        // In the installed app the marketing landing is the wrong front
        // door - a signed-in user wants their trips, not a sales pitch.
        // The shell gets a task-first home. On the website a signed-in
        // reader is sent on to /trips (#673; the effect above), so this
        // render shows the loading block for that one frame. Signed-out
        // visitors and search engines keep the landing (SEO, first-time
        // visitors, the Plan Bench calculator).
        page = isNative && me
          ? <NativeHomePage me={me} onNavigate={navigate} bell={notificationBell} />
          : signedInHomeRedirect ? lazyRouteFallback : <LandingPage onNavigate={navigate} />
        break
      case 'trips':
        page = <Suspense fallback={lazyRouteFallback}><TripsListPage key={listSession} onNavigate={navigate} initial={listReturn} onOpenTrip={rememberTrip} /></Suspense>
        break
      case CREATE_SEGMENT:
        page = <Suspense fallback={lazyRouteFallback}><CreateTripPage onNavigate={navigate} /></Suspense>
        break
      case 'created':
        page = <Suspense fallback={lazyRouteFallback}><TripCreatedPage tripId={parts[1] ?? ''} onNavigate={navigate} /></Suspense>
        break
      case 'mytrips':
        page = parts[1]
          ? <Suspense fallback={lazyRouteFallback}><TripWorkspace tripId={parts[1]} initialTab={parts[2]} route={route} onNavigate={navigate} /></Suspense>
          : <Suspense fallback={lazyRouteFallback}><TripsListPage key={listSession} onNavigate={navigate} initial={listReturn} onOpenTrip={rememberTrip} /></Suspense>
        break
      case 'trip': {
        const target = parts[1] ?? ''
        const pubId = extractGuideId(target)
        if (pubId) {
          page = <Suspense fallback={lazyRouteFallback}><PublicItineraryPage key={pubId} slug={pubId} onNavigate={navigateFromGuide} creatorBack={creatorReturn?.from} /></Suspense>
        } else if (isPrivateTripId(target)) {
          page = <Suspense fallback={lazyRouteFallback}><TripWorkspace tripId={target} initialTab={parts[2]} route={route} onNavigate={navigate} /></Suspense>
        } else {
          page = isNative && me ? <NativeHomePage me={me} onNavigate={navigate} bell={notificationBell} /> : <LandingPage onNavigate={navigate} />
        }
        break
      }
      case 'explore':
        page = <Suspense fallback={lazyRouteFallback}><ExplorePage key={listSession} onNavigate={navigate} initial={exploreReturn} onOpenGuide={rememberGuide} /></Suspense>
        break
      case 'creators':
        page = parts[1]
          ? <Suspense fallback={lazyRouteFallback}><CreatorPage key={listSession} initial={creatorReturn} onOpenGuide={rememberCreatorGuide} creatorId={parts[1]} onNavigate={navigate} /></Suspense>
          : <Suspense fallback={lazyRouteFallback}><CreatorRankingsPage /></Suspense>
        break
      case 'for-creators':
        page = <Suspense fallback={lazyRouteFallback}><ForCreatorsPage /></Suspense>
        break
      case 'pub':
        page = <Suspense fallback={lazyRouteFallback}><PublicItineraryPage key={parts[1]} slug={parts[1] ?? ''} onNavigate={navigateFromGuide} creatorBack={creatorReturn?.from} /></Suspense>
        break
      case 'creator':
        page = <Suspense fallback={lazyRouteFallback}><CreatorPage key={listSession} initial={creatorReturn} onOpenGuide={rememberCreatorGuide} creatorId={parts[1] ?? ''} onNavigate={navigate} /></Suspense>
        break
      case 'profile':
        page = <Suspense fallback={lazyRouteFallback}><ProfilePage onNavigate={navigate} /></Suspense>
        break
      // I-20: the buyer's shelf. Reached from My trips (and from the unlock
      // moment's own copy); deliberately its own route so it can be bookmarked
      // and titled, rather than a third view inside the trip list.
      case 'purchases':
        page = <Suspense fallback={lazyRouteFallback}><PurchasesPage onNavigate={navigate} /></Suspense>
        break
      case 'creator-hub':
        page = <Suspense fallback={lazyRouteFallback}><CreatorHubPage key={listSession} onNavigate={navigate} /></Suspense>
        break
      case 'auth':
        // A logged-in user landing on /auth (e.g. right after the invite
        // round-trip's login submit) used to fall to `default:` → Landing,
        // and AuthPage - whose me-effect performs the post-login redirect -
        // never mounted, stranding the user on the landing page with the
        // invite lost. Mount it; the effect sends them on to `next` (or /trips).
        page = <Suspense fallback={lazyRouteFallback}><AuthPage onNavigate={navigate} /></Suspense>
        break
      // AdminPage still checks the role for direct visits to this route.
      case 'admin':
        page = <Suspense fallback={lazyRouteFallback}><AdminPage onNavigate={navigate} /></Suspense>
        break
      default:
        // Shell parity: an unknown deep link in the installed app must not
        // drop a signed-in user onto the marketing landing (website chrome
        // reads as "the app came back as a website"). The bottom nav's Home
        // is the honest fallback; the web keeps the landing for its SEO job.
        page = isNative && me ? <NativeHomePage me={me} onNavigate={navigate} bell={notificationBell} /> : <LandingPage onNavigate={navigate} />
    }
  }

  // #1064: the universal Add control, drawn in the native BottomNav centre slot.
  // On the full-screen Map (phone web and the native shell) the bar hides, so
  // the slot hides with it (out of the tab order); the pill below draws the
  // Map's round Add instead. The web menu tray hides it too, as it hid the old pill.
  const mapFullscreen = (phoneWeb || isNative) && !!tripScopeOf(addSnapshot, tripIdOfRoute(route))?.mapFullscreen
  const tabBar = showTabBar({ native: isNative, phoneWidth: phoneWeb, signedIn: signedInShell })
  const noBarFade = (parts[0] === 'mytrips' && parts[2] === 'map') || (bareRoute && !isNative) || parts[0] === 'pub' || (parts[0] === 'trip' && isPublicGuideAddress(parts[1]))
  const barHide = tabBarHide({ native: isNative, mapFullscreen, overlayOpen: bodyLocked || mobileNav, keyboardOpen: keyboardUp })
  const addSlot = <UniversalAdd variant="nav" route={route} signedIn onNavigate={navigate} appOverlay={notifOpen || menuOpen || mobileNav || mapFullscreen} />

  // ---- Browser push (local Notification API, no service worker) ----
  // In-app bell is the source of truth; this effect mirrors NEW unread rows
  // for the session user to the OS level when the tab is in the background.
  // Guards: user opted in (Profile toggle) + permission granted + per-id
  // dedupe + read-flag + unfocused tab. Own local writes land in the slice
  // too, but they arrive while the tab is focused, so shouldBrowserNotify()
  // already filters them - no echo-suppression map needed here.
  const seenNotifIds = useRef<Set<string>>(new Set())
  // A fresh login must not replay the whole inbox as OS pings: seed the seen
  // set with whatever is already in the slice on first run / account switch.
  const notifSeedUser = useRef<string | null>(null)
  useEffect(() => {
    if (!sessionUserId) { notifSeedUser.current = null; return }
    if (notifSeedUser.current !== sessionUserId) {
      notifSeedUser.current = sessionUserId
      seenNotifIds.current = new Set(notifs.map(n => n.id))
      return
    }
    if (!browserNotifEnabled()) return
    if (browserNotifPermission() !== 'granted') return
    for (const n of notifs) {
      if (shouldBrowserNotify(n, sessionUserId, seenNotifIds.current, document.hasFocus())) {
        seenNotifIds.current.add(n.id)
        fireBrowserNotification('YatraFlow', n.text)
      } else {
        // Read elsewhere / already seen: record so a later unread flip of the
        // same row can't re-ping.
        seenNotifIds.current.add(n.id)
      }
    }
  }, [notifs, sessionUserId])

  const loginLink = (
    <a className={guestWeb ? 'guest-login' : 'btn btn-outline btn-sm'} {...appLink(calcPreviewArrival ? previewLoginPath : loginPath)} onClickCapture={handlePreviewAuthClick}>
      Log in
    </a>
  )

  return (
    <div className="app-shell">
      <CanonicalLink route={route} />
      {/* Skip link (F-08): href="#main" would fight the hash router, so we
          preventDefault and focus <main> programmatically instead. */}
      <a className="skip-link" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus() }}>Skip to main content</a>
      {/* The topnav is the website's chrome. The signed-in Android shell hides
          it entirely - its controls (theme, notifications, account, feedback,
          creator hub, logout) relocate to the Profile page, reachable from the
          bottom nav. Signed-out users (login entry) and the web keep it. */}
      {(!isNative || !signedInShell) && (
      <nav
        className="topnav"
        aria-label="Site header"
        data-guest={guestWeb || undefined}
        data-phone-chrome={showPhoneChrome ? 'true' : undefined}
        data-scrolled={showPhoneChrome && phoneScrolled ? 'true' : undefined}
      >
        {showPhoneChrome ? (
          <PhoneTopHeader
            me={me}
            unread={unread}
            drawerOpen={mobileNav}
            popoverOpen={menuOpen}
            onToggleDrawer={() => { setMenuOpen(false); setMobileNav(o => !o) }}
            onTogglePopover={() => { setMobileNav(false); setMenuOpen(o => !o) }}
            menuBtnRef={mobileNavBtnRef}
            avatarBtnRef={phoneAvatarBtnRef}
          />
        ) : (
        <div className="container topnav-inner">
          <a className="brand" {...appLink('/')} aria-label="YatraFlow home">
            <BrandMark size={32} />
            <span>Yatra<b style={{ color: 'var(--teal)' }}>Flow</b></span>
          </a>
          <PillNav activeKey={route} className="nav-links" aria-label="Primary">
            {me && <>
              <a className={`nav-link ${route === '/trips' ? 'active' : ''}`} data-pill-key="/trips" {...appLink('/trips')}>My trips</a>
              <a className={`nav-link ${route === CREATE_PATH ? 'active' : ''}`} data-pill-key={CREATE_PATH} {...appLink(CREATE_PATH)}>Plan a trip</a>
            </>}
            <a className={`nav-link ${route === '/explore' ? 'active' : ''}`} data-pill-key="/explore" {...appLink('/explore')}>Explore</a>
            {/* Signed-out web only. showSignedOutNav decides when these items may show.
                The rest of the gate matches the Log in buttons below. */}
            {showSignedOutNav && !me && !sessionUserId && !isNative && <>
              <a className={`nav-link topnav-extra ${route === '/how-it-works' ? 'active' : ''}`} data-pill-key="/how-it-works" {...appLink('/how-it-works')}>How it works</a>
              {/* The calculator hub is a static page outside the router. A plain href
                  has no pill key, so the glider never measures it. The topnav-extra
                  class moves both items into the tray between 721px and 860px. */}
              <a className="nav-link topnav-extra" href="/trip-cost-calculators/">Calculators</a>
            </>}
            {me?.profile.isCreator && (
              <a className={`nav-link ${route === '/creator-hub' ? 'active' : ''}`} data-pill-key="/creator-hub" {...appLink('/creator-hub')}>Creator hub</a>
            )}
          </PillNav>
        <div className="nav-right">
          {guestPhone && parts[0] !== 'auth' && loginLink}
          <div className="nav-pill-group">
            {/* Web-only, like its tray below (`mobileNav && !isNative`): the
                signed-out shell keeps the topnav, and an ungated button there
                toggles state that renders nothing — a dead control. */}
            {!isNative && (
              <button
                className="mobile-nav-btn"
                ref={mobileNavBtnRef}
                onClick={() => setMobileNav(o => !o)}
                aria-label="Menu"
                aria-expanded={mobileNav}
                aria-controls="mobile-menu"
              >
                {mobileNav ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
              </button>
            )}

            {!guestPhone && <button className="theme-toggle" onClick={toggleTheme} aria-label="Toggle dark mode" title="Toggle dark mode">
              {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
            </button>}
            {notificationBell}
          {me && (
            <div style={{ position: 'relative' }} ref={menuRef}>
              <button className="avatar-btn" onClick={() => { syncMenuPos(); setMenuOpen(o => !o) }} aria-label="Account menu" aria-expanded={menuOpen} aria-controls="user-menu">
                <Avatar user={me} />
              </button>
              {menuPresence.mounted && createPortal(
                <div
                  className={`user-menu popover${menuPresence.leaving ? ' is-closing' : ''}`}
                  id="user-menu"
                  ref={userMenuRef}
                  tabIndex={-1}
                  aria-hidden={menuPresence.leaving || undefined}
                  inert={menuPresence.leaving || undefined}
                  style={{ top: menuPos.top, right: menuPos.right }}
                >
                  <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--line)' }}>
                    <b>{me.profile.name}</b>
                    <div className="small muted">{me.email}</div>
                    {me.profile.isCreator && <span className="chip chip-saffron" style={{ marginTop: 6, display: 'inline-block' }}><BadgeCheck size={14} aria-hidden /> Creator</span>}
                  </div>
                  <button className="user-menu-item" onClick={() => { setMenuOpen(false); navigate('/profile') }}>Profile & settings</button>
                  <button className="user-menu-item" onClick={() => { setMenuOpen(false); navigate('/explore') }}>Explore itineraries</button>
                  <a className="user-menu-item" href={feedbackHref()} onClick={() => setMenuOpen(false)}><InlineIcon icon={Mail} size={14} gap={6} />Send feedback</a>
                  <button className="user-menu-item danger" onClick={() => { logout(); setMenuOpen(false); navigate('/') }}>Log out</button>
                </div>,
                document.body
              )}
            </div>
          )}
          </div>{/* /nav-pill-group */}
          {/* On the auth route the card below already offers both, as tabs plus
              a submit. Repeating them in the chrome gave the accent two owners
              on one screen — and two controls a screen apart that both said
              "Log in". */}
          {!me && !sessionUserId && parts[0] !== 'auth' && (showSignedOutNav ? (
            !guestPhone && <>
              {loginLink}
              <a className="btn btn-primary btn-sm" {...appLink(calcPreviewArrival ? previewSignupPath : signupPath)} onClickCapture={handlePreviewAuthClick}>
                <span className="topnav-signup">Start planning free</span>
                <span className="topnav-compact">Plan free</span>
              </a>
            </>
          ) : null)}
        </div>
      </div>
        )}
      </nav>
      )}

      {showPhoneChrome && (
        <>
          <PhoneDrawer
            open={mobileNav}
            route={route}
            me={me}
            unread={unread}
            dark={dark}
            onClose={() => setMobileNav(false)}
            onNavigate={navigate}
            onOpenNotifications={() => {
              setMobileNav(false)
              setNotifPos({ top: 54, right: 12 })
              setNotifOpen(true)
            }}
            onToggleTheme={toggleTheme}
            onLogout={() => { logout(); setMobileNav(false); navigate('/') }}
            returnFocusRef={mobileNavBtnRef}
          />
          <PhoneAccountPopover
            open={menuOpen}
            me={me}
            onClose={() => setMenuOpen(false)}
            onNavigate={navigate}
            onLogout={() => { logout(); setMenuOpen(false); navigate('/') }}
            returnFocusRef={phoneAvatarBtnRef}
          />
        </>
      )}

      {notifPopover}

      {mobileNav && !isNative && !showPhoneChrome && (
        <div className="mobile-menu" id="mobile-menu" data-guest={guestWeb || undefined} ref={guestMenuRef} onClick={() => setMobileNav(false)}>
          {/* Row 27a: with the bottom tab bar on screen, the tray drops the
              links the bar already holds (My trips, Explore, Profile, and Add
              for Plan a trip). The tray keeps only what the bar does not. */}
          {me && !tabBar && <>
            <a className={`nav-link ${route === '/trips' ? 'active' : ''}`} {...appLink('/trips')}><InlineIcon icon={Tent} size={15} gap={6} />My trips</a>
            <a className={`nav-link ${route === CREATE_PATH ? 'active' : ''}`} {...appLink(CREATE_PATH)}><InlineIcon icon={Plus} size={15} gap={6} />Plan a trip</a>
          </>
          }
          {!tabBar && <a className={`nav-link ${route === '/explore' ? 'active' : ''}`} {...appLink('/explore')}><InlineIcon icon={Compass} size={15} gap={6} />Explore</a>}
          {/* The same two signed-out items as the topnav. The tray is web-only already. */}
          {showSignedOutNav && !me && !sessionUserId && <>
            <a className={`nav-link ${route === '/how-it-works' ? 'active' : ''}`} {...appLink('/how-it-works')}><InlineIcon icon={CircleHelp} size={15} gap={6} />How it works</a>
            <a className="nav-link" href="/trip-cost-calculators/"><InlineIcon icon={Calculator} size={15} gap={6} />Calculators</a>
          </>}
          {me?.profile.isCreator && <a className={`nav-link ${route === '/creator-hub' ? 'active' : ''}`} {...appLink('/creator-hub')}><InlineIcon icon={BadgeCheck} size={15} gap={6} />Creator hub</a>}
          {me && !tabBar && <a className={`nav-link ${route === '/profile' ? 'active' : ''}`} {...appLink('/profile')}><InlineIcon icon={Settings} size={15} gap={6} />Profile & settings</a>}
          {guestWeb && <>
            {guestPhone && (
              <button type="button" className="nav-link" onClick={event => { event.stopPropagation(); toggleTheme(event) }}>
                <InlineIcon icon={dark ? Sun : Moon} size={15} gap={6} />{dark ? 'Light mode' : 'Dark mode'}
              </button>
            )}
            {appInstall.mode && (
              <button type="button" className="guest-install" aria-haspopup={appInstall.mode === 'ios' ? 'dialog' : undefined}
                onClick={() => {
                  mobileNavBtnRef.current?.focus({ preventScroll: true })
                  appInstall.install()
                }}>
                <img width="30" height="30" alt="" src="/icons/icon-192.png" />
                Install YatraFlow
                <Download size={17} aria-hidden />
              </button>
            )}
            {guestPhone && parts[0] !== 'auth' && (
              <a className="btn btn-primary guest-signup" {...appLink(calcPreviewArrival ? previewSignupPath : signupPath)} onClickCapture={handlePreviewAuthClick}>
                Start planning free
              </a>
            )}
          </>}
        </div>
      )}

      {appInstall.guide}

      {/* The pack reader shows its own saved date and connection notice. */}
      {!showOfflinePack && <OfflineBanner />}

      {parts[0] !== 'privacy' && <PrivacyAcceptancePrompt key={`${sessionUserId ?? 'none'}:${privacyDismissScope()?.sessionId ?? ''}`} />}

      {/* A newer Android build, when the reviewed core finds one. Nonmodal and
          dismissible; it never takes focus and never blocks a tap. */}
      <UpdateNotice />

      <main id="main" tabIndex={-1} style={{ flex: 1 }}>
        {/* Route-change announcement (review finding 3): polite, off-screen,
            fed by the title effect above. The loading block carries role=status
            so the pre-hydrate gate announces itself too. */}
        <p className="sr-only" role="status" aria-live="polite">{routeAnnounce}</p>
        {/* keyed on the route so every page change (My trips ↔ Explore ↔ a trip)
            re-mounts and plays the route-panel entrance animation */}
        <div className="route-panel" key={routePanelKey}>{page}</div>
      </main>

      {/* Website chrome is web-only, on the same rule as the topnav above
          and the bottom bar below: the installed app keeps no marketing
          footer, so the native Day view ends at the page. */}
      {!isNative && !showOfflinePack && (
        <footer className="footer">
          {/* Signed-in visitors already have trips, so they get the links alone. */}
          {showFooterCrew ? <FooterCrew /> : (
            <svg className="footer-route-mark" viewBox="0 0 120 14" aria-hidden="true" focusable="false">
              <path d="M3 5.5C9 2 16 2 22 5.5S35 9 41 5.5S54 2 60 5.5S73 9 79 5.5S92 2 98 5.5S111 9 117 5.5" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeDasharray="3 3" />
              <circle cx="3" cy="5.5" r="3" fill="currentColor" />
              <circle cx="117" cy="5.5" r="3" fill="currentColor" />
            </svg>
          )}
          <div className={`container footer-inner footer-layout${showFooterCrew ? ' is-under-crew' : ''}`}>
            <nav className="footer-groups" aria-label="Footer">
              <div className="footer-brand">
                <a className="footer-logo" {...appLink('/')}>
                  <img className="is-light" src="/brand/yatraflow-logo-primary.svg" alt="YatraFlow" width="142" height="38" loading="lazy" />
                  <img className="is-dark" src="/brand/yatraflow-logo-dark.svg" alt="YatraFlow" width="142" height="38" loading="lazy" />
                </a>
                <p>Plan together, travel better. Built for Indian travellers.</p>
                <p>All costs are transparent estimates. No bookings.</p>
              </div>
              <div className="footer-group">
                <h2 className="footer-group-title">Plan</h2>
                <ul className="footer-group-list">
                  {/* The calculator hub and the Ladakh page are static pages, so they are plain hrefs and web-only. */}
                  {!isNative && <li><a className="footer-link" href="/trip-cost-calculators/">Trip cost calculators</a></li>}
                  {!isNative && <li><a className="footer-link" href="/ladakh-trip-cost-calculator/">Ladakh trip cost calculator</a></li>}
                  <li><a className="footer-link" {...appLink('/how-it-works')}>How it works</a></li>
                </ul>
              </div>
              <div className="footer-group">
                <h2 className="footer-group-title">Help</h2>
                <ul className="footer-group-list">
                  <li><a className="footer-link" {...appLink('/faq')}>FAQ</a></li>
                  <li><a className="footer-link" {...appLink('/updates')}>What’s new</a></li>
                  <li><a className="footer-link" href={feedbackHref()}>Send feedback</a></li>
                  <li><a className="footer-link" href="https://t.me/yatraflow" target="_blank" rel="noopener noreferrer">Telegram</a></li>
                </ul>
              </div>
              <div className="footer-group">
                <h2 className="footer-group-title">Creators</h2>
                <ul className="footer-group-list">
                  <li><a className="footer-link" {...appLink('/for-creators')}>For travel creators</a></li>
                </ul>
              </div>
              <div className="footer-group">
                <h2 className="footer-group-title">Company</h2>
                <ul className="footer-group-list">
                  <li><a className="footer-link" {...appLink('/about')}>About YatraFlow</a></li>
                  <li><a className="footer-link" {...appLink('/contact')}>Contact</a></li>
                </ul>
              </div>
            </nav>
            <ul className="footer-legal" aria-label="Policies">
              <li><a className="footer-link" {...appLink('/terms')}>Terms and Conditions</a></li>
              <li><a className="footer-link" {...appLink('/refund')}>Refund Policy</a></li>
              <li><a className="footer-link" {...appLink('/shipping')}>Shipping Policy</a></li>
              <li><a className="footer-link" {...appLink('/privacy')}>Privacy Policy</a></li>
              <li><a className="footer-link" {...appLink('/delete-account')}>Delete your account</a></li>
            </ul>
          </div>
        </footer>
      )}

      {/* The primary navigation at the thumb: the native shell, and (row 27a)
          the website at phone width, both signed in (showTabBar). It replaces
          the pill nav, which CSS hides at phone width and in the shell. The
          hamburger tray is web-only — its shell-side destinations are the four
          tabs, with Creator hub and relocated controls on Profile.
          A plain bar, not an overlay: registerAndroidBack above still closes
          only the real overlays, so back walks history while this is mounted. */}
      {tabBar && <BottomNav route={route} onNavigate={navigate} unread={unread} centre={addSlot} web={!isNative} hide={barHide} noFade={noBarFade} />}
      {/* #1064 / row 27a: on the full-screen Map (phone web and the native shell)
          the bar steps aside, and the same control floats as the 56px round Add.
          It draws nothing on any other screen (mapOnly). Signed out, nothing is drawn. */}
      {(phoneWeb || isNative) && signedInShell && (
        <UniversalAdd variant="pill" mapOnly route={route} signedIn onNavigate={navigate} appOverlay={mobileNav || notifOpen || menuOpen} />
      )}

      <ToastZone />
      {/* Web Analytics is a web concern: the Capacitor shell has no Vercel
          insights endpoint to reach, so the script would load and fail
          silently on Android. Mount it for the web app only. */}
      {!isNative && <Analytics beforeSend={analyticsBeforeSend} />}
    </div>
  )
}

/** Snapshot links (#/share/<payload>) land here: decode, preview, import as own copy. */
function SharedTripPage({ payload, onNavigate }: { payload: string; onNavigate: (r: string) => void }) {
  const db = useDb()
  const me = currentUser(db)
  const profileState = profileLookupState(db.sessionUserId, !!me, db.sliceReads)
  const profileLookupPending = needsProfileLookup(db.sessionUserId, !!me, profileState)
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading')
  const [trip, setTrip] = useState<Trip | null>(null)
  // #551 — the copy a failed import built, held for a same-object retry: its
  // id is the idempotency key, so a first save that reached the server after
  // the client gave up is not followed by a twin (#374's rule).
  const [pendingImport, setPendingImport] = useState<Trip | null>(null)
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    let cancelled = false
    decodeTripSnapshot(payload)
      .then(t => {
        if (cancelled) return
        setTrip(t)
        setState('ready')
      })
      .catch(() => { if (!cancelled) setState('error') })
    return () => { cancelled = true }
  }, [payload])

  async function importIt() {
    if (!me) {
      if (!db.sessionUserId) onNavigate('/auth')
      return
    }
    if (!trip || importing) return
    setImporting(true)
    try {
      const retry = pendingImport
      if (retry) {
        // persistTrip has already said why the save failed; only the truth
        // navigates (#551).
        if (!await retryImportTrip(retry, me.id)) return
        setPendingImport(null)
      } else {
        const { trip: copy, persisted } = await importTripPersisted(trip, me.id)
        if (!persisted) { setPendingImport(copy); return }
      }
      toast('Snapshot imported - it is now in your trips')
      onNavigate('/trips')
    } finally {
      setImporting(false)
    }
  }

  /* The decode's own state. A snapshot travels inside the link, so a truncated
     link and a browser without DecompressionStream both land in `failed`. That
     is a different answer from "no trip", so the two never share a branch. */
  const snapshot = sharedSnapshotState({ loading: state === 'loading', failed: state === 'error', trip })

  if (snapshot === 'failed') {
    return (
      <div className="container yf-page page-enter">
        <StateBlock
          kind="failed"
          art={<Link2 size={38} aria-hidden />}
          title="This snapshot didn’t load"
          body="A snapshot travels inside the link itself, so this is usually a link that arrived truncated. Ask for a fresh one from the trip’s Share tab. Opening it in an up-to-date browser, which can unpack it, is worth a try too."
          actions={(
            <button className="btn btn-primary" onClick={() => onNavigate('/')}>Go home</button>
          )}
        />
      </div>
    )
  }

  if (snapshot === 'loading' || !trip) {
    return (
      <div className="container yf-page page-enter">
        <StateBlock kind="loading" title="Opening the shared plan" />
      </div>
    )
  }

  return (
    <div className="container yf-page page-enter">
      <SharedTripPreview
        trip={trip}
        signedOut={!me && !db.sessionUserId}
        actions={profileLookupPending ? (
          <ProfileLookupNotice state={profileState} />
        ) : (
          <div className="snapshot-actions">
            <button className="btn btn-primary" onClick={importIt} disabled={importing} aria-busy={importing}><InlineIcon icon={Import} size={16} gap={6} vAlign="-3px" />{importing ? 'Importing…' : pendingImport ? 'Retry import' : me ? 'Import into my trips' : 'Log in to import'}</button>
            <button className="btn btn-outline" onClick={() => onNavigate('/')}>Not now</button>
          </div>
        )}
      />
    </div>
  )
}

/** D4 — a priced trip's invite. The visitor asks the owner, and nothing joins
 *  them until the owner approves. Signed out, the screen asks for a sign-in
 *  first. Sending, sent and failed are separate states, so a failed request never
 *  reads as one still in flight. */
function ApprovalAsk({ code, signedIn, onNavigate }: { code: string; signedIn: boolean; onNavigate: (route: string) => void }) {
  const [sent, setSent] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const attempt = useRef(0)
  useEffect(() => () => { attempt.current = 0 }, [])
  const send = () => {
    const scope = captureJoinRequestScope()
    if (!scope) return
    const id = nextAttemptId()
    attempt.current = id
    setSent('sending')
    void requestTripJoin(code, scope).then(r => {
      if (attempt.current !== id || !scope.live() || r.kind === 'cancelled') return
      setSent(r.kind === 'ok' ? 'sent' : 'failed')
    })
  }
  if (!signedIn) {
    return (
      <div className="container yf-page page-enter inv-screen">
        <StateBlock
          kind="empty"
          art={<Link2 size={38} aria-hidden />}
          title="Owner approval needed"
          body="Sign in, then ask the trip owner to let you in."
          actions={<a className="btn btn-primary" {...appLink(`/auth?next=${encodeURIComponent(`/join/${code}`)}`)}>Sign in</a>}
        />
      </div>
    )
  }
  if (sent === 'sent') {
    // Its own key: the sent screen mounts as a new tree, so "Go home" is a new
    // button. Without it, React reuses the "Ask to join" button node and the
    // primary colour morphs into the outline style for the first 160 ms.
    return (
      <div key="sent" className="container yf-page page-enter inv-screen">
        <StateBlock
          kind="kept"
          art={<Link2 size={38} aria-hidden />}
          title="Request sent"
          body="The owner has your request. You join the trip once they approve it."
          actions={<button className="btn btn-outline" onClick={() => onNavigate('/')}>Go home</button>}
        />
      </div>
    )
  }
  if (sent === 'failed') {
    return (
      <div className="container yf-page page-enter inv-screen">
        <StateBlock
          kind="failed"
          art={<Link2 size={38} aria-hidden />}
          title="Couldn’t send the request"
          body="Check your connection, then try again. Nothing was sent to the owner."
          actions={<button className="btn btn-primary" onClick={send}>Try again</button>}
        />
      </div>
    )
  }
  const sending = sent === 'sending'
  return (
    <div className="container yf-page page-enter inv-screen">
      <StateBlock
        kind={sending ? 'loading' : 'empty'}
        art={<Link2 size={38} aria-hidden />}
        title={sending ? 'Sending your request' : 'Owner approval needed'}
        body={sending ? 'This takes a moment.' : 'This trip is priced, so its owner decides who joins. Ask to join, and the owner will see your request.'}
        actions={<button className="btn btn-primary" onClick={send} disabled={sending}>{sending ? 'Sending…' : 'Ask to join'}</button>}
      />
    </div>
  )
}

/**
 * Invite links land here: resolve the code, require login, then join the trip
 * and open it. Accepts a short invite code ("GOA-K7QF", #/join/<code>) or a
 * legacy raw trip UUID (#/invite/<tripId>).
 *
 * The auth round-trip is the load-bearing part: the gate parked the invite in
 * `location.hash` and navigated to /auth with a `next` param. AuthPage sends
 * the user back here after login, so the join effect re-fires on the SAME
 * invite instead of dead-ending at My Trips.
 */
function InviteGate({ codeOrTripId, onNavigate }: { codeOrTripId: string; onNavigate: (r: string) => void }) {
  const db = useDb()
  const me = currentUser(db)
  const profileState = profileLookupState(db.sessionUserId, !!me, db.sliceReads)
  // Read the invite on demand. An old trip ID can open a trip for crew, but
  // it cannot grant access. Only a current code can start the join flow.
  const [resolved, setResolved] = useState<{ target: string; identityGen: number; trip: Trip | null; preview: InvitePreviewIdentity | null } | null>(null)
  // #804 (B1) — 'joined-unloaded' and 'join-failed' are distinct outcomes of a
  // join, kept apart from 'broken' (the link read failed) and 'retired' (a
  // trip-id link for a non-member). Each offers a different remedy.
  // The gate's own read states. 'ready' means the code or UUID resolved to a
  // trip and the join machine owns everything from there (B2).
  // #1019 — 'dead' means no trip has this code (the dead-link copy). 'broken'
  // means the read itself failed (the retry screen). The two never share a screen.
  const [status, setStatus] = useState<'loading' | 'broken' | 'dead' | 'retired' | 'ready' | 'approval'>('loading')
  const [retryTick, setRetryTick] = useState(0)
  // The confirmation step. A valid invite no longer joins anyone the moment the
  // page loads: the signed-in reader sees the facts and one button, and the
  // machine begins only after that press.
  // Keyed by the link, so a second invite in the same mounted gate starts
  // unasked without a reset effect.
  const [joinAskedFor, setJoinAskedFor] = useState<string | null>(null)
  const joinAsked = joinAskedFor === codeOrTripId
  // A paid guide behind this trip, from the public catalogue alone. Nothing is
  // fetched for it, and an unpublished or free plan locks nothing.
  const publications = usePublished()
  // Keep the latest navigate callback in a ref so we don't re-fire effects
  // on every parent re-render.
  const navigateRef = useRef(onNavigate)
  useEffect(() => { navigateRef.current = onNavigate })
  const [mountId] = useState(nextAttemptId)
  const mountLeaseRef = useRef(0)
  // C2/R4 — the try lifetime lives outside React reset. A NEW try
  // retires the previous one before it allocates, and unmount retires the
  // current one. StrictMode's mount/cleanup/mount starts a fresh
  // try instead of leaving the gate dead.
  const lifetimeRef = useRef<AttemptOwner | null>(null)
  // #804 (round 10 B4) — a try belongs to ONE link target. The owner records
  // that target, so a completion for an older target can never settle, load or
  // navigate the trip that the new target resolved to.
  const beginAttempt = useCallback((target: string): AttemptOwner => {
    if (lifetimeRef.current) retireAttemptOwner(lifetimeRef.current)
    lifetimeRef.current = createAttemptOwner(target)
    return lifetimeRef.current
  }, [])
  useEffect(() => {
    mountLeaseRef.current += 1
    return () => {
      const cleanupLease = ++mountLeaseRef.current
      if (lifetimeRef.current) retireAttemptOwner(lifetimeRef.current)
      void Promise.resolve().then(() => {
        if (mountLeaseRef.current !== cleanupLease) return
        disposeGateMount(mountId)
      })
    }
  }, [mountId])
  // The link's own value, decoded once. A trip-id link (/invite/<uuid>) never
  // joins anyone: it opens the trip only for a viewer who is already a member.
  const linkTarget = (() => { try { return decodeURIComponent(codeOrTripId) } catch { return codeOrTripId } })()
  const isTripIdLink = UUID_RE.test(linkTarget)

  // #804 (round 10 B4) — the join state of THIS target lives in the gate's
  // store, read through `useSyncExternalStore` like the trip cache itself.
  // Asking for a new target retires the old try and resets the machine inside
  // that read, so no callback that runs before the next render can still act
  // for the old target, and React sees a plain external value.
  // Each MOUNT gets its own machine: the mount counter is module state, so two
  // mounts on the same link never share a try.
  const subscribeJoin = useCallback((fn: () => void) => subscribeGateState(fn), [])
  const readJoinVersion = useCallback(() => gateMachineVersion(linkTarget, mountId), [linkTarget, mountId])
  // The store's version is the change signal. The state below is read from the
  // same store, keyed by this target, so a new target reads ITS own machine.
  // A render HAPPENS on every change (React re-renders the subscriber), so the
  // value is read for its subscription only, never compared.
  const joinVersion = useSyncExternalStore(subscribeJoin, readJoinVersion, readJoinVersion)
  void joinVersion
  const joinStore = gateMachine(linkTarget, mountId)
  const machine = joinStore.machine
  const owner = joinStore.owner
  // The fields the effects act on, as plain values.
  const joinPhase = machine.phase
  const joinGen = machine.gen
  const joinUserId = machine.userId
  const joinTryId = machine.tryId
  const joinReason = machine.reason
  // `dispatch` is memoised per target, not per machine, so the effect that
  // dispatched does not run again by itself; the effects below depend on the
  // phase fields they act on, not on the machine object.
  const dispatch = useCallback((event: JoinEvent): JoinPlan => dispatchGateEvent(linkTarget, event, mountId), [linkTarget, mountId])
  const setOwner = useCallback((next: AttemptOwner | null) => setGateOwner(linkTarget, next, mountId), [linkTarget, mountId])
  const identityGen = useIdentityGeneration()
  const currentRead = resolved?.target === linkTarget && resolved.identityGen === identityGen ? resolved : null
  const shownTrip = currentRead?.trip ?? null
  // The preview's name and role, when the code read carried them. They are not
  // fields of the trip on purpose (#1012), so they travel beside it.
  const preview = currentRead?.preview ?? null
  const currentStatus = currentRead ? status : 'loading'
  // Membership is a fact of the row the gate holds. When it is true the screen
  // offers the plan itself instead of a join.
  const memberNow = !!(me && shownTrip && (tripById(shownTrip.id) ?? shownTrip).members?.some(m => m.userId === me.id))
  const paidGuidePrice = shownTrip ? paidGuidePriceFor(shownTrip.id, publications) : null
  /** The preview's facts, read from the row the gate already holds. */
  const inviteFacts = {
    tripTitle: shownTrip?.name ?? null,
    route: (shownTrip?.destinations ?? []).filter(Boolean).join(' → '),
    crew: shownTrip?.members?.length ?? null,
    startDate: shownTrip?.startDate ?? null,
    endDate: shownTrip?.endDate ?? null,
    days: shownTrip?.days?.length ?? null,
    stops: invitesStopCount(shownTrip?.days),
    perPersonBudget: shownTrip?.budgetPerPersonInr ?? null,
    // Both come from the preview RPC (20261126c_invite_preview_projection.sql).
    // Before that migration is applied the row carries neither, and the copy
    // falls back to its anonymous wording.
    ownerFirstName: preview?.ownerFirstName ?? null,
    role: preview?.inviteRole ?? null,
    paidGuidePrice,
  }


  // Resolve the code/UUID to a trip, once per link target. A hydration can
  // evict the fetched trip from the cache (fetchSharedTrip merges it, the
  // next full hydrate may drop it), so `trip` lives in local state, not the
  // cache - the gate must survive re-hydrations without refetching.
  // decodeURIComponent first: the landing page's code box navigates with
  // encodeURIComponent, and a code typed with a space would otherwise arrive
  // as a %20 inside the segment.
  useEffect(() => {
    let alive = true
    const resolve = isTripIdLink
      ? readSharedTrip(linkTarget, true)
      : fetchTripByInviteCode(linkTarget)
    void resolve.then(result => {
      if (!alive) return
      // B2 — a successful resolve MUST leave the loading status. It was only ever
      // set on failure, so every later branch (the three join screens, the retry
      // buttons, the signed-out preview) fell through to the 'loading' render and
      // was unreachable. The read succeeded, so the gate says ready and the join
      // machine drives from there.
      if (result.kind === 'cancelled') return
      if (result.kind === 'found') {
        // Only the code read carries the trip owner's name and the link's role; a
        // trip-id link answers with a full shared read, which has neither.
        const preview = 'preview' in result ? result.preview : null
        setResolved({ target: linkTarget, identityGen, trip: result.trip, preview }); setStatus('ready')
      } else {
        setResolved({ target: linkTarget, identityGen, trip: null, preview: null })
        setStatus(result.kind === 'unavailable' ? 'retired' : result.kind === 'dead' ? 'dead' : result.kind === 'approval-needed' ? 'approval' : 'broken')
      }
    })
    return () => { alive = false }
  }, [linkTarget, isTripIdLink, retryTick, identityGen])

  // #804 — the join flow owns its state in ONE place (the machine above). This
  // component dispatches events and renders the phase. Every continuation quotes
  // the try id, identity and target it started with, and the machine ignores it
  // unless they still match.
  const phase = machine.phase

  // Reset stale identity state before the begin effect can allocate a new owner.
  // Cleanup is scoped to this machine's owner so an old render cannot retire its replacement.
  useEffect(() => {
    if (joinUserId === null || (joinGen === identityGen && me && me.id === joinUserId)) return
    if (owner && joinStore.owner === owner) {
      retireAttemptOwner(owner)
      if (lifetimeRef.current === owner) lifetimeRef.current = null
      setOwner(null)
    }
    dispatch({ type: 'reset' })
  }, [identityGen, joinGen, joinUserId, me, owner, joinStore, dispatch, setOwner])

  /** Carry out one action from the machine. Every settlement quotes its try and
   *  its target, so a completion for an older target does nothing at all. */
  const runJoinAction = useCallback((action: JoinAction, tripId: string, userId: string, gen: number, attempt: AttemptOwner, inviteCode?: string) => {
    if (action.type === 'none') return
    // C2 — a retired try does nothing: no dispatch, no effects, no settle.
    if (!attemptOwnerLive(attempt)) return
    setOwner(attempt)
    const tryId = action.tryId
    const settle = (kind: 'join-settled' | 'reload-settled', result: JoinResult) => {
      // The try STAYS the owner after it settles: the navigation effect checks
      // that the joined state belongs to a live try. A retry or a target change
      // retires it, and that is what clears the claim.
      if (!attemptOwnerLive(attempt)) return
      dispatch({ type: kind, userId, gen, tryId, result })
    }
    if (action.type === 'reload') {
      const guard = () => attemptOwnerLive(attempt)
      void reloadJoinedTrip(tripId, guard).then(
        result => settle('reload-settled', result),
        error => {
          // A rejected read is a read failure, not a membership claim.
          console.error('[yatraflow] reload after join rejected', error)
          settle('reload-settled', 'failed')
        },
      )
      return
    }
    const guard = () => attemptOwnerLive(attempt)
    void joinViaInvite(tripId, userId, inviteCode ?? '', guard).then(
      result => settle('join-settled', result),
      error => {
        console.error('[yatraflow] join rejected', error)
        settle('join-settled', 'failed')
      },
    )
  }, [dispatch, setOwner])

  useEffect(() => {
    if (!me || !shownTrip) return
    if (joinUserId !== null && (joinGen !== identityGen || joinUserId !== me.id)) return
    // B-2 — a legacy /invite/<uuid> link never joins. The separate
    // viewerIsMemberOf effect below opens the trip for a member and explains
    // itself to anyone else. Without this guard the join ran with the UUID as
    // the invite code, which the server cannot resolve.
    if (isTripIdLink) return
    // The confirmation step: nothing joins until the reader presses Join.
    if (!joinAsked) return
    // B-1 — membership is decided BEFORE the machine is told to begin, and the
    // machine returns the right action from that one event. Dispatching 'begin'
    // and then correcting it with a second event is what hung a member on
    // "Joining…": the correction arrived while the machine was already 'joining'
    // and was refused.
    const cached = tripById(shownTrip.id)
    const member = !!(cached ?? shownTrip).members?.some(m => m.userId === me.id)
    // B2 — ask the machine FIRST. A profile-object refresh re-runs this effect
    // with the same account, and the machine answers 'none'; retiring the pending
    // owner for a no-op is what left the gate stuck on "Joining…".
    const probe = joinMachine({ phase: joinPhase, userId: joinUserId, gen: joinGen, tryId: joinTryId, reason: joinReason }, { type: 'begin', userId: me.id, gen: identityGen, member })
    if (probe.action.type === 'none') return
    const attempt = beginAttempt(linkTarget)
    const plan = dispatch({ type: 'begin', userId: me.id, gen: identityGen, member, tryId: attempt.id })
    if (plan.action.type === 'none') return
    runJoinAction(plan.action, shownTrip.id, me.id, identityGen, attempt, shownTrip.inviteCode ?? linkTarget)
  }, [me, shownTrip, identityGen, isTripIdLink, linkTarget, joinAsked, joinPhase, joinGen, joinUserId, joinTryId, joinReason, dispatch, runJoinAction, beginAttempt])

  // B1 — a retry executes exactly one action HERE, from the action the machine
  // returned. The old code dropped it and waited for the effect to notice, so the
  // next 'begin' answered 'none' and no second join ever ran.
  const retryJoin = useCallback(() => {
    if (!me || !shownTrip) return
    // Membership is re-read at the moment of the retry: the user may have been
    // added by someone else between the failure and the click.
    const cached = tripById(shownTrip.id)
    const member = !!(cached ?? shownTrip).members?.some(m => m.userId === me.id)
    // B2 — the same probe-before-allocate rule as the begin effect.
    const probe = joinMachine({ phase: joinPhase, userId: joinUserId, gen: joinGen, tryId: joinTryId, reason: joinReason }, { type: 'retry', userId: me.id, gen: identityGen, member })
    if (probe.action.type === 'none') return
    const attempt = beginAttempt(linkTarget)
    const plan = dispatch({ type: 'retry', userId: me.id, gen: identityGen, member, tryId: attempt.id })
    if (plan.action.type === 'none') return
    runJoinAction(plan.action, shownTrip.id, me.id, identityGen, attempt, shownTrip.inviteCode ?? linkTarget)
  }, [me, shownTrip, joinPhase, joinGen, joinUserId, joinTryId, joinReason, identityGen, linkTarget, beginAttempt, dispatch, runJoinAction])

  // A trip-id link never joins. It opens the trip for a member and explains
  // itself to anyone else. Guarded by identity so a late answer cannot navigate
  // the new account (N1).
  useEffect(() => {
    if (!me || !shownTrip || !isTripIdLink) return
    let alive = true
    const gen = identityGen
    const target = linkTarget
    // B4 — the UUID path is a lifetime too. Allocate an owner so its async
    // membership answer is checked against something, instead of being dropped.
    const attempt = beginAttempt(target)
    void viewerIsMemberOf(shownTrip.id, me.id).then(isMember => {
      // The callback compares against the target its OWN effect captured, and
      // the try it holds, so nothing else is read here.
      if (!alive || gen !== identityGen || !attemptOwnerLive(attempt) || attempt.target !== target) return
      if (isMember) navigateRef.current(`/mytrips/${shownTrip.id}`)
      else setStatus('retired')
    })
    return () => { alive = false }
  }, [me, shownTrip, isTripIdLink, identityGen, beginAttempt, linkTarget])

  // The preview has no members. Only the admitted trip can grant a ballot.
  const openInviteTrip = useCallback((tripId: string, userId: string) => {
    const admitted = db.trips.find(t => t.id === tripId)
    const reads = db.joinedGroupReads?.[tripId] ?? db.sliceReads
    return inviteDestination(tripId, userId, !!admitted && canComment(roleOf(admitted, userId)),
      db.decisions, Date.now(), reads.decisions === 'failed')
  }, [db.trips, db.decisions, db.joinedGroupReads, db.sliceReads])

  // The trip opens only from the machine's 'joined' phase, and only while the
  // try that opened THIS target is still live. A target change retires that try
  // in the store, so an old join can never authorize a newly resolved trip.
  useEffect(() => {
    if (!shownTrip || !me) return
    if (!ownedBy(owner, linkTarget)) return
    if (!joinAllowsNavigation(machine)) return
    if (joinUserId !== me.id || joinGen !== identityGen) return
    const destination = openInviteTrip(shownTrip.id, me.id)
    // A toast above the bottom navigation would cover the first ballot.
    if (!destination.endsWith('/group')) toast(`You’re on “${shownTrip.name}” - happy planning!`)
    navigateRef.current(destination)
  }, [joinPhase, joinGen, joinUserId, me, shownTrip, identityGen, linkTarget, owner, machine, openInviteTrip])
  /* The gate's own state. A read that failed and a link that is dead are
     different answers, and the code below never shows one as the other. */
  const gate = inviteGateState({ loading: currentStatus === 'loading' || !shownTrip, failed: currentStatus === 'broken', trip: shownTrip })

  // #1019 — no trip has this code. The copy is split into a title and a body; read
  // together they are the dead-link copy word for word.
  if (currentStatus === 'approval') {
    return <ApprovalAsk key={`${linkTarget}:${identityGen}`} code={linkTarget} signedIn={!!db.sessionUserId} onNavigate={onNavigate} />
  }

  if (currentStatus === 'dead') {
    // The dead-link screen. The owner's name is not known here (nothing
    // resolved), so the copy falls back to whoever shared it, and the code box
    // is the way back in.
    const expired = expiredInviteCopy()
    return (
      <div className="container yf-page page-enter inv-screen">
        <PageHeader
          headline={{ lead: expired.headline }}
          lede={expired.body}
        />
        <form
          className="inv-code-form"
          onSubmit={event => {
            event.preventDefault()
            const code = new FormData(event.currentTarget).get('trip-code')
            if (typeof code === 'string' && code.trim()) onNavigate(inviteRoute(normalizeInviteCode(code)))
          }}
        >
          <label className="inv-code-label" htmlFor="inv-code-input">{expired.codeLabel}</label>
          <div className="inv-code-row">
            <input
              id="inv-code-input"
              className="input"
              name="trip-code"
              placeholder={expired.codePlaceholder}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
            <button className="btn btn-primary" type="submit">{expired.codeAction}</button>
          </div>
        </form>
        <a className="inv-quiet-link" {...appLink(expired.helpHref)}>{expired.helpLabel}</a>
      </div>
    )
  }

  if (currentStatus === 'retired') {
    return (
      <div className="container yf-page page-enter">
        <StateBlock
          kind="empty"
          art={<Link2 size={38} aria-hidden />}
          title={db.sessionUserId ? 'This invite link is retired' : 'Sign in to open this trip'}
          body={db.sessionUserId
            ? 'This link cannot give you access. Ask the trip owner for a new invite code.'
            : 'If you already have access, sign in to open the trip. If not, ask the trip owner for an invite code.'}
          actions={db.sessionUserId
            ? <button className="btn btn-outline" onClick={() => { onNavigate('/') }}>Go home</button>
            : <button className="btn btn-primary" onClick={() => { onNavigate(inviteLoginNext(codeOrTripId, true)) }}>Sign in</button>}
        />
      </div>
    )
  }

  if (gate === 'failed') {
    return (
      <div className="container yf-page page-enter">
        <StateBlock
          kind="failed"
          art={<Link2 size={38} aria-hidden />}
          title="This invite didn’t load"
          body="The connection may have dropped, so the link may still be good. Ask the organiser for a fresh link, or try again."
          actions={(
            <div className="inv-actions">
              <button className="btn btn-primary" onClick={() => { setStatus('loading'); setRetryTick(t => t + 1) }}>Try again</button>
              <button className="btn btn-outline" onClick={() => onNavigate('/')}>Go home</button>
            </div>
          )}
        />
      </div>
    )
  }

  if (gate === 'expired') {
    return (
      <div className="container yf-page page-enter">
        <StateBlock
          kind="empty"
          art={<Link2 size={38} aria-hidden />}
          title="This invite is no longer active"
          body="This invite link no longer works. Ask the trip owner for a new one. If you are already on this trip, open it from My trips."
          actions={(
            <div className="inv-actions">
              <button className="btn btn-primary" onClick={() => { setStatus('loading'); setRetryTick(t => t + 1) }}>Try again</button>
              <button className="btn btn-outline" onClick={() => onNavigate('/')}>Go home</button>
            </div>
          )}
        />
      </div>
    )
  }

  if (gate === 'loading') {
    return (
      <div className="container yf-page page-enter">
        <StateBlock kind="loading" title={phase === 'joining' && shownTrip ? `Joining “${shownTrip.name}”…` : 'Opening invite…'} />
      </div>
    )
  }

  // #804 (B1) — joined, but the plan did not load. The user IS a member; only
  // the page read failed. Retry re-reads the row and never joins again.
  if (phase === 'joined-unloaded') {
    // The membership exists; only the row could not be read. An unusable row
    // and a failed read are different answers, so the copy names which one.
    const incomplete = machine.reason === 'incomplete'
    return (
      <div className="container yf-page page-enter">
        <StateBlock
          kind="failed"
          art={<Link2 size={38} aria-hidden />}
          title={`You joined “${shownTrip?.name ?? 'this trip'}”`}
          body={incomplete
            ? 'The plan arrived in a form this screen cannot trust, so it was not opened. You are on the crew, so this is a read problem, not a join problem. Try again, or open it from My trips.'
            : 'The plan did not load. You are on the crew, so this is a read problem, not a join problem. Try again, or open it from My trips.'}
          actions={(
            <div className="inv-actions">
              <button className="btn btn-primary" onClick={retryJoin}>Try again</button>
              <button className="btn btn-outline" onClick={() => onNavigate('/trips')}>Go to My trips</button>
            </div>
          )}
        />
      </div>
    )
  }

  if (phase === 'failed' && machine.reason === 'owner-approval') {
    return (
      <div className="container yf-page page-enter">
        <StateBlock
          kind="failed"
          art={<Link2 size={38} aria-hidden />}
          title="Owner approval needed"
          body="Contact the trip owner about crew access."
          actions={<button className="btn btn-outline" onClick={() => onNavigate('/')}>Go home</button>}
        />
      </div>
    )
  }

  // #804 (B1/B5) — the join itself failed, so no membership exists. The typed
  // refusal stays distinct, so the screen names the actual remedy instead of
  // calling every outcome a dropped connection.
  if (phase === 'failed') {
    const refusal = machine.reason
    const copy = refusal === 'not-member'
      ? {
          title: 'This account is not on the trip',
          body: 'This invite opened a trip that is not shared with this account. Ask the organiser to invite this account, or log in with the account that was invited.',
        }
      : refusal === 'missing'
        ? {
            title: 'This trip is not available',
            body: 'The invite is valid, but its trip could not be found. Ask the organiser for a fresh link.',
          }
        : refusal === 'deleted'
          ? {
              title: 'This trip was deleted',
              body: 'The organiser deleted this trip, so the invite can no longer open it. Ask them to create a new trip and invite you again.',
            }
          : {
              title: 'Couldn’t join just now',
              body: 'The link may still be good. A dropped connection looks the same as a refused join. Try again, or ask the organiser for a fresh link.',
            }
    return (
      <div className="container yf-page page-enter">
        <StateBlock
          kind="failed"
          art={<Link2 size={38} aria-hidden />}
          title={copy.title}
          body={copy.body}
          actions={(
            <div className="inv-actions">
              <button className="btn btn-primary" onClick={retryJoin}>Try again</button>
              <button className="btn btn-outline" onClick={() => onNavigate('/')}>Go home</button>
            </div>
          )}
        />
      </div>
    )
  }

  // B-3 — the join was cut short by an account or access change, so this client
  // cannot say whether the membership exists. Saying "you joined" would be a
  // guess and saying "you did not join" would be a different guess, so the copy
  // says exactly what is known. Without this branch the screen fell through to
  // the "Opening invite…" spinner with no way out.
  if (phase === 'abandoned') {
    return (
      <div className="container yf-page page-enter">
        <StateBlock
          kind="failed"
          art={<Link2 size={38} aria-hidden />}
          title="We couldn’t confirm the join"
          body="Your account changed while we were joining, so we can’t tell whether it worked. Try again, or open My trips to check."
          actions={(
            <div className="inv-actions">
              <button className="btn btn-primary" onClick={retryJoin}>Try again</button>
              <button className="btn btn-outline" onClick={() => onNavigate('/trips')}>Go to My trips</button>
            </div>
          )}
        />
      </div>
    )
  }

  // State D: this account is already on the trip. No error styling, and the
  // only action is the plan itself.
  if (me && shownTrip && memberNow) {
    const member = alreadyMemberCopy()
    return (
      <div className="container yf-page page-enter inv-screen">
        <PageHeader
          headline={{ lead: member.headline }}
          actions={(
            <button className="btn btn-primary" onClick={() => onNavigate(openInviteTrip(shownTrip.id, me.id))}>{member.action}</button>
          )}
        />
      </div>
    )
  }

  // State B: a valid invite, signed in. The facts and one button; the join
  // runs only after the press.
  if (me && shownTrip && !memberNow && !joinAsked && phase === 'idle' && !isTripIdLink) {
    const confirm = inviteConfirmCopy(inviteFacts)
    const guideNote = recipientInviteCopy(inviteFacts).paidGuideNote
    return (
      <div className="container yf-page page-enter inv-screen">
        <PageHeader
          kicker="Trip invite"
          headline={{ lead: confirm.headline }}
          lede={confirm.sub}
          actions={(
            <div className="inv-actions">
              <button className="btn btn-primary" onClick={() => setJoinAskedFor(codeOrTripId)}>{confirm.primary}</button>
              <button className="btn btn-outline" onClick={() => onNavigate('/trips')}>{confirm.quiet}</button>
            </div>
          )}
          meta={guideNote ? <p className="small muted inv-paid-guide">{guideNote}</p> : null}
        />
      </div>
    )
  }

  if (!me) {
    // The state rides the gate, so a stale private row cannot settle a lookup
    // whose latest read failed — the notice and its retry stay reachable.
    if (needsProfileLookup(db.sessionUserId, !!me, profileState)) {
      return (
        <div className="container yf-page page-enter">
          <StateBlock
            kind="empty"
            art={<Mail size={38} aria-hidden />}
            title={`You’ve been invited to “${invitePreview(shownTrip ?? { name: '' }).name}”`}
            actions={<ProfileLookupNotice state={profileState} />}
          />
        </div>
      )
    }
    // State A: a valid invite, signed out. The common case: the reader was told
    // by a friend to tap a link. One primary action, one reassurance, and the
    // quiet read-only path, which reveals what the invite already knows.
    const copy = recipientInviteCopy(inviteFacts)
    const lookRows = inviteReadOnlyFacts(inviteFacts)
    return (
      <div className="container yf-page page-enter inv-screen">
        <PageHeader
          kicker="Trip invite"
          headline={{ lead: copy.headline }}
          lede={copy.facts}
          actions={(
            <button className="btn btn-primary" onClick={() => onNavigate(inviteSignupNext(codeOrTripId, isTripIdLink))}>{copy.primary}</button>
          )}
          meta={<p className="small muted inv-reassure">{copy.underPrimary}</p>}
        />
        <section className="inv-body" aria-labelledby="inv-role-line">
          <p id="inv-role-line" className="inv-role">{copy.roleLine}</p>
          {copy.paidGuideNote ? <p className="small muted inv-paid-guide">{copy.paidGuideNote}</p> : null}
          <details className="inv-look">
            <summary className="inv-quiet-link">{copy.lookFirst}</summary>
            <dl className="inv-look-facts">
              {lookRows.map(row => (
                <div key={row.label} className="inv-look-row">
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </details>
          <h2 className="inv-next-title">What happens next</h2>
          <ol className="inv-next">
            {copy.nextSteps.map(step => <li key={step}>{step}</li>)}
          </ol>
          {/* A query, not a fragment, so the native shell routes it like any other page. */}
          <a className="inv-quiet-link" {...appLink(copy.faqHref)}>{copy.faqLabel}</a>
        </section>
      </div>
    )
  }

  return (
    <div className="container yf-page page-enter">
      <StateBlock kind="loading" title={phase === 'joining' && shownTrip ? `Joining “${shownTrip.name}”…` : 'Opening invite…'} />
    </div>
  )
}

/** Raw trip UUIDs (legacy #/invite/<id> links) vs short invite codes. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
