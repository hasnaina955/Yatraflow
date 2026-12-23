// ============ Build the static trip cost calculators ============
// One generator for every destination. It reads calculators/destinations/*.json,
// renders public/<slug>/index.html from calculators/template.html, publishes the
// shared runtime (core.js, client.js, utm.js, shared.css, fonts) under /calculators/,
// writes calculators/manifest.json for the sitemap, the service worker and the
// tests, and renders the hub at /trip-cost-calculators/.
//
//   npm run calculators:build
//
// The generated HTML is committed, because Vercel serves public/ as static files
// with no build step of its own — and because the drift tests compare the
// committed bytes against what this script would produce today.

import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import {
  defaultInputs, calculate, formatRange, renderHeroHTML, renderBreakdownHTML, statusText,
  prefillPath, shareText, webApplicationJsonLd, faqJsonLd, renderJsonLd, rangeHTML, homeHint, HOME_OTHER,
} from '../calculators/engine.mjs'
import { QUIZ_CALCULATORS, QUIZ_QUESTIONS } from '../calculators/quiz-core.mjs'
import { FEATURED_GUIDES, FEATURED_CREATORS, guidesForCalculator } from '../src/lib/featuredGuides.js'
import {
  BIKE_RENT_PATH, BIKE_RENT_SLUG, breadcrumbJsonLd, calculatorRentDefault, loadBikeRent, renderBikeRentPage, rentWords,
} from '../calculators/bike-rent.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ORIGIN = 'https://www.yatraflow.in'

export const SOURCE_DIR = join(ROOT, 'calculators', 'destinations')
export const PUBLIC_DIR = join(ROOT, 'public')

/** Display order on the hub: the peak-season pages first. */
export const DESTINATION_ORDER = ['goa', 'rajasthan', 'meghalaya', 'ladakh']

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function loadDestinations() {
  return DESTINATION_ORDER.map((key) =>
    fillFaqEstimates(fillRentRates(JSON.parse(readFileSync(join(SOURCE_DIR, `${key}.json`), 'utf8')))),
  )
}

/** A line with `"rateFrom": "bike-rent"` takes its default rate from
 *  calculators/data/bike-rent.json, the same file the /ladakh-bike-rent/ page
 *  reads, so the two pages cannot disagree. Copy can name that range as
 *  {rentRange}: an FAQ answer, a line hint or a source text. */
function fillRentRates(dest) {
  if (!dest.lines.some((l) => l.rateFrom === 'bike-rent')) return dest
  const rate = calculatorRentDefault(loadBikeRent())
  const words = rentWords(rate)
  const fill = (text) => (typeof text === 'string' ? text.replace(/\{rentRange\}/g, words) : text)
  return {
    ...dest,
    lines: dest.lines.map((l) =>
      l.rateFrom === 'bike-rent' ? { ...l, rate: { low: rate.low, high: rate.high }, hint: fill(l.hint) } : { ...l, hint: fill(l.hint) },
    ),
    faqs: dest.faqs.map((f) => ({ ...f, a: fill(f.a) })),
    sources: dest.sources.map((src) => ({ ...src, text: fill(src.text) })),
  }
}

/** An FAQ answer can name the default estimate as {perPerson} or {group}, and
 *  the same estimate with the ride from a listed town as {from:kolkata}, per
 *  person. The build reads each figure from calculate(), so a changed rate
 *  cannot leave a stale figure in the answer, its HTML or its FAQPage schema. */
function fillFaqEstimates(dest) {
  if (!dest.faqs?.some((f) => /\{(perPerson|group|from:[a-z]+)\}/.test(f.a))) return dest
  const res = calculate(dest, defaultInputs(dest))
  const fromTown = (_, town) => {
    if (!Object.hasOwn(dest.homeLeg?.cities ?? {}, town)) throw new Error(`${dest.slug}: no home town "${town}"`)
    return formatRange(calculate(dest, { ...defaultInputs(dest), home: town }).perPerson)
  }
  const fill = (text) =>
    text
      .replace(/\{perPerson\}/g, formatRange(res.perPerson))
      .replace(/\{group\}/g, formatRange(res.group))
      .replace(/\{from:([a-z]+)\}/g, fromTown)
  return { ...dest, faqs: dest.faqs.map((f) => ({ ...f, a: fill(f.a) })) }
}

// ---------------- Form markup ----------------

function routesHTML(dest, input) {
  return Object.entries(dest.routes)
    .map(([key, route]) => {
      const checked = key === input.route ? ' checked' : ''
      return (
        `            <label class="card-opt"><input type="radio" name="route" value="${key}"${checked}>` +
        `<span class="body"><b>${esc(route.label)}</b><span class="meta">${esc(route.meta)}</span></span></label>`
      )
    })
    .join('\n')
}

/** The town picker and its three follow-up fields. The fields start hidden and
 *  calculators/client.mjs shows the one that applies. */
