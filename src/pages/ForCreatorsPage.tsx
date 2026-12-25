import { useState } from 'react'
import {
  ArrowDown, ArrowRight, ArrowUpRight, BookOpen, Camera, ChevronLeft, ChevronRight,
  Link2, MapPin, MessageCircle, Trophy,
} from 'lucide-react'
import { CreatorSalesNotice } from '../components/CreatorSalesNotice'
import { PageHeader } from '../components/page/PageHeader'
import { useReveal } from '../hooks/useReveal'
import { appLink } from '../lib/appLink'
import { guidePath } from '../lib/guideAddress.js'
import { scrollBehavior } from '../lib/motion'
import { isNative } from '../lib/native'
import { currentUser, useDb } from '../store/store'
import { CALCULATOR_LINKS } from './ListingIntros'

const CREATOR_HUB = '/creator-hub'
const INSTAGRAM = 'https://www.instagram.com/yatraflow.in/'

// Selected stops from the public guides, in day order. Keep the full trip files
// out of the landing bundle and let the shared address map resolve each link.
const ROUTES = [
  {
    name: 'Ladakh',
    id: 'pub_aed09cb9e3c5',
    panorama: '/img/creators-ladakh.webp',
    cover: '/art/dest-pangong-tso-v2.webp',
    days: [
      ['Leh airport', 'Shanti Stupa', 'Leh Main Bazaar'],
      ['Gurudwara Pathar Sahib', 'Likir Gompa', 'Nimmu Sangam'],
      ['Khardung La', 'Lunch at Khalsar', 'Hunder'],
      ['Diskit Gompa', 'Diskit market', 'Hunder dunes at sunset'],
      ['Tangtse', 'Pangong Tso', 'Camp at Spangmik'],
      ['Chang La', 'Hemis Gompa', 'Leh'],
      ['Leh Palace', 'Stok Palace Museum', 'Thiksey Gompa'],
    ],
  },
  {
    name: 'Goa',
    id: 'pub_goa2026',
    panorama: '/img/creators-goa.webp',
    cover: '/art/dest-goa-v2.webp',
    days: [
      ['Morjim Beach', 'Vagator Beach', 'Chapora Fort'],
      ['Fort Aguada', 'Fontainhas', 'Old Goa'],
      ['Agonda Beach', 'Fish thali in Agonda', 'Palolem Beach'],
      ['Breakfast in Palolem', 'Margao', 'Dabolim Airport'],
    ],
  },
  {
    name: 'Meghalaya',
    id: 'pub_meghalaya2026',
    panorama: '/img/creators-meghalaya.webp',
    cover: '/art/dest-cherrapunji-v2.webp',
    days: [
      ['Nongpoh', 'Umiam Lake', 'Police Bazaar, Shillong'],
      ['Elephant Falls', 'Nohkalikai Falls', 'Mawsmai Caves'],
      ['Breakfast in Sohra', 'Double-decker living root bridge', 'Back to Sohra'],
      ['Seven Sisters Falls', 'Mawlynnong', 'Dawki'],
      ['Umngot River', 'Laitlum Canyons', 'Shillong'],
      ['Don Bosco Museum', 'Nongpoh', 'Guwahati airport'],
    ],
  },
] as const

type ExampleRoute = (typeof ROUTES)[number]

const TRAIL = 'M8 168C67 164 134 138 147 93C161 37 82 68 111 102C151 147 237 83 291 34'

function FlightPath() {
  return (
    <svg className="fcr-flight" aria-hidden="true" viewBox="0 0 330 180" fill="none">
      <mask id="fcr-ink">
        <path d={TRAIL} pathLength="1" stroke="white" strokeWidth="9" strokeDasharray="1" />
      </mask>
      <path id="fcr-trail" d={TRAIL} mask="url(#fcr-ink)"
        stroke="currentColor" strokeWidth="2.5" strokeDasharray="5 8" strokeLinecap="round" />
      <g className="fcr-plane" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
        <path d="M-23 -11L29 -29L12 21L0 0Z" fill="currentColor" />
        <path d="M23 -23L0 0L-3 13" stroke="var(--fcr-plane-fold)" />
        <path d="M0 0L-3 13L6 8" />
      </g>
    </svg>
  )
}

