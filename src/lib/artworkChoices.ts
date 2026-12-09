// ============ Cover artwork grouping & labels ============
// Pure logic (no React, no DOM) for the owner cover artwork picker.
// Groups the manifest's cover scenes into "Fits this trip" (ordered by
// coverPlanFor with the app's suggested default first) and "All artwork"
// (every remaining cover scene in manifest order), excluding square empty-state
// vignettes which are never used for wide covers.

import type { Trip } from '../data/types'
import { artIdFromCoverUrl } from './artCover'
import { placeTables, type PlaceArtTables } from './placeArt'
import { ART_MANIFEST, coverPlanFor, type ArtManifest } from './regionArt'
import { regionFor } from './tripsPage'

export type CoverPickerBusy = 'auto' | 'upload' | null

/** Accept a cover artwork pick only while no photo lookup or upload is running. */
export function shouldAcceptArtworkPick(busy: CoverPickerBusy): boolean {
  return busy === null
}

export type ArtworkTripInput = Pick<
  Trip,
  'id' | 'coverImageUrl' | 'coverEmoji' | 'destinations' | 'startLocation'
>

export interface ArtworkChoice {
  id: string
  label: string
  suggested: boolean
  selected: boolean
}

export interface ArtworkGroups {
  fits: ArtworkChoice[]
  all: ArtworkChoice[]
  selectedId: string | null
}

type ManifestWithPlaces = ArtManifest & { places?: PlaceArtTables }

const LOWER_JOINERS = new Set(['and', 'of', 'the'])

function titleCaseSlug(slug: string): string {
  const words = slug.split('-').filter(Boolean)
  return words
    .map((word, index) => {
      const lower = word.toLowerCase()
      if (index > 0 && LOWER_JOINERS.has(lower)) return lower
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(' ')
}

/**
 * Derive a readable, unique label for a cover artwork scene id.
 * Prefers canonical place or state names from the manifest place tables,
 * falling back to a capitalised form of the id.
 */
export function artworkSceneLabel(id: string, manifest: ArtManifest = ART_MANIFEST): string {
  const places = manifest === ART_MANIFEST
    ? placeTables()
    : (manifest as ManifestWithPlaces).places

  if (id.startsWith('dest-')) {
    const destMatch = places
      ? Object.values(places.destination).find(entry => entry.ids[0] === id)
      : undefined
    if (destMatch) return destMatch.place
    const stripped = id.replace(/^dest-/, '').replace(/-v\d+$/, '')
    return titleCaseSlug(stripped)
  }

  const versioned = /^(.+)-v(\d+)$/.exec(id)
  if (versioned) {
    const [, base, version] = versioned
    const stateMatch = places?.state[base]
    const destMatch = places?.destination[base]
    const baseLabel = stateMatch?.state ?? destMatch?.place ?? titleCaseSlug(base)
    const hasCollision = Boolean(
      manifest.ids[`dest-${base}-v2`] || manifest.ids[`${base}-1`],
    )
    return hasCollision ? `${baseLabel} (v${version})` : baseLabel
  }

  return titleCaseSlug(id)
}

/**
 * Return the cover scene ids declared in a manifest, in manifest order.
 * Excludes square empty-state vignettes (`manifest.vignettes` / 1:1 ratio),
 * which serve only empty-state blocks and are never used as wide covers.
 */
export function coverSceneIds(manifest: ArtManifest = ART_MANIFEST): string[] {
  const vignettes = new Set(Object.values(manifest.vignettes ?? {}))
  return Object.entries(manifest.ids)
    .filter(([id, entry]) => !vignettes.has(id) && entry.ratio === '3:2')
    .map(([id]) => id)
}

/**
 * Group available cover artwork scenes into "Fits this trip" and "All artwork".
 * - `fits`: `defaultArtId` first (marked `suggested: true`), followed by the
 *   remaining scenes from `coverPlanFor` in plan order, de-duplicated.
 * - `all`: every other cover scene in `manifest`, in manifest order.
 * - `selected`: true when `artIdFromCoverUrl(trip.coverImageUrl)` matches `id`.
 */
export function artworkChoices(
  trip: ArtworkTripInput,
  defaultArtId: string | null = null,
  manifest: ArtManifest = ART_MANIFEST,
): ArtworkGroups {
  const validIds = coverSceneIds(manifest)
  const validSet = new Set(validIds)
  const selectedId = artIdFromCoverUrl(trip.coverImageUrl, manifest)

  const seen = new Set<string>()
  const fits: ArtworkChoice[] = []

  const pushFit = (id: string | null | undefined, suggested: boolean) => {
    if (!id || !validSet.has(id) || seen.has(id)) return
    seen.add(id)
    fits.push({
      id,
      label: artworkSceneLabel(id, manifest),
      suggested,
      selected: selectedId === id,
    })
  }

  if (defaultArtId) pushFit(defaultArtId, true)

  const plan = coverPlanFor({
    userCover: undefined,
    fallbackEmoji: trip.coverEmoji,
    region: regionFor({
      destinations: trip.destinations ?? [],
    }),
    seed: trip.id,
    placeCount: trip.destinations?.length ?? 0,
    destinations: trip.destinations,
    startLocation: trip.startLocation,
  }, manifest)

  for (const candidate of plan.candidates) {
    if (candidate.kind === 'generated') pushFit(candidate.id, false)
  }

  const all: ArtworkChoice[] = []
  for (const id of validIds) {
    if (seen.has(id)) continue
    seen.add(id)
    all.push({
      id,
      label: artworkSceneLabel(id, manifest),
      suggested: false,
      selected: selectedId === id,
    })
  }

  return { fits, all, selectedId }
}
