// ============ Cover artwork picker grouping & labels ============
import { describe, expect, it } from 'vitest'
import { artCoverUrl, PUBLIC_ART_ORIGIN } from '../src/lib/artCover'
import { artworkChoices, artworkSceneLabel, coverSceneIds, shouldAcceptArtworkPick, type ArtworkTripInput } from '../src/lib/artworkChoices'
import { ART_MANIFEST, type ArtManifest } from '../src/lib/regionArt'
import { sizedCoverUrl } from '../src/lib/tripThumb'

const GOA_TRIP: ArtworkTripInput = {
  id: '712a0493-678b-4193-a93e-cb479d01e45e',
  coverImageUrl: undefined,
  coverEmoji: '🏖',
  destinations: ['Candolim', 'Colva', 'Palolem'],
  startLocation: 'Panaji, Goa',
}

describe('artworkChoices', () => {
  it('places defaultArtId first in Fits this trip and marks it Suggested', () => {
    const groups = artworkChoices(GOA_TRIP, 'goa-2')
    expect(groups.fits[0]).toMatchObject({
      id: 'goa-2',
      suggested: true,
      selected: false,
    })
    expect(groups.fits.slice(1).every(item => !item.suggested)).toBe(true)
    expect(groups.all.every(item => !item.suggested)).toBe(true)
  })

  it('keeps fits and all free of duplicates and preserves manifest order in All artwork', () => {
    const groups = artworkChoices(GOA_TRIP, 'dest-goa-v2')
    const fitIds = groups.fits.map(item => item.id)
    const allIds = groups.all.map(item => item.id)

    expect(new Set(fitIds).size).toBe(fitIds.length)
    expect(new Set(allIds).size).toBe(allIds.length)
    for (const id of fitIds) expect(allIds).not.toContain(id)

    const manifestOrder = coverSceneIds(ART_MANIFEST)
    const expectedAllOrder = manifestOrder.filter(id => !fitIds.includes(id))
    expect(allIds).toEqual(expectedAllOrder)
  })

  it('includes every manifest cover scene exactly once and excludes empty-state vignettes', () => {
    const groups = artworkChoices(GOA_TRIP, 'dest-goa-v2')
    const combined = [...groups.fits, ...groups.all].map(item => item.id)
    const vignetteSet = new Set(Object.values(ART_MANIFEST.vignettes))
    const expectedScenes = Object.entries(ART_MANIFEST.ids)
      .filter(([id, entry]) => entry.ratio === '3:2' && !vignetteSet.has(id))
      .map(([id]) => id)
    const squareVignettes = Object.entries(ART_MANIFEST.ids)
      .filter(([id, entry]) => entry.ratio === '1:1' && id.startsWith('es-'))
      .map(([id]) => id)

    expect(expectedScenes).toHaveLength(105)
    expect(squareVignettes).toHaveLength(7)
    expect(combined).toHaveLength(105)
    expect(new Set(combined).size).toBe(105)
    expect(new Set(combined)).toEqual(new Set(expectedScenes))
    for (const vignetteId of squareVignettes) expect(combined).not.toContain(vignetteId)
  })

  it('detects the stored artwork scene from trip.coverImageUrl as selected', () => {
    const storedUrl = artCoverUrl('rajasthan-2', PUBLIC_ART_ORIGIN)
    expect(storedUrl).toBe('https://www.yatraflow.in/art/rajasthan-2.webp')
    // sizedCoverUrl must leave /art/<id>.webp URLs unchanged.
    expect(sizedCoverUrl(storedUrl!)).toBe(storedUrl)

    const groups = artworkChoices({ ...GOA_TRIP, coverImageUrl: storedUrl! }, 'dest-goa-v2')
    expect(groups.selectedId).toBe('rajasthan-2')

    const selectedItems = [...groups.fits, ...groups.all].filter(item => item.selected)
    expect(selectedItems).toHaveLength(1)
    expect(selectedItems[0].id).toBe('rajasthan-2')
  })

  it('marks nothing selected when coverImageUrl is a photo or unset', () => {
    const photoTrip: ArtworkTripInput = {
      ...GOA_TRIP,
      coverImageUrl: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Goa.jpg',
    }
    const groups = artworkChoices(photoTrip, 'dest-goa-v2')
    expect(groups.selectedId).toBeNull()
    expect([...groups.fits, ...groups.all].some(item => item.selected)).toBe(false)
  })

  it('works with a custom manifest and handles no defaultArtId', () => {
    const entry = ART_MANIFEST.ids['generic-1']
    const custom: ArtManifest = {
      version: 1,
      coverWidths: [1600],
      regions: {
        kerala: ['kerala-a'],
        goa: ['goa-a'],
        rajasthan: ['raj-a'],
        coorg: ['coorg-a'],
        meghalaya: ['meg-a'],
        kashmir: ['kas-a'],
        generic: ['gen-a'],
      },
      fallbacks: {
        road: ['road-a'],
        city: ['city-a'],
      },
      vignettes: { error: 'es-err' },
      ids: {
        'kerala-a': entry,
        'goa-a': entry,
        'raj-a': entry,
        'coorg-a': entry,
        'meg-a': entry,
        'kas-a': entry,
        'gen-a': entry,
        'road-a': entry,
        'city-a': entry,
        'es-err': { ...entry, ratio: '1:1' },
      },
      budget: ART_MANIFEST.budget,
    }
    const groups = artworkChoices(
      { ...GOA_TRIP, id: 't1', destinations: ['Unknown'], coverImageUrl: 'https://www.yatraflow.in/art/kerala-a.webp' },
      null,
      custom,
    )
    expect(groups.selectedId).toBe('kerala-a')
    expect(groups.fits.some(item => item.suggested)).toBe(false)
    expect([...groups.fits, ...groups.all].map(item => item.id).sort()).toEqual([
      'city-a', 'coorg-a', 'gen-a', 'goa-a', 'kas-a', 'kerala-a', 'meg-a', 'raj-a', 'road-a',
    ])
  })

  it('produces readable, capitalised, unique labels for every manifest cover scene', () => {
    const ids = coverSceneIds(ART_MANIFEST)
    const labels = ids.map(id => artworkSceneLabel(id))
    for (const label of labels) {
      expect(label.length).toBeGreaterThan(0)
      expect(label[0]).toMatch(/[A-Z]/)
    }
    expect(new Set(labels).size).toBe(labels.length)
    expect(artworkSceneLabel('dest-white-rann-v2')).toBe('White Rann of Kutch')
    expect(artworkSceneLabel('goa-2')).toBe('Goa 2')
    expect(artworkSceneLabel('udaipur-v1')).toBe('Udaipur (v1)')
    expect(artworkSceneLabel('dest-udaipur-v2')).toBe('Udaipur')
  })
})

describe('shouldAcceptArtworkPick', () => {
  it('accepts picks only when idle (null) and blocks while busy', () => {
    expect(shouldAcceptArtworkPick(null)).toBe(true)
    expect(shouldAcceptArtworkPick('auto')).toBe(false)
    expect(shouldAcceptArtworkPick('upload')).toBe(false)
  })
})