function RoutePostcard({ route }: { route: ExampleRoute }) {
  const [day, setDay] = useState(0)
  const count = route.days.length
  const stops = route.days.find((_, i) => i === day) ?? route.days[0]
  return (
    <article className="fcr-postcard" aria-label={`${route.name} itinerary preview`}>
      <div className="fcr-cover">
        <img src={route.cover} width="640" height="400" loading="lazy" alt="" />
        <div className="fcr-caption">
          <h3>{route.name}</h3>
          <span>{count} days · By YatraFlow</span>
        </div>
      </div>
      <div className="fcr-itinerary">
        <div className="fcr-day-bar">
          <strong>Day {day + 1} of {count}</strong>
          <div className="fcr-buttons">
            <button type="button" aria-label="Previous day" onClick={() => { setDay(current => (current + count - 1) % count) }}>
              <ChevronLeft aria-hidden="true" />
            </button>
            <button type="button" aria-label="Next day" onClick={() => { setDay(current => (current + 1) % count) }}>
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
        </div>
        <div aria-live="polite" aria-atomic="true">
          <span className="sr-only">Day {day + 1} highlights</span>
          <ol className="fcr-stops" key={day}>
            {stops.map(stop => <li key={stop}>{stop}</li>)}
          </ol>
        </div>
        <a className="fcr-link" {...appLink(guidePath(route.id))}>
          Open the full {route.name} itinerary <ArrowUpRight size={18} aria-hidden="true" />
        </a>
      </div>
    </article>
  )
}

