// ============ Cover art for the Golden Triangle, on live and shelf inputs ====
// The live Golden Triangle trip (5d54c5d5) is the real case this pins:
//   start "Delhi", destinations ["Agra", "Bharatpur", "Jaipur", "Delhi"].
// Its stops span three jurisdictions, so the place layer answers "cross-state"
// and the neutral road family is the honest cover. Every cover path is asserted
// here, because a wrong scene can enter through any one of them:
//   Share tab  pickPublishCoverPlaces -> pubArtId -> pubArtFamily
//   cards       regionFor -> coverPlanFor -> coverFor
//
// The Karnataka scene needs a Karnataka place. Agra is Uttar Pradesh, Jaipur is
// Rajasthan, Delhi is Delhi, and Bharatpur matches no table, so the only way to
// reach karnataka-v1 is a place list that is Karnataka and nothing else. The
// last test proves that, so a future regression that swaps in Karnataka art has
// a named condition to fail against.
//
// The shelf table then repeats the check for every golden itinerary, using its
// own startLocation and destinations. The importer keeps both lists as stored
// (trimmed, empty entries dropped), so the golden JSON values are the inputs.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { coverFor, coverPlanFor, type CoverInput } from '../src/lib/regionArt'
import { pickPublishCoverPlaces, pubArtId, pubArtFamily } from '../src/lib/pubDayArt'
import { placeArtFor, placeFallbacksFrom } from '../src/lib/placeArt'
import { ART_MANIFEST } from '../src/lib/regionArt'
import { regionFor } from '../src/lib/tripsPage'

const FALLBACKS = placeFallbacksFrom(ART_MANIFEST)

// The live row, quoted from the database.
const LIVE_ID = '5d54c5d5-063e-42fe-b8da-19fab52b7019'
const LIVE_START = 'Delhi'
const LIVE_DESTS = ['Agra', 'Bharatpur', 'Jaipur', 'Delhi']

/** The trip-shaped input every cover surface builds. */
function inputOf(seed: string, startLocation: string, destinations: string[]): CoverInput {
  return {
    region: regionFor({ destinations }),
    seed,
    placeCount: destinations.length,
    destinations,
    startLocation,
    fallbackEmoji: '',
  }
}

function sceneIds(input: CoverInput): string[] {
  return coverPlanFor(input).candidates.map(candidate => candidate.kind === 'generated' ? candidate.id : `user:${candidate.url}`)
}

describe('the live Golden Triangle cover', () => {
  it('resolves each stop to its own jurisdiction, never Karnataka', () => {
    const expected = {
      Agra: { kind: 'destination', id: 'dest-agra-v2', place: 'Agra' },
      Bharatpur: { kind: 'generic', id: 'generic-1' },
      Jaipur: { kind: 'destination', id: 'dest-jaipur-v2', place: 'Jaipur' },
      Delhi: { kind: 'destination', id: 'dest-delhi-v2', place: 'Delhi' },
    } as const
    for (const stop of LIVE_DESTS) {
      const match = placeArtFor([stop], `${LIVE_ID}:cover`, FALLBACKS)
      expect(match, stop).toMatchObject(expected[stop as keyof typeof expected])
      expect(match?.id, stop).not.toBe('karnataka-v1')
    }
  })

  it('names Rajasthan from the region table, because Jaipur is a stop', () => {
    expect(regionFor({ destinations: LIVE_DESTS })).toBe('rajasthan')
  })

  it.each([`${LIVE_ID}:cover`, LIVE_ID])('keeps every cover path on the road family for seed %s', seed => {
    const planPlaces = pickPublishCoverPlaces(LIVE_START, LIVE_DESTS, seed)
    // The destinations themselves name supported places, so the start is not
    // mixed in and no stop is lost.
    expect(planPlaces).toEqual(LIVE_DESTS)
    const shareDefault = pubArtId({ seed, slotPlaces: [], planPlaces })
    expect(['road-1', 'road-2']).toContain(shareDefault)
    expect(pubArtFamily({ seed, slotPlaces: [], planPlaces })).toEqual(
      expect.arrayContaining(['road-1', 'road-2']),
    )
    const input = inputOf(seed, LIVE_START, LIVE_DESTS)
    expect(['road-1', 'road-2']).toContain(sceneIds(input)[0])
    const home = coverFor(input)
    expect(home?.kind).toBe('generated')
    if (home?.kind === 'generated') expect(['road-1', 'road-2']).toContain(home.id)
    // The named region is still behind the neutral road family.
    expect(sceneIds(input)).toEqual(expect.arrayContaining(['rajasthan-1', 'rajasthan-2']))
    expect(sceneIds(input)).not.toContain('karnataka-v1')
  })

  it('reaches karnataka-v1 only from a Karnataka place list', () => {
    expect(placeArtFor(['Bangalore'], 'seed', FALLBACKS)).toMatchObject({ kind: 'state', id: 'karnataka-v1' })
    for (const stop of LIVE_DESTS) {
      expect(placeArtFor([stop], 'seed', FALLBACKS)?.id, stop).not.toBe('karnataka-v1')
    }
  })
})

