// ============ The published_itineraries row (#1192) ============
// The publish upsert is the only persistence for a publication. An
// `undefined` value is dropped from the JSON body, so the request never names
// the column and Postgres keeps the saved value. These tests pin that an
// emptied form field is sent as `null`, and that the rest of the row is
// unchanged. Pure logic: no DOM, no Supabase.
import { describe, expect, it } from 'vitest'
import type { PublishedItinerary } from '../src/data/types'
import { publishedItineraryRow } from '../src/lib/publishedItineraryRow'

function pub(overrides: Partial<PublishedItinerary> = {}): PublishedItinerary {
  return {
    id: 'pub_1',
    tripId: 'trip_1',
    creatorId: 'user_1',
    title: 'Spiti Valley Circuit',
    tagline: 'Cold desert, warm people.',
    routeSummary: ['Shimla', 'Kaza'],
    durationDays: 5,
    estimatedBudgetPerPersonInr: 25000,
    travelStyle: 'balanced',
    travelTips: [],
    warningsAndAssumptions: [],
    freeDayIndexes: [0],
    publishedAt: 1700000000000,
    views: 10,
    copies: 2,
    ...overrides,
  }
}

const opts = { hasRefreshedCol: true, hasUnpublishedCol: true, columnPatch: {} }

describe('publishedItineraryRow', () => {
  it('clears the CTA when the form sends none', () => {
    const row = publishedItineraryRow(pub({ subscriberCta: undefined }), opts)
    expect('subscriber_cta' in row).toBe(true)
    expect(row.subscriber_cta).toBeNull()
  })

  it('clears the best season when the form sends none', () => {
    const row = publishedItineraryRow(pub({ bestSeason: undefined }), opts)
    expect('best_season' in row).toBe(true)
    expect(row.best_season).toBeNull()
  })

  it('passes a set CTA and a set best season through', () => {
    const row = publishedItineraryRow(pub({ subscriberCta: 'Unlock the full plan.', bestSeason: 'Oct to Mar' }), opts)
    expect(row.subscriber_cta).toBe('Unlock the full plan.')
    expect(row.best_season).toBe('Oct to Mar')
  })

  it('keeps the premium price behaviour: a price passes, missing or 0 means free', () => {
    expect(publishedItineraryRow(pub({ premiumPriceInr: 499 }), opts).premium_price_inr).toBe(499)
    expect(publishedItineraryRow(pub({ premiumPriceInr: undefined }), opts).premium_price_inr).toBeNull()
    expect(publishedItineraryRow(pub({ premiumPriceInr: 0 }), opts).premium_price_inr).toBeNull()
  })

  it('names the probed columns only when the probe found them', () => {
    const absent = publishedItineraryRow(pub(), { hasRefreshedCol: false, hasUnpublishedCol: false, columnPatch: {} })
    expect('refreshed_at' in absent).toBe(false)
    expect('unpublished_at' in absent).toBe(false)
    const present = publishedItineraryRow(pub({ refreshedAt: 42 }), opts)
    expect(present.refreshed_at).toBe(42)
    expect(present.unpublished_at).toBeNull()
  })

  it('writes the hidden marker of a staged publish, so the row stays off Explore (QA F4)', () => {
    expect(publishedItineraryRow(pub({ unpublishedAt: 1_765_000_000_000 }), opts).unpublished_at).toBe(1_765_000_000_000)
    // Without the column the marker cannot go out, and the store refuses a staged publish.
    const absent = publishedItineraryRow(pub({ unpublishedAt: 1 }), { ...opts, hasUnpublishedCol: false })
    expect('unpublished_at' in absent).toBe(false)
  })

  it('spreads the optional column patch', () => {
    const row = publishedItineraryRow(pub({ plannedKm: 120 }), { ...opts, columnPatch: { planned_km: 120 } })
    expect(row.planned_km).toBe(120)
  })
})