function homeHTML(dest, input) {
  const home = dest.homeLeg
  if (!home) return ''
  const towns = Object.entries(home.cities)
    .map(([key, c]) => `              <option value="${key}">${esc(c.region ? `${c.name} (${c.region})` : c.name)}</option>`)
    .join('\n')
  return (
    `\n        <fieldset class="home-field" id="homeField"><legend>Starting from</legend>\n` +
    `            <div class="field">\n` +
    `              <label for="home">Your city</label>\n` +
    `              <select id="home" aria-describedby="homeHint">\n` +
    `              <option value="">Not counted</option>\n` +
    `${towns}\n` +
    `              <option value="${HOME_OTHER}">Another town</option>\n` +
    `              </select>\n` +
    `            </div>\n` +
    `            <div class="field" id="homeKmField" hidden>\n` +
    `              <label for="homeKm">One-way distance from your town, km</label>\n` +
    `              <input type="number" id="homeKm" inputmode="numeric" min="0" step="50">\n` +
    `            </div>\n` +
    `            <div class="field" id="perDayField" hidden>\n` +
    `              <label for="perDay">Riding distance a day, km <a class="tag asm" href="#src-assume">assumption</a></label>\n` +
    `              <input type="number" id="perDay" inputmode="numeric" min="50" step="50" value="${input.perDay}">\n` +
    `            </div>\n` +
    `            <div class="field" id="fareField" hidden>\n` +
    `              <label for="fare">Train or flight fare per person, both ways</label>\n` +
    `              <div class="adorn pre"><span aria-hidden="true">₹</span><input type="number" id="fare" inputmode="numeric" min="0" step="100"></div>\n` +
    `            </div>\n` +
    `            <p class="hint" id="homeHint">${esc(homeHint(dest, input))}</p>\n` +
    `        </fieldset>`
  )
}

function unitsFieldHTML(dest, input) {
  if (!dest.units) return ''
  return (
    `            <div class="field">\n` +
    `              <label for="units">${esc(dest.units.label)}</label>\n` +
    `              <div class="stepper"><button type="button" data-step="units" data-delta="-1" aria-label="Decrease ${esc(dest.units.label)}">−</button><input type="number" id="units" inputmode="numeric" min="${dest.units.min ?? 0}" step="1" value="${input.units}" aria-describedby="m-units"><button type="button" data-step="units" data-delta="1" aria-label="Increase ${esc(dest.units.label)}">+</button></div>\n` +
    `              <p class="msg" id="m-units" hidden></p>\n` +
    `            </div>`
  )
}

function segmented(name, legend, options, chosen, hint, legendHtml = null) {
  const index = Math.max(0, options.findIndex((o) => o.value === chosen))
  const radios = options
    .map(
      (o) =>
        `              <label class="opt"><input type="radio" name="${name}" value="${o.value}"${o.value === chosen ? ' checked' : ''}><span>${esc(o.label)}</span></label>`,
    )
    .join('\n')
  return (
    `        <fieldset>\n` +
    `          <legend>${legendHtml ?? esc(legend)}</legend>\n` +
    `          <div class="seg" style="--n:${options.length};--i:${index}" data-seg>\n` +
    `            <span class="glider" aria-hidden="true"></span>\n` +
    `${radios}\n` +
    `          </div>\n` +
    (hint ? `          <p class="hint" style="margin-top:8px">${esc(hint)}</p>\n` : '') +
    `        </fieldset>`
  )
}

function groupsHTML(dest, input) {
  return dest.groups.map((g) => segmented('g-' + g.key, g.legend, g.options, input[g.key], g.hint)).join('\n')
}

/** The two tier controls (stay, food) are rendered from the lines that own
 *  them, so a destination with no stay tiers simply has no stay control. */
function tiersHTML(dest, input) {
  return dest.lines
    .filter((l) => l.tier)
    .map((line) => {
      const tiers = line.tier === 'stay' ? dest.stays : dest.foods
      const options = Object.entries(tiers).map(([value, t]) => ({ value, label: t.label }))
      const tag = line.tierSource
        ? ` <a class="tag ${line.tierSource.label === 'sourced' ? 'src' : 'asm'}" href="${line.tierSource.href}">${line.tierSource.label}</a>`
        : ''
      // The tag is our own markup, so it must not be escaped a second time.
      return segmented('g-' + line.key, line.tierLegend, options, input[line.key], line.tierHint, esc(line.tierLegend) + tag)
    })
    .join('\n')
}

function optionalsHTML(dest, input) {
  return dest.lines
    .filter((l) => l.optional)
    .map((line) => {
      const checked = input[`${line.key}On`] ? ' checked' : ''
      return (
        `        <fieldset id="${line.key}Field">\n` +
        `          <legend>${esc(line.name)}${line.source ? ` <a class="tag ${line.source.label === 'sourced' ? 'src' : 'asm'}" href="${line.source.href}">${line.source.label}</a>` : ''}</legend>\n` +
        `          <label class="check"><input type="checkbox" id="${line.key}On"${checked}><span>${esc(line.optionalLabel)}</span></label>\n` +
        (line.hint ? `          <p class="hint">${esc(line.hint)}</p>\n` : '') +
        `        </fieldset>`
      )
    })
    .join('\n')
}

function moneyField(id, label, value, describedBy) {
  return (
    `              <div class="field">\n` +
    `                <label for="${id}">${esc(label)}</label>\n` +
    `                <div class="adorn pre"><span aria-hidden="true">₹</span><input type="number" id="${id}" inputmode="numeric" min="0" step="100" value="${value}" aria-describedby="${describedBy}"></div>\n` +
    `                <p class="msg" id="${describedBy}" hidden></p>\n` +
    `              </div>`
  )
}

function unitField(id, label, value, unit, attrs, describedBy) {
  return (
    `              <div class="field">\n` +
    `                <label for="${id}">${esc(label)}</label>\n` +
    `                <div class="adorn post"><input type="number" id="${id}" inputmode="decimal" ${attrs} value="${value}" aria-describedby="${describedBy}"><span aria-hidden="true">${unit}</span></div>\n` +
    `                <p class="msg" id="${describedBy}" hidden></p>\n` +
    `              </div>`
  )
}

