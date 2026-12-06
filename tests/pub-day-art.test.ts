import { describe, expect, it } from 'vitest'
import { pickPublishCoverPlaces, pubArtId } from '../src/lib/pubDayArt'
import { ART_MANIFEST } from '../src/lib/regionArt'

const neutral = new Set(ART_MANIFEST.regions.generic)

describe('pubArtId', () => {
  it('always gives a scene, even with no places at all', () => {
    const id = pubArtId({ seed: 'pub_x:day:0', planPlaces: [] })
    expect(id).toBeTruthy()
  })

  it('is stable for the same seed', () => {
    const a = pubArtId({ seed: 'pub_x:day:2', planPlaces: ['Jaipur', 'Udaipur'] })
    const b = pubArtId({ seed: 'pub_x:day:2', planPlaces: ['Jaipur', 'Udaipur'] })
    expect(a).toBe(b)
  })

  it('gives a Rajasthan plan a non-neutral scene', () => {
    const id = pubArtId({ seed: 'pub_r:day:0', planPlaces: ['Jaipur', 'Jodhpur', 'Udaipur'] })
    expect(id).toBeTruthy()
    expect(neutral.has(id as string)).toBe(false)
  })

  it('falls back to the plan when the day places are unknown', () => {
    const plan = pubArtId({ seed: 'pub_r:day:1', planPlaces: ['Jaipur', 'Udaipur'] })
    const day = pubArtId({ seed: 'pub_r:day:1', slotPlaces: ['Some unnamed dhaba'], planPlaces: ['Jaipur', 'Udaipur'] })
    expect(day).toBe(plan)
  })
})

describe('pickPublishCoverPlaces', () => {
  it('keeps a Meghalaya trip from Guwahati/Assam on Meghalaya art instead of crossState road', () => {
    const places = pickPublishCoverPlaces('Assam', ['Shillong', 'Sohra', 'Mawlynnong'], 'pub_meghalaya2026:cover')
    const id = pubArtId({ seed: 'pub_meghalaya2026:cover', slotPlaces: [], planPlaces: places })
    expect(['road-1', 'road-2']).not.toContain(id)
    expect(['meghalaya-1', 'meghalaya-2', 'dest-shillong-v2', 'dest-cherrapunji-v2']).toContain(id)
  })

  it('consults startLocation when destinations match nothing on their own', () => {
    const places = pickPublishCoverPlaces('Panaji, Goa', ['Candolim', 'Colva', 'Palolem'], 'trip-goa:cover')
    expect(places[0]).toBe('Panaji, Goa')
  })

  it('preserves cross-state road scenes when destinations themselves span two states', () => {
    const places = pickPublishCoverPlaces('Mumbai', ['Rishikesh', 'Panaji, Goa'], 'trip-cross:cover')
    const id = pubArtId({ seed: 'trip-cross:cover', slotPlaces: [], planPlaces: places })
    expect(['road-1', 'road-2']).toContain(id)
  })
})
