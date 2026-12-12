// ============ The Ladakh bike rent page (/ladakh-bike-rent/) ============
// scripts/build-calculators.mjs renders this page next to the calculators.
// The rates come from calculators/data/bike-rent.json, the one file that also
// sets the Ladakh calculator's "Rent per bike per day" default. A test fails
// when the two pages disagree.
//
// Build-time only: the browser never loads this module. The page is plain
// HTML with the calculators' shared stylesheet and no client script of its own.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { BIKE_RENT_PATH } from '../src/lib/featuredGuides.js'
import {
  defaultInputs, calculate, formatInr, formatRange, rangeHTML, renderJsonLd, prefillPath, serializeInputs,
} from './engine.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ORIGIN = 'https://www.yatraflow.in'

export { BIKE_RENT_PATH }
export const BIKE_RENT_SLUG = BIKE_RENT_PATH.slice(1, -1)

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function loadBikeRent() {
  return JSON.parse(readFileSync(join(HERE, 'data', 'bike-rent.json'), 'utf8'))
}

/** The lowest low and the highest high over a set of rate ranges. Null ranges are skipped. */
function span(ranges) {
  const known = ranges.filter(Boolean)
  if (!known.length) return null
  return { low: Math.min(...known.map((r) => r.low)), high: Math.max(...known.map((r) => r.high)) }
}

/** The calculator's default rent per bike per day: the range over the models
 *  and towns that `calculatorDefault` names. */
export function calculatorRentDefault(data = loadBikeRent()) {
  const { models, towns } = data.calculatorDefault
  const picked = data.models.filter((m) => models.includes(m.key))
  return span(picked.flatMap((m) => towns.map((t) => m.rates[t])))
}

/** The range over every listed model in one town. */
export function townSpan(data, town) {
  return span(data.models.map((m) => m.rates[town]))
}

/** The range for one model over the given towns (all towns when none are named). */
export function modelSpan(data, modelKey, towns = data.towns.map((t) => t.key)) {
  const model = data.models.find((m) => m.key === modelKey)
  return span(towns.map((t) => model.rates[t]))
}

/** "₹1,200 to ₹2,500", or one figure when both ends match. */
export function rentWords(r) {
  return r.low === r.high ? formatInr(r.low) : `${formatInr(r.low)} to ${formatInr(r.high)}`
}

/** A rate cell: exact shop figures, not rounded to the nearest ₹100. */
function exactRange(r) {
  const inr = (v) => `₹${Number(v).toLocaleString('en-IN')}`
  return r.low === r.high ? inr(r.low) : `${inr(r.low)} – ${inr(r.high)}`
}

/** "₹1,099 to ₹1,299" in words, exact figures. */
function exactWords(r) {
  const inr = (v) => `₹${Number(v).toLocaleString('en-IN')}`
  return r.low === r.high ? inr(r.low) : `${inr(r.low)} to ${inr(r.high)}`
}

/** The page's own copy. Every rupee figure is read from the rates file or from
 *  the calculator engine, never typed here. */
