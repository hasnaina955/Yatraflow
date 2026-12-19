// ============ For Indian travel creators ============
// Visitors can read the page without signing in. The main action depends on creator access.
//
// The h1 is the locked C17 creator line, word for word. The page never states
// a payout, an amount or a date. What is live today and what is building next
// sit in separate sections, and each one names only shipped behaviour.
import {
  ArrowRight, Link2, MessageCircle, Route, Store, Trophy,
  type LucideIcon,
} from 'lucide-react'
import { CreatorSalesNotice } from '../components/CreatorSalesNotice'
import { InlineIcon } from '../components/icons'
import { PageHeader } from '../components/page/PageHeader'
import { appLink } from '../lib/appLink'
import { isNative } from '../lib/native'
import { currentUser, useDb } from '../store/store'
import { CALCULATOR_LINKS } from './ListingIntros'

/** The three live surfaces the page links to. */
const CREATOR_HUB = '/creator-hub'
const RANKINGS = '/creators'
const INSTAGRAM = 'https://www.instagram.com/yatraflow.in/'

const STEPS = [
  'Add the stops, overnight stays and costs for a trip you know well.',
  'Open Share, publish the route on Explore and copy the public link.',
  'Reply with the link. Readers can copy the trip and adjust the schedule with friends.',
] as const

const LIVE: { title: string; body: string; icon: LucideIcon }[] = [
  {
    title: 'Your public creator storefront',
    body: 'One clean hub holds every route you publish, your bio, your Instagram and YouTube links, your India states-covered grid, and a quick-glance record of your live routes, views, forks and total kilometres planned.',
    icon: Store,
  },
  {
    title: 'Post-to-plan linking',
    body: 'Attach your Instagram Reels, YouTube videos and Threads posts to the exact structured itinerary behind them. A follower who watched a 30-second video lands on the usable plan.',
    icon: Link2,
  },
  {
    title: 'Day plans and costs',
    body: 'Every itinerary you publish shows structured days, stop order, drive times, the budget breakdown in rupees, travel tips and warnings. When a follower forks your route for five friends next weekend, YatraFlow recalculates the schedule and the per-person split.',
    icon: Route,
  },
  {
    title: 'Evidence-based creator rankings',
    body: 'Most creator lists reward whoever has the loudest follower count. The India leaderboard here ranks creators by how many travellers fork and use their routes. A small creator who knows Spiti or Meghalaya can outrank a large account that posts transition Reels.',
    icon: Trophy,
  },
]

const NEXT = [
  {
    title: 'Richer travelling stats and verified portfolios',
    body: 'Your published India trips become a structured record of regions, terrain types, trip styles and audience planning depth. Your profile then shows real ground knowledge at a glance.',
  },
  {
    title: 'Discovery for travel brands on real data',
    body: 'Stay networks, tourism boards, bike and gear brands, and travel partners get a transparent way to find creators by the routes and Indian states that drive trip planning, not by view counts alone.',
  },
]

/** The three starting routes, each shown on the region art it belongs to. */
const START_STEPS = [
  {
    art: '/art/himalaya-1.webp',
    lead: 'Pick one India trip you already posted.',
    rest: 'A route where people keep asking for the stops, the budget or the plan works best.',
  },
  {
    art: '/art/meghalaya-1.webp',
    lead: 'Build it, or let the founders draft it privately from your public post.',
    rest: 'Nothing goes live without your sign-off on every stop, number and credit line.',
  },
  {
    art: '/art/dest-leh-v2.webp',
    lead: 'Drop the link in your next “itinerary please” reply or your bio.',
    rest: 'Your followers turn the Reel into an actual trip with their group.',
  },
] as const

const THREAD = [
  { who: '@traveller_1', text: 'Itinerary please' },
  { who: '@traveller_2', text: 'Plan please' },
  { who: '@traveller_3', text: 'Route and budget please' },
] as const

