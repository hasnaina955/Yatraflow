import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  GUIDE_KEYWORD_ADDRESSES,
  PRIVATE_TRIP_ID_RE,
  PUBLIC_GUIDE_ADDRESS_RE,
  RETIRED_GUIDE_ADDRESSES,
  WORKSPACE_TAB_SEGMENTS,
  extractGuideId,
  guideIdForKeywordAddress,
  guidePath,
  guideSlugSegment,
  isPublicGuideAddress,
  isPublicGuideId,
  isValidStoredSlug,
  legacyTripRedirectPath,
} from '../src/lib/guideAddress.js'

// The ready-made guides have fixed search-friendly addresses. These tests pin
// the rules that keep each address unique and stable, and the permanent
// redirects from the addresses that Google already knows.

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const config = JSON.parse(read('../vercel.json')) as {
  redirects: { source: string; destination: string; permanent?: boolean }[]
}

// The `/trip/<slug>-<id>` addresses that the live sitemap listed before the
// keyword addresses. Each must keep a permanent redirect.
const OLD_ADDRESSES: Record<string, string> = {
  pub_90e51ae086f2: 'rann-of-kutch-bhuj-dhordo-and-dholavira-pub_90e51ae086f2',
  pub_c3a2c6d33a86: 'ooty-and-kodaikanal-nilgiris-to-palani-hills-pub_c3a2c6d33a86',
  pub_b7d129c4fa94: 'golden-triangle-by-road-delhi-agra-and-jaipur-pub_b7d129c4fa94',
  pub_goa2026: 'goa-north-to-the-quiet-south-pub_goa2026',
  pub_usoazm90lrp: 'spiti-valley-circuit-shimla-in-manali-out-pub_usoazm90lrp',
  pub_aed09cb9e3c5: 'ladakh-leh-nubra-and-pangong-pub_aed09cb9e3c5',
  pub_a48e3708b484: 'andaman-islands-port-blair-havelock-and-neil-pub_a48e3708b484',
  pub_mewar2026: 'mewar-forts-the-blue-city-pub_mewar2026',
  pub_meghalaya2026: 'meghalaya-rain-root-bridges-pub_meghalaya2026',
  pub_kerala2026: 'kerala-hills-backwaters-pub_kerala2026',
  pub_kashmir2026: 'kashmir-valley-in-six-pub_kashmir2026',
  pub_coorg2026: 'coorg-loop-from-bangalore-pub_coorg2026',
  pub_ajmer2026: 'ajmer-sharif-ziyarat-in-2-days-pub_ajmer2026',
}

const entries = Object.entries(GUIDE_KEYWORD_ADDRESSES)

describe('guide keyword addresses', () => {
  it('gives each keyword address to one guide only', () => {
    const all = [...Object.values(GUIDE_KEYWORD_ADDRESSES), ...Object.keys(RETIRED_GUIDE_ADDRESSES)]
    expect(new Set(all).size).toBe(all.length)
  })

  it('keeps each address short, lowercase and free of ids and years', () => {
    for (const [id, address] of entries) {
      expect(isPublicGuideId(id), id).toBe(true)
      expect(isValidStoredSlug(address), address).toBe(true)
      expect(address.length, address).toBeLessThanOrEqual(45)
      expect(address, address).not.toMatch(/pub|20\d\d/)
      expect(address, address).toMatch(/-itinerary-\d+-days$/)
    }
  })

  it('never overlaps a private trip id, a pub_ address or a workspace tab', () => {
    for (const address of [...Object.values(GUIDE_KEYWORD_ADDRESSES), ...Object.keys(RETIRED_GUIDE_ADDRESSES)]) {
      expect(PRIVATE_TRIP_ID_RE.test(address), address).toBe(false)
      expect(PUBLIC_GUIDE_ADDRESS_RE.test(address), address).toBe(false)
      expect(WORKSPACE_TAB_SEGMENTS, address).not.toContain(address)
      expect(legacyTripRedirectPath(`/trip/${address}`), address).toBeNull()
    }
  })

  it('resolves a keyword address to its guide id', () => {
    for (const [id, address] of entries) {
      expect(guideIdForKeywordAddress(address), address).toBe(id)
      expect(extractGuideId(address), address).toBe(id)
      expect(isPublicGuideAddress(address), address).toBe(true)
    }
    expect(guideIdForKeywordAddress('goa-itinerary-5-days')).toBeNull()
    expect(isPublicGuideAddress('goa-itinerary-5-days')).toBe(false)
  })

  it('builds the keyword address whatever the title or stored slug says', () => {
    for (const [id, address] of entries) {
      expect(guidePath(id, 'A Renamed Title', 'a-renamed-title'), id).toBe(`/trip/${address}`)
      expect(guideSlugSegment(id, null, null), id).toBe(address)
    }
  })

  it('keeps the <slug>-<id> address for every other guide', () => {
    expect(guidePath('pub_creator7abc', 'Monsoon in Coorg')).toBe('/trip/monsoon-in-coorg-pub_creator7abc')
    expect(extractGuideId('monsoon-in-coorg-pub_creator7abc')).toBe('pub_creator7abc')
  })

  it('still reads the guide id from each old address', () => {
    for (const [id, old] of Object.entries(OLD_ADDRESSES)) expect(extractGuideId(old), old).toBe(id)
  })

  it('redirects each old address permanently to the keyword address in vercel.json', () => {
    expect(Object.keys(OLD_ADDRESSES).sort()).toEqual(Object.keys(GUIDE_KEYWORD_ADDRESSES).sort())
    for (const [id, old] of Object.entries(OLD_ADDRESSES)) {
      const rules = config.redirects.filter(r => r.source === `/trip/${old}`)
      expect(rules, old).toHaveLength(1)
      expect(rules[0].destination, old).toBe(guidePath(id))
      expect(rules[0].permanent, old).toBe(true)
    }
  })
})
