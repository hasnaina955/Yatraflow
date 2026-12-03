// ============ Trip-cost calculator → trip-creation hand-off (pure preview/carrier core) ============
// Preview-safe module: zero provider, geocoding, routing, store or Supabase imports.
// Used directly by the signed-out CalcPreview page and re-exported by calcPrefill.ts.

import { STAY_STYLES, TRANSPORT_MODES, type StayStyle, type TransportMode } from '../data/types'
import { CREW_MAX } from './crew'
import { allowedRoutesForSlug, matchFixtureStopKey } from './calcPreviewFixture'
import calculatorTemplate from '../../calculators/template.html?raw'

function templateBand(name: 'mileage' | 'fuel' | 'rental' | 'cab'): [number, number] {
  const match = calculatorTemplate.match(new RegExp(`data-${name}-band="(\\d+),(\\d+)"`))
  if (!match) throw new Error(`Missing calculator ${name} band`)
  return [Number(match[1]), Number(match[2])]
}

export const CALC_MILEAGE_BAND = templateBand('mileage')
export const CALC_FUEL_BAND = templateBand('fuel')
export const CALC_RENTAL_BAND = templateBand('rental')
export const CALC_CAB_BAND = templateBand('cab')

export const CALC_PREFILL_KEY = 'yf.pending-calc-prefill'
export const CALC_PREFILL_TTL_MS = 30 * 60 * 1000

/** Clock skew allowed before a row stamped in the future counts as unusable.
 *  A phone a minute fast must still open its own estimate. */
const CALC_PREFILL_SKEW_MS = 60 * 1000

/** The destination slugs the calculators publish. A slug outside this set is
 *  dropped: the row never reaches a page that does not exist. */
export const CALC_PREFILL_SLUGS = ['ladakh', 'goa', 'rajasthan', 'meghalaya'] as const
export type CalcSlug = (typeof CALC_PREFILL_SLUGS)[number]

/** The most people one calculator estimate can state: MAX_PEOPLE in
 *  calculators/engine.mjs. A stated count above the trip limit but within this
 *  ceiling is real and is reported; a count above it cannot come from a page. */
export const CALC_PEOPLE_MAX = 40

/** The longest distance a calculator accepts: the km limit in
 *  calculators/engine.mjs. */
export const CALC_KM_MAX = 20000

export interface CalcPrefill {
  v: 1
  at: number
  calc: string | null
  dest: string | null
  days: number | null
  /** The party the form can take: 1 to CREW_MAX. */
  people: number | null
  /** A stated party above CREW_MAX, up to CALC_PEOPLE_MAX. The form never takes
   *  it as its own count. It says so instead (see calcPartyLimitText). */
  peopleOverLimit: number | null
  mode: TransportMode | null
  arrivalMode: 'train' | 'flight' | 'self-drive' | null
  localMode: 'scooty' | 'car' | 'cabs' | null
  stay: StayStyle | null
  budget: number | null
  /** F-07 fields: daily vehicle rent (₹/day), mileage (km/L), fuel price (₹/L),
   *  calculator route key, and canonical fixture stop keys. */
  rental: number | null
  cabRate: number | null
  mileage: number | null
  fuelPrice: number | null
  route: string | null
  stops: string[] | null
  /** Bikes or cars the calculator's rent and fuel lines count. Null means one. */
  vehicles: number | null
  /** The distance the calculator's fuel line priced, in km. */
  km: number | null
}

/** The route mode the planner uses for a calculator hand-off. A Goa local
 *  scooter or car rents one vehicle, so the planner prices that vehicle.
 *  The calculator keeps the visitor's own arrival mode. */
export function calcPlannerMode(p: Pick<CalcPrefill, 'calc' | 'mode' | 'localMode' | 'rental'>): TransportMode | null {
  if (p.calc === 'goa' && p.rental != null) {
    if (p.localMode === 'scooty') return 'rented-motorcycle'
    if (p.localMode === 'car') return 'rental'
  }
  return p.mode
}

type CalcPrefillFields = Omit<CalcPrefill, 'v' | 'at'>

function intInBand(v: unknown, lo: number, hi: number): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null
}

