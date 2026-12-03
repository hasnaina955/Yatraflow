// The one list of full SPA route shapes (#1105). The vercel.json rewrite test
// compiles these patterns and checks that a rewrite serves each one, and
// tests/route-table.test.ts checks that App.tsx names no segment missing here.
// So a new route needs a line here, and the rewrite test then fails
// until vercel.json serves it too.
//
// Syntax: path-to-regexp 6, the same syntax the rewrite test already compiles.
// Pure: no React, no DOM. App.tsx reads this list through `ROUTED_SEGMENTS`
// (lib/routes.ts), so it does not import the table directly.

/** The workspace tabs a trip URL may name, as `/trip/<id>/<tab>`. The rewrite
 *  serves exactly these, so a tab added here must also be added to the
 *  `trip/[^/]+(?:/(?:…))?` group in vercel.json. */
export const TRIP_TAB_SEGMENTS: readonly string[] = [
  'overview', 'board', 'map', 'timeline', 'group', 'budget', 'share', 'settings',
  'suggestions', 'decisions',
]

/** Every full route shape the app answers. The bare `/` is not listed: Vercel
 *  serves the root document itself, not through a rewrite. */
export const ROUTE_TABLE: readonly string[] = [
  '/claim',
  '/pub/:slug',
  '/trips',
  '/new',
  '/created/:tripId',
  '/trip/:tripId',
  `/trip/:tripId/:tab(${TRIP_TAB_SEGMENTS.join('|')})`,
  '/share/:payload',
  '/join/:code',
  '/invite/:tripId',
  '/creator/:creatorId',
  '/explore',
  '/creators',
  '/for-creators',
  '/auth',
  '/profile',
  '/purchases',
  '/creator-hub',
  '/admin',
  '/dmca',
  // Public static page: it reads no store data and carries its own SEO title.
  '/updates',
  '/faq',
  '/how-it-works',
  '/about',
  '/privacy',
]

/** The first segment of each table entry, once each: the set the router's
 *  known-or-unknown check and the legacy hash bridge read. */
export function routeHeads(): string[] {
  return [...new Set(ROUTE_TABLE.map(pattern => pattern.split('/')[1]))]
}
