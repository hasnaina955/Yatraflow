// The readable body of a published itinerary's share page (/i/<id>), and its
// structured data (#691). Pure: no I/O, no environment, so a test can feed it
// a hostile trip and read the HTML it would send.
//
// The trip arrives from the anonymous `get_public_trip` RPC. The database
// already stubs locked days, and this module is the second lock: it decides
// which days are free from the PUBLICATION's own fields and prints a locked
// day as its number and nothing else. Anything it does not understand is
// locked. It never prints notes, times, costs, links or place ids.

import { escapeHtml } from './_escape.js'
import { BIKE_RENT_GUIDE_IDS, BIKE_RENT_PATH, CALCULATOR_SLUGS, FEATURED_CREATORS, featuredGuide } from '../src/lib/featuredGuides.js'

export const LOCKED_MARKER = 'Locked —'

function text(value, max = 600) {
  if (typeof value !== 'string') return ''
  const clean = value.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${Array.from(clean).slice(0, max - 1).join('')}…` : clean
}

/** Keep only non-empty trimmed string items from a stored route_summary array;
 *  non-arrays fail closed to []. */
export function cleanRouteSummary(raw) {
  if (!Array.isArray(raw)) return []
  return raw.map(item => text(item, 80)).filter(Boolean)
}

/** The cover URL when the column holds an https string, else ''.
 *  The column's own check constraint allows nothing but https, and a row that
 *  predates it must not put another scheme in an `src`. */
export function coverSrc(publication) {
  const src = publication?.cover_image_url
  return typeof src === 'string' && /^https:\/\/\S+$/.test(src) ? src : ''
}

/** Rupees with Indian grouping. The card in api/i.js formats the same field
 *  with the same `toLocaleString('en-IN')`, so the body and the meta
 *  description cannot print two different figures for one row. */
function inr(value) {
  return `₹${Math.round(value).toLocaleString('en-IN')}`
}

/** A list column (`travel_tips`, `warnings_and_assumptions`) as plain strings.
 *  A missing value, a wrong type, a non-string item and an empty item all read
 *  as absent, and the list is capped so one row cannot print a wall of text. */
function listField(value, max = 12) {
  if (!Array.isArray(value)) return []
  return value.map(item => text(item, 300)).filter(Boolean).slice(0, max)
}


/** The set of day indexes a stranger may read in full.
 *  An unpriced publication is free as a whole. A priced one, or one whose
 *  price field is missing, shows only the days its free list names. */
export function freeDaySet(publication) {
  const priceKnown = publication && 'premium_price_inr' in publication
  if (priceKnown && publication.premium_price_inr === null) return 'all'
  const list = publication?.free_day_indexes
  if (!Array.isArray(list)) return new Set()
  return new Set(list.filter(value => Number.isInteger(value) && value >= 0))
}

/** Split the trip's days into the parts the page prints.
 *  A free day that still carries the database's locked marker is demoted. */
export function planBody(publication, trip) {
  const days = Array.isArray(trip?.days) ? trip.days : []
  const free = freeDaySet(publication)
  return days.map((day, position) => {
    const stops = Array.isArray(day?.stops) ? day.stops : []
    const index = Number.isInteger(day?.index) ? day.index : null
    const stubbed = stops.some(stop => text(stop?.description).startsWith(LOCKED_MARKER))
    // The database marks each day it withheld. Such a day is never open (#774).
    const withheld = day?.locked === true
    const open = index !== null && !stubbed && !withheld && (free === 'all' || free.has(index))
    return {
      number: position + 1,
      // A closed day prints its number only. Its title is the creator's own
      // text, and an older database still sends it.
      title: open ? text(day?.title, 160) : '',
      open,
      stops: open
        ? stops.map(stop => ({
            title: text(stop?.title, 160),
            place: text(stop?.locationName, 160),
            description: text(stop?.description, 600),
          })).filter(stop => stop.title)
        : [],
    }
  })
}

export function renderBodyHTML(publication, trip, appHref) {
  const parts = planBody(publication, trip)
  const heading = escapeHtml(text(publication?.title, 200))
  const lead = text(publication?.tagline, 300)
  const facts = []
  if (Number.isFinite(Number(publication?.duration_days)) && Number(publication.duration_days) > 0) {
    facts.push(Number(publication.duration_days) === 1 ? '1 day' : `${Number(publication.duration_days)} days`)
  }
  const routeText = cleanRouteSummary(publication?.route_summary).join(' → ')
  if (routeText) facts.push(routeText)
  // The free view of the public page shows these, so a crawler may read them
  // too (#700). A field with no value prints nothing at all.
  const budget = Number(publication?.estimated_budget_per_person_inr)
  const budgetLine = Number.isFinite(budget) && budget > 0
    ? `<p>Planning budget: ${inr(budget)} per person.</p>` : ''
  const cover = coverSrc(publication)
  const coverFigure = cover
    ? `<figure><img src="${escapeHtml(cover)}" alt="${escapeHtml(`Trip cover photo for ${text(publication?.title, 200) || 'this itinerary'}`)}" width="1600" height="900" loading="lazy" decoding="async" /></figure>`
    : ''
  const list = (name, items) => items.length
    ? `<section><h2>${name}</h2><ul>${items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul></section>`
    : ''
  const tips = list('Travel tips', listField(publication?.travel_tips))
  const warnings = list('Warnings &amp; assumptions', listField(publication?.warnings_and_assumptions))
  const dayHtml = parts.map(part => {
    const name = part.title ? `Day ${part.number}: ${escapeHtml(part.title)}` : `Day ${part.number}`
    if (!part.open) {
      return `<section><h2>${name}</h2><p>The full plan for this day is in the app.</p></section>`
    }
    const items = part.stops.map(stop => {
      const place = stop.place && stop.place !== stop.title ? ` <span>(${escapeHtml(stop.place)})</span>` : ''
      const detail = stop.description ? `<p>${escapeHtml(stop.description)}</p>` : ''
      return `<li><h3>${escapeHtml(stop.title)}${place}</h3>${detail}</li>`
    }).join('')
    return `<section><h2>${name}</h2>${items ? `<ol>${items}</ol>` : ''}</section>`
  }).join('\n')
  return `<main>
<h1>${heading}</h1>
${lead ? `<p>${escapeHtml(lead)}</p>` : ''}
${facts.length ? `<p>${escapeHtml(facts.join(' · '))}</p>` : ''}
${budgetLine}
${coverFigure}
${dayHtml}
${tips}
${warnings}
<p><a href="${escapeHtml(appHref)}">Open this itinerary in the YatraFlow app</a></p>
${moreLinksHTML(publication)}
</main>`
}

/** Plain links from a guide to the pages a reader goes to next: Explore, the
 *  calculator that prices the same trip, the bike rent page for a bike route,
 *  the calculator hub, the brand's creator page and the FAQ. The app shows
 *  the same Explore link on the page. Before this, the only link on the card
 *  was the app link, so a crawler that reached a guide found no way on. */
export function moreLinksHTML(publication) {
  const links = [['/explore', 'Explore more ready-made itineraries']]
  const guide = featuredGuide(publication?.id)
  const slug = guide?.calculator ? CALCULATOR_SLUGS[guide.calculator] : null
  if (slug) {
    const dest = guide.calculator.charAt(0).toUpperCase() + guide.calculator.slice(1)
    links.push([`/${slug}/`, `Work out the ${dest} trip cost for your group`])
  }
  if (guide && BIKE_RENT_GUIDE_IDS.includes(guide.id)) links.push([BIKE_RENT_PATH, 'Bike rent in Manali, Leh and Delhi'])
  links.push(['/trip-cost-calculators/', 'All India trip cost calculators'])
  // A featured guide is YatraFlow's own, so it links to the brand's creator page.
  const brand = FEATURED_CREATORS.find(creator => creator.handle === 'yatraflow')
  if (guide && brand) links.push([brand.path, 'More guides by YatraFlow'])
  links.push(['/faq', 'YatraFlow FAQ'])
  return `<nav aria-label="More from YatraFlow"><ul>${links.map(([href, label]) => `<li><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></li>`).join('')}</ul></nav>`
}

/** schema.org BreadcrumbList for a guide: home, Explore, the guide. */
export function guideBreadcrumbJsonLd(publication, canonical, origin) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'YatraFlow', item: `${origin}/` },
      { '@type': 'ListItem', position: 2, name: 'Explore itineraries', item: `${origin}/explore` },
      { '@type': 'ListItem', position: 3, name: text(publication?.title, 200) || 'Itinerary', item: canonical },
    ],
  }
  // `<` is escaped so no value can close the script element.
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

/** schema.org TouristTrip. No rating, no offer, no price: the page claims
 *  nothing it cannot show. Only open days contribute stops. */
export function touristTripJsonLd(publication, trip, canonical) {
  const parts = planBody(publication, trip)
  const stops = parts.filter(part => part.open).flatMap(part => part.stops.map(stop => stop.title))
  const data = {
    '@context': 'https://schema.org',
    '@type': 'TouristTrip',
    name: text(publication?.title, 200),
    url: canonical,
    inLanguage: 'en-IN',
  }
  const lead = text(publication?.tagline, 300)
  if (lead) data.description = lead
  // The same cover the body shows, so image search and the page agree (#700).
  const cover = coverSrc(publication)
  if (cover) data.image = cover
  if (stops.length) {
    data.itinerary = {
      '@type': 'ItemList',
      itemListElement: stops.slice(0, 40).map((name, position) => ({
        '@type': 'ListItem', position: position + 1, name,
      })),
    }
  }
  // `<` is escaped so no value can close the script element.
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
