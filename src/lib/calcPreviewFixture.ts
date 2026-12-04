// ============ Reviewed static fixtures for signed-out calculator preview ============
// Gate condition 2: the signed-out preview reads its stops and coordinates from
// a reviewed static fixture for each of the 4 calculator slugs. It invents no
// value, marks every coordinate as approximate, and does no runtime geocoding.
// Pure module: imports only engine.ts, rates.ts and data types.

import type { StayStyle, TransportMode } from '../data/types'
import {
  MODE_COST_PER_KM,
  getAssumptions,
  legBetween,
  minutesToHM,
  resolveTransportPricing,
} from './engine'
import { MEALS_PER_HEAD_DAY, STAY_RATE_PER_NIGHT } from './rates'

export type PreviewCalcSlug = 'ladakh' | 'goa' | 'meghalaya' | 'rajasthan'

export interface FixtureStop {
  name: string
  lat: number
  lng: number
  /** Every fixture stop uses reviewed approximate town coordinates (Gate condition 2). */
  approximate: true
}

export interface FixtureRoute {
  key: string
  label: string
  defaultDays: number
  stopNames: readonly string[]
}

export interface CalcSlugFixture {
  slug: PreviewCalcSlug
  dest: string
  defaultRoute: string
  stops: Readonly<Record<string, FixtureStop>>
  routes: Readonly<Record<string, FixtureRoute>>
}

/** Nearest ₹100, the step the calculator rounds its figures to. */
const round100 = (v: number): number => Math.round(v / 100) * 100

const stop = (name: string, lat: number, lng: number): FixtureStop => ({
  name,
  lat,
  lng,
  approximate: true,
})

/**
 * Reviewed approximate town coordinates per calculator slug.
 * Sources: OpenStreetMap / GeoNames standard town-centre coordinates (marked approximate).
 */