export function bikeRentCopy(data, ladakh) {
  const manali = townSpan(data, 'manali')
  const leh = townSpan(data, 'leh')
  const delhi = townSpan(data, 'delhi')
  const classic = modelSpan(data, 'classic-350')
  const him450 = modelSpan(data, 'himalayan-450')
  const classicManali = modelSpan(data, 'classic-350', ['manali'])
  const classicLeh = modelSpan(data, 'classic-350', ['leh'])
  const him411Leh = modelSpan(data, 'himalayan-411', ['leh'])
  const scootyLeh = modelSpan(data, 'scooty', ['leh'])
  const depManali = data.towns.find((t) => t.key === 'manali').deposit
  const depLeh = data.towns.find((t) => t.key === 'leh').deposit
  const calc = calculatorRentDefault(data)
  const title = 'Manali to Leh Bike Rent Price: Leh, Manali, Delhi Rates'
  const description =
    `Bike rent per day in Manali, Leh and Delhi for a Ladakh trip: Classic 350 from about ${exactWords({ low: classic.low, high: classic.low })}, ` +
    `Himalayan 450 up to ${exactWords({ low: him450.high, high: him450.high })}. Rules, deposits and a free cost calculator.`
  const faqs = [
    {
      q: 'How much does it cost to rent a bike in Leh?',
      a: `Leh shop listings for 2026 run from ${exactWords(leh)} a day, by model. A Classic 350 is about ${exactWords(classicLeh)} and a Himalayan 411 about ${exactWords(him411Leh)}. Fuel is extra, and July and August can cost more.`,
    },
    {
      q: 'How much is bike rent in Manali for a Leh trip?',
      a: `Manali shop listings run from ${exactWords(manali)} a day, by model. A Classic 350 is about ${exactWords(classicManali)} a day. Ask the shop what it charges while the bike waits in Leh.`,
    },
    {
      q: 'Can I take a bike rented in Manali into Ladakh?',
      a: 'Rental guides checked in 2026 say a Manali bike can ride to Leh, but checkposts stop it on sightseeing routes such as Nubra and Pangong. Most riders rent a second bike in Leh for those days. Ask your shop what applies to your dates, and get it in writing.',
    },
    {
      q: 'Can I rent in Manali and leave the bike in Leh?',
      a: `Some Manali shops work with Leh shops and keep the bike in Leh for you. One Manali guide says they charge ${data.parkedShare} for each day it waits there. Not every shop does this, so ask before you pay.`,
    },
    {
      q: 'Which bike is best to rent for Ladakh?',
      a: 'The Himalayan 411 and 450 are adventure bikes built for rough roads and long rides. A Classic 350 costs less a day. Pick the bike you can handle when it carries your luggage.',
    },
    {
      q: 'Is a scooty enough for Leh sightseeing?',
      a: `A scooty suits short rides in and around Leh town, at about ${exactWords(scootyLeh)} a day. For Khardung La, Nubra and Pangong, a geared bike with more power is the safer pick on steep, rough roads.`,
    },
    {
      q: 'What deposit and documents do rental shops ask for?',
      a: `Shops ask for a permanent two-wheeler driving licence and a government photo ID. A learner's licence is not accepted. Deposits run from about ${exactWords(depManali)} in Manali and ${exactWords(depLeh)} in Leh, by model.`,
    },
    {
      q: 'Who pays if a rented bike is damaged?',
      a: 'You do. Most rented bikes carry only third-party insurance, which covers harm to others and not the bike or you. Shops usually take damage costs from the deposit, so photograph the bike before you ride.',
    },
    {
      q: 'Is it cheaper to rent or take my own bike?',
      a: 'Your own bike usually costs less on the road, because you pay only for fuel. A rented bike adds the daily rent for every bike. The Ladakh trip cost calculator prices both for your group.',
      link: { text: 'Ladakh trip cost calculator', href: '/ladakh-trip-cost-calculator/' },
    },
    {
      q: 'Leh me bike rent kitna hai?',
      a: `Leh ki 2026 shop listings me bike rent ${exactWords(leh)} per day hai, model ke hisaab se. Classic 350 lagbhag ${exactWords(classicLeh)} aur Himalayan 411 lagbhag ${exactWords(him411Leh)}. Petrol alag se.`,
      lang: 'hi-Latn',
    },
    {
      q: 'Manali se Leh bike rent pe lena kitna padta hai?',
      a: `Manali me bike rent ${exactWords(manali)} per day hai, model ke hisaab se. Classic 350 lagbhag ${exactWords(classicManali)} per day. Bike Leh me khadi rahe to us din ka charge shop se pehle pooch lein.`,
      lang: 'hi-Latn',
    },
    {
      q: 'Manali ki bike Ladakh me chala sakte hain?',
      a: 'Manali ki bike se Leh tak ja sakte hain, lekin Nubra aur Pangong jaise routes par checkpost rok sakte hain. Isliye zyada riders Leh me doosri bike rent karte hain. Apni shop se likhit me pooch lein.',
      lang: 'hi-Latn',
    },
  ]
  return { manali, leh, delhi, classic, calc, title, description, faqs, depManali, depLeh }
}

