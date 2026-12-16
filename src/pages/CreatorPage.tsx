// ============ Public creator page — #/creator/:id ============
// The shareable destination for the creator chips on Explore cards and the
// public itinerary pages: the v2 storefront — hero, featured route, route
// library — over real fields alone. Works logged-out (profiles and publications
// are public app-wide). The presentational parts live in the Store* components;
// this page keeps every data read, every state decision and the shared card
// behaviour the guards pin.
import { countNoun } from '../lib/creatorCopy'
import { useCreatorFollows } from '../hooks/useCreatorFollows'
import { creatorFollowerCountLabel, type CreatorFollowApi } from '../lib/creatorFollows'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link2 } from 'lucide-react'
import { currentUser, useSessionUserId, usePublished, userById, useDb, rereadPublicSlices } from '../store/store'
import { creatorPath, resolveCreatorByParam } from '../lib/creatorHandle'
import { currentRoute, replaceRoute } from '../lib/router'
import { pageTitle } from '../lib/pageTitle'
import { forkPublication } from '../lib/forkPub'
import { currentCreatorShareUrl } from '../lib/shareUrl'
import { useSavedPubs } from '../lib/savedPubs'
import { sliceState, emptyCopyFor, rowsView } from '../lib/readState'
import { appLink } from '../lib/appLink'
import { exploreDeparture, restoreExploreLink, type CreatorReturn } from '../lib/exploreReturn'
import {
  coverLinks, storefrontFigures, publishingSince, creatorShowcase,
} from '../lib/creatorStorefront'
import { FeaturedCard } from '../components/explore/FeaturedCard'
import { StoreHero } from '../components/creator/StoreHero'
import { StoreStatesGrid } from '../components/creator/StoreStatesGrid'
import { StoreFeaturedFacts } from '../components/creator/StoreFeaturedFacts'
import { StoreWeekend } from '../components/creator/StoreWeekend'
import { CreatorIndiaRank } from '../components/creator/CreatorIndiaRank'
import { plannedKilometres } from '../lib/creatorFacts'
import { StoreLibrary } from '../components/creator/StoreLibrary'
import { StoreBand } from '../components/creator/StoreBand'
import { StorePosts } from '../components/creator/StorePosts'
import { useCreatorPosts } from '../hooks/useCreatorPosts'
import { visiblePosts, creatorPostRef, creatorPostsApi, type CreatorPostsApi } from '../lib/creatorPosts'
import { StateBlock } from '../components/page/StateBlock'
import { OwnerLayer } from '../components/creator/OwnerLayer'
import {
  fetchCreatorPageViews, fetchCreatorShareSources, bumpCreatorPageView, creatorPageSource, failedOwnerRead,
  type OwnerRead, type OwnerReads,
} from '../lib/creatorOwnerReads'
import { fetchCreatorFunnel, fetchCreatorSales } from '../lib/unlock'
import { deriveActualSales } from '../lib/earnings'

function useOwnerRows<T>(identity: string, enabled: boolean, attempt: number, load: (signal: AbortSignal) => Promise<T[]>): OwnerRead<T> {
  const [settled, setSettled] = useState<{ identity: string; attempt: number; load: typeof load; read: OwnerRead<T> } | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const ac = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new DOMException('The owner read timed out', 'TimeoutError')
        ac.abort(error)
        reject(error)
      }, 10_000)
    })
    void Promise.race([load(ac.signal), timeout]).then(data => {
      if (alive) setSettled({ identity, attempt, load, read: { kind: 'ready', data, at: Date.now() } })
    }).catch(() => {
      if (alive) setSettled(previous => {
        const kept = previous?.identity === identity ? previous.read : null
        const read = failedOwnerRead(kept)
        return { identity, attempt, load, read }
      })
    }).finally(() => { clearTimeout(timer) })
    return () => { alive = false; clearTimeout(timer); ac.abort() }
  }, [identity, enabled, attempt, load])
  if (settled?.identity !== identity) return { kind: 'reading', data: null, at: null }
  if (settled.attempt !== attempt || settled.load !== load) return { kind: 'reading', data: settled.read.data, at: settled.read.at }
  return settled.read
}