/** A range pair for one line, with the model's current values. */
function rangeFields(line, input) {
  const key = line.key
  const lowLabel = line.lowLabel ?? 'Low'
  const highLabel = line.highLabel ?? 'High'
  return (
    `            <div class="row">\n` +
    moneyField(`${key}Low`, lowLabel, input[`${key}Low`], `m-${key}Low`) +
    `\n` +
    moneyField(`${key}High`, highLabel, input[`${key}High`], `m-${key}High`) +
    `\n            </div>`
  )
}

/** A line's hint, with its optional link to a page that explains the figure. */
function hintText(line) {
  const link = line.hintLink ? ` <a href="${esc(line.hintLink.href)}">${esc(line.hintLink.text)}</a>` : ''
  return `${esc(line.hint)}${link}`
}

function ratesHTML(dest, input) {
  const fieldsets = []
  for (const line of dest.lines) {
    const tag = line.source
      ? ` <a class="tag ${line.source.label === 'sourced' ? 'src' : 'asm'}" href="${line.source.href}">${line.source.label}</a>`
      : ''
    const hint = line.hint ? `\n            <p class="hint">${hintText(line)}</p>` : ''

    if (line.kind === 'km') {
      fieldsets.push(
        `          <fieldset id="${line.key}Field">\n` +
          `            <legend>${esc(line.rateLabel)}${tag}</legend>\n` +
          `            <div class="row">\n` +
          unitField('mileage', 'Mileage', input.mileage, 'km/L', 'min="1" step="1"', 'm-mileage') +
          `\n` +
          unitField('fuel', 'Fuel price', input.fuelPrice, '₹/L', 'min="0" step="1"', 'm-fuel') +
          `\n            </div>` +
          (line.hint ? `\n            <p class="hint">${hintText(line)}</p>` : '') +
          `\n          </fieldset>`,
      )
      continue
    }

    if (line.kind === 'person' && line.dayRate) {
      fieldsets.push(
        `          <fieldset>\n` +
          `            <legend>${esc(line.rateLabel)}${tag}</legend>\n` +
          `            <div class="row">\n` +
          moneyField(`${line.key}Low`, line.baseLabel ?? 'Once, low', input[`${line.key}Low`], `m-${line.key}Low`) +
          `\n` +
          moneyField(`${line.key}High`, line.baseLabel ?? 'Once, high', input[`${line.key}High`], `m-${line.key}High`) +
          `\n            </div>\n` +
          `            <div class="row">\n` +
          moneyField(`${line.key}DayLow`, (line.dayLabel ?? 'Per day') + ', low', input[`${line.key}DayLow`], `m-${line.key}DayLow`) +
          `\n` +
          moneyField(`${line.key}DayHigh`, (line.dayLabel ?? 'Per day') + ', high', input[`${line.key}DayHigh`], `m-${line.key}DayHigh`) +
          `\n            </div>` +
          (line.addOn
            ? `\n            <div class="row"><div class="field full">\n` +
              `              <label class="check"><input type="checkbox" id="${line.key}AddOn"${input[`${line.key}AddOn`] ? ' checked' : ''}><span>${esc(line.addOn.label)}</span></label>\n` +
              moneyField(`${line.key}Add`, 'Contribution, per person', input[`${line.key}Add`], `m-${line.key}Add`) +
              `\n            </div></div>`
            : '') +
          hint +
          `\n          </fieldset>`,
      )
      continue
    }

    const label =
      line.kind === 'room-night'
        ? `${line.rateLabel}`
        : line.kind === 'person-day'
          ? line.rateLabel
          : line.rateLabel
    fieldsets.push(
      `          <fieldset>\n` +
        `            <legend>${esc(label)}${tag}</legend>\n` +
        rangeFields(line, input) +
        hint +
        `\n          </fieldset>`,
    )
  }

  return fieldsets.join('\n')
}

/** The "N riders" answer block (Ladakh only): one plain answer line, the engine's own
 *  figures for the default settings, and a Hinglish answer under its own heading. Every
 *  rupee amount is read from calculate(), never typed. A destination without a
 *  `quickAnswer` block gets an empty string, so its page stays unchanged. */
function quickAnswerHTML(dest) {
  const q = dest.quickAnswer
  if (!q) return ''
  const input = { ...defaultInputs(dest), people: q.riders }
  if (dest.units) input.units = q.riders
  const res = calculate(dest, input)
  const route = dest.routes[input.route]
  const fill = (tpl) =>
    esc(tpl)
      .replace(/\{riders\}/g, String(q.riders))
      .replace(/\{route\}/g, esc(route.label))
      .replace(/\{group\}/g, formatRange(res.group))
      .replace(/\{perPerson\}/g, formatRange(res.perPerson))
  const picked = dest.groups
    .map((g) => ({ g, o: g.options.find((opt) => opt.value === input[g.key]) }))
    .filter((x) => x.o)
    .map((x) => `${esc(x.g.legend)}: ${esc(x.o.label)}`)
  const settings = [
    `Route: ${esc(route.label)}, ${input.kmLow.toLocaleString('en-IN')} km, ${res.days} days, ${res.nights} nights`,
    `Riders: ${res.people}${dest.units ? `, ${esc(dest.units.label)}: ${input.units}` : ''}`,
    ...picked,
    `Stay: ${esc(dest.stays[input.stay].label)}`,
    `Food: ${esc(dest.foods[input.food].label)}`,
    `Fuel: ${input.mileage} km per litre at ₹${input.fuelPrice} per litre`,
  ]
  const lines = res.rows
    .filter((r) => r.active)
    .map((r) => `        <li><span>${esc(r.name)}</span> <b>${rangeHTML({ low: r.low, high: r.high })}</b></li>`)
    .join('\n')
  return (
    `\n    <section class="quick" aria-labelledby="quickTitle">\n` +
    `      <h2 id="quickTitle">${esc(q.sectionTitle)}</h2>\n` +
    `      <h3>${esc(q.title)}</h3>\n` +
    `      <p class="quick-answer">${fill(q.answer)}</p>\n` +
    `      <ul class="quick-figs">\n` +
    `        <li><span>Per rider (estimate)</span> <b>${rangeHTML(res.perPerson)}</b></li>\n` +
    `        <li><span>Group of ${res.people} (estimate)</span> <b>${rangeHTML(res.group)}</b></li>\n` +
    `      </ul>\n` +
    `      <p class="hint">Group total by line, estimate:</p>\n` +
    `      <ul class="quick-lines">\n${lines}\n      </ul>\n` +
    `      <p class="hint">Default settings. ${settings.join('. ')}. Amounts are rounded to the nearest ₹100.</p>\n` +
    `      <h3>${esc(q.hinglishTitle)}</h3>\n` +
    `      <p class="quick-answer" lang="hi-Latn">${fill(q.hinglishAnswer)}</p>\n` +
    `    </section>`
  )
}