function faqHTML(f) {
  let answer = esc(f.a)
  if (f.link && f.a.includes(f.link.text)) {
    answer = answer.replace(esc(f.link.text), `<a href="${esc(f.link.href)}">${esc(f.link.text)}</a>`)
  }
  const lang = f.lang ? ` lang="${f.lang}"` : ''
  return `      <details class="faq"${lang}>\n        <summary>${esc(f.q)}</summary>\n        <p>${answer}</p>\n      </details>`
}

function ratesTableHTML(data) {
  const head = data.towns
    .map((t) => `<th scope="col">${esc(t.name)} <a class="tag src" href="#${t.source}">source</a></th>`)
    .join('')
  const rows = data.models
    .map((m) => {
      const cells = data.towns
        .map((t) => `<td>${m.rates[t.key] ? exactRange(m.rates[t.key]) : '<span class="muted">Not listed</span>'}</td>`)
        .join('')
      return `          <tr><th scope="row">${esc(m.name)}</th>${cells}</tr>`
    })
    .join('\n')
  return `      <div class="table-scroll">
        <table class="rent-table">
          <caption>Rent per bike per day, fuel not included</caption>
          <thead><tr><th scope="col">Bike</th>${head}</tr></thead>
          <tbody>
${rows}
          </tbody>
        </table>
      </div>`
}

function sourcesHTML(data) {
  return data.sources
    .map((s) => {
      const links = s.links.map((l) => `<a href="${l.href}" rel="noopener">${esc(l.text)}</a>`).join(', ')
      return `          <li id="${s.id}"><b>${esc(s.kind)}:</b> ${esc(s.text)}${links}.</li>`
    })
    .join('\n')
}

/** The BreadcrumbList for a page. `trail` is [name, path] pairs from the home page down. */
export function breadcrumbJsonLd(trail) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, path], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: `${ORIGIN}${path}`,
    })),
  }
}

export const BIKE_RENT_BREADCRUMB = [
  ['YatraFlow', '/'],
  ['Trip cost calculators', '/trip-cost-calculators/'],
  ['Ladakh trip cost calculator', '/ladakh-trip-cost-calculator/'],
  ['Ladakh bike rent', BIKE_RENT_PATH],
]

/** The worked example: the Ladakh calculator's default trip with rented bikes. */
export function rentedExample(ladakh) {
  const input = { ...defaultInputs(ladakh), bike: 'rent' }
  const res = calculate(ladakh, input)
  return { input, res }
}

/** The calculator link with Rented bikes picked. The rent default already comes
 *  from the rates file, so the link names only the bike choice. */
export function rentedCalculatorHref(ladakh) {
  const { input } = rentedExample(ladakh)
  const query = serializeInputs(ladakh, input)
  return `/${ladakh.slug}/${query ? `?${query}` : ''}`
}

export function renderBikeRentPage(ladakh, { guides = [] } = {}) {
  const data = loadBikeRent()
  const c = bikeRentCopy(data, ladakh)
  const { input, res } = rentedExample(ladakh)
  const route = ladakh.routes[input.route]
  const calcHref = rentedCalculatorHref(ladakh)
  const planHref = ORIGIN + prefillPath(ladakh, input, res)
  const rows = res.rows
    .filter((r) => r.active)
    .map((r) => `        <li><span>${esc(r.name)}</span> <b>${rangeHTML({ low: r.low, high: r.high })}</b></li>`)
    .join('\n')
  const english = c.faqs.filter((f) => !f.lang).map(faqHTML).join('\n')
  const hinglish = c.faqs.filter((f) => f.lang).map(faqHTML).join('\n')
  const pageUrl = `${ORIGIN}${BIKE_RENT_PATH}`
  const jsonLd = renderJsonLd(
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: 'Bike rent for a Ladakh trip: Manali, Leh and Delhi rates',
      url: pageUrl,
      inLanguage: 'en-IN',
      description: c.description,
      datePublished: data.datePublished,
      dateModified: data.dateModified,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: c.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
    },
    breadcrumbJsonLd(BIKE_RENT_BREADCRUMB),
  )
  const guideItems = guides
    .map((g) => `        <li><a href="${esc(g.path)}"><b>${esc(g.title)}</b><span>${esc(g.summary)}</span></a></li>`)
    .join('\n')
  const parkedLine = `Some Manali shops work with Leh shops and charge ${data.parkedShare} for each day the bike waits in Leh. Same source.`
  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${esc(c.title)}</title>
