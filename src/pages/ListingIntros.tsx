// ============ The static first paint of /explore and /creators ============
// The build prerenders these two intros into dist/explore/index.html and
// dist/creators/index.html (scripts/prerender-static-pages.mjs), so the HTML a
// crawler receives has the page's own heading, its own words and plain links.
// Before this, both routes served the bare app shell: no heading, no text, and
// the home page's description.
//
// They read no store data, so they render in node. The live list is not here:
// the catalogue comes from the database after boot, and the app replaces this
// body with the real page (src/main.tsx). The headings and the ledes are the
// same words the live pages show (ExploreHero, CreatorRankings), so a reader
// sees no change of meaning when the app takes over. No count, no rank and no
// catalogue-derived creator name appears here, because the build has no catalogue
// to read. The fixed lists are YatraFlow's own ready-made guides and the creator
// pages in FEATURED_CREATORS (src/lib/featuredGuides.js), so each has a plain
// link from a page a crawler can read.
import { PageHeader } from '../components/page/PageHeader'
import { appLink } from '../lib/appLink'
import { FEATURED_CREATORS, FEATURED_GUIDES } from '../lib/featuredGuides'

/** The trip cost calculators. The same five paths the sitemap lists. */
export const CALCULATOR_LINKS: readonly { href: `/${string}`; label: string }[] = [
  { href: '/trip-cost-calculators/', label: 'All trip cost calculators' },
  { href: '/goa-trip-cost-calculator/', label: 'Goa trip cost calculator' },
  { href: '/rajasthan-trip-cost-calculator/', label: 'Rajasthan trip cost calculator' },
  { href: '/meghalaya-trip-cost-calculator/', label: 'Meghalaya trip cost calculator' },
  { href: '/ladakh-trip-cost-calculator/', label: 'Ladakh trip cost calculator' },
]

/** A plain list of links. Each one is a real href, so a crawler can follow it. */
function LinkList({ links }: { links: readonly { href: `/${string}`; label: string }[] }) {
  return (
    <ul>
      {links.map(link => (
        <li key={link.href}><a className="text-link" {...appLink(link.href)}>{link.label}</a></li>
      ))}
    </ul>
  )
}

export function ExploreIntro() {
  return (
    <div className="container yf-page">
      <PageHeader
        kicker="Explore · plans from the community"
        headline={{ lead: 'Find a plan, fork it,', accent: 'make it yours.' }}
        lede="Timed Indian itineraries you can fork, adjust, and make yours."
      />
      <section aria-labelledby="explore-intro-what">
        <h2 id="explore-intro-what">What you find here</h2>
        <p>
          Each itinerary is a day-by-day India route that a traveller or a creator published.
          It shows the stops in order, realistic drive hours, stay tips and the budget in rupees.
          Fork a route to copy it into your own trip, then change the dates, the stops and the group size.
        </p>
      </section>
      <section aria-labelledby="explore-intro-guides">
        <h2 id="explore-intro-guides">Ready-made itineraries from YatraFlow</h2>
        <LinkList links={FEATURED_GUIDES.map(guide => ({ href: guide.path, label: guide.title }))} />
      </section>
      <section aria-labelledby="explore-intro-plan">
        <h2 id="explore-intro-plan">Plan the cost first</h2>
        <p>Estimate what a trip costs before you pick a route.</p>
        <LinkList links={CALCULATOR_LINKS} />
      </section>
      <section aria-labelledby="explore-intro-more">
        <h2 id="explore-intro-more">More from YatraFlow</h2>
        <LinkList links={[
          { href: '/how-it-works', label: 'How YatraFlow works' },
          { href: '/creators', label: 'Creator rankings' },
          ...FEATURED_CREATORS.map(creator => ({ href: creator.path, label: creator.label })),
          { href: '/for-creators', label: 'YatraFlow for travel creators' },
          { href: '/faq', label: 'YatraFlow FAQ' },
        ]} />
      </section>
    </div>
  )
}

export function CreatorsIntro() {
  return (
    <div className="container yf-page">
      <PageHeader
        kicker="Creator rankings"
        headline={{ lead: 'Most forked', accent: 'creators' }}
        lede="Ranked by forks of live public routes. Ties go to more live routes, then name."
      />
      <section aria-labelledby="creators-intro-how">
        <h2 id="creators-intro-how">How the ranking works</h2>
        <p>
          The ranking counts how many travellers fork each creator&apos;s live public routes.
          A fork is a traveller who copies a route into their own trip to use it.
          Follower counts do not change the rank, so a creator who knows one region well can rank above a large account.
        </p>
      </section>
      <section aria-labelledby="creators-intro-pages">
        <h2 id="creators-intro-pages">Creator pages</h2>
        <LinkList links={FEATURED_CREATORS.map(creator => ({ href: creator.path, label: creator.label }))} />
      </section>
      <section aria-labelledby="creators-intro-more">
        <h2 id="creators-intro-more">See the routes</h2>
        <LinkList links={[
          { href: '/explore', label: 'Explore itineraries' },
          { href: '/for-creators', label: 'Publish your own routes: YatraFlow for creators' },
          { href: '/how-it-works', label: 'How YatraFlow works' },
          { href: '/faq', label: 'YatraFlow FAQ' },
        ]} />
      </section>
    </div>
  )
}