/** The packing checklist (Ladakh only). Plain list items: no links, no prices. */
function packListHTML(dest) {
  const p = dest.packList
  if (!p) return ''
  const items = p.items.map((i) => `        <li>${esc(i)}</li>`).join('\n')
  return (
    `\n    <section class="below" aria-labelledby="packTitle">\n` +
    `      <h2 id="packTitle">${esc(p.title)}</h2>\n` +
    `      <ul class="pack">\n${items}\n      </ul>\n` +
    `    </section>`
  )
}

/** An answer can link one phrase of its own text (`link.text`) to another page.
 *  The FAQPage schema keeps the plain answer, so the two stay the same words. */
function faqAnswerHTML(f) {
  const answer = esc(f.a)
  if (!f.link || !f.a.includes(f.link.text)) return answer
  return answer.replace(esc(f.link.text), `<a href="${esc(f.link.href)}">${esc(f.link.text)}</a>`)
}

function faqsHTML(dest) {
  return dest.faqs
    .map((f) => `      <details class="faq">\n        <summary>${esc(f.q)}</summary>\n        <p>${faqAnswerHTML(f)}</p>\n      </details>`)
    .join('\n')
}

/** The footer links every calculator page and the hub carry: the pages a
 *  crawler would otherwise reach only from inside the app. */
export function footerLinksHTML() {
  const links = [
    ['/faq', 'FAQ'],
    ['/explore', 'Explore itineraries'],
    ['/creators', 'Travel creators'],
    ...FEATURED_CREATORS.map((c) => [c.path, c.label]),
    ['/how-it-works', 'How it works'],
  ]
  return `<nav class="foot-links" aria-label="More from YatraFlow">${links.map(([href, label]) => `<a href="${href}">${esc(label)}</a>`).join(' · ')}</nav>`
}

/** The breadcrumb trail of a calculator page: home, the hub, the page. */
export function calculatorBreadcrumb(dest) {
  return [
    ['YatraFlow', '/'],
    ['Trip cost calculators', '/trip-cost-calculators/'],
    [dest.h1.charAt(0).toUpperCase() + dest.h1.slice(1), `/${dest.slug}/`],
  ]
}

function sourcesHTML(dest) {
  return dest.sources
    .map((s) => {
      const links = (s.links ?? [])
        .map((l) => `<a href="${l.href}" rel="noopener">${esc(l.text)}</a>`)
        .join(', ')
      return `          <li id="${s.id}"><b>${esc(s.kind)}:</b> ${esc(s.text)}${links}${links ? '.' : ''}</li>`
    })
    .join('\n')
}

function siblingsHTML(dest, bySlug, estimates) {
  return dest.siblings
    .filter((slug) => bySlug[slug])
    .map((slug) => {
      const other = bySlug[slug]
      const est = estimates[slug]
      return (
        `        <li><a href="/${slug}/"><b>${esc(other.dest)}</b>` +
        `<span>${esc(est)} per person · ${esc(other.season)}</span>` +
        `<span>${esc(other.hubBlurb)}</span></a></li>`
      )
    })
    .join('\n')
}

/** Links to the ready-made guides for this destination (src/lib/featuredGuides.js).
 *  A calculator with no guide gets no section, so the page never shows an empty list. */
function guidesHTML(dest) {
  const guides = guidesForCalculator(dest.key)
  if (!guides.length) return ''
  const items = guides
    .map((g) => `        <li><a href="${esc(g.path)}"><b>${esc(g.title)}</b><span>${esc(g.summary)}</span></a></li>`)
    .join('\n')
  return `
    <section class="below" aria-labelledby="guidesTitle">
      <h2 id="guidesTitle">Ready-made ${esc(dest.dest)} itineraries</h2>
      <p class="hint" style="max-width:66ch">Day-by-day routes with the stops in order. Read one, then use this calculator to price it for your own group.</p>
      <ul class="siblings">
${items}
      </ul>
      <a class="hub-link" href="/explore">Explore all itineraries</a>
    </section>
`
}

/** Every featured guide, for the hub. */
function hubGuidesHTML() {
  const items = FEATURED_GUIDES
    .map((g) => `        <li><a href="${esc(g.path)}"><b>${esc(g.title)}</b><span>${esc(g.summary)}</span></a></li>`)
    .join('\n')
  return `    <section class="below" aria-labelledby="guidesTitle">
      <h2 id="guidesTitle">Ready-made India itineraries</h2>
      <ul class="siblings">
${items}
      </ul>
      <a class="hub-link" href="/explore">Explore all itineraries</a>
    </section>
`
}

