// ============ The published_itineraries row a publish writes ============
//
// The upsert is the only persistence for a publication, so every value it
// leaves out is a value Postgres keeps. JSON drops an `undefined` key, which
// means an emptied form field silently kept its saved value (#1192): the
// request never named the column, so the old text survived.
//
// A nullable column the form can empty is written as `null`, never left out.
// The row is a pure function so this contract is testable in node, without
// Supabase or a DOM.
import type { PublishedItinerary } from '../data/types'
import type { Database } from '../types/database.generated'
import type { PublishColumnPatch } from './publishColumns'

/** The parts of the row the caller computes with capability probes. */
export interface PublishedItineraryRowOptions {
  /** The probe found `refreshed_at`. */
  hasRefreshedCol: boolean
  /** The probe found `unpublished_at`. */
  hasUnpublishedCol: boolean
  /** The optional-column patch for the columns the probe found. */
  columnPatch: PublishColumnPatch
}

/**
 * The row for the publish upsert.
 *
 * An emptied CTA or best season must clear its column, so both are `?? null`.
 * `premium_price_inr` keeps `|| null` because 0 is free: the database refuses
 * a price of 0. Columns the probe did not find stay out, since a write that
 * names a missing column fails whole.
 */
export function publishedItineraryRow(
  p: PublishedItinerary,
  { hasRefreshedCol, hasUnpublishedCol, columnPatch }: PublishedItineraryRowOptions,
): Database['public']['Tables']['published_itineraries']['Insert'] {
  return {
    id: p.id, trip_id: p.tripId, creator_id: p.creatorId, title: p.title, tagline: p.tagline,
    cover_image_url: p.coverImageUrl, route_summary: p.routeSummary, duration_days: p.durationDays,
    estimated_budget_per_person_inr: p.estimatedBudgetPerPersonInr, travel_style: p.travelStyle,
    best_season: p.bestSeason ?? null, travel_tips: p.travelTips, warnings_and_assumptions: p.warningsAndAssumptions,
    free_day_indexes: p.freeDayIndexes, premium_price_inr: p.premiumPriceInr || null,
    subscriber_cta: p.subscriberCta ?? null,
    ...(hasRefreshedCol ? { refreshed_at: p.refreshedAt } : {}),
    // A publish of a trip that is not public yet writes the row HIDDEN first
    // (QA F4), so the marker the caller set goes out. Every other publish
    // clears it.
    ...(hasUnpublishedCol ? { unpublished_at: p.unpublishedAt ?? null } : {}),
    ...columnPatch,
  } satisfies Database['public']['Tables']['published_itineraries']['Insert']
}