export const CALC_PREVIEW_FIXTURES: Readonly<Record<PreviewCalcSlug, CalcSlugFixture>> = {
  ladakh: {
    slug: 'ladakh',
    dest: 'Ladakh',
    defaultRoute: 'manali',
    stops: {
      Delhi: stop('Delhi', 28.6139, 77.2090),
      Srinagar: stop('Srinagar, Jammu and Kashmir', 34.0837, 74.7973),
      Kargil: stop('Kargil, Ladakh', 34.5539, 76.1349),
      Manali: stop('Manali, Himachal Pradesh', 32.2432, 77.1892),
      Leh: stop('Leh, Ladakh', 34.1526, 77.5771),
      'Diskit (Nubra)': stop('Diskit (Nubra), Ladakh', 34.5450, 77.5494),
      'Spangmik (Pangong)': stop('Spangmik (Pangong), Ladakh', 33.9125, 78.4422),
    },
    routes: {
      manali: {
        key: 'manali',
        label: 'Manali–Leh loop',
        defaultDays: 8,
        stopNames: ['Manali', 'Leh', 'Diskit (Nubra)', 'Spangmik (Pangong)'],
      },
      delhi: {
        key: 'delhi',
        label: 'Delhi loop',
        defaultDays: 12,
        stopNames: ['Delhi', 'Srinagar', 'Kargil', 'Leh', 'Diskit (Nubra)', 'Spangmik (Pangong)', 'Manali'],
      },
      leh: {
        key: 'leh',
        label: 'Leh rides',
        defaultDays: 6,
        stopNames: ['Leh', 'Diskit (Nubra)', 'Spangmik (Pangong)'],
      },
      custom: {
        key: 'custom',
        label: 'Custom route',
        defaultDays: 8,
        stopNames: ['Leh', 'Diskit (Nubra)', 'Spangmik (Pangong)'],
      },
    },
  },
  goa: {
    slug: 'goa',
    dest: 'Goa',
    defaultRoute: 'north-4',
    stops: {
      Panaji: stop('Panaji, Goa', 15.4909, 73.8278),
      Baga: stop('Baga, Goa', 15.5553, 73.7517),
      Anjuna: stop('Anjuna, Goa', 15.5736, 73.7407),
      Vagator: stop('Vagator, Goa', 15.5978, 73.7444),
      Margao: stop('Margao, Goa', 15.2832, 73.9862),
      Colva: stop('Colva, Goa', 15.2799, 73.9225),
      Agonda: stop('Agonda, Goa', 15.0445, 74.0005),
      Palolem: stop('Palolem, Goa', 15.0100, 74.0232),
    },
    routes: {
      'north-4': {
        key: 'north-4',
        label: 'North Goa',
        defaultDays: 4,
        stopNames: ['Panaji', 'Baga', 'Anjuna', 'Vagator'],
      },
      'south-4': {
        key: 'south-4',
        label: 'South Goa',
        defaultDays: 4,
        stopNames: ['Margao', 'Colva', 'Agonda', 'Palolem'],
      },
      'both-5': {
        key: 'both-5',
        label: 'North and South',
        defaultDays: 5,
        stopNames: ['Baga', 'Panaji', 'Colva', 'Palolem'],
      },
      custom: {
        key: 'custom',
        label: 'Custom route',
        defaultDays: 4,
        stopNames: ['Panaji', 'Baga', 'Palolem'],
      },
    },
  },
  meghalaya: {
    slug: 'meghalaya',
    dest: 'Meghalaya',
    defaultRoute: 'classic-5',
    stops: {
      Guwahati: stop('Guwahati, Assam', 26.1445, 91.7362),
      Shillong: stop('Shillong, Meghalaya', 25.5788, 91.8933),
      'Cherrapunji (Sohra)': stop('Cherrapunji (Sohra), Meghalaya', 25.2702, 91.7323),
      Dawki: stop('Dawki, Meghalaya', 25.1865, 92.0239),
      'Kaziranga (Kohora)': stop('Kaziranga (Kohora), Assam', 26.5775, 93.1711),
    },
    routes: {
      'classic-5': {
        key: 'classic-5',
        label: 'Classic circuit',
        defaultDays: 5,
        stopNames: ['Guwahati', 'Shillong', 'Cherrapunji (Sohra)', 'Dawki'],
      },
      'full-7': {
        key: 'full-7',
        label: 'Meghalaya + Kaziranga',
        defaultDays: 7,
        stopNames: ['Guwahati', 'Shillong', 'Cherrapunji (Sohra)', 'Dawki', 'Kaziranga (Kohora)'],
      },
      'weekend-3': {
        key: 'weekend-3',
        label: 'Shillong weekend',
        defaultDays: 3,
        stopNames: ['Guwahati', 'Shillong', 'Cherrapunji (Sohra)'],
      },
      custom: {
        key: 'custom',
        label: 'Custom route',
        defaultDays: 5,
        stopNames: ['Shillong', 'Cherrapunji (Sohra)', 'Dawki'],
      },
    },
  },
  rajasthan: {
    slug: 'rajasthan',
    dest: 'Rajasthan',
    defaultRoute: 'circuit-7',
    stops: {
      Jaipur: stop('Jaipur, Rajasthan', 26.9124, 75.7873),
      Jodhpur: stop('Jodhpur, Rajasthan', 26.2389, 73.0243),
      Jaisalmer: stop('Jaisalmer, Rajasthan', 26.9157, 70.9083),
      Udaipur: stop('Udaipur, Rajasthan', 24.5854, 73.7125),
    },
    routes: {
      'circuit-7': {
        key: 'circuit-7',
        label: 'Full circuit',
        defaultDays: 7,
        stopNames: ['Jaipur', 'Jodhpur', 'Jaisalmer', 'Udaipur'],
      },
      'weekend-4': {
        key: 'weekend-4',
        label: 'Jaipur–Udaipur',
        defaultDays: 4,
        stopNames: ['Jaipur', 'Udaipur'],
      },
      'desert-4': {
        key: 'desert-4',
        label: 'Desert loop',
        defaultDays: 4,
        stopNames: ['Jaipur', 'Jodhpur', 'Jaisalmer'],
      },
      custom: {
        key: 'custom',
        label: 'Custom route',
        defaultDays: 7,
        stopNames: ['Jaipur', 'Jodhpur', 'Jaisalmer', 'Udaipur'],
      },
    },
  },
}

/** Allowed route keys for a calculator slug, or empty when the slug is unknown. */
export function allowedRoutesForSlug(slug: string | null | undefined): readonly string[] {
  if (!slug || !Object.prototype.hasOwnProperty.call(CALC_PREVIEW_FIXTURES, slug)) return []
  return Object.keys(CALC_PREVIEW_FIXTURES[slug as PreviewCalcSlug].routes)
}

/** Allowed canonical stop keys for a calculator slug. */
export function allowedStopKeysForSlug(slug: string | null | undefined): readonly string[] {
  if (!slug || !Object.prototype.hasOwnProperty.call(CALC_PREVIEW_FIXTURES, slug)) return []
  return Object.keys(CALC_PREVIEW_FIXTURES[slug as PreviewCalcSlug].stops)
}

/** Resolve a canonical stop key (case-insensitive, matching either short key or full label). */
export function matchFixtureStopKey(slug: string | null | undefined, raw: string): string | null {
  if (!slug || !Object.prototype.hasOwnProperty.call(CALC_PREVIEW_FIXTURES, slug)) return null
  const want = raw.trim().toLowerCase()
  if (!want) return null
  const fixture = CALC_PREVIEW_FIXTURES[slug as PreviewCalcSlug]
  for (const [key, value] of Object.entries(fixture.stops)) {
    if (key.toLowerCase() === want || value.name.toLowerCase() === want) return key
  }
  return null
}