// ============ A gateway city at either end ==================================
// The place layer matches names, so a gateway in a neighbouring state only
// counts as one when the string carries that state: "Guwahati, Assam". A
// Meghalaya trip that ends there is still a Meghalaya trip, and one edge stop
// must not turn it into the neutral road scene.
describe('gateway city at either end', () => {
  const SEED = 'gateway:cover'
  const GATEWAY = 'Guwahati, Assam'
  const MEGHALAYA = ['Shillong', 'Sohra', 'Mawlynnong']
  const ownScene = placeArtFor(MEGHALAYA, SEED, FALLBACKS)

  it('keeps a Meghalaya trip that ends at Guwahati on its own scene', () => {
    const match = placeArtFor([...MEGHALAYA, GATEWAY], SEED, FALLBACKS)
    expect(match?.kind).not.toBe('crossState')
    expect(match).toEqual(ownScene)
  })

  it('keeps a Meghalaya trip that starts at Guwahati on its own scene', () => {
    const match = placeArtFor([GATEWAY, ...MEGHALAYA], SEED, FALLBACKS)
    expect(match?.kind).not.toBe('crossState')
    expect(match).toEqual(ownScene)
  })

  it('leaves the live Golden Triangle on the road scene', () => {
    expect(placeArtFor(LIVE_DESTS, SEED, FALLBACKS)?.kind).toBe('crossState')
  })

  it('leaves a three-state route on the road scene', () => {
    expect(placeArtFor(['Delhi', 'Agra', 'Jaipur'], SEED, FALLBACKS)?.kind).toBe('crossState')
  })

  it('never trims a two-stop trip', () => {
    expect(placeArtFor([GATEWAY, 'Shillong'], SEED, FALLBACKS)?.kind).toBe('crossState')
  })
})

// ============ The shelf table ===============================================
interface GoldenTrip {
  name: string
  startLocation: string
  destinations: string[]
}

const DIR = 'docs/examples/itineraries'

function readGolden(file: string): GoldenTrip {
  const raw = JSON.parse(readFileSync(join(DIR, file), 'utf8')) as { trip: GoldenTrip }
  return raw.trip
}

const files = readdirSync(DIR).filter(file => file.endsWith('.golden.json')).sort()

/**
 * The scene family each row leads with. A family with two scenes may answer
 * either one, because the seed decides inside it. Every row is right today; the
 * table is the pin that keeps it right.
 */
const EXPECTED: Record<string, readonly string[]> = {
  'ajmer-sharif-ziyarat.golden.json': ['rajasthan-v1'],
  'andaman-islands-hopper.golden.json': ['andaman-and-nicobar-islands-v1'],
  'coorg-loop-from-bangalore.golden.json': ['karnataka-v1'],
  'goa-north-to-south.golden.json': ['dest-goa-v2'],
  'golden-triangle-classic.golden.json': ['road-1', 'road-2'],
  'hampi-badami-heritage.golden.json': ['dest-hampi-v2'],
  'kashmir-valley-in-six.golden.json': ['jammu-and-kashmir-v2'],
  'kerala-hills-and-backwaters.golden.json': ['kerala-1'],
  'ladakh-leh-nubra-pangong.golden.json': ['himalaya-1'],
  'meghalaya-rain-and-root-bridges.golden.json': ['meghalaya-1', 'meghalaya-2'],
  'mewar-forts-and-the-blue-city.golden.json': ['dest-jodhpur-v2'],
  'ooty-kodaikanal-ghats.golden.json': ['tamil-nadu-v1'],
  'rann-of-kutch-loop.golden.json': ['dest-white-rann-v2'],
  'spiti-valley-circuit.golden.json': ['dest-manali-v2'],
}

describe('golden itineraries: the cover art each one earns', () => {
  it('covers every golden file, so the table cannot go stale', () => {
    expect(files).toEqual(Object.keys(EXPECTED).sort())
  })

  for (const file of files) {
    it(`${file} leads with the honest scene for its places`, () => {
      const trip = readGolden(file)
      const expected = EXPECTED[file]
      expect(expected, `${file} has no table row`).toBeDefined()
      const id = `golden:${file}`
      const planPlaces = pickPublishCoverPlaces(trip.startLocation, trip.destinations, `${id}:cover`)
      // The importer keeps both lists as stored, so the cover reads the same ones.
      expect(planPlaces).toEqual(trip.destinations)
      const shareDefault = pubArtId({ seed: `${id}:cover`, slotPlaces: [], planPlaces })
      expect(expected, `${file} Share tab default`).toContain(shareDefault)
      expect(expected, `${file} cover plan`).toContain(sceneIds(inputOf(id, trip.startLocation, trip.destinations))[0])
    })
  }
})
