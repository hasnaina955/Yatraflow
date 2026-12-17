// The browser-tab title for each route.
//
// `index.html` carries one static title, so every route shared it: a traveller
// with four tabs open saw one site title four times,
// and a bookmark of a specific itinerary was indistinguishable from a bookmark
// of the site. The route is the only thing that changes, so the mapping lives
// here rather than inline in the shell.
//
// Pure and argument-taking, so it is testable without a router or a DOM. The
// route segments are passed already split (App.tsx splits them for the router
// anyway) and the `subject` — a trip name, an itinerary title, a creator's
// name — is supplied by whoever holds that data. App deliberately slices its
// store subscriptions, so it does not read the trips table just to title a tab;
// the page that already has the record refines the title itself.

import { HERO_HEADLINE, HERO_SUPPORT } from './positioning'
import {
  FAQ_TITLE, FAQ_DESCRIPTION,
  UPDATES_TITLE, UPDATES_DESCRIPTION,
  HOW_IT_WORKS_TITLE, HOW_IT_WORKS_DESCRIPTION,
  PRIVACY_TITLE, PRIVACY_DESCRIPTION,
  TERMS_TITLE, TERMS_DESCRIPTION,
  REFUND_TITLE, REFUND_DESCRIPTION,
  CONTACT_TITLE, CONTACT_DESCRIPTION,
  SHIPPING_TITLE, SHIPPING_DESCRIPTION,
  DELETE_ACCOUNT_TITLE, DELETE_ACCOUNT_DESCRIPTION,
} from './pageMetadata'
import { extractGuideId, guidePath, isPrivateTripId, isPublicGuideAddress, isPublicGuideId } from './guideAddress'
import { normalizeCreatorHandle } from './creatorHandle'
import type { PublishedItinerary } from '../data/types'

export const SITE = 'YatraFlow'

/** Route head -> title, for the routes that need nothing looked up. */
const STATIC: Record<string, string> = {
  '': `${SITE}: Plan Indian trips together`,
  about: `About · ${SITE}`,
  auth: `Sign in · ${SITE}`,
  claim: `Private creator invitation · ${SITE}`,
  trips: `Your trips · ${SITE}`,
  new: `New trip · ${SITE}`,
  explore: `Explore itineraries · ${SITE}`,
  creators: `Creator rankings · ${SITE}`,
  'for-creators': `For Indian travel creators · ${SITE}`,
  'creator-hub': `Creator hub · ${SITE}`,
  purchases: `My purchases · ${SITE}`,
  admin: `Admin · ${SITE}`,
  profile: `Profile · ${SITE}`,
  join: `Join a trip · ${SITE}`,
  invite: `Join a trip · ${SITE}`,
  share: `A shared trip · ${SITE}`,
  faq: FAQ_TITLE,
  updates: UPDATES_TITLE,
  'how-it-works': HOW_IT_WORKS_TITLE,
  privacy: PRIVACY_TITLE,
  terms: TERMS_TITLE,
  refund: REFUND_TITLE,
  contact: CONTACT_TITLE,
  shipping: SHIPPING_TITLE,
  'delete-account': DELETE_ACCOUNT_TITLE,
}

/** The site description that index.html ships. The prerendered home page
 *  carries the same string. */
export const SITE_DESCRIPTION = `${HERO_HEADLINE} ${HERO_SUPPORT}`

/** The story page's meta description (#1042, owner-approved copy). */
export const ABOUT_DESCRIPTION =
  'YatraFlow helps groups plan Indian trips together, with every stop, hour and rupee in one shared plan. See what it does today and what comes next.'

/** The creator page's meta description (#1042, owner-approved copy). */
export const FOR_CREATORS_DESCRIPTION =
  'Turn your India travel content into timed itineraries that your audience can copy and change. See what YatraFlow gives creators today and what is next.'

/** The Explore page's meta description (draft copy, for owner review). */
export const EXPLORE_DESCRIPTION =
  'Browse timed India itineraries from travellers and creators. See every stop, drive hour and rupee, then copy a route and change it for your group.'

/** The creator rankings page's meta description (draft copy, for owner review). */
export const CREATORS_DESCRIPTION =
  'See which Indian travel creators publish the routes that travellers copy and use most. The ranking counts real forks of each route, not follower counts.'

/** Route head -> the meta description a page carries. Every other route keeps
 *  the site description that index.html ships. */