/** The runtime config the shared client needs. Deliberately NOT the whole
 *  destination: no FAQs, no sources, no prose — just what the model reads. */
export function runtimeConfig(dest) {
  return {
    key: dest.key,
    slug: dest.slug,
    dest: dest.dest,
    defaultRoute: dest.defaultRoute,
    defaults: dest.defaults,
    kmFromRoute: dest.kmFromRoute,
    kmDefault: dest.kmDefault,
    peoplePerRoom: dest.peoplePerRoom,
    fuel: dest.fuel,
    units: dest.units ? { label: dest.units.label, param: dest.units.param, default: dest.units.default } : null,
    homeLeg: dest.homeLeg,
    routes: Object.fromEntries(
      Object.entries(dest.routes).map(([k, r]) => [k, { label: r.label, days: r.days, km: r.km, kmHigh: r.kmHigh, note: r.note }]),
    ),
    // `param`/`token` ride along: the browser serialises and parses the address
    // bar through this config, so a dropped param means a shared link silently
    // resets the visitor's transport choice.
    groups: dest.groups.map((g) => ({
      key: g.key,
      param: g.param,
      options: g.options.map((o) => ({ value: o.value, appMode: o.appMode, param: o.param, token: o.token })),
    })),
    tiers: dest.lines
      .filter((l) => l.tier)
      .map((l) => ({
        key: l.key,
        tier: l.tier,
        options: Object.keys(l.tier === 'stay' ? dest.stays : dest.foods).map((value) => ({ value })),
      })),
    stays: dest.stays,
    foods: dest.foods,
    lines: dest.lines.map((l) => ({
      key: l.key,
      name: l.name,
      offLabel: l.offLabel,
      kind: l.kind,
      units: l.units,
      when: l.when,
      optional: Boolean(l.optional),
      rate: l.rate,
      dayRate: l.dayRate,
      addOn: l.addOn ? { amount: l.addOn.amount, on: l.addOn.on } : null,
      tier: l.tier,
      tierParam: l.tierParam,
      params: l.params,
    })),
  }
}

// ---------------- Page ----------------

export function renderCalculator(dest, bySlug, estimates) {
  const template = readFileSync(join(ROOT, 'calculators', 'template.html'), 'utf8')
  const input = defaultInputs(dest)
  const res = calculate(dest, input)
  const pagePath = `/${dest.slug}/`

  const skeleton = template
    .replace(/\{\{title\}\}/g, esc(dest.title))
    .replace(/\{\{slug\}\}/g, dest.slug)
    .replace(/\{\{h1\}\}/g, esc(dest.h1))
    .replace(/\{\{lead\}\}/g, esc(dest.lead))
    .replace(/\{\{art\}\}/g, ({ goa: '/art/dest-goa-v2.webp', rajasthan: '/art/dest-jaipur-v2.webp', meghalaya: '/art/dest-cherrapunji-v2.webp', ladakh: '/art/dest-leh-v2.webp' })[dest.key])
    .replace(/\{\{season\}\}/g, esc(dest.season))
    .replace(/\{\{pricesChecked\}\}/g, esc(dest.pricesChecked))
    .replace(/\{\{description\}\}/g, esc(dest.description))
    .replace(/\{\{ogImage\}\}/g, dest.ogImage)
    .replace(/\{\{ogAlt\}\}/g, esc(`${dest.dest} trip cost calculator: planning estimates per person and for the group, in rupees.`))
    .replace(/\{\{routeHint\}\}/g, esc(dest.routes[dest.defaultRoute].note ?? ''))
    .replace(/\{\{fuelLabel\}\}/g, esc(dest.fuelLabel ?? 'Distance, km'))
    .replace(/\{\{kmValue\}\}/g, input.kmLow === input.kmHigh && input.kmLow > 0 ? String(input.kmLow) : '')
    .replace(/\{\{kmPlaceholder\}\}/g, dest.kmFromRoute ? String(dest.routes[dest.defaultRoute].km || 'Enter km') : String(dest.kmDefault ?? ''))
    .replace(/\{\{days\}\}/g, String(input.days))
    .replace(/\{\{nights\}\}/g, String(input.nights))
    .replace(/\{\{people\}\}/g, String(input.people))
    .replace(/\{\{hero\}\}/g, renderHeroHTML(res))
    .replace(/\{\{breakdown\}\}/g, renderBreakdownHTML(res, dest))
    .replace(/\{\{status\}\}/g, statusText(res))
    .replace(/\{\{faqTitle\}\}/g, esc(dest.faqTitle))
    .replace(/\{\{ctaHref\}\}/g, esc(ORIGIN + prefillPath(dest, input, res)))
    .replace(
      /\{\{waHref\}\}/g,
      esc('https://wa.me/?text=' + encodeURIComponent(shareText(dest, input, res, ORIGIN + pagePath))),
    )

  const filled = skeleton
    .replace('{{jsonLd}}', renderJsonLd(webApplicationJsonLd(dest, ORIGIN), faqJsonLd(dest), breadcrumbJsonLd(calculatorBreadcrumb(dest))))
    .replace('{{routes}}', routesHTML(dest, input))
    .replace('{{unitsField}}', unitsFieldHTML(dest, input))
    .replace('{{home}}', homeHTML(dest, input))
    .replace('{{groups}}', groupsHTML(dest, input))
    .replace('{{tiers}}', tiersHTML(dest, input))
    .replace('{{optionals}}', optionalsHTML(dest, input))
    .replace('{{rates}}', ratesHTML(dest, input))
    .replace('{{faqs}}', faqsHTML(dest))
    .replace('{{quick}}', quickAnswerHTML(dest))
    .replace('{{pack}}', packListHTML(dest))
    .replace('{{sources}}', sourcesHTML(dest))
    .replace('{{siblings}}', siblingsHTML(dest, bySlug, estimates))
    .replace('{{guides}}', guidesHTML(dest))
    .replace('{{footLinks}}', footerLinksHTML())
    .replace(
      '{{cfg}}',
      `<script type="application/json" id="calc-cfg">${JSON.stringify(runtimeConfig(dest))}</script>`,
    )

  const leftover = filled.match(/\{\{[a-zA-Z]+\}\}/g)
  if (leftover) throw new Error(`${dest.slug}: unfilled template tokens ${[...new Set(leftover)].join(', ')}`)
  return filled
}