<meta name="description" content="${esc(c.description)}">
<meta name="robots" content="index,follow">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#FAF7F2">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0C1420">
<link rel="canonical" href="${pageUrl}">
<link rel="preload" href="/calculators/fonts/sora-latin-800-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/calculators/fonts/plus-jakarta-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/calculators/shared.css">
<script src="/calculators/theme.js"></script>
<meta property="og:type" content="article">
<meta property="og:site_name" content="YatraFlow">
<meta property="og:title" content="${esc(c.title)}">
<meta property="og:description" content="${esc(c.description)}">
<meta property="og:url" content="${pageUrl}">
<meta property="og:image" content="${ORIGIN}${ladakh.ogImage}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/png">
<meta property="og:image:alt" content="Ladakh trip cost: planning estimates per person and for the group, in rupees.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(c.title)}">
<meta name="twitter:description" content="${esc(c.description)}">
<meta name="twitter:image" content="${ORIGIN}${ladakh.ogImage}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/icons/favicon-96.png" sizes="96x96" type="image/png">
${jsonLd}
<script defer src="/_vercel/insights/script.js"></script>
</head>
<body>
<div class="wrap">
  <header class="top"><a href="${ORIGIN}/"><svg width="24" height="24" viewBox="4.25 5.5 55.5 56.5" aria-hidden="true" focusable="false"><path d="M15 6C15 26 32 24 32 40" fill="none" stroke="#0B6B63" stroke-width="11"/><path d="M49 6C49 26 32 24 32 40V46" fill="none" stroke="#0D8D82" stroke-width="11"/><circle cx="32" cy="56" r="5.5" fill="#F59E2D"/></svg>YatraFlow</a><div class="top-actions"><nav><a href="/trip-cost-calculators/">All calculators</a><a href="/${ladakh.slug}/">Ladakh calculator</a><a href="/">Open app</a></nav><button type="button" class="theme-toggle" data-theme-toggle aria-pressed="false" aria-label="Switch to dark mode"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/></svg></button></div></header>
  <main>
    <nav class="crumbs" aria-label="Breadcrumb"><ol>${BIKE_RENT_BREADCRUMB.map(([name, path], i, all) => i === all.length - 1 ? `<li aria-current="page">${esc(name)}</li>` : `<li><a href="${path}">${esc(name)}</a></li>`).join('')}</ol></nav>
    <div class="page-header">
      <div class="header-copy"><div class="header-chips"><p class="season">${esc(ladakh.season)}</p></div><h1>Bike rent for a Ladakh trip: Manali, Leh and Delhi rates</h1><p class="lead">What a rented bike costs a day in Manali, Leh and Delhi, by model. It also covers the rule on Manali bikes in Ladakh, deposits, and what a full trip on a rented bike costs.</p><p class="fresh">Rates last checked ${esc(data.checked)}. Shop listings, not an official tariff. Ask your shop for a quote.</p></div>
      <div class="destination-art"><img src="/art/dest-leh-v2.webp" alt=""></div>
    </div>

    <section class="quick" aria-labelledby="quickTitle">
      <h2 id="quickTitle">Quick answer</h2>
      <ul class="quick-figs">
        <li><span>Manali, per bike per day</span> <b>${exactRange(c.manali)}</b></li>
        <li><span>Leh, per bike per day</span> <b>${exactRange(c.leh)}</b></li>
        <li><span>Delhi, per bike per day</span> <b>${exactRange(c.delhi)}</b></li>
      </ul>
      <p class="hint">The low end is a scooty. The high end is the dearest bike listed in that town. Fuel is extra. Rates last checked ${esc(data.checked)}.</p>
      <a class="cta" href="${esc(calcHref)}">See your full trip cost with a rented bike <span aria-hidden="true">→</span></a>
    </section>

    <section class="below" aria-labelledby="ratesTitle">
      <h2 id="ratesTitle">Rates by bike and town</h2>