function numInBand(v: unknown, lo: number, hi: number, decimals = 1): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  if (!Number.isFinite(n) || n < lo || n > hi) return null
  const scale = 10 ** decimals
  return Math.round(n * scale) / scale
}

export const CALC_BUDGET_STEP = 500
function snapBudget(n: number | null): number | null {
  return n === null ? null : Math.round(n / CALC_BUDGET_STEP) * CALC_BUDGET_STEP
}

function oneOf<T extends string>(v: unknown, vocabulary: readonly T[]): T | null {
  return typeof v === 'string' && (vocabulary as readonly string[]).includes(v) ? (v as T) : null
}

function destName(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return s.length > 0 && s.length <= 60 ? s : null
}

function normaliseRoute(calc: string | null, v: unknown): string | null {
  if (!calc || typeof v !== 'string') return null
  const allowed = allowedRoutesForSlug(calc)
  return allowed.includes(v) ? v : null
}

function normaliseStops(calc: string | null, v: unknown): string[] | null {
  if (!calc) return null
  const rawList = Array.isArray(v)
    ? v
    : typeof v === 'string'
      ? v.split(',')
      : null
  if (!rawList) return null
  const out: string[] = []
  for (const item of rawList) {
    if (typeof item !== 'string') continue
    const canonical = matchFixtureStopKey(calc, item)
    if (canonical && !out.includes(canonical)) out.push(canonical)
    if (out.length >= 8) break
  }
  return out.length > 0 ? out : null
}

function emptyFields(): CalcPrefillFields {
  return {
    calc: null,
    dest: null,
    days: null,
    people: null,
    peopleOverLimit: null,
    mode: null,
    arrivalMode: null,
    localMode: null,
    stay: null,
    budget: null,
    rental: null,
    cabRate: null,
    mileage: null,
    fuelPrice: null,
    route: null,
    stops: null,
    vehicles: null,
    km: null,
  }
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v)
}

export function normaliseFields(src: Record<string, unknown>): CalcPrefillFields {
  if (!isPlainRecord(src)) return emptyFields()
  const calc = oneOf(src.calc, CALC_PREFILL_SLUGS)
  const rental = intInBand(src.rental, ...CALC_RENTAL_BAND)
  const rawMode = oneOf(src.mode, TRANSPORT_MODES)
  const rentFlag = src.rent === '1' || src.rent === true || src.rent === 1
  const mode: TransportMode | null = rawMode === 'motorcycle' && (rentFlag || (rental != null && rental > 0))
    ? 'rented-motorcycle'
    : rawMode
  const rawPeople = src.people ?? src.peopleOverLimit
  return {
    calc,
    dest: destName(src.dest),
    days: intInBand(src.days, 1, 90),
    people: intInBand(rawPeople, 1, CREW_MAX),
    peopleOverLimit: intInBand(rawPeople, CREW_MAX + 1, CALC_PEOPLE_MAX),
    mode,
    arrivalMode: calc === 'goa' ? oneOf(src.arrivalMode, ['train', 'flight', 'self-drive'] as const) : null,
    localMode: calc === 'goa' ? oneOf(src.localMode, ['scooty', 'car', 'cabs'] as const) : calc === 'rajasthan' ? oneOf(src.localMode, ['cabs'] as const) : null,
    stay: oneOf(src.stay, STAY_STYLES),
    budget: snapBudget(intInBand(src.budget, 0, 1000000)),
    rental,
    cabRate: intInBand(src.cabRate, ...CALC_CAB_BAND),
    mileage: numInBand(src.mileage, ...CALC_MILEAGE_BAND, 1),
    fuelPrice: numInBand(src.fuelPrice ?? src.fuel, ...CALC_FUEL_BAND, 1),
    route: normaliseRoute(calc, src.route),
    stops: normaliseStops(calc, src.stops),
    vehicles: intInBand(src.vehicles, 1, CALC_PEOPLE_MAX),
    km: intInBand(src.km, 1, CALC_KM_MAX),
  }
}

/** Pure parser for a stashed row — rejects invalid shapes, unknown slugs,
 *  bad timestamps, and expired rows before reading any fields. */