/** Resolve fixture stops for a slug + optional route + optional explicit stop keys. */
export function resolveFixtureStops(
  slug: string | null | undefined,
  routeKey?: string | null,
  explicitStops?: readonly string[] | null,
): { routeLabel: string | null; defaultDays: number; stops: FixtureStop[] } | null {
  if (!slug || !Object.prototype.hasOwnProperty.call(CALC_PREVIEW_FIXTURES, slug)) return null
  const fixture = CALC_PREVIEW_FIXTURES[slug as PreviewCalcSlug]
  const route = (routeKey && fixture.routes[routeKey]) || fixture.routes[fixture.defaultRoute]
  const keys = explicitStops && explicitStops.length > 0 ? explicitStops : route.stopNames
  const stops = keys
    .map(k => fixture.stops[k])
    .filter((s): s is FixtureStop => Boolean(s))
  return {
    routeLabel: route.label,
    defaultDays: route.defaultDays,
    stops,
  }
}

export interface PreviewDayOutline {
  dayNumber: number
  stops: FixtureStop[]
  approxLegKm: number
  approxTravelLabel: string
}

export interface PreviewCostSummary {
  approxRoadKm: number
  /** The km that fuel is priced on: the calculator's own distance when it
   *  sent one, else the approximate span between stops. */
  pricedKm: number
  /** Bikes or cars that rent and fuel count. */
  vehicles: number
  transportLabel: string
  transportInr: number
  transportSource: string
  stayInr: number
  staySource: string
  mealInr: number
  mealSource: string
  previewGroupTotalInr: number
  previewPerPersonInr: number
}

export interface BuiltCalcPreview {
  slug: PreviewCalcSlug
  dest: string
  routeLabel: string | null
  days: number
  people: number
  mode: TransportMode
  stay: StayStyle
  assumedDays: boolean
  assumedPeople: boolean
  assumedMode: boolean
  assumedStay: boolean
  stops: FixtureStop[]
  dayOutline: PreviewDayOutline[]
  cost: PreviewCostSummary
}