${ratesTableHTML(data)}
      <p class="hint" style="max-width:66ch">Each column comes from its own source, listed at the end of this page. Delhi rates are city rentals from one company, so ask if the shop lets the bike go to Ladakh. July and August can cost more.</p>
    </section>

    <section class="below" aria-labelledby="townTitle">
      <h2 id="townTitle">Which town to rent in, by route</h2>
      <h3>Manali to Leh, one way</h3>
      <p class="prose">A bike rented in Manali can take you over the passes to Leh. In Leh, the shop's partner may keep the bike while you ride a local one, and you pay for those days too. Some Leh shops let you ride a Leh bike to Manali for about ${exactWords(data.lehBikeToManali)} on top of the rent, and not all do.</p>
      <h3>Rent in Leh for Nubra, Pangong and the local loop</h3>
      <p class="prose">For Khardung La, Nubra Valley and Pangong Tso, rent in Leh. Leh bikes carry local commercial plates, and the sightseeing routes accept them. A Classic 350 in Leh is about ${exactWords(modelSpan(data, 'classic-350', ['leh']))} a day.</p>
      <h3>Delhi round trip on one bike</h3>
      <p class="prose">A Delhi bike lets one rider do the whole loop on one machine. Delhi city rates are lower, but ask first if the shop allows Ladakh. The rule below on outside bikes can apply to a Delhi bike too.</p>
      <h3 id="manali-rule">The rule on Manali bikes in Ladakh</h3>
      <p class="prose">This is what news and travel sites report, with the date of each report. It is not legal advice.</p>
      <ul class="prose-list">
        <li><b>What riders meet today:</b> a bike rented in Manali can be ridden to Leh, but checkposts can stop it on Ladakh's sightseeing routes such as Nubra and Pangong. Most riders rent a second bike in Leh for those days. Source: <a href="#src-manali">Discover with Dheeraj, Manali rentals</a>, cross-checked in November 2026.</li>
        <li><b>Parking the Manali bike in Leh:</b> ${esc(parkedLine)}</li>
        <li><b>Leaving a Leh bike in Manali:</b> some Leh shops allow it for about ${exactWords(data.lehBikeToManali)} on top of the rent, and not all do. Source: <a href="#src-rule">Vargis Khan, Leh rental rates</a>, which gives 2023-24 rates.</li>
        <li><b>Where the rule comes from:</b> an agreement between the Manali and Leh bike unions, not a government order. In July 2022 the Tribune reported that the Leh union would stop Himachal bikes past Sarchu. In May 2023 it reported that Ladakh's Lieutenant Governor was asked to ban rental bikes from Himachal. No ban was ordered while a central transport ministry ruling was awaited. Sources: <a href="#src-rule">The Tribune</a>.</li>
      </ul>
      <p class="hint">Last checked ${esc(data.checked)}. The rules between the two unions change. Ask your shop what applies to your dates, and get it in writing.</p>
    </section>

    <section class="quick" aria-labelledby="exampleTitle">
      <h2 id="exampleTitle">What a rented bike trip costs in total</h2>
      <p class="quick-answer">${res.people} riders on rented bikes, ${res.days} days on the ${esc(route.label)}: about ${formatRange(res.group)} for the whole trip, or ${formatRange(res.perPerson)} each. This is the Ladakh calculator's default trip with Rented bikes picked.</p>
      <ul class="quick-lines">
