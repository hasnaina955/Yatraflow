// ============ The static copy pages, as the build prerenders them (#1042) ============
// scripts/prerender-static-pages.mjs bundles this file with Vite's SSR build,
// renders each page with renderToStaticMarkup, and writes dist/<slug>/index.html
// from the built app shell. The page text is in the HTML a crawler or a
// link preview receives, with no script. The app still boots and replaces the
// body with createRoot (src/main.tsx), so this file is never a hydration target.
//
// Only the page component and its own copy live here. The card art and the
// origin belong to the driver and to scripts/page-cards.json, so this file stays
// free of Node-only imports and of the plain-JS api/ modules.
import type { ComponentType } from 'react'
import { AboutPage } from '../pages/AboutPage'
import { FaqPage } from '../pages/FaqPage'
import { ForCreatorsPage } from '../pages/ForCreatorsPage'
import { HowItWorksPage } from '../pages/HowItWorksPage'
import { LandingPage } from '../pages/Landing'
import { CreatorsIntro, ExploreIntro } from '../pages/ListingIntros'
import { UpdatesPage } from '../pages/UpdatesPage'
import { PrivacyPage } from '../pages/PrivacyPage'
import { TermsPage } from '../pages/TermsPage'
import { RefundPage } from '../pages/RefundPage'
import { ContactPage } from '../pages/ContactPage'
import { ShippingPage } from '../pages/ShippingPage'
import { DeleteAccountPage } from '../pages/DeleteAccountPage'
import { faqJsonLd } from '../lib/faqContent'
import { pageMeta, SITE_DESCRIPTION } from '../lib/pageTitle'

export type StaticPageSlug = 'faq' | 'how-it-works' | 'about' | 'for-creators' | 'updates' | 'explore' | 'creators' | 'privacy' | 'terms' | 'refund' | 'contact' | 'shipping' | 'delete-account'

export interface StaticPage {
  /** The route without a trailing slash. `/faq` is written to dist/faq/index.html. */
  slug: StaticPageSlug
  component: ComponentType
  /** The document title, the same string the router applies after boot. */
  title: string
  /** The meta description, the same string the router applies after boot. */
  description: string
  /** FAQPage data, for the one page that carries a schema. */
  jsonLd?: Record<string, unknown>
  /** True for a page with no card of its own in scripts/page-cards.json. It uses
   *  the site card (og-default.png), the same card the shell names. */
  siteCard?: true
}

/** The title and description one route carries. Throws when a page has none, so a
 *  missing description fails the build rather than shipping a page without one. */
function metaFor(slug: StaticPageSlug): { title: string; description: string } {
  const meta = pageMeta([slug])
  if (!meta.description) throw new Error(`/${slug} has no meta description to prerender`)
  return { title: meta.title, description: meta.description }
}

export const STATIC_PAGES: readonly StaticPage[] = [
  { slug: 'faq', component: FaqPage, ...metaFor('faq'), jsonLd: faqJsonLd() },
  { slug: 'how-it-works', component: HowItWorksPage, ...metaFor('how-it-works') },
  { slug: 'about', component: AboutPage, ...metaFor('about') },
  { slug: 'for-creators', component: ForCreatorsPage, ...metaFor('for-creators') },
  { slug: 'updates', component: UpdatesPage, ...metaFor('updates') },
  // The two listing pages. Their live lists load after boot, so the static body is
  // an intro with plain links (src/pages/ListingIntros.tsx). Before this they served
  // the bare shell, which gave a crawler no heading and the home page's description.
  { slug: 'explore', component: ExploreIntro, ...metaFor('explore'), siteCard: true },
  { slug: 'creators', component: CreatorsIntro, ...metaFor('creators'), siteCard: true },
  // The privacy policy has no card of its own, so it uses the site card.
  { slug: 'privacy', component: PrivacyPage, ...metaFor('privacy'), siteCard: true },
  // The legal pages Razorpay checks. They have no card of their own, so they use the site card.
  { slug: 'terms', component: TermsPage, ...metaFor('terms'), siteCard: true },
  { slug: 'refund', component: RefundPage, ...metaFor('refund'), siteCard: true },
  { slug: 'contact', component: ContactPage, ...metaFor('contact'), siteCard: true },
  { slug: 'shipping', component: ShippingPage, ...metaFor('shipping'), siteCard: true },
  { slug: 'delete-account', component: DeleteAccountPage, ...metaFor('delete-account'), siteCard: true },
]

/** The home page, as the build prerenders it into dist/index.html. The driver
 *  keeps the bare app shell as dist/app.html, and the SPA catch-all serves that
 *  file, so no other route gets the home page's text or its canonical. */
export interface HomePrerender {
  component: ComponentType
  /** The document title, the same string the router applies after boot. */
  title: string
  /** The site description that index.html ships. */
  description: string
}

/** The landing page with no router. A link in the static copy is a plain href,
 *  and the app replaces the body when it boots. */
function PrerenderedLanding() {
  return <LandingPage onNavigate={() => {}} />
}

export const HOME_PAGE: HomePrerender = {
  component: PrerenderedLanding,
  title: pageMeta([]).title,
  description: SITE_DESCRIPTION,
}
