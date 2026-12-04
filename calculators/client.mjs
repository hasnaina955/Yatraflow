// ============ Shared client for the YatraFlow trip cost calculators ============
// One binding layer for every destination. It reads the page's embedded config
// (`<script type="application/json" id="calc-cfg">`, written by
// scripts/build-calculators.mjs) and never names a destination or a field, so a
// new destination is data and nothing else.
//
// What it owns: the form, the live result, the 300 ms debounced address-bar
// sync, the trip hand-off link, the WhatsApp share link, the accessible status
// line, and the pinned mobile bar.

import {
  inputsForRoute, calculate, fieldMessages, serializeInputs, parseInputs, tierChange,
  formatRange, renderHeroHTML, renderBreakdownHTML, statusText, prefillPath, shareText,
} from './core.js'

// Send tagged visits, or save them for the app to retry.
const arrivalUrl = location.href
const arrivalReferrer = document.referrer
setTimeout(async () => {
  try {
    const url = new URL(arrivalUrl)
    const hasControl = (text) => [...text].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
    if (['source', 'medium', 'campaign', 'content', 'term'].some(name => hasControl(url.searchParams.get(`utm_${name}`) || ''))) return
    const read = (name) => url.searchParams.get(`utm_${name}`)?.trim() || null
    const tags = { source: read('source'), medium: read('medium'), campaign: read('campaign'), content: read('content'), term: read('term') }
    if (!Object.values(tags).some(Boolean) || Object.values(tags).some(value => value && value.length > 100)) return
    let anonId = localStorage.getItem('yf_anon_id')
    if (!anonId) { anonId = crypto.randomUUID(); localStorage.setItem('yf_anon_id', anonId) }
    const first = !localStorage.getItem('yf_first_touch')
    let host = null
    try { const ref = new URL(arrivalReferrer); if (ref.host !== url.host) host = ref.host } catch { /* No referrer. */ }
    const allowed = /^\/(goa|ladakh|meghalaya|rajasthan)-trip-cost-calculator\/$/.test(url.pathname)
    const segment = url.pathname.split('/')[1] || ''
    const landing = allowed ? url.pathname : /^[A-Za-z0-9_-]+$/.test(segment) ? `/${segment}` : '/'
    const payload = { p_anon_id: anonId, p_landing_path: landing, p_referrer_host: host, p_source: tags.source, p_medium: tags.medium, p_campaign: tags.campaign, p_content: tags.content, p_term: tags.term, p_first: first }
    const readQueue = () => {
      try { const saved = JSON.parse(localStorage.getItem('yf_pending_touch') || '[]'); return (Array.isArray(saved) ? saved : [saved]).slice(-5) } catch { return [] }
    }
    const valid = (p) => {
      if (!p || typeof p !== 'object' || Array.isArray(p)) return false
      const keys = ['p_anon_id', 'p_landing_path', 'p_referrer_host', 'p_source', 'p_medium', 'p_campaign', 'p_content', 'p_term', 'p_first']
      const values = [p.p_source, p.p_medium, p.p_campaign, p.p_content, p.p_term]
      return Object.keys(p).length === keys.length && keys.every(key => key in p)
        && Object.values(p).every(item => typeof item !== 'string' || !hasControl(item))
        && typeof p.p_anon_id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(p.p_anon_id)
        && typeof p.p_landing_path === 'string' && p.p_landing_path.startsWith('/') && p.p_landing_path.length <= 300
        && (p.p_referrer_host === null || typeof p.p_referrer_host === 'string' && p.p_referrer_host.length <= 100)
        && values.every(value => value === null || typeof value === 'string' && value.length <= 100) && values.some(value => typeof value === 'string' && value.trim().length > 0)
        && typeof p.p_first === 'boolean'
    }
    const queue = readQueue()
    if (valid(payload)) {
      if (first) localStorage.setItem('yf_first_touch', JSON.stringify({ ...tags, at: new Date().toISOString() }))
      queue.push(payload)
    }
    localStorage.setItem('yf_pending_touch', JSON.stringify(queue.slice(-5)))
    const config = window.__YF_SUPABASE__
    for (const pending of readQueue()) {
      if (valid(pending)) {
        if (!config?.url || !config?.anonKey) return
        try {
          const response = await fetch(`${config.url.replace(/\/$/, '')}/rest/v1/rpc/record_utm_touch`, { method: 'POST', headers: { apikey: config.anonKey, Authorization: `Bearer ${config.anonKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(pending) })
          if (!response.ok) return
          const status = await response.json()
          if (status !== 'recorded' && status !== 'rejected') return
        } catch { return }
      }
      const entries = readQueue()
      const index = entries.findIndex(item => JSON.stringify(item) === JSON.stringify(pending))
      if (index >= 0) entries.splice(index, 1)
      if (entries.length) localStorage.setItem('yf_pending_touch', JSON.stringify(entries))
      else localStorage.removeItem('yf_pending_touch')
    }
  } catch { /* Storage is optional. */ }
}, 0)

const cfg = JSON.parse(document.getElementById('calc-cfg').textContent)
const $ = (id) => document.getElementById(id)
const form = $('calc')
const fuelBands = { mileage: form.dataset.mileageBand.split(',').map(Number), fuel: form.dataset.fuelBand.split(',').map(Number) }
for (const line of cfg.lines) {
  const band = line.kind === 'unit-day' && line.key !== 'suv' ? form.dataset.rentalBand : line.key === 'localCabs' ? form.dataset.cabBand : null
  if (band) for (const suffix of ['Low', 'High']) fuelBands[line.key + suffix] = band.split(',').map(Number)
}
for (const [id, [min, max]] of Object.entries(fuelBands)) {
  $(id).min = String(min)
  $(id).max = String(max)
}
const val = (id) => $(id).value.trim()
const radio = (name) => form.elements[name].value
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

// Follow the main site's saved theme choice when there is one.
try {
  const t = localStorage.getItem('yatraflow_theme')
  if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t
} catch (e) { /* storage blocked: the OS preference still applies */ }

const state = { nightsTouched: false, view: 'person', tierDefaults: {} }

/** DOM id -> input key, for the controls that are not a cost line's rate.
 *  One map, because an id that silently does not resolve to a key wipes the
 *  field: the fuel price is `fuelPrice` in the model and `fuel` in the DOM, and
 *  reading `input['fuel']` emptied it on every link load. */
const FIELD_KEYS = { days: 'days', nights: 'nights', people: 'people', mileage: 'mileage', fuel: 'fuelPrice', units: 'units' }

const hasKm = () => cfg.lines.some((l) => l.kind === 'km')
/** Inputs whose id matches their key, present on this page. */
const LINE_SUFFIXES = ['Low', 'High', 'DayLow', 'DayHigh', 'Add']
const lineInputIds = cfg.lines.flatMap((l) => {
  const out = l.kind === 'km' ? [] : [`${l.key}Low`, `${l.key}High`]
  if (l.dayRate) out.push(`${l.key}DayLow`, `${l.key}DayHigh`)
  if (l.addOn) out.push(`${l.key}Add`)
  return out
})
const RAW_IDS = [
  'days', 'nights', 'people', 'mileage', 'fuel', ...(cfg.units ? ['units'] : []), ...(hasKm() ? ['km'] : []),
  ...lineInputIds,
]

function setRadio(name, value) {
  const list = form.elements[name]
  if (!list || !list.length && !list.value) return
  for (const r of list.length ? list : [list]) r.checked = r.value === value
}

function syncGliders() {
  for (const seg of form.querySelectorAll('[data-seg]')) {
    const radios = [...seg.querySelectorAll('input[type=radio]')]
    seg.style.setProperty('--i', Math.max(0, radios.findIndex((r) => r.checked)))
  }
}

function routeNow() {
  const r = radio('route')
  return cfg.routes[r] ? r : cfg.defaultRoute
}

function routeHint() {
  const r = cfg.routes[routeNow()]
  $('routeHint').textContent = r.note ?? ''
  if (hasKm()) {
    $('km').placeholder = !r.km ? 'Enter km' : String(r.km)
    // The distance field only earns its place when the chosen way of travelling
    // is one that burns fuel.
    $('kmField').hidden = !kmInPlay()
  }
}

function kmInPlay() {
  return cfg.lines.some((l) => l.kind === 'km' && activeFor(l))
}

function activeFor(line) {
  if (line.when && !line.when.in.includes(radio('g-' + line.when.group))) return false
  return true
}

/** A destination's distance for the current route, before anyone types one. */
function routeKm() {
  const r = cfg.routes[routeNow()]
  return cfg.kmFromRoute ? { low: Number(r.km) || 0, high: Number(r.kmHigh ?? r.km) || 0 } : { low: Number(cfg.kmDefault) || 0, high: Number(cfg.kmDefault) || 0 }
}

/** Write a full input object into the form (page load, or a route change). */
function writeInputs(input) {
  setRadio('route', input.route)
  for (const g of cfg.groups) setRadio('g-' + g.key, input[g.key])
  for (const t of cfg.tiers) setRadio('g-' + t.key, input[t.key])
  for (const line of cfg.lines) {
    if (line.optional) $(`${line.key}On`).checked = input[`${line.key}On`] !== false
    if (line.addOn) $(`${line.key}AddOn`).checked = input[`${line.key}AddOn`] !== false
  }
  if (hasKm()) {
    const km = routeKm()
    const same = Number(input.kmLow) === km.low && Number(input.kmHigh) === km.high
    $('km').value = same ? '' : input.kmLow
  }
  for (const [id, key] of Object.entries(FIELD_KEYS)) {
    if ($(id)) $(id).value = input[key]
  }
  for (const id of lineInputIds) $(id).value = input[id]
  state.nightsTouched = input.nights !== input.days - 1
  routeHint()
  syncGliders()
}

function readInputs() {
  const bounded = (id) => {
    const value = val(id)
    const [min, max] = fuelBands[id]
    return value !== '' && Number.isFinite(Number(value)) ? String(Math.max(min, Math.min(max, Number(value)))) : value
  }
  const base = inputsForRoute(cfg, routeNow())
  const input = {
    ...base,
    route: routeNow(),
    days: val('days'),
    nights: val('nights'),
    people: val('people'),
    mileage: bounded('mileage'),
    fuelPrice: bounded('fuel'),
  }
  if (cfg.units) input.units = val('units')
  if (hasKm()) {
    const typed = val('km')
    const km = routeKm()
    input.kmLow = typed !== '' ? Number(typed) : km.low
    input.kmHigh = typed !== '' ? Number(typed) : km.high
  }
  for (const g of cfg.groups) input[g.key] = radio('g-' + g.key)
  for (const t of cfg.tiers) input[t.key] = radio('g-' + t.key)
  for (const line of cfg.lines) {
    if (line.optional) input[`${line.key}On`] = $(`${line.key}On`).checked
    if (line.addOn) input[`${line.key}AddOn`] = $(`${line.key}AddOn`).checked
  }
  for (const id of lineInputIds) input[id] = fuelBands[id] ? bounded(id) : val(id)
  return input
}

function showMessages(raw) {
  const msgs = fieldMessages(cfg, raw)
  for (const [id, [min, max]] of Object.entries(fuelBands)) {
    if (raw[id] !== '' && Number.isFinite(Number(raw[id])) && (Number(raw[id]) < min || Number(raw[id]) > max)) msgs[id] = `Uses ${min} to ${max}.`
  }
  for (const id of RAW_IDS) {
    const el = $('m-' + id)
    if (!el) continue
    el.textContent = msgs[id] ?? ''
    el.hidden = !msgs[id]
    const soft = msgs[id] && (msgs[id].startsWith('More nights') || msgs[id].startsWith('Low and high'))
    $(id).setAttribute('aria-invalid', msgs[id] && !soft ? 'true' : 'false')
  }
}

/** True when anything in the rates panel differs from the destination's own
 *  defaults, so the summary can say "(edited)" without the visitor opening it. */
function showEdited(input) {
  const base = inputsForRoute(cfg, input.route)
  let edited = false
  const tracked = [...lineInputIds, ...Object.keys(FIELD_KEYS).map((id) => FIELD_KEYS[id]).filter((key) => key !== 'days' && key !== 'nights' && key !== 'people')]
  for (const key of tracked) {
    if (Number(input[key]) !== Number(base[key])) { edited = true; break }
  }
  $('edited').hidden = !edited
}

function flash(el) {
  if (reduced) return
  el.classList.remove('flash')
  void el.offsetWidth
  el.classList.add('flash')
}

/** Swap the rows in, then slide each bar from its old width to the new one. */
function morphBreakdown(html) {
  const list = $('breakdown')
  const old = new Map([...list.querySelectorAll('i[data-k]')].map((i) => [i.dataset.k, i.style.width]))
  list.innerHTML = html
  if (reduced) return
  const moves = []
  for (const i of list.querySelectorAll('i[data-k]')) {
    const was = old.get(i.dataset.k)
    if (was !== undefined) { moves.push([i, i.style.width]); i.style.width = was }
  }
  void list.offsetWidth
  for (const [i, w] of moves) i.style.width = w
}

let lastHero = ''
let statusTimer = 0
let urlTimer = 0

function pageUrl(query) {
  return location.origin + location.pathname + (query ? '?' + query : '')
}

function render() {
  const input = readInputs()
  const res = calculate(cfg, input)

  const note = $('peopleNote')
  const text = res.fewerPeopleThanUnits
    ? 'You have more bikes than people. That is fine if one rider takes two bikes, otherwise check the numbers.'
    : res.manyPeoplePerUnit ? 'That is more than two people per bike.' : ''
  note.textContent = text
  note.hidden = !text
  $('fuelNote').hidden = !res.fuelUncounted
  for (const line of cfg.lines) {
    if (line.kind !== 'km') continue
    const field = $(line.key + 'Field')
    if (field) field.hidden = !activeFor(line)
  }

  const hero = state.view === 'group' ? renderHeroHTML({ ...res, perPerson: res.group, group: res.perPerson }).replace('Per person', 'Group').replace('for ' + res.people + (res.people === 1 ? ' person' : ' people'), 'per person') : renderHeroHTML(res)
  $('resultMeta').textContent = `${cfg.routes[input.route].label} · ${res.days} days · ${res.people} ${res.people === 1 ? 'person' : 'people'}`
  document.querySelector('.result-label').textContent = state.view === 'group' ? 'Cost for group' : 'Cost per person'
  if (hero !== lastHero) {
    for (const el of document.querySelectorAll('[data-hero]')) { el.innerHTML = hero; flash(el) }
    lastHero = hero
  }
  $('miniRange').textContent = formatRange(res.perPerson)
  const rows = state.view === 'person' ? res.rows.map((row) => ({ ...row, low: row.low / res.people, high: row.high / res.people })) : res.rows
  morphBreakdown(renderBreakdownHTML({ ...res, rows }, cfg))
  showMessages(Object.fromEntries(RAW_IDS.map((id) => [id, val(id)])))
  showEdited(input)

  const query = serializeInputs(cfg, input)
  for (const el of document.querySelectorAll('[data-cta]')) el.href = prefillPath(cfg, input, res)
  for (const el of document.querySelectorAll('[data-wa]')) el.href = 'https://wa.me/?text=' + encodeURIComponent(shareText(cfg, input, res, pageUrl(query)))

  clearTimeout(statusTimer)
  statusTimer = setTimeout(() => { $('status').textContent = statusText(res) }, 600)
  clearTimeout(urlTimer)
  urlTimer = setTimeout(() => {
    try { history.replaceState(null, '', location.pathname + (query ? '?' + query : '') + location.hash) } catch (e) { /* sandboxed: skip */ }
  }, 300)
}

function onRoute() {
  const base = inputsForRoute(cfg, routeNow())
  $('days').value = base.days
  $('nights').value = base.nights
  if (hasKm()) $('km').value = ''
  state.nightsTouched = false
  routeHint()
}

form.addEventListener('change', (e) => {
  const t = e.target
  if (t.id in fuelBands && t.value !== '' && Number.isFinite(Number(t.value))) {
    const [min, max] = fuelBands[t.id]
    t.value = String(Math.max(min, Math.min(max, Number(t.value))))
  }
  if (t.name === 'route') onRoute()
  // A tier's rate follows the tier, so the panel and the model never disagree.
  for (const tier of cfg.tiers) {
    if (t.name === 'g-' + tier.key) {
      const rate = tierChange(cfg, { key: tier.key, tier: tier.tier }, t.value)
      const low = $(tier.key + 'Low'), high = $(tier.key + 'High')
      const old = state.tierDefaults[tier.key]
      if (!old || (Number(low.value) === Number(old.low) && Number(high.value) === Number(old.high))) { low.value = rate.low; high.value = rate.high }
      state.tierDefaults[tier.key] = rate
      $(tier.key + 'Reset').hidden = Number(low.value) === Number(rate.low) && Number(high.value) === Number(rate.high)
    }
  }
  syncGliders()
  routeHint()
  render()
})
$('nights').addEventListener('input', () => { state.nightsTouched = true })
$('days').addEventListener('input', () => {
  if (!state.nightsTouched) $('nights').value = Math.max(0, Number(val('days') || 1) - 1)
})
form.addEventListener('input', render)

for (const tier of cfg.tiers) {
  state.tierDefaults[tier.key] = tierChange(cfg, tier, radio('g-' + tier.key))
  const button = document.createElement('button')
  button.type = 'button'; button.id = tier.key + 'Reset'; button.textContent = 'Reset to tier default'; button.hidden = true
  form.querySelector(`[name="g-${tier.key}"]`).closest('fieldset').append(button)
  button.addEventListener('click', () => { const rate = state.tierDefaults[tier.key]; $(tier.key + 'Low').value = rate.low; $(tier.key + 'High').value = rate.high; button.hidden = true; render() })
}
for (const button of document.querySelectorAll('[data-step]')) button.addEventListener('click', () => {
  const input = $(button.dataset.step); input.stepUp(Number(button.dataset.delta)); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); $('status').textContent = `${button.dataset.step}: ${input.value}`
})
document.querySelector('.break-toggle').addEventListener('change', (event) => { state.view = event.target.value; document.querySelector('.break-toggle').style.setProperty('--i', state.view === 'group' ? 1 : 0); render() })
for (const button of document.querySelectorAll('.copy')) button.addEventListener('click', async () => {
  const url = pageUrl(serializeInputs(cfg, readInputs()))
  try { await navigator.clipboard.writeText(url) } catch {
    const field = document.createElement('textarea'); field.value = url; document.body.append(field); field.select(); const ok = document.execCommand('copy'); field.remove(); if (!ok) return
  }
  const original = button.innerHTML
  $('status').textContent = 'Link copied'
  button.textContent = 'Copied'; flash(button); setTimeout(() => { button.innerHTML = original }, 2000)
})

// Pinned bar: only while neither action row is on screen.
const mini = $('mini')
mini.inert = true
if ('IntersectionObserver' in window) {
  const seen = new Set()
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) e.isIntersecting ? seen.add(e.target) : seen.delete(e.target)
    const visible = seen.size === 0
    mini.classList.toggle('visible', visible)
    mini.setAttribute('aria-hidden', String(!visible))
    mini.inert = !visible
  })
  for (const row of document.querySelectorAll('.actions')) io.observe(row)
} else {
  mini.classList.add('visible')
  mini.setAttribute('aria-hidden', 'false')
  mini.inert = false
}

// An opened link restores its numbers.
if (location.search) {
  writeInputs(parseInputs(cfg, location.search))
  for (const tier of cfg.tiers) state.tierDefaults[tier.key] = tierChange(cfg, tier, radio('g-' + tier.key))
}
routeHint()
render()