// ---------------- Hub ----------------

// ---------------- Hub quiz (A-085) ----------------

/** The hub's quiz section. The routes and the question copy come from
 *  calculators/quiz-core.mjs. The fixed text below is the spec's final copy.
 *  Every control is type="button", and the section is not a form, so a click
 *  cannot submit the answers into the address bar. The section ships hidden;
 *  calculators/quiz.mjs un-hides it, so a page without script shows the list only. */
function quizHTML() {
  const byKey = Object.fromEntries(QUIZ_CALCULATORS.map((c) => [c.key, c]))
  const last = QUIZ_QUESTIONS.length - 1
  const questions = QUIZ_QUESTIONS.map((q, i) => {
    const options = q.options
      .map((o) => `            <label class="quiz-option"><input type="radio" name="${q.id}" value="${o.id}" data-question="${i}" autocomplete="off"><span>${esc(o.label)}</span></label>`)
      .join('\n')
    const back = i > 0 ? '\n          <button type="button" class="quiz-btn quiz-btn-ghost" data-quiz-back>Back</button>' : ''
    return `      <div class="quiz-step" data-step="${i}" hidden>
        <fieldset class="quiz-fieldset">
          <legend><h2 class="quiz-q" tabindex="-1" data-step-heading>${esc(q.legend)}</h2></legend>
          <div class="quiz-options">
${options}
          </div>
        </fieldset>
        <div class="quiz-nav">${back}
          <button type="button" class="quiz-btn" data-quiz-next disabled>${i === last ? 'See calculator' : 'Next'}</button>
        </div>
      </div>
`
  }).join('')
  const directLinks = QUIZ_CALCULATORS.map((c) => `<li><a href="${c.route}">${esc(c.name)}</a></li>`).join('\n          ')
  return `    <section class="quiz" data-quiz hidden>
      <div class="quiz-step" data-quiz-intro>
        <p class="quiz-intro">Find a trip cost calculator for the trip you want. Free, no signup.</p>
        <div class="quiz-nav">
          <button type="button" class="quiz-link" aria-expanded="false" aria-controls="quiz-direct" data-quiz-direct>I know where I'm going</button>
        </div>
        <ul class="quiz-direct" id="quiz-direct" hidden>
          ${directLinks}
        </ul>
      </div>
${questions}      <div class="quiz-step" data-step="result" hidden>
        <h2 class="quiz-q" tabindex="-1" data-step-heading>Estimate your trip cost with the <a href="${byKey.goa.route}" data-result-link>${esc(byKey.goa.name)}</a>.</h2>
        <p class="quiz-also">Also look at: <a href="${byKey.rajasthan.route}" data-runner-link>${esc(byKey.rajasthan.name)}</a></p>
        <div class="quiz-nav">
          <a class="quiz-btn" href="${byKey.goa.route}" data-open-link>Open calculator</a>
          <button type="button" class="quiz-btn quiz-btn-ghost" data-quiz-reset>Start over</button>
        </div>
      </div>
      <p class="sr-only" aria-live="polite" data-quiz-live></p>
    </section>
`
}

