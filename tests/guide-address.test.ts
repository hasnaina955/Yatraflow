import { describe, expect, it } from 'vitest'
import {
  PRIVATE_TRIP_ID_RE,
  PUBLIC_GUIDE_ADDRESS_RE,
  PUBLIC_GUIDE_ID_RE,
  extractGuideId,
  guidePath,
  guideSlugSegment,
  isPrivateTripId,
  isPublicGuideAddress,
  isPublicGuideId,
  legacyTripRedirectPath,
  slugifyGuideTitle,
  workspacePath,
} from '../src/lib/guideAddress.js'
import { TRIP_TAB_SEGMENTS } from '../src/lib/routeTable'
import { legacyHashRoute } from '../src/lib/router'

describe('slugifyGuideTitle (#1125)', () => {
  it('turns normal titles with punctuation and accents into lowercase ASCII slugs', () => {
    expect(slugifyGuideTitle('Spiti Valley Circuit — Shimla in, Manali out'))
      .toBe('spiti-valley-circuit-shimla-in-manali-out')
    expect(slugifyGuideTitle("Tom & Jerry's \"Monsoon\" Escape"))
      .toBe('tom-jerrys-monsoon-escape')
    expect(slugifyGuideTitle('Café & Crêpe Trail in Pondicherry'))
      .toBe('cafe-crepe-trail-in-pondicherry')
  })

  it('handles Hindi titles without leaking non-ASCII or empty slugs', () => {
    expect(slugifyGuideTitle('मनाली से लेह रोड ट्रिप')).toBe('guide')
    expect(slugifyGuideTitle('Goa बीच Trip — 4 दिन')).toBe('goa-trip-4')
  })

  it('handles emoji-only and mixed-emoji titles cleanly', () => {
    expect(slugifyGuideTitle('🏔️ 🌊 ✨')).toBe('guide')
    expect(slugifyGuideTitle('Goa 🌊 Sunset & Shack Hopping 🌴')).toBe('goa-sunset-shack-hopping')
  })

  it('truncates long titles cleanly at word boundaries without trailing hyphens', () => {
    const longTitle = 'The Complete Two Week Monsoon Road Trip Across Kerala Karnataka Goa and Konkan Coastline'
    const slug = slugifyGuideTitle(longTitle)
    expect(slug.length).toBeLessThanOrEqual(60)
    expect(slug).not.toMatch(/-$/)
    expect(slug).toBe('the-complete-two-week-monsoon-road-trip-across-kerala')

    const unbroken = 'a'.repeat(120)
    expect(slugifyGuideTitle(unbroken)).toBe('a'.repeat(60))
  })

  it('falls back to "guide" on empty, whitespace, or punctuation-only titles', () => {
    for (const empty of ['', '   ', '---', '!!!', null, undefined]) {
      expect(slugifyGuideTitle(empty)).toBe('guide')
    }
  })
})

describe('strict non-overlapping private trip vs public guide patterns (#1125)', () => {
  const sampleUuids = [
    '00000000-0000-0000-0000-000000000000',
    '550e8400-e29b-41d4-a716-446655440000',
    'D507B604-1F89-46BD-B793-3D0BD67BBD2F',
    ...Array.from({ length: 20 }, () => crypto.randomUUID()),
  ]

  const sampleGuideIds = [
    'pub_creator7spiti',
    'pub_a1b2c3d4e5f6',
    'pub_1cp2i9jq872',
    'pub_X9z',
  ]

  const sampleGuideAddresses = [
    ...sampleGuideIds.map(id => guideSlugSegment(id, 'Spiti Valley Circuit')),
    ...sampleGuideIds.map(id => guideSlugSegment(id, '')),
    'goa-4-day-trip-pub_12345',
    'guide-pub_A1B2C3',
  ]

  it('ensures no UUID matches the public guide address or id pattern', () => {
    for (const uuid of sampleUuids) {
      expect(PRIVATE_TRIP_ID_RE.test(uuid), uuid).toBe(true)
      expect(isPrivateTripId(uuid), uuid).toBe(true)
      expect(PUBLIC_GUIDE_ADDRESS_RE.test(uuid), uuid).toBe(false)
      expect(PUBLIC_GUIDE_ID_RE.test(uuid), uuid).toBe(false)
      expect(isPublicGuideAddress(uuid), uuid).toBe(false)
      expect(extractGuideId(uuid), uuid).toBeNull()
    }
  })

  it('ensures no public guide address or pub id matches the private trip UUID pattern', () => {
    for (const addr of sampleGuideAddresses) {
      expect(PUBLIC_GUIDE_ADDRESS_RE.test(addr), addr).toBe(true)
      expect(isPublicGuideAddress(addr), addr).toBe(true)
      expect(PRIVATE_TRIP_ID_RE.test(addr), addr).toBe(false)
      expect(isPrivateTripId(addr), addr).toBe(false)
      expect(extractGuideId(addr), addr).toMatch(PUBLIC_GUIDE_ID_RE)
    }
    for (const id of sampleGuideIds) {
      expect(isPublicGuideId(id), id).toBe(true)
      expect(PRIVATE_TRIP_ID_RE.test(id), id).toBe(false)
    }
  })

  it('rejects malformed guide segments', () => {
    for (const bad of ['', '-pub_abc', 'pub_abc', 'slug-pub_', 'Upper-pub_abc', 'slug-pub_abc/extra', 'slug-notpub_123']) {
      expect(isPublicGuideAddress(bad), bad).toBe(false)
      expect(extractGuideId(bad), bad).toBeNull()
    }
  })
})