${rows}
      </ul>
      <p class="hint">Rent here is ${rentWords(c.calc)} per bike per day, the Classic 350 and Himalayan 411 range in Manali and Leh. If you also rent in Leh for Nubra and Pangong, add that rent yourself. Amounts are rounded to the nearest ₹100.</p>
      <a class="cta" href="${esc(calcHref)}">Change the numbers in the calculator <span aria-hidden="true">→</span></a>
    </section>

    <section class="below" aria-labelledby="depositTitle">
      <h2 id="depositTitle">Deposit, documents and insurance</h2>
      <ul class="prose-list">
        <li><b>Deposit:</b> about ${exactWords(c.depManali)} in Manali and ${exactWords(c.depLeh)} in Leh, by model. You get it back when you return the bike without damage.</li>
        <li><b>Licence:</b> a permanent two-wheeler driving licence. Shops do not accept a learner's licence. Foreign riders need an International Driving Permit too.</li>
        <li><b>ID:</b> a government photo ID, such as Aadhaar or a passport.</li>
        <li><b>Insurance:</b> most rented bikes carry only third-party cover. It pays for harm to others, not for the bike or for you. Damage comes out of the deposit, so take travel insurance that covers riding.</li>
        <li><b>Helmet and gear:</b> most shops give one helmet. Ask for a pillion helmet. Jackets, gloves and knee guards rent for about ${exactWords(data.gearPerDay)} a day in Leh.</li>
      </ul>
    </section>

    <section class="below" aria-labelledby="checkTitle">
      <h2 id="checkTitle">Checklist before you ride off</h2>
      <ul class="pack">
        <li>Take photos and a video of the bike from every side, with the owner there</li>
        <li>Check the tyres for tread and cuts</li>
        <li>Check the brakes and the clutch</li>
        <li>Check the chain, the lights, the horn and the battery</li>
        <li>Make sure the spare tube and the toolkit are on the bike</li>
        <li>Check that the RC, the insurance and the pollution certificate are in date</li>
        <li>Get the deposit, the damage terms and the drop-off rules in writing</li>
      </ul>
    </section>

    <section class="below" aria-labelledby="faqTitle">
      <h2 id="faqTitle">Questions about bike rent for Ladakh</h2>
${english}
      <h3>Hinglish me sawaal</h3>
${hinglish}
    </section>

    <section class="below teaser" aria-labelledby="planTitle">
      <h2 id="planTitle">Plan the ride with your group</h2>
      <p>YatraFlow puts the stops, the riding hours and the budget for the whole group in one plan. Its motorcycle mode has a rented-bike option.</p>
      <a class="cta" href="${esc(planHref)}">Plan this trip with your group <span aria-hidden="true">→</span></a>
    </section>

    <section class="below" id="sources" aria-labelledby="srcTitle">
      <h2 id="srcTitle">Sources and when they were checked</h2>
      <p class="hint" style="max-width:66ch">Rates come from rental shop listings and travel guides, read in ${esc(data.checked)}. Prices change, so check them against your own quote.</p>
      <details>
        <summary>Read the sources</summary>
        <ul class="sources">
${sourcesHTML(data)}
        </ul>
      </details>
    </section>
${guideItems ? `
    <section class="below" aria-labelledby="guidesTitle">
      <h2 id="guidesTitle">Ready-made routes for a bike trip</h2>
      <ul class="siblings">
${guideItems}
      </ul>
      <a class="hub-link" href="/explore">Explore all itineraries</a>
    </section>
` : ''}
    <section class="below" aria-labelledby="moreTitle">
      <h2 id="moreTitle">Price the rest of the trip</h2>
      <ul class="siblings">
        <li><a href="/${ladakh.slug}/"><b>Ladakh trip cost calculator</b><span>Fuel, stays, food, permits and rent for your group</span></a></li>
        <li><a href="/trip-cost-calculators/"><b>All India trip cost calculators</b><span>Goa, Rajasthan, Meghalaya and Ladakh</span></a></li>
      </ul>
    </section>
  </main>
  <footer>
    <a href="${ORIGIN}/">YatraFlow</a>: plan trips together. Rent figures are shop listings, not quotes.
    <nav class="foot-links" aria-label="More from YatraFlow"><a href="/faq">FAQ</a> · <a href="/explore">Explore itineraries</a> · <a href="/creators">Travel creators</a> · <a href="/how-it-works">How it works</a></nav>
  </footer>
</div>
<script src="/calculators/env.js"></script>
<script type="module" src="/calculators/utm.js"></script>
</body>
</html>
`
}