/** Build a client-only trip preview from normalised calculator params and static fixtures. */
export function buildCalcPreview(input: {
  calc: string | null
  days: number | null
  people: number | null
  mode: TransportMode | null
  localMode?: 'scooty' | 'car' | 'cabs' | null
  stay: StayStyle | null
  route: string | null
  stops: readonly string[] | null
  mileage: number | null
  fuelPrice: number | null
  rental: number | null
  cabRate?: number | null
  /** Bikes or cars from the calculator. Missing means one, as older links had. */
  vehicles?: number | null
  /** The distance the calculator priced fuel on. Missing means the stop span. */
  km?: number | null
}): BuiltCalcPreview | null {
  const resolved = resolveFixtureStops(input.calc, input.route, input.stops)
  if (!resolved || resolved.stops.length === 0) return null

  const slug = input.calc as PreviewCalcSlug
  const fixture = CALC_PREVIEW_FIXTURES[slug]
  const assumedDays = !(input.days && input.days > 0)
  const assumedPeople = !(input.people && input.people > 0)
  const assumedMode = input.mode == null
  const assumedStay = input.stay == null
  const days = input.days && input.days > 0 ? input.days : resolved.defaultDays
  const people = input.people && input.people > 0 ? input.people : 2
  const mode: TransportMode = input.mode ?? 'car'
  const stay: StayStyle = input.stay ?? 'comfort'
  const stops = resolved.stops
  if ((input.localMode === 'scooty' || input.localMode === 'car') && input.rental == null) return null
  if (input.localMode === 'cabs' && input.cabRate == null) return null

  const assumptions = getAssumptions({
    transportMode: mode,
    fuelEconomyKmL: input.mileage ?? undefined,
    fuelPricePerL: input.fuelPrice ?? undefined,
    rentPerDayInr: input.rental ?? undefined,
  })

  // Spread stops across the days in journey order without inventing stops.
  const dayBuckets: FixtureStop[][] = Array.from({ length: days }, () => [])
  stops.forEach((s, idx) => {
    const dayIdx = stops.length === 1 || days === 1
      ? 0
      : Math.min(days - 1, Math.round((idx / (stops.length - 1)) * (days - 1)))
    dayBuckets[dayIdx].push(s)
  })

  let prevPoint: FixtureStop | null = null
  let approxRoadKm = 0
  const dayOutline: PreviewDayOutline[] = dayBuckets.map((dayStops, idx) => {
    let dayKm = 0
    let dayMin = 0
    for (const s of dayStops) {
      if (prevPoint) {
        const leg = legBetween(prevPoint, s, assumptions)
        dayKm += leg.distanceKm
        dayMin += leg.durationMinutes
      }
      prevPoint = s
    }
    const roundedKm = Math.round(dayKm)
    approxRoadKm += roundedKm
    return {
      dayNumber: idx + 1,
      stops: dayStops,
      approxLegKm: roundedKm,
      approxTravelLabel: dayMin > 0 ? `≈ ${roundedKm} km · ${minutesToHM(dayMin)} (approximate)` : 'Based in town',
    }
  })

  const pricing = resolveTransportPricing({
    transportMode: mode,
    fuelEconomyKmL: input.mileage,
    fuelPricePerL: input.fuelPrice,
    rentPerDayInr: input.rental,
  })
  const perKmRate = pricing.inrPerKm ?? MODE_COST_PER_KM[mode] ?? MODE_COST_PER_KM.car
  // The calculator prices fuel on its route distance. A straight line between
  // mountain towns is far shorter than the road, so that distance wins.
  const calcKm = input.km != null && input.km > 0 ? input.km : null
  const pricedKm = calcKm ?? approxRoadKm
  // Rent and fuel are per bike or car, as in the calculator.
  const vehicles = input.vehicles != null && input.vehicles > 0 ? Math.floor(input.vehicles) : 1
  const roadTransport = pricedKm * perKmRate * vehicles
  const rentalTransport = pricing.rentPerDayInr ? pricing.rentPerDayInr * days * vehicles : 0
  const localRate = input.localMode === 'cabs' ? input.cabRate : input.rental
  const localUnits = input.localMode === 'scooty' ? Math.ceil(people / 2) : input.localMode === 'cabs' ? people : 1
  const usesLocal = Boolean(input.localMode && localRate != null)
  const transportInr = round100(usesLocal && localRate != null ? localRate * days * localUnits : roadTransport + rentalTransport)
  const rentNote = pricing.rentPerDayInr ? ` + ₹${pricing.rentPerDayInr.toLocaleString('en-IN')}/day rent` : ''
  const vehicleWord = mode === 'motorcycle' || mode === 'rented-motorcycle' ? 'bike' : 'vehicle'
  const vehicleNote = vehicles > 1 ? `, for ${vehicles} ${vehicleWord}s` : ''
  const kmNote = calcKm != null
    ? `${calcKm.toLocaleString('en-IN')} km from your calculator`
    : `Estimated ${approxRoadKm} km between stops`
  const fuelPriceNote = pricing.fuelPriceIsUserSet
    ? `₹${pricing.fuelPricePerL}/L`
    : `₹${pricing.fuelPricePerL}/L assumed`
  const localLabel = input.localMode === 'scooty' ? 'Scooty rental' : input.localMode === 'car' ? 'Car rental' : 'Local cabs'
  const transportSource = input.localMode && localRate != null
    ? `${localLabel} ₹${localRate.toLocaleString('en-IN')}/${input.localMode === 'cabs' ? 'person/day' : 'day'} × ${localUnits} × ${days} days`
    : pricing.kmPerLiter && pricing.fuelPricePerL
    ? `${kmNote} (${pricing.kmPerLiter} km/L at ${fuelPriceNote})${rentNote}${vehicleNote}`
    : `${kmNote} at blended ${mode} rate (₹${perKmRate}/km)${rentNote}${vehicleNote}`
  const transportLabel = usesLocal || calcKm == null ? 'Local travel between stops' : 'Road travel'

  const nights = Math.max(0, days - 1)
  const rooms = Math.ceil(people / 2)
  const stayInr = nights * rooms * STAY_RATE_PER_NIGHT[stay]
  const staySource = `Shared stay rate (₹${STAY_RATE_PER_NIGHT[stay].toLocaleString('en-IN')}/room-night, 2 per room)`
  const mealInr = days * people * MEALS_PER_HEAD_DAY
  const mealSource = `Shared meal baseline (₹${MEALS_PER_HEAD_DAY}/person/day)`
  // Rounded to the nearest ₹100, as the calculator shows its figures.
  const previewGroupTotalInr = round100(transportInr + stayInr + mealInr)
  const previewPerPersonInr = round100(previewGroupTotalInr / Math.max(1, people))

  return {
    slug,
    dest: fixture.dest,
    routeLabel: resolved.routeLabel,
    days,
    people,
    mode,
    stay,
    assumedDays,
    assumedPeople,
    assumedMode,
    assumedStay,
    stops,
    dayOutline,
    cost: {
      approxRoadKm,
      pricedKm,
      vehicles,
      transportLabel,
      transportInr,
      transportSource,
      stayInr,
      staySource,
      mealInr,
      mealSource,
      previewGroupTotalInr,
      previewPerPersonInr,
    },
  }
}