export function parseCalcPrefill(raw: string | null | undefined, now = Date.now()): CalcPrefill | null {
  if (!raw || typeof raw !== 'string') return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isPlainRecord(parsed) || parsed.v !== 1) return null
    if (typeof parsed.at !== 'number' || !Number.isFinite(parsed.at)) return null
    if ('stops' in parsed && parsed.stops !== null && parsed.stops !== undefined && (!Array.isArray(parsed.stops) || !parsed.stops.every(item => typeof item === 'string'))) {
      return null
    }
    if ('calc' in parsed && parsed.calc !== null && parsed.calc !== undefined && typeof parsed.calc !== 'string') {
      return null
    }
    const age = now - parsed.at
    if (age < -CALC_PREFILL_SKEW_MS || age > CALC_PREFILL_TTL_MS) return null
    const fields = normaliseFields({ ...parsed, people: parsed.people ?? parsed.peopleOverLimit })
    if (!fields.calc) return null
    return { v: 1, at: parsed.at, ...fields }
  } catch { return null }
}

/** Pure reader for a `location.search` slice. */
export function prefillFromSearch(search: string, now = Date.now()): CalcPrefill | null {
  let params: URLSearchParams
  try {
    params = new URLSearchParams(search.split('#')[0])
  } catch {
    return null
  }
  if (params.get('ref') !== 'calculator') return null
  return {
    v: 1,
    at: now,
    ...normaliseFields({
      calc: params.get('calc'),
      dest: params.get('dest'),
      days: params.get('days'),
      people: params.get('people'),
      mode: params.get('calcMode') ?? params.get('mode'),
      arrivalMode: params.get('arrivalMode'),
      localMode: params.get('localMode'),
      rent: params.get('rent'),
      stay: params.get('stay'),
      budget: params.get('budget'),
      rental: params.get('rental'),
      cabRate: params.get('cabRate'),
      mileage: params.get('mileage'),
      fuelPrice: params.get('fuelPrice') ?? params.get('fuel'),
      route: params.get('route'),
      stops: params.get('stops'),
      vehicles: params.get('vehicles'),
      km: params.get('km'),
    }),
  }
}

/** Build a `/new?...` URL strictly from normalised fields (Gate condition 5). */
export function buildCalcPrefillPath(raw: Partial<CalcPrefill> | Record<string, unknown>): string {
  const fields = normaliseFields(raw as Record<string, unknown>)
  const p = new URLSearchParams()
  p.set('ref', 'calculator')
  if (fields.calc) p.set('calc', fields.calc)
  if (fields.dest) p.set('dest', fields.dest)
  if (fields.days != null) p.set('days', String(fields.days))
  const headcount = fields.people ?? fields.peopleOverLimit
  if (headcount != null) p.set('people', String(headcount))
  if (fields.mode) p.set('mode', fields.mode)
  if (fields.arrivalMode) p.set('arrivalMode', fields.arrivalMode)
  if (fields.localMode) p.set('localMode', fields.localMode)
  if (fields.stay) p.set('stay', fields.stay)
  if (fields.budget != null) p.set('budget', String(fields.budget))
  if (fields.rental != null) p.set('rental', String(fields.rental))
  if (fields.cabRate != null) p.set('cabRate', String(fields.cabRate))
  if (fields.mileage != null) p.set('mileage', String(fields.mileage))
  if (fields.fuelPrice != null) p.set('fuelPrice', String(fields.fuelPrice))
  if (fields.route) p.set('route', fields.route)
  if (fields.stops && fields.stops.length > 0) p.set('stops', fields.stops.join(','))
  if (fields.vehicles != null) p.set('vehicles', String(fields.vehicles))
  if (fields.km != null) p.set('km', String(fields.km))
  return `/new?${p.toString()}`
}

/** Carry only validated calculator fields alongside the fixed auth destination. */
export function calcAuthPath(p: CalcPrefill, mode: 'login' | 'signup'): `/${string}` {
  const query = new URLSearchParams(buildCalcPrefillPath(p).split('?')[1])
  const transport = query.get('mode')
  if (transport) { query.delete('mode'); query.set('calcMode', transport) }
  return `/auth?mode=${mode}&next=%2Fnew&${query.toString()}`
}