export function ForCreatorsPage() {
  const me = currentUser(useDb())
  const showCalculator = !isNative
  const actionPath = me?.profile.isCreator ? CREATOR_HUB : me ? '/trips' : '/auth?mode=signup&next=%2Ftrips'
  const actionLabel = me?.profile.isCreator ? 'Open creator hub' : me ? 'Choose a trip' : 'Start planning free'
  return (
    <div className="container yf-page page-enter fcr-page">
      <div className="fcr-hero">
        <div className="fcr-hero__copy">
          <PageHeader
            className="fcr-head"
            kicker="For Indian travel creators"
            headline={{ lead: 'Turn the trips you post into plans your followers can actually follow.' }}
            lede="When someone asks for your itinerary, send one link with the stops, travel times and budget."
          />
          <img className="fcr-panorama" src="/art/dest-leh-v2.webp" width={640} height={400} alt="" />
          <div className="fcr-hero__actions">
            <a className="btn btn-primary btn-lg btn-trail" {...appLink(actionPath)}>
              {actionLabel}
              <span className="btn-trail-icon" aria-hidden="true"><InlineIcon icon={ArrowRight} size={15} gap={0} /></span>
            </a>
            <a className="btn btn-outline btn-lg" {...appLink(RANKINGS)}>See creator rankings</a>
          </div>
          <div className="fcr-hero-note">
            <p className="fcr-hero-fact">
              <b>Anyone can publish a free route.</b> Open a trip and choose Share to publish it on Explore.
            </p>
            <p className="fcr-reassure">Creator profiles and the creator hub are available by invitation.</p>
            <CreatorSalesNotice />
          </div>
        </div>

        {/* A picture of the reply the creator sends, built from the page's own
            words. Decorative: the meaning is in the hero copy beside it. */}
        <div className="fcr-hero__visual">
          <figure className="fcr-phone" aria-hidden="true">
            <div className="fcr-phone__screen">
              <span className="fcr-phone__bar" />
              <p className="fcr-phone__title">Reel comments</p>
              <ul className="fcr-thread">
                {THREAD.map(comment => (
                  <li className="fcr-comment" key={comment.who}>
                    <span className="fcr-comment__avatar">{comment.who.slice(-1)}</span>
                    <span className="fcr-comment__body">
                      <span className="fcr-comment__who">{comment.who}</span>
                      <span className="fcr-comment__text">{comment.text}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="fcr-reply">
                <span className="fcr-reply__label">Your reply</span>
                <div className="fcr-linkcard">
                  <img className="fcr-linkcard__art" src="/art/dest-leh-v2.webp" alt="" width={640} height={400} loading="lazy" />
                  <span className="fcr-linkcard__copy">
                    <span className="fcr-linkcard__title">The Ladakh route</span>
                    <span className="fcr-linkcard__meta">Day-by-day plan</span>
                    <span className="fcr-linkcard__domain">yatraflow.in</span>
                  </span>
                </div>
              </div>
            </div>
          </figure>
          <p className="fcr-illustration-note">Illustration</p>
        </div>
      </div>

      <section className="fcr-section" aria-labelledby="fcr-built">
        <div className="fcr-section-head">
          <h2 id="fcr-built" className="fcr-section-title">From a comment to a trip</h2>
          <p className="fcr-section-lede">
            Keep the conversation on your post. Share the full plan in one reply.
          </p>
        </div>
        <ol className="fcr-flow">
          {STEPS.map((step, index) => (
            <li key={step} className="fcr-flow__step">
              <span className="fcr-flow__num" aria-hidden="true">{index + 1}</span>
              <p className="fcr-flow__body">{step}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="fcr-section" aria-labelledby="fcr-live">
        <div className="fcr-section-head">
          <h2 id="fcr-live" className="fcr-section-title">What is live for creators today</h2>
          <p className="fcr-section-lede">Invited creators can connect their published routes to their profile and social posts.</p>
        </div>
        <div className="fcr-card-grid">
          {LIVE.map(item => (
            <article key={item.title} className="cr-card fcr-card">
              <div className="fcr-card__top">
                <span className="fcr-card__icon" aria-hidden="true">
                  <InlineIcon icon={item.icon} size={19} gap={0} />
                </span>
                <span className="fcr-chip fcr-chip--live">Live</span>
              </div>
              <h3 className="fcr-card__title">{item.title}</h3>
              <p className="fcr-card__body">{item.body}</p>
            </article>
          ))}
        </div>
      </section>

      {showCalculator ? (
        <section className="fcr-section" aria-labelledby="fcr-calculators">
          <div className="fcr-section-head">
            <h2 id="fcr-calculators" className="fcr-section-title">Price a trip first</h2>
            <p className="fcr-section-lede">
              Estimate transport, stay, food and entry costs in rupees before you publish or share a route.
            </p>
          </div>
          <ul>
            {CALCULATOR_LINKS.map(link => (
              <li key={link.href}>
                <a className="fcr-link" href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="fcr-section" aria-labelledby="fcr-next">
        <div className="fcr-section-head">
          <h2 id="fcr-next" className="fcr-section-title">Where we are taking the creator hub next</h2>
          <p className="fcr-section-lede">
            We are working on ways to show which places you know and how travellers use your routes.
          </p>
        </div>
        <div className="fcr-next-grid">
          {NEXT.map((item, index) => (
            <article key={item.title} className="cr-card fcr-card fcr-card--next">
              <span className="fcr-card__index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <span className="fcr-chip fcr-chip--next">Building next</span>
              <h3 className="fcr-card__title">{item.title}</h3>
              <p className="fcr-card__body">{item.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="fcr-section fcr-section--start" aria-labelledby="fcr-start">
        <div className="fcr-section-head">
          <h2 id="fcr-start" className="fcr-section-title">How founding creators start today</h2>
          <p className="fcr-section-lede">It takes about ten minutes.</p>
        </div>
        <ol className="fcr-start-grid">
          {START_STEPS.map((step, index) => (
            <li key={step.lead} className="fcr-start">
              <span className="fcr-start__frame">
                <img className="fcr-start__art" src={step.art} alt="" width={640} height={400} loading="lazy" />
              </span>
              <span className="fcr-start__num" aria-hidden="true">{index + 1}</span>
              <p className="fcr-start__body">
                <b>{step.lead}</b> {step.rest}
              </p>
            </li>
          ))}
        </ol>
        <div className="fcr-cta">
          <a className="btn btn-primary btn-lg btn-trail" {...appLink(actionPath)}>
            {actionLabel}
            <span className="btn-trail-icon" aria-hidden="true"><InlineIcon icon={ArrowRight} size={15} gap={0} /></span>
          </a>
          <p className="fcr-cta__note">
            Questions? <a className="fcr-link" href={INSTAGRAM} target="_blank" rel="noopener noreferrer">
              <InlineIcon icon={MessageCircle} size={14} gap={5} />DM @yatraflow.in on Instagram
            </a>
          </p>
        </div>
      </section>
    </div>
  )
}