const UUID_PARAM_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function syncCreatorDocumentTitle(name: string): void {
  document.title = pageTitle(['creator'], name)
}

type CreatorPageProps = {
  creatorId: string
  initial?: CreatorReturn | null
  onOpenGuide?: (saved: Omit<CreatorReturn, 'session'>) => void
  followsApi?: CreatorFollowApi
  postsApi?: CreatorPostsApi
  onNavigate: (r: string) => void
  ownerReads?: OwnerReads
  onOwnerRetry?: () => void
  onPageVisit?: typeof bumpCreatorPageView
}

export function CreatorPage(props: CreatorPageProps) {
  const { users } = useDb()
  const resolved = resolveCreatorByParam(users, props.creatorId)
  const creatorId = resolved?.id ?? (UUID_PARAM_RE.test(props.creatorId) ? props.creatorId : '')
  return (
    <div className="page-enter cr-store-page">
      <CreatorPageInner key={creatorId} {...props} creatorId={creatorId} />
    </div>
  )
}

function CreatorPageInner({ creatorId, initial, onOpenGuide, onNavigate, ownerReads, onOwnerRetry, onPageVisit = bumpCreatorPageView, followsApi, postsApi = creatorPostsApi }: CreatorPageProps) {
  const root = useRef<HTMLDivElement>(null)
  const pending = useRef(initial)
  const [start, setStart] = useState(initial?.start ?? null)
  const [thisMonth, setThisMonth] = useState(initial?.thisMonth ?? false)
  const [newestFirst, setNewestFirst] = useState(initial?.newestFirst ?? false)
  const me = useSessionUserId()
  const published = usePublished()
  const db = useDb()
  const { sliceReads } = db
  const creator = userById(creatorId)
  const viewer = currentUser(db)
  const follows = useCreatorFollows(creatorId, viewer?.id ?? null, followsApi)
  const { isSaved, toggleSaved } = useSavedPubs()

  // #364: a failed profiles read used to land here as "Creator not found" —
  // the same friendly copy a wrong link gets. Three states, and the failure is
  // checked FIRST so it can never be mistaken for an absent creator.
  const profileRead = sliceState(sliceReads, 'profiles')
  const pubsRead = sliceState(sliceReads, 'suggested itineraries')
  // Retry re-issues the read; it does not merely re-render the same empty array.
  const retry = () => { void rereadPublicSlices() }

  // #800: retained crew identity and public creator availability are different
  // things. A disabled account keeps its card — name and avatar for crews it
  // already belongs to — but its public creator route must not render. The check
  // is the derived `creatorAvailable` signal, not the creator badge, so a former
  // creator with live publications stays listable once re-enabled. Without this,
  // the page rendered for any identity that merely existed.
  const creatorUnavailable = creator !== undefined && !creator.profile.creatorAvailable
  // #585 — this is the creator's PUBLIC catalog, so #350's vocabulary applies:
  // a plan that came down leaves the page. The creator's own hub keeps the row
  // on purpose (its sales history and funnel live there) — the two surfaces
  // disagree deliberately. The stat tiles below read this same filtered list,
  // so they claim only what a visitor can actually see; a buyer who kept the
  // plan reaches it through their purchases shelf, which gates nothing away.
  const { pubs, pick, featured, cover: lead } = useMemo(
    () => creatorShowcase(published, creatorId, creator?.profile.featuredPubId),
    [published, creatorId, creator?.profile.featuredPubId],
  )
  const figures = useMemo(() => storefrontFigures(pubs, pubsRead), [pubs, pubsRead])
  const since = useMemo(() => publishingSince(pubs), [pubs])
  const km = plannedKilometres(pubs)
  const [month] = useState(() => new Date().getMonth())
  // #704 / R23: a failed refresh keeps the rows already on screen and says so.
  // Only a failed read with nothing retained hides the list.
  const pubsView = rowsView(pubsRead, pubs.length)
  const isOwner = me === creatorId && creatorId !== ''
  const [preview, setPreview] = useState(initial?.preview ?? false)
  const [ownerAttempt, setOwnerAttempt] = useState(0)
  const [postAttempt, setPostAttempt] = useState(0)
  // G8: a disabled or missing creator gets no post read. The database hides their posts too.
  const posts = useCreatorPosts(creator && !creatorUnavailable && creatorId ? creatorId : null, postsApi, postAttempt)
  const [ownerNow, setOwnerNow] = useState(() => Date.now())
  const ownerEnabled = isOwner && Boolean(creator) && !creatorUnavailable && !ownerReads
  const ownerIdentity = `${me ?? ''}:${creatorId}`
  const allOwnerPubs = useMemo(() => published.filter(pub => pub.creatorId === creatorId), [published, creatorId])
  const loadSales = useCallback(async (signal: AbortSignal) =>
    deriveActualSales(await fetchCreatorSales({ signal }), allOwnerPubs).rows, [allOwnerPubs])
  const loadFunnel = useCallback((signal: AbortSignal) => fetchCreatorFunnel({ days: 30, signal }), [])
  const loadSources = useCallback((signal: AbortSignal) => fetchCreatorShareSources(30, { signal }), [])
  const loadVisits = useCallback((signal: AbortSignal) => fetchCreatorPageViews(30, { signal }), [])
  const sales = useOwnerRows(ownerIdentity, ownerEnabled, ownerAttempt, loadSales)
  const funnel = useOwnerRows(ownerIdentity, ownerEnabled, ownerAttempt, loadFunnel)
  const sources = useOwnerRows(ownerIdentity, ownerEnabled, ownerAttempt, loadSources)
  const visits = useOwnerRows(ownerIdentity, ownerEnabled, ownerAttempt, loadVisits)
  const canonicalCreatorPath = creator && !creatorUnavailable && creator.profile.creatorHandle
    ? creatorPath(creator.id, creator.profile.creatorHandle)
    : null
  useEffect(() => {
    if (!canonicalCreatorPath) return
    const cur = currentRoute()
    const qAt = cur.indexOf('?')
    const curPath = qAt >= 0 ? cur.slice(0, qAt) : cur
    const curSearch = qAt >= 0 ? cur.slice(qAt) : ''
    if (curPath === canonicalCreatorPath) return
    if (curPath.startsWith('/creator/') || curPath.startsWith('/creators/')) {
      replaceRoute(`${canonicalCreatorPath}${curSearch}`, { notify: true })
    }
  }, [canonicalCreatorPath])
  const creatorName = creator && !creatorUnavailable ? creator.profile.name : undefined
  useEffect(() => {
    if (!creatorName) return
    syncCreatorDocumentTitle(creatorName)
  }, [creatorName])
  useEffect(() => {
    if (!creator || creatorUnavailable || profileRead !== 'ready' || isOwner || !creatorId) return
    void onPageVisit(creatorId, creatorPageSource(window.location.search), me, creatorPostRef(window.location.search))
  }, [creator, creatorUnavailable, profileRead, isOwner, creatorId, me, onPageVisit])

  useEffect(() => {
    if (!pending.current || !creator || creatorUnavailable || pubsRead === 'reading') return
    if (pending.current.shelf === 'posts' && posts.kind === 'reading') return
    const frame = requestAnimationFrame(() => {
      if (root.current && pending.current) restoreExploreLink(root.current, pending.current)
      pending.current = null
    })
    return () => cancelAnimationFrame(frame)
  }, [creator, creatorUnavailable, pubsRead, posts.kind])

  if (!creator || creatorUnavailable) {
    // A broken read is not an absent creator. The distinction is the whole bug.
    // A disabled creator is an absent creator too, and gets the same not-found
    // copy rather than a page that names them.
    if (profileRead !== 'ready') {
      const copy = emptyCopyFor(profileRead, 'this creator', retry)
      return (
        <div className="container">
          <StateBlock kind={profileRead === 'reading' ? 'loading' : 'failed'}
            icon={<Link2 size={38} aria-hidden />}
            title={copy.title} body={copy.body}
            actions={profileRead === 'reading' ? undefined
              : <button className="btn btn-primary" onClick={retry}>Try again</button>} />
        </div>
      )
    }
    return (
      <div className="container">
        <StateBlock kind="empty" icon={<Link2 size={38} aria-hidden />} title="Creator not found"
          body="This page may have been removed, or the link is wrong."
          actions={<button className="btn btn-primary" onClick={() => { onNavigate('/explore') }}>Back to Explore</button>} />
      </div>
    )
  }

  // The public handle and the legacy /c/ path both serve a creator preview.
  const postRows = posts.kind === 'ready' ? posts.value : posts.kind === 'reading' ? posts.previous : undefined
  const notes = profileRead === 'ready' ? creator.profile.planningNotes : undefined
  const links = coverLinks(pubs.length > 0, !!featured, !!postRows && visiblePosts(postRows, pubs).length > 0, !!notes?.length)
  const shareLink = currentCreatorShareUrl(creatorId, creator.profile.creatorHandle)
  const featuredKicker = pick ? `Featured by ${creator.profile.name}` : featured ? `Most forked of ${countNoun(pubs.length, 'route')}` : undefined

  return (
    <div ref={root} onClickCapture={event => {
      const departure = exploreDeparture(event)
      if (!departure || !(event.target instanceof Element)) return
      const shelf = event.target.closest('.cr-store-featured') ? 'featured'
        : event.target.closest('.cr-store-seasonal') ? 'seasonal'
        : event.target.closest('.cr-store-posts') ? 'posts' : 'library'
      onOpenGuide?.({ ...departure, shelf, from: currentRoute(), start, thisMonth, newestFirst, preview })
    }}>
      {isOwner && <div className="container cr-store-tools">
        <a className="text-link" {...appLink('/creator-hub')}>Creator hub</a>
        <button type="button" className="btn btn-outline btn-sm" aria-pressed={preview}
          onClick={() => setPreview(!preview)}>{preview ? 'Back to your view' : 'Visitor view'}</button>
      </div>}
      <StoreHero
        creator={creator}
        heading={<h1>{creator.profile.name}</h1>}
        cover={lead}
        publishingSince={since}
        shareUrl={shareLink}
        followerCount={follows.count.kind === 'ready'
          ? `${creatorFollowerCountLabel(follows.count)} ${follows.count.value === 1 ? 'follower' : 'followers'}`
          : follows.count.kind === 'reading' ? 'Loading followers…' : undefined}
        follow={!isOwner && creator.profile.isCreator ? me && !viewer
          ? <span role="status">{profileRead === 'failed' ? 'Follow status unavailable' : 'Loading follow status…'}</span>
          : <div className="cr-store-follow">
          <button type="button" className="btn btn-outline cr-store-follow-button"
            disabled={follows.busy || follows.following.kind === 'reading'}
            aria-pressed={follows.following.kind === 'ready' ? follows.following.value : undefined}
            aria-label={follows.following.kind === 'failed' ? 'Retry follow status' : undefined}
            onClick={() => { if (!me) onNavigate(`/auth?next=${encodeURIComponent(creatorPath(creator))}`); else if (follows.following.kind === 'failed') follows.refresh(); else void follows.toggle() }}>
            {follows.busy ? 'Saving…' : follows.following.kind === 'failed' ? 'Retry' : follows.following.kind === 'reading' ? 'Loading…' : follows.following.value ? 'Following' : 'Follow'}
          </button>
          {follows.following.kind === 'failed' && <span role="status">Follow status: Unavailable</span>}
          {follows.error && <span role="status">{follows.error}</span>}
        </div> : undefined}
        figures={figures}
        loading={pubsRead === 'reading'}
        plannedKm={pubsRead === 'ready' ? km : undefined}
        rank={<CreatorIndiaRank creatorId={creatorId} />}
        routeCount={pubs.length}
        showBrowse={pubs.length > 0}
        links={links}
      />

      {follows.count.kind === 'failed' && <p className="container cr-store-follow-retry" role="status">
        YatraFlow followers: Unavailable. <button type="button" className="btn btn-ghost btn-sm" onClick={follows.refresh}>Retry follower count</button>
      </p>}
      {featured && (
        <section className="container cr-store-featured" id="creator-featured" tabIndex={-1} aria-label="Featured route">
          <FeaturedCard
            pub={featured}
            creator={creator}
            kicker={featuredKicker}
            reason={pick ? `Selected by ${creator.profile.name}` : undefined}
            showPriceTag={false}
            facts={<StoreFeaturedFacts pub={featured} month={month} showMonths={pubsRead === 'ready'} />}
            saved={isSaved(featured.id)}
            needsLogin={!me}
            onFork={() => { void forkPublication(featured, me, onNavigate, undefined, 'creator') }}
            onToggleSave={() => { toggleSaved(featured.id) }}
          />
        </section>
      )}

      <StoreStatesGrid pubs={pubs} read={pubsRead} />
      {pubsRead === 'failed' ? <p className="cr-store-facts" role="status">Route facts: Unavailable</p> : null}

      <StoreLibrary
        featuredId={featured?.id} newestFirst={newestFirst} setNewestFirst={setNewestFirst}
        start={start} setStart={setStart} thisMonth={thisMonth} setThisMonth={setThisMonth}
        owner={isOwner && !preview}
        name={creator.profile.name}
        pubs={pubs}
        view={pubsView}
        read={pubsRead}
        month={month}
        retry={retry}
        creator={creator}
        savedIds={isSaved}
        needsLogin={!me}
        onFork={pub => { void forkPublication(pub, me, onNavigate, undefined, 'creator') }}
        onToggleSave={toggleSaved}
        onNavigate={onNavigate}
        emptyIsNotCreator={!creator.profile.isCreator}
      />

      <StorePosts creatorName={creator.profile.name} posts={posts} pubs={pubs} isOwner={isOwner && !preview}
        retry={() => { setPostAttempt(n => n + 1) }} />

      {featured && (
        <StoreWeekend
          key={featured.id}
          pub={featured}
          creatorName={creator.profile.name}
          signedIn={Boolean(me)}
          onCopy={plan => { void forkPublication(featured, me, onNavigate, undefined, 'creator', null, plan) }}
        />
      )}

      {profileRead === 'failed' ? <p className="cr-store-planning" role="status">Planning notes: Unavailable</p>
        : !!notes?.length && <section className="container cr-store-planning" id="creator-about" tabIndex={-1} aria-label="Planning notes">
            <h2>How {creator.profile.name} plans</h2>
            <ul>{notes.map((note, index) => {
              const [title, ...body] = note.split('\n')
              return <li key={index}>
                <h3>{body.length && title.trim() ? title : `Planning note ${index + 1}`}</h3>
                <p>{body.length && title.trim() ? body.join('\n') : note}</p>
              </li>
            })}</ul>
          </section>}

      {(!isOwner || preview) && <StoreBand />}
      {isOwner && !preview && <OwnerLayer creator={{ id: creator.id, kind: 'public', profile: creator.profile }} pubs={pubs}
            pubsRead={pubsRead} retryPubs={retry} shareLink={shareLink} now={ownerNow}
            reads={ownerReads ?? { sales, funnel, sources, visits }}
            retry={() => {
              setOwnerNow(Date.now())
              if (onOwnerRetry) onOwnerRetry()
              else setOwnerAttempt(attempt => attempt + 1)
            }}
            onPreview={() => {
              setPreview(true)
              root.current?.querySelector<HTMLButtonElement>('.cr-store-tools button')?.focus()
              window.scrollTo({ top: 0, behavior: 'instant' })
            }} />}
    </div>
  )
}