/** An auth page can use only a carrier that matches its own calculator query. */
export function calcPrefillForAuth(search: string): CalcPrefill | null {
  const current = prefillFromSearch(search)
  const stored = readCalcPrefill()
  if (!current?.calc) {
    clearCalcPrefill()
    return null
  }
  if (stored && buildCalcPrefillPath(stored) !== buildCalcPrefillPath(current)) clearCalcPrefill()
  stashCalcPrefill(current)
  return current
}

/** Confirmation redirect URL for calculator signups. Undefined when no known slug is present. */
export function calcPrefillEmailRedirect(p: CalcPrefill | null, origin: string): string | undefined {
  if (!p || !p.calc) return undefined
  return `${origin}${buildCalcPrefillPath(p)}`
}

/** True only when the query names a calculator arrival with a known slug. */
export function canPreviewCalcSearch(search: string): boolean {
  const p = prefillFromSearch(search)
  return Boolean(p && p.calc)
}

/** A draft scope comes from the validated slug, never the destination text. */
export function calcDraftScope(p: CalcPrefill | null): string | null {
  return p?.calc ?? null
}

/** Store the pending row in sessionStorage and a short-TTL localStorage copy.
 *  Unknown slugs are never written to the carrier. */
export function stashCalcPrefill(p: CalcPrefill): void {
  if (!isPlainRecord(p) || typeof p.at !== 'number' || !Number.isFinite(p.at)) return
  const fields = normaliseFields(p as unknown as Record<string, unknown>)
  if (!fields.calc) return
  const payload = JSON.stringify({ v: 1 as const, at: p.at, ...fields })
  try { sessionStorage.setItem(CALC_PREFILL_KEY, payload) } catch { /* private mode etc. */ }
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(CALC_PREFILL_KEY, payload)
  } catch { /* private mode etc. */ }
}

/** Parse the arriving query and stash it when it holds a known calculator slug. */
export function stashCalcPrefillFromSearch(search: string, now = Date.now()): boolean {
  const p = prefillFromSearch(search, now)
  if (!p || !p.calc) return false
  stashCalcPrefill(p)
  return true
}

/** Read-only, never clears. Returns null when absent, expired, invalid, or unknown slug. */
export function readCalcPrefill(now = Date.now()): CalcPrefill | null {
  try {
    const ss = parseCalcPrefill(sessionStorage.getItem(CALC_PREFILL_KEY), now)
    if (ss) return ss
  } catch { /* missing sessionStorage */ }
  try {
    if (typeof localStorage !== 'undefined') {
      return parseCalcPrefill(localStorage.getItem(CALC_PREFILL_KEY), now)
    }
  } catch { /* missing localStorage */ }
  return null
}

export function clearCalcPrefill(): void {
  try { sessionStorage.removeItem(CALC_PREFILL_KEY) } catch { /* private mode etc. */ }
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(CALC_PREFILL_KEY)
  } catch { /* private mode etc. */ }
}

/** The sign-up banner's sentence, or null when the slug is unknown or destination is empty. */
export function calcPrefillBannerText(p: CalcPrefill): string | null {
  if (!p.calc || !p.dest) return null
  const span = p.days != null ? `${p.days}-day ` : ''
  const headcount = p.people ?? p.peopleOverLimit
  const crew = headcount != null ? ` for ${headcount} ${headcount === 1 ? 'person' : 'people'}` : ''
  return `Your ${span}${p.dest} estimate${crew} is ready. Sign up free to open your group plan.`
}

/** The create form's line for a stated party above the trip limit, or null. */
export function calcPartyLimitText(p: CalcPrefill): string | null {
  if (p.peopleOverLimit == null) return null
  return `Your estimate was for ${p.peopleOverLimit} people. A trip holds up to ${CREW_MAX} people, so set the party size yourself.`
}

/** The trip name to pre-fill: "Goa trip", "4-day Goa trip", or "". */
export function calcPrefillTripName(p: CalcPrefill): string {
  if (!p.dest) return ''
  return p.days != null ? `${p.days}-day ${p.dest} trip` : `${p.dest} trip`
}
