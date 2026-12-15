// The ready-made guides that YatraFlow publishes itself, as plain crawlable links.
//
// Before this list, no page that a crawler can read linked to a guide. The
// Explore list loads from the database after boot, and the calculators and the
// copy pages named no guide. Google found the guides only in the sitemap, and
// left most of them unindexed.
//
// The calculators (scripts/build-calculators.mjs), the Explore intro
// (src/pages/ListingIntros.tsx) and the guide card body (api/_publicBody.js)
// read this one list, so the links cannot drift apart. A path is the guide's
// keyword address from `GUIDE_KEYWORD_ADDRESSES` in src/lib/guideAddress.js,
// and tests/featured-guides.test.ts pins each path to `guidePath(id)`. The old
// `/trip/<slug>-<id>` addresses redirect permanently (vercel.json and api/_i.js).
//
// `calculator` is the key of the destination calculator that prices the same
// trip, or null when no calculator covers it.

/** @type {readonly { id: string, path: `/trip/${string}`, title: string, summary: string, calculator: string | null }[]} */
export const FEATURED_GUIDES = Object.freeze([
  { id: 'pub_aed09cb9e3c5', path: '/trip/ladakh-itinerary-7-days', title: 'Ladakh: Leh, Nubra and Pangong', summary: '7 days · Leh, Nubra Valley and Pangong Tso', calculator: 'ladakh' },
  { id: 'pub_usoazm90lrp', path: '/trip/spiti-valley-itinerary-7-days', title: 'Spiti Valley circuit: Shimla in, Manali out', summary: '7 days · Sangla, Kalpa, Kaza and Chandra Tal', calculator: 'ladakh' },
  { id: 'pub_goa2026', path: '/trip/goa-itinerary-4-days', title: 'Goa, north to the quiet south', summary: '4 days · North Goa beaches, then Palolem', calculator: 'goa' },
  { id: 'pub_mewar2026', path: '/trip/jodhpur-kumbhalgarh-itinerary-5-days', title: 'Mewar forts and the Blue City', summary: '5 days · Kumbhalgarh, Ranakpur and Jodhpur', calculator: 'rajasthan' },
  { id: 'pub_b7d129c4fa94', path: '/trip/golden-triangle-itinerary-6-days', title: 'Golden Triangle by road: Delhi, Agra and Jaipur', summary: '6 days · Delhi, Agra, Bharatpur and Jaipur', calculator: 'rajasthan' },
  { id: 'pub_meghalaya2026', path: '/trip/meghalaya-itinerary-5-days', title: 'Meghalaya: rain and root bridges', summary: '5 days · Shillong, Sohra and Mawlynnong', calculator: 'meghalaya' },
  { id: 'pub_kashmir2026', path: '/trip/kashmir-itinerary-6-days', title: 'Kashmir Valley in six days', summary: '6 days · Gulmarg, Pahalgam and Srinagar', calculator: null },
  { id: 'pub_kerala2026', path: '/trip/kerala-itinerary-6-days', title: 'Kerala hills and backwaters', summary: '6 days · Munnar, Thekkady, Alappuzha and Kochi', calculator: null },
  { id: 'pub_coorg2026', path: '/trip/coorg-mysore-itinerary-5-days', title: 'Coorg loop from Bangalore', summary: '5 days · Mysore, Madikeri and Kushalnagar', calculator: null },
  { id: 'pub_c3a2c6d33a86', path: '/trip/ooty-kodaikanal-itinerary-5-days', title: 'Ooty and Kodaikanal: Nilgiris to Palani Hills', summary: '5 days · Coimbatore, Ooty and Kodaikanal', calculator: null },
  { id: 'pub_a48e3708b484', path: '/trip/andaman-itinerary-6-days', title: 'Andaman Islands: Port Blair, Havelock and Neil', summary: '6 days · Port Blair, Swaraj Dweep and Shaheed Dweep', calculator: null },
  { id: 'pub_90e51ae086f2', path: '/trip/rann-of-kutch-itinerary-5-days', title: 'Rann of Kutch: Bhuj, Dhordo and Dholavira', summary: '5 days · Bhuj, the white desert and Dholavira', calculator: null },
  { id: 'pub_ajmer2026', path: '/trip/ajmer-sharif-itinerary-2-days', title: 'Ajmer Sharif ziyarat in 2 days', summary: '2 days · Dargah Sharif, Taragarh and Sarwar Sharif', calculator: null },
])

/** Creator pages that a crawler can reach from the calculators, the Explore and
 *  Creators intros and the guide pages. Before this list, no page a crawler
 *  can read linked to a creator page. `yatraflow` is the brand handle, reserved
 *  for the brand account, BRAND_CREATOR_ID in src/lib/creatorHandle.js.
 *  Both handles are in the live sitemap. Remove a handle here when its page goes.
 *  @type {readonly { handle: string, path: `/creators/${string}`, label: string }[]} */
export const FEATURED_CREATORS = Object.freeze([
  { handle: 'yatraflow', path: '/creators/yatraflow', label: 'Guides by YatraFlow' },
  { handle: 'hasnain', path: '/creators/hasnain', label: 'Routes by Hasnain' },
])

/** The page that compares bike rent in Manali, Leh and Delhi. The Ladakh and
 *  Spiti guides link to it, because both are bike routes. */
export const BIKE_RENT_PATH = '/ladakh-bike-rent/'

/** The guides whose readers ride a bike, so they get a link to the bike rent page. */
export const BIKE_RENT_GUIDE_IDS = Object.freeze(['pub_aed09cb9e3c5', 'pub_usoazm90lrp'])

/** The calculator slug for each calculator key. The sitemap and the manifest list the same slugs. */
export const CALCULATOR_SLUGS = Object.freeze({
  goa: 'goa-trip-cost-calculator',
  rajasthan: 'rajasthan-trip-cost-calculator',
  meghalaya: 'meghalaya-trip-cost-calculator',
  ladakh: 'ladakh-trip-cost-calculator',
})

/** The featured guides that a calculator prices, in list order. */
export function guidesForCalculator(key) {
  return FEATURED_GUIDES.filter((guide) => guide.calculator === key)
}

/** The featured guide with this publication id, or null. */
export function featuredGuide(id) {
  return FEATURED_GUIDES.find((guide) => guide.id === id) ?? null
}