describe('workspace and guide path builders and legacy redirect map (#1125)', () => {
  const tripUuid = '550e8400-e29b-41d4-a716-446655440000'

  it('builds /mytrips/<id> for workspaces and /trip/<slug>-<id> for public guides', () => {
    expect(workspacePath(tripUuid)).toBe(`/mytrips/${tripUuid}`)
    expect(workspacePath(tripUuid, 'map')).toBe(`/mytrips/${tripUuid}/map`)
    expect(guidePath('pub_creator7spiti', 'Spiti Valley Circuit')).toBe('/trip/spiti-valley-circuit-pub_creator7spiti')
    expect(guidePath('pub_creator7spiti', '🏔️')).toBe('/trip/guide-pub_creator7spiti')
  })

  it('redirects legacy /trip/<uuid>[/<tab>] paths to /mytrips/<uuid>[/<tab>]', () => {
    expect(legacyTripRedirectPath(`/trip/${tripUuid}`)).toBe(`/mytrips/${tripUuid}`)
    expect(legacyTripRedirectPath(`/trip/${tripUuid}/`)).toBe(`/mytrips/${tripUuid}`)
    expect(legacyTripRedirectPath(`/trip/${tripUuid}/timeline`, '?day=2&stop=st_1'))
      .toBe(`/mytrips/${tripUuid}/timeline?day=2&stop=st_1`)
    for (const tab of TRIP_TAB_SEGMENTS) {
      const landed = tab === 'suggestions' || tab === 'decisions' ? 'group' : tab
      expect(legacyTripRedirectPath(`/trip/${tripUuid}/${tab}`)).toBe(`/mytrips/${tripUuid}/${landed}`)
    }
  })

  it('sends the retired suggestions and decisions tabs straight to group', () => {
    // App computes this redirect from the route before TripWorkspace heals the tab,
    // so the redirect itself must land on group (Neon review of #1125).
    expect(legacyTripRedirectPath(`/trip/${tripUuid}/suggestions`, '?x=1')).toBe(`/mytrips/${tripUuid}/group?x=1`)
    expect(legacyTripRedirectPath(`/trip/${tripUuid}/decisions`)).toBe(`/mytrips/${tripUuid}/group`)
  })

  it('does not redirect public guides, unknown tabs, or already-migrated paths', () => {
    expect(legacyTripRedirectPath('/trip/spiti-valley-pub_creator7spiti')).toBeNull()
    expect(legacyTripRedirectPath(`/trip/${tripUuid}/unknown-tab`)).toBeNull()
    expect(legacyTripRedirectPath(`/mytrips/${tripUuid}/map`)).toBeNull()
    expect(legacyTripRedirectPath('/trip/not-a-uuid')).toBeNull()
  })

  it('redirects legacy hash #/trip/<uuid>[/<tab>] bookmarks to /mytrips/...', () => {
    expect(legacyHashRoute(`#/trip/${tripUuid}`)).toBe(`/mytrips/${tripUuid}`)
    expect(legacyHashRoute(`#/trip/${tripUuid}/budget?x=1`)).toBe(`/mytrips/${tripUuid}/budget?x=1`)
    expect(legacyHashRoute('#/trip/spiti-valley-pub_creator7spiti')).toBe('/trip/spiti-valley-pub_creator7spiti')
  })
})
