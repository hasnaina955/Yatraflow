// ============ Explore — places in the community ============
// One papercut row per place that live plans route through: a thumbnail, the
// name and the plan count. A row searches that place. The panel is not drawn
// when no place has a plan yet.
//
// A tile shows the scene of the place its own name resolves to. That is either
// the place's own scene, or the representative scene of the one state the name
// names, or the neutral generic scene. It must never borrow a named region's
// scene: a Himalaya scene on a tile called "Rishikesh" would be a false claim
// about the place, which is worse than no scene at all. The inline motif stays
// as the loading and error floor.
//
// A tile names exactly one place, so a cross-state result is impossible here by
// construction: one name resolves to one state at most.
import { useId } from 'react'
import type { PlaceTile } from '../../lib/explorePage'
import { ART_MANIFEST, artIdFor, hashSeed } from '../../lib/regionArt'
import { placeArtFamilyFor, placeArtFor, placeFallbacksFrom, placeTables } from '../../lib/placeArt'
import { regionFor, type TripRegion } from '../../lib/tripsPage'
import { RegionArt } from '../RegionArt'
import { TripArt } from '../trips/TripArt'

/**
 * A row is a 52px thumbnail beside the place name and count (.ex-place-art).
 * The thumbnail is the same size at every width, so one size serves them all.
 */
const TILE_SIZES = '52px'

function rotated(list: readonly string[], seed: string): string[] {
  if (list.length <= 1) return [...list]
  const start = hashSeed(seed) % list.length
  return [...list.slice(start), ...list.slice(0, start)]
}

function sameStateSiblings(stateName: string, exclude: Set<string>, seed: string): string[] {
  const tables = placeTables()
  const siblingIds: string[] = []
  for (const entry of Object.values(tables.destination)) {
    if (entry.state !== stateName) continue
    for (const id of entry.ids) {
      if (!exclude.has(id)) siblingIds.push(id)
    }
  }
  const stateEntry = Object.values(tables.state).find(entry => entry.state === stateName)
  for (const id of stateEntry?.ids ?? []) {
    if (!exclude.has(id)) siblingIds.push(id)
  }
  return rotated([...new Set(siblingIds)], seed)
}

function tileCandidatesFor(
  tileName: string,
  contextPlaces: readonly string[] | undefined,
): { region: TripRegion; candidates: string[] } {
  const fallbacks = placeFallbacksFrom(ART_MANIFEST)
  const candidates: string[] = []
  const seen = new Set<string>()
  const push = (id: string | null | undefined) => {
    if (!id || seen.has(id)) return
    seen.add(id)
    candidates.push(id)
  }

  const direct = placeArtFor([tileName], tileName, fallbacks)
  const directRegion = regionFor({ destinations: [tileName] })

  if (direct && direct.kind !== 'generic') {
    for (const id of placeArtFamilyFor(direct, fallbacks)) push(id)
    if (direct.kind === 'state') {
      for (const id of sameStateSiblings(direct.state, seen, tileName)) push(id)
    } else if (direct.kind === 'destination') {
      const tables = placeTables()
      const entry = Object.values(tables.destination).find(item => item.place === direct.place)
      if (entry) {
        for (const id of sameStateSiblings(entry.state, seen, tileName)) push(id)
      }
    }
    return { region: directRegion, candidates }
  }

  if (directRegion !== 'generic') {
    const picked = artIdFor(directRegion, tileName)
    push(picked)
    for (const id of ART_MANIFEST.regions[directRegion] ?? []) push(id)
    return { region: directRegion, candidates }
  }

  // Tile name matched nothing on its own (e.g. Candolim). Consult co-occurring
  // stops from the live itineraries that include this place.
  const context = [...(contextPlaces ?? [])]
  if (context.length > 0) {
    const contextRegion = regionFor({ destinations: context })
    const contextMatch = placeArtFor(context, tileName, fallbacks)
    if (contextMatch && (contextMatch.kind === 'destination' || contextMatch.kind === 'state')) {
      for (const id of placeArtFamilyFor(contextMatch, fallbacks)) push(id)
      const stateName = contextMatch.kind === 'state'
        ? contextMatch.state
        : Object.values(placeTables().destination).find(item => item.place === contextMatch.place)?.state
      if (stateName) {
        for (const id of sameStateSiblings(stateName, seen, tileName)) push(id)
      }
      return { region: contextRegion, candidates }
    }
    if (contextRegion !== 'generic') {
      const picked = artIdFor(contextRegion, tileName)
      push(picked)
      for (const id of ART_MANIFEST.regions[contextRegion] ?? []) push(id)
      return { region: contextRegion, candidates }
    }
    if (contextMatch?.kind === 'crossState') {
      for (const id of placeArtFamilyFor(contextMatch, fallbacks)) push(id)
    }
  }

  push(artIdFor('generic', tileName))
  for (const id of ART_MANIFEST.fallbacks.road) push(id)
  for (const id of ART_MANIFEST.fallbacks.city) push(id)
  return { region: 'generic', candidates }
}

/** Resolve distinct, geographically grounded scene ids for the Places panel. */
export function resolvePlaceTileArts(
  tiles: readonly PlaceTile[],
  placeContexts?: ReadonlyMap<string, readonly string[]>,
): Array<{ name: string; id: string | null; region: TripRegion }> {
  const used = new Set<string>()
  return tiles.map(tile => {
    const { region, candidates } = tileCandidatesFor(tile.name, placeContexts?.get(tile.name.toLowerCase()))
    const id = candidates.find(candidate => !used.has(candidate)) ?? candidates[0] ?? null
    if (id) used.add(id)
    return { name: tile.name, id, region }
  })
}

export function PlacesPanel({
  tiles,
  placeContexts,
  onPick,
}: {
  tiles: PlaceTile[]
  placeContexts?: ReadonlyMap<string, readonly string[]>
  onPick: (name: string) => void
}) {
  const titleId = useId()
  if (tiles.length === 0) return null
  const resolved = resolvePlaceTileArts(tiles, placeContexts)
  return (
    <section className="ex-panel ex-panel-places" aria-labelledby={titleId}>
      <h2 className="ex-panel-title" id={titleId}>Places in the community</h2>
      <ul className="ex-places">
        {tiles.map((tile, index) => {
          const art = resolved[index]
          return (
            <li key={tile.name}>
              <button type="button" className="ex-place" onClick={() => onPick(tile.name)}>
                <span className="ex-place-art">
                  <RegionArt
                    id={art?.id ?? null}
                    ratio="1:1"
                    sizes={TILE_SIZES}
                    fallback={<TripArt region={art?.region ?? 'generic'} />}
                  />
                </span>
                <span className="ex-place-label">
                  <span className="ex-place-name">{tile.name}</span>
                  <span className="ex-place-meta">{tile.count} {tile.count === 1 ? 'itinerary' : 'itineraries'}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