export function ForCreatorsPage() {
  const me = currentUser(useDb())
  const [index, setIndex] = useState(0)
  const route = ROUTES.find((_, i) => i === index) ?? ROUTES[0]
  const startPath = me?.profile.isCreator ? CREATOR_HUB : me ? '/trips' : '/auth?mode=signup&next=%2Ftrips'
  const startLabel = me?.profile.isCreator ? 'Open creator hub' : me ? 'Choose a trip' : 'Start planning free'
  useReveal()

  function showExample() {
    const example = document.getElementById('creator-example')
    example?.focus({ preventScroll: true })
    example?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })
  }

  return (
    <div className="yf-page page-enter fcr-page">
      <div className="fcr-hero">
        <div className="fcr-scenery" aria-hidden="true">
          {ROUTES.map((scene, i) => (
            <img key={scene.id} className={i === index ? 'is-current' : undefined} alt=""
              fetchPriority={i === 0 ? 'high' : 'low'} src={scene.panorama} width="1922" height="818" />
          ))}
          <FlightPath key={route.id} />
        </div>
        <div className="fcr-inner">
          <PageHeader
            className="fcr-head"
            kicker="For Indian travel creators"
            headline={{ lead: 'Turn the trips you post into plans your followers can', accent: 'actually follow.' }}
              lede="Share the stops, drive times and budget behind your Reel in one link. Anyone can publish a free route."
            meta={
              <div className="fcr-actions">
                <a className="fcr-start" {...appLink(startPath)}>{startLabel} <ArrowRight size={19} aria-hidden="true" /></a>
                <button className="fcr-jump" type="button" onClick={showExample}>
                  See an example <ArrowDown size={17} aria-hidden="true" />
                </button>
              </div>
            }
          />
          <div className="fcr-scene-picker" role="group" aria-label="Change illustrated trip">
            <span aria-live="polite" aria-atomic="true"><MapPin size={17} aria-hidden="true" />{route.name}, India</span>
            <div className="fcr-buttons">
              <button type="button" aria-label="Previous destination" onClick={() => { setIndex(current => (current + ROUTES.length - 1) % ROUTES.length) }}>
                <ChevronLeft aria-hidden="true" />
              </button>
              <button type="button" aria-label="Next destination" onClick={() => { setIndex(current => (current + 1) % ROUTES.length) }}>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <section id="creator-example" tabIndex={-1} className="fcr-inner fcr-example" aria-labelledby="fcr-example-title">
        <div className="fcr-story reveal">
          <p className="fcr-eyebrow"><MessageCircle size={18} aria-hidden="true" /> From the comments</p>
          <h2 id="fcr-example-title">“Can you share<br /> the itinerary?”</h2>
          <p>Send one link in a reply, a DM or your bio. Your followers can copy the plan, move stops and split costs with friends. Your original stays yours.</p>
          <div className="fcr-picks" role="group" aria-label="Choose a sample itinerary">
            {ROUTES.map((trip, i) => (
              <button type="button" key={trip.id} aria-pressed={i === index} onClick={() => { setIndex(i) }}>
                <img src={trip.cover} alt="" width="52" height="40" loading="lazy" />
                {trip.name}
                <span>{trip.days.length} days</span>
                <ArrowRight size={19} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
        <div className="fcr-stack reveal">
          <RoutePostcard key={route.id} route={route} />
        </div>
      </section>

      <section className="fcr-portfolio" aria-labelledby="fcr-portfolio-title">
        <div className="fcr-inner">
          <div className="fcr-portfolio-title">
            <div className="reveal">
              <p className="fcr-eyebrow"><Camera size={18} aria-hidden="true" /> Your creator profile</p>
              <h2 id="fcr-portfolio-title">A home for every<br /> trip you’ve shared.</h2>
              <p className="fcr-invite">Creator profiles and the creator hub are available by invitation.</p>
            </div>
            <div className="fcr-prints reveal">
              {ROUTES.map(trip => (
                <a key={trip.id} {...appLink(guidePath(trip.id))} aria-label={`View the ${trip.name} itinerary`}>
                  <img src={trip.panorama} alt="" loading="lazy" width="1922" height="818" />
                  <span>{trip.name}<ArrowUpRight size={15} aria-hidden="true" /></span>
                </a>
              ))}
            </div>
          </div>
          <div className="fcr-benefits">
            <div className="reveal">
              <BookOpen aria-hidden="true" />
              <h3>Collect your routes</h3>
              <p>Give people one place to find your published trips, the states you’ve covered and your social links.</p>
            </div>
            <div className="reveal">
              <Link2 aria-hidden="true" />
              <h3>Link the original post</h3>
              <p>Attach an Instagram Reel, YouTube video or Threads post so travellers can go straight from the plan to your story.</p>
            </div>
            <div className="reveal">
              <Trophy aria-hidden="true" />
              <h3>See what people use</h3>
              <p>Track views and copies in Creator Hub. The more travellers copy your trips, the higher you can rank.</p>
            </div>
          </div>
          <a className="fcr-link" {...appLink('/creators')}>See creator rankings <ArrowUpRight size={18} aria-hidden="true" /></a>
        </div>
      </section>

      <section className="fcr-inner fcr-final" aria-labelledby="fcr-final-title">
        <img className="fcr-kit reveal" src="/img/creators-camera.webp" alt="" loading="lazy" width="960" height="640" />
        <div className="fcr-close reveal">
          <h2 id="fcr-final-title">Start with one trip.</h2>
          <p>Pick a trip you’ve already posted. Add your stops and costs, then open Share to publish the route on Explore. You can also ask us for a private draft and check every detail before it goes public.</p>
          <div className="fcr-actions">
            <a className="fcr-start" {...appLink(startPath)}>{startLabel} <ArrowRight size={19} aria-hidden="true" /></a>
            <a className="fcr-link" href={INSTAGRAM} target="_blank" rel="noopener noreferrer">
              DM us on Instagram <ArrowUpRight size={17} aria-hidden="true" />
            </a>
          </div>
          <CreatorSalesNotice />
        </div>
      </section>

      {!isNative && (
        <section className="fcr-inner fcr-calculators" aria-labelledby="fcr-calculators">
          <h2 id="fcr-calculators">Estimate the trip cost before you share</h2>
          <ul>
            {CALCULATOR_LINKS.map(link => (
              <li key={link.href}><a className="fcr-link" href={link.href}>{link.label}</a></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