const DESCRIPTIONS: Record<string, string> = {
  faq: FAQ_DESCRIPTION,
  updates: UPDATES_DESCRIPTION,
  'how-it-works': HOW_IT_WORKS_DESCRIPTION,
  about: ABOUT_DESCRIPTION,
  'for-creators': FOR_CREATORS_DESCRIPTION,
  explore: EXPLORE_DESCRIPTION,
  creators: CREATORS_DESCRIPTION,
  privacy: PRIVACY_DESCRIPTION,
  terms: TERMS_DESCRIPTION,
  refund: REFUND_DESCRIPTION,
  contact: CONTACT_DESCRIPTION,
  shipping: SHIPPING_DESCRIPTION,
  'delete-account': DELETE_ACCOUNT_DESCRIPTION,
}

/** The app's own pages: a signed-in account's screens, and the share, invite and
 *  creation pages of one record. They are not for search, so they carry noindex and
 *  no canonical (#1042). Public guide pages (/trip/<slug>-pub_<id> and /pub/<id>)
 *  are not private. */
const PRIVATE_ROUTES: ReadonlySet<string> = new Set([
  'mytrips', 'trips', 'new', 'profile', 'purchases', 'creator-hub', 'admin', 'auth',
  'created', 'share', 'join', 'invite', 'claim',
])

/** Whether a route is one of the app's own private pages. */
export function isPrivateRoute(parts: string[]): boolean {
  if (parts[0] === 'trip') return !(parts.length === 2 && isPublicGuideAddress(parts[1]))
  return PRIVATE_ROUTES.has(parts[0] ?? '')
}

/** The path a route names as its own canonical address, or null when the route
 *  names none. The home page, the copy pages and the two listing pages (/explore
 *  and /creators) name themselves. A query such as /explore?q=goa names the bare
 *  page. A guide needs its active record to resolve an old address or stored
 *  slug. Every other route names none, so no page inherits the home page's
 *  canonical (#1042). */
export function canonicalPath(
  parts: string[],
  publication?: Pick<PublishedItinerary, 'id' | 'title' | 'slug' | 'unpublishedAt'> | null,
): string | null {
  const head = parts[0] ?? ''
  if (!head) return '/'
  if (head === 'trip' || head === 'pub') {
    if (parts.length !== 2) return null
    const id = head === 'trip' ? extractGuideId(parts[1]) : isPublicGuideId(parts[1]) ? parts[1] : null
    if (!id || !publication || publication.id !== id || publication.unpublishedAt != null) return null
    return guidePath(id, publication.title, publication.slug)
  }
  if (head === 'creators') {
    if (parts.length === 1) return '/creators'
    if (parts.length === 2) {
      const handle = normalizeCreatorHandle(parts[1])
      return handle ? `/creators/${handle}` : null
    }
    return null
  }
  if (Object.prototype.hasOwnProperty.call(DESCRIPTIONS, head)) return `/${head}`
  return null
}

/** Routes whose title is the record's own name when we have it. */
const NAMED: Record<string, string> = {
  pub: 'Itinerary',
  mytrips: 'Trip',
  creator: 'Creator',
}

/** The route's segments, with a query string stripped — it rides on the head
 *  segment (`/auth?mode=signup` must still match `auth`). App.tsx derives its
 *  router segments from this same helper, so a title and the route it names
 *  can never disagree about what a URL means. */
export function routeParts(route: string): string[] {
  return route.split('/').filter(Boolean).map(s => s.split('?')[0])
}

export function pageTitle(parts: string[], subject?: string | null): string {
  const head = parts[0] ?? ''
  if (!head) return STATIC['']
  if (head === 'trip') {
    const fallback = parts[1] && isPrivateTripId(parts[1]) ? 'Trip' : 'Itinerary'
    return `${subject || fallback} · ${SITE}`
  }
  if (head === 'creators' && parts[1]) return `${subject || 'Creator'} · ${SITE}`
  if (head in NAMED) return `${subject || NAMED[head]} · ${SITE}`
  return STATIC[head] ?? SITE
}

/** The title and the meta description for one route. App applies both, so a
 *  page's own SEO copy ships with the route rather than with a DOM call. */
export function pageMeta(parts: string[], subject?: string | null): { title: string; description: string | null } {
  const head = parts[0] ?? ''
  return {
    title: pageTitle(parts, subject),
    description: head === 'creators' && parts[1] ? null : (DESCRIPTIONS[head] ?? null),
  }
}