export function renderHub(dests, estimates) {
  const cards = dests
    .map(
      (d) =>
        `      <li><a class="hub-card" href="/${d.slug}/"><img src="${({ goa: "/art/dest-goa-v2.webp", rajasthan: "/art/dest-jaipur-v2.webp", meghalaya: "/art/dest-cherrapunji-v2.webp", ladakh: "/art/dest-leh-v2.webp" })[d.key]}" alt=""><b>${esc(d.dest)}</b>` +
        `<p>${esc(d.hubBlurb)}</p>` +
        `<p class="est">${esc(estimates[d.slug])}<span>per person, default trip · ${esc(d.season)}</span></p></a></li>`,
    )
    .join('\n')
  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>India Trip Cost Calculators 2026–27 (No Signup) | YatraFlow</title>
<meta name="description" content="India trip cost calculators for Goa, Rajasthan, Meghalaya and Ladakh: transport, stays, food and entry fees in rupees, per person and for the group. No signup.">
<meta name="robots" content="index,follow">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#F8F5F0">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#13181C">
<link rel="canonical" href="${ORIGIN}/trip-cost-calculators/">
<link rel="preload" href="/calculators/fonts/sora-latin-800-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/calculators/fonts/plus-jakarta-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/calculators/shared.css">
<script src="/calculators/theme.js"></script>
<meta property="og:type" content="website">
<meta property="og:site_name" content="YatraFlow">
<meta property="og:title" content="India Trip Cost Calculators 2026–27 (No Signup)">
<meta property="og:description" content="India trip cost calculators for Goa, Rajasthan, Meghalaya and Ladakh: transport, stays, food and entry fees in rupees. No signup.">
<meta property="og:url" content="${ORIGIN}/trip-cost-calculators/">
<meta property="og:image" content="${ORIGIN}/og-default.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="India Trip Cost Calculators (No Signup)">
<meta name="twitter:description" content="India trip cost calculators for Goa, Rajasthan, Meghalaya and Ladakh. No signup.">
<meta name="twitter:image" content="${ORIGIN}/og-default.png">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/icons/favicon-96.png" sizes="96x96" type="image/png">
${renderJsonLd({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'India trip cost calculators',
    url: `${ORIGIN}/trip-cost-calculators/`,
    inLanguage: 'en-IN',
    hasPart: dests.map((d) => ({ '@type': 'WebApplication', name: d.h1, url: `${ORIGIN}/${d.slug}/` })),
  }, breadcrumbJsonLd([['YatraFlow', '/'], ['Trip cost calculators', '/trip-cost-calculators/']]))}
<script defer src="/_vercel/insights/script.js"></script>
</head>
<body>
<div class="wrap">
  <header class="top"><a href="${ORIGIN}/"><svg width="24" height="24" viewBox="4.25 5.5 55.5 56.5" aria-hidden="true" focusable="false"><path d="M15 6C15 26 32 24 32 40" fill="none" stroke="#0B6B63" stroke-width="11"/><path d="M49 6C49 26 32 24 32 40V46" fill="none" stroke="#0D8D82" stroke-width="11"/><circle cx="32" cy="56" r="5.5" fill="#F59E2D"/></svg>YatraFlow</a><div class="top-actions"><nav><a href="/trip-cost-calculators/">All calculators</a><a href="#how">How it works</a><a href="/">Open app</a></nav><button type="button" class="theme-toggle" data-theme-toggle aria-pressed="false" aria-label="Switch to dark mode"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/></svg></button></div></header>
  <main>
    <h1>India trip cost calculators</h1>
    <p class="lead">Calculators for the trips Indian groups actually plan right now. Each one prices the transport, the stays, the food and the fees for your own dates and group size, shows a low to high range, and needs no signup.</p>
    <p class="fresh">Prices checked November 2026. Planning estimates, not quotes.</p>
${quizHTML()}    <ul class="hub-list">
${cards}
    </ul>
    <p class="hint">Renting a bike for Ladakh? <a href="${BIKE_RENT_PATH}">See Manali and Leh bike rent rates</a>.</p>
${hubGuidesHTML()}    <section class="below"><h2>Planning somewhere else?</h2><a class="cta" href="/new">Start planning free</a></section>
    <section class="below" id="how">
      <h2>Why the range, not one number</h2>
      <p class="lead" style="max-width:66ch">One number would pretend to know things nobody knows yet: what your room actually costs in the week you travel, what the pump price is that month, and how far you really drive. Each calculator uses the cheaper figure for every line at the low end and the dearer one at the high end, so your real spend has a good chance of landing between them. Every line is editable, and every page's link keeps your numbers so you can send it to the group.</p>
      <p class="lead" style="max-width:66ch">When the group is ready, each calculator hands your route, days, party size and budget straight into a YatraFlow plan, so nobody retypes anything.</p>
    </section>
  </main>
  <footer>
    <a href="${ORIGIN}/">YatraFlow</a>: plan trips together. These calculators give planning estimates, not quotes.
    ${footerLinksHTML()}
  </footer>
</div>
<script src="/calculators/env.js"></script>
<script type="module" src="/calculators/utm.js"></script>
<script type="module" src="/calculators/quiz.js"></script>
</body>
</html>
`
}

// ---------------- OG cards ----------------

/** A 1200x630 PNG per destination: the destination art, a dark scrim and the
 *  title. Uses sharp (already a dev dependency for the art pipeline); when it
 *  is missing the page keeps og-default.png and the build says so. */
async function renderOgCards(dests, estimates) {
  let sharp
  try {
    sharp = (await import('sharp')).default
  } catch {
    console.warn('[calculators] sharp is not installed: OG images stay at og-default.png')
    return false
  }
  const art = {
    goa: 'public/art/dest-goa-v2.webp',
    rajasthan: 'public/art/dest-jaipur-v2.webp',
    meghalaya: 'public/art/dest-cherrapunji-v2.webp',
    ladakh: 'public/art/dest-leh-v2.webp',
  }
  mkdirSync(join(PUBLIC_DIR, 'og'), { recursive: true })
  for (const d of dests) {
    const file = join(ROOT, art[d.key])
    if (!existsSync(file)) {
      console.warn(`[calculators] no art for ${d.key}, keeping og-default.png`)
      continue
    }
    const base = await sharp(file).resize(1200, 630, { fit: 'cover' }).toBuffer()
    const scrim = Buffer.from(
      `<svg width="1200" height="630"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0" stop-color="#0B2545" stop-opacity=".2"/><stop offset="1" stop-color="#0B2545" stop-opacity=".9"/>` +
        `</linearGradient></defs><rect width="1200" height="630" fill="url(#g)"/>` +
        `<text x="72" y="452" font-family="sans-serif" font-size="30" fill="#DDF1EE">YatraFlow · trip cost calculator</text>` +
        `<text x="72" y="524" font-family="sans-serif" font-size="76" font-weight="bold" fill="#FFFFFF">${escapeXmlText(d.dest)} trip cost</text>` +
        `<text x="72" y="582" font-family="sans-serif" font-size="34" fill="#DDF1EE">${escapeXmlText(estimates[d.slug])} per person · planning estimate</text>` +
        `</svg>`,
    )
    // A palette PNG: a truecolour 1200x630 card over a photo is about 1 MB,
    // which is slow to unfurl in a group chat. The palette version is ~280 KB
    // and the headline stays crisp, which is the only part of the card a
    // WhatsApp preview actually shows.
    await sharp(base)
      .composite([{ input: scrim }])
      .png({ compressionLevel: 9, palette: true, quality: 80, effort: 10 })
      .toFile(join(PUBLIC_DIR, d.ogImage.replace(/^\//, '')))
  }
  return true
}

function escapeXmlText(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// ---------------- Main ----------------

/** Every page this generator would write right now, as strings. The drift tests
 *  compare these against the committed files, so "the generator changed and the
 *  HTML did not" is a failing test rather than a stale page in production. */
export function renderAll() {
  const dests = loadDestinations()
  const bySlug = Object.fromEntries(dests.map((d) => [d.slug, d]))
  const estimates = {}
  for (const d of dests) estimates[d.slug] = formatRange(calculate(d, defaultInputs(d)).perPerson)
  return {
    dests,
    bySlug,
    estimates,
    pages: Object.fromEntries(dests.map((d) => [d.slug, renderCalculator(d, bySlug, estimates)])),
    hub: renderHub(dests, estimates),
    bikeRent: renderBikeRentPage(bySlug['ladakh-trip-cost-calculator'], {
      guides: FEATURED_GUIDES.filter((g) => g.calculator === 'ladakh'),
    }),
  }
}

export async function build({ og = true } = {}) {
  const { dests, estimates, pages, hub, bikeRent } = renderAll()

  // The shared runtime, published once instead of per destination.
  const shared = join(PUBLIC_DIR, 'calculators')
  mkdirSync(join(shared, 'fonts'), { recursive: true })
  copyFileSync(join(ROOT, 'calculators', 'engine.mjs'), join(shared, 'core.js'))
  copyFileSync(join(ROOT, 'calculators', 'client.mjs'), join(shared, 'client.js'))
  copyFileSync(join(ROOT, 'calculators', 'utm.mjs'), join(shared, 'utm.js'))
  copyFileSync(join(ROOT, 'calculators', 'shared.css'), join(shared, 'shared.css'))
  copyFileSync(join(ROOT, 'calculators', 'theme.js'), join(shared, 'theme.js'))
  copyFileSync(join(ROOT, 'calculators', 'quiz-core.mjs'), join(shared, 'quiz-core.js'))
  copyFileSync(join(ROOT, 'calculators', 'quiz.mjs'), join(shared, 'quiz.js'))
  const fontDir = join(ROOT, 'calculators', 'fonts')
  for (const f of ['sora-latin-700-normal.woff2', 'sora-latin-800-normal.woff2', 'plus-jakarta-sans-latin-400-normal.woff2', 'plus-jakarta-sans-latin-600-normal.woff2', 'plus-jakarta-sans-latin-700-normal.woff2']) {
    copyFileSync(join(fontDir, f), join(shared, 'fonts', f))
  }

  const written = []
  for (const d of dests) {
    const dir = join(PUBLIC_DIR, d.slug)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'index.html'), pages[d.slug])
    written.push(`public/${d.slug}/index.html`)
  }

  const hubDir = join(PUBLIC_DIR, 'trip-cost-calculators')
  mkdirSync(hubDir, { recursive: true })
  writeFileSync(join(hubDir, 'index.html'), hub)
  written.push('public/trip-cost-calculators/index.html')

  const rentDir = join(PUBLIC_DIR, BIKE_RENT_SLUG)
  mkdirSync(rentDir, { recursive: true })
  writeFileSync(join(rentDir, 'index.html'), bikeRent)
  written.push(`public/${BIKE_RENT_SLUG}/index.html`)

  const manifest = {
    generated: true,
    note: 'Written by scripts/build-calculators.mjs. Consumed by api/_sitemap.js, public/sw.js and tests/calculators.test.ts.',
    hub: 'trip-cost-calculators',
    calculators: dests.map((d) => ({
      key: d.key,
      slug: d.slug,
      dest: d.dest,
      season: d.season,
      pricesChecked: d.pricesChecked,
      dateModified: d.dateModified,
      ogImage: d.ogImage,
      estimate: estimates[d.slug],
    })),
    // Static pages the same generator writes that are not calculators.
    pages: [{ slug: BIKE_RENT_SLUG, dateModified: loadBikeRent().dateModified }],
  }
  writeFileSync(join(ROOT, 'calculators', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  written.push('calculators/manifest.json')

  // The rent rates need a recheck in March and July. Say so when the last check is old.
  const checkedOn = Date.parse(loadBikeRent().checkedOn)
  if (Number.isFinite(checkedOn) && Date.now() - checkedOn > 183 * 24 * 3600 * 1000) {
    console.warn(`[calculators] bike rent rates were last checked on ${loadBikeRent().checkedOn}: recheck calculators/data/bike-rent.json`)
  }

  const ogDone = og ? await renderOgCards(dests, estimates) : false
  return { written, estimates, og: ogDone }
}

const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (invokedDirectly) {
  const { written, estimates, og } = await build()
  console.log(`[calculators] wrote ${written.length} files`)
  for (const w of written) console.log('  ' + w)
  for (const [slug, est] of Object.entries(estimates)) console.log(`  ${slug}: ${est} per person`)
  console.log(`[calculators] OG images: ${og ? 'generated' : 'og-default.png fallback'}`)
}
