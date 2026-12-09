// ============ Every golden itinerary, and the cover art it earns ============
// One row per shelf trip. Each row records the places the trip names, the
// jurisdiction they resolve to, and the scene family both cover paths must
// lead with: the Share tab's default (`pubArtId`) and the card/picker plan
// (`coverPlanFor`). A golden file carries no trip id, so the seed is the file
// name, exactly as tests/golden-itineraries.test.ts synthesizes the rest of the
// tool-managed fields.
//
// The Golden Triangle is the regression this pins. Its stops span Delhi, Uttar
// Pradesh and Rajasthan, so the place layer answers "cross-state" and the
// neutral road scene is the honest default. What must never lead is a stored
// scene from another trip's region, such as karnataka-v1: a generated-art URL
// in `coverImageUrl` is the app's old answer, not a cover the traveller chose.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { coverFor, coverPlanFor, type CoverInput } from '../src/lib/regionArt'
import { pickPublishCoverPlaces, pubArtId } from '../src/lib/pubDayArt'
import { regionFor } from '../src/lib/tripsPage'

const DIR = 'docs/examples/itineraries'

interface GoldenTrip {
  name: string
  startLocation: string
  destinations: string[]
}

function readGolden(file: string): GoldenTrip {
  const raw = JSON.parse(readFileSync(join(DIR, file), 'utf8')) as { trip: GoldenTrip }
  return raw.trip
}

const files = readdirSync(DIR).filter(file => file.endsWith('.golden.json')).sort()

/**
 * The scene family each row should lead with, in the order of the report table.
 * A family with two scenes may answer either one: the seed decides inside it.
 */
const EXPECTED: Record<string, readonly string[]> = {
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

/** The trip-shaped input for one golden row. */
function tripOf(file: string): { trip: GoldenTrip; seed: string; id: string } {
  const trip = readGolden(file)
  // The golden files carry a publication id, not a trip id. The importer
  // assigns one; the test uses the file name so every row is stable.
  const id = `golden:${file}`
  return { trip, seed: `${id}:cover`, id }
}

function coverInputOf(file: string): CoverInput {
  const { trip, id } = tripOf(file)
  return {
    region: regionFor({ destinations: trip.destinations }),
    seed: id,
    placeCount: trip.destinations.length,
    destinations: trip.destinations,
    startLocation: trip.startLocation,
    fallbackEmoji: '',
  }
}

function firstScene(input: CoverInput): string | null {
  const first = coverPlanFor(input).candidates[0]
  return first?.kind === 'generated' ? first.id : null
}

describe('golden itineraries: the cover art each one earns', () => {
  it('covers every golden file, so the table cannot go stale', () => {
    expect(files).toEqual(Object.keys(EXPECTED).sort())
  })

  for (const file of files) {
    it(`${file} leads with its own region's art`, () => {
      const { trip, seed } = tripOf(file)
      const expected = EXPECTED[file]
      expect(expected, `${file} has no table row`).toBeDefined()
      const planPlaces = pickPublishCoverPlaces(trip.startLocation, trip.destinations, seed)
      const shareDefault = pubArtId({ seed, slotPlaces: [], planPlaces })
      expect(expected, `${file} Share tab default`).toContain(shareDefault)
      expect(expected, `${file} cover plan`).toContain(firstScene(coverInputOf(file)))
    })
  }
})

describe('the Golden Triangle cover', () => {
  const FILE = 'golden-triangle-classic.golden.json'

  it('is the neutral road family, and never Karnataka', () => {
    const { trip, seed } = tripOf(FILE)
    expect(trip.destinations).toEqual(['Agra', 'Bharatpur', 'Jaipur', 'Delhi'])
    expect(regionFor({ destinations: trip.destinations })).toBe('rajasthan')
    const planPlaces = pickPublishCoverPlaces(trip.startLocation, trip.destinations, seed)
    const shareDefault = pubArtId({ seed, slotPlaces: [], planPlaces })
    expect(['road-1', 'road-2']).toContain(shareDefault)
    expect(shareDefault).not.toMatch(/^karnataka-/)
    const ids = coverPlanFor(coverInputOf(FILE)).candidates.map(candidate => candidate.kind === 'generated' ? candidate.id : 'user')
    expect(['road-1', 'road-2']).toContain(ids[0])
    // The named region still follows the neutral road family.
    expect(ids).toEqual(expect.arrayContaining(['rajasthan-1', 'rajasthan-2']))
    expect(ids).not.toContain('karnataka-v1')
  })

  it('ignores a stored scene that no longer fits, and keeps a stored photo', () => {
    const input = coverInputOf(FILE)
    const stale = 'https://www.yatraflow.in/art/karnataka-v1.webp'
    // A scene URL is the app's old answer, never a hand-picked cover.
    expect(coverPlanFor({ ...input, userCover: stale })).toEqual(coverPlanFor(input))
    const staleChoice = coverFor({ ...input, userCover: stale })
    expect(staleChoice?.kind).toBe('generated')
    if (staleChoice?.kind === 'generated') expect(staleChoice.id).not.toBe('karnataka-v1')
    // A photo or upload is the traveller's own choice and still leads.
    const photo = 'https://images.example.test/taj.jpg'
    expect(coverPlanFor({ ...input, userCover: photo }).candidates[0]).toEqual({ kind: 'user', url: photo })
    expect(coverFor({ ...input, userCover: photo })).toEqual({ kind: 'user', url: photo })
  })
})
