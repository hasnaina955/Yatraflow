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
// `/trip/<slug>-<id>` address. If a slug changes, api/_i.js redirects the old
// path to the new one, so a stale path still lands on the guide.
//
// `calculator` is the key of the destination calculator that prices the same
// trip, or null when no calculator covers it.

/** @type {readonly { id: string, path: `/trip/${string}`, title: string, summary: string, calculator: string | null }[]} */
export const FEATURED_GUIDES = Object.freeze([
  { id: 'pub_aed09cb9e3c5', path: '/trip/ladakh-leh-nubra-and-pangong-pub_aed09cb9e3c5', title: 'Ladakh: Leh, Nubra and Pangong', summary: '7 days · Leh, Nubra Valley and Pangong Tso', calculator: 'ladakh' },
  { id: 'pub_usoazm90lrp', path: '/trip/spiti-valley-circuit-shimla-in-manali-out-pub_usoazm90lrp', title: 'Spiti Valley circuit: Shimla in, Manali out', summary: '7 days · Sangla, Kalpa, Kaza and Chandra Tal', calculator: 'ladakh' },
  { id: 'pub_goa2026', path: '/trip/goa-north-to-the-quiet-south-pub_goa2026', title: 'Goa, north to the quiet south', summary: '4 days · North Goa beaches, then Palolem', calculator: 'goa' },
  { id: 'pub_mewar2026', path: '/trip/mewar-forts-the-blue-city-pub_mewar2026', title: 'Mewar forts and the Blue City', summary: '5 days · Kumbhalgarh, Ranakpur and Jodhpur', calculator: 'rajasthan' },
  { id: 'pub_b7d129c4fa94', path: '/trip/golden-triangle-by-road-delhi-agra-and-jaipur-pub_b7d129c4fa94', title: 'Golden Triangle by road: Delhi, Agra and Jaipur', summary: '6 days · Delhi, Agra, Bharatpur and Jaipur', calculator: 'rajasthan' },
  { id: 'pub_meghalaya2026', path: '/trip/meghalaya-rain-root-bridges-pub_meghalaya2026', title: 'Meghalaya: rain and root bridges', summary: '5 days · Shillong, Sohra and Mawlynnong', calculator: 'meghalaya' },
  { id: 'pub_kashmir2026', path: '/trip/kashmir-valley-in-six-pub_kashmir2026', title: 'Kashmir Valley in six days', summary: '6 days · Gulmarg, Pahalgam and Srinagar', calculator: null },
  { id: 'pub_kerala2026', path: '/trip/kerala-hills-backwaters-pub_kerala2026', title: 'Kerala hills and backwaters', summary: '6 days · Munnar, Thekkady, Alappuzha and Kochi', calculator: null },
  { id: 'pub_coorg2026', path: '/trip/coorg-loop-from-bangalore-pub_coorg2026', title: 'Coorg loop from Bangalore', summary: '5 days · Mysore, Madikeri and Kushalnagar', calculator: null },
  { id: 'pub_c3a2c6d33a86', path: '/trip/ooty-and-kodaikanal-nilgiris-to-palani-hills-pub_c3a2c6d33a86', title: 'Ooty and Kodaikanal: Nilgiris to Palani Hills', summary: '5 days · Coimbatore, Ooty and Kodaikanal', calculator: null },
  { id: 'pub_a48e3708b484', path: '/trip/andaman-islands-port-blair-havelock-and-neil-pub_a48e3708b484', title: 'Andaman Islands: Port Blair, Havelock and Neil', summary: '6 days · Port Blair, Swaraj Dweep and Shaheed Dweep', calculator: null },
  { id: 'pub_90e51ae086f2', path: '/trip/rann-of-kutch-bhuj-dhordo-and-dholavira-pub_90e51ae086f2', title: 'Rann of Kutch: Bhuj, Dhordo and Dholavira', summary: '5 days · Bhuj, the white desert and Dholavira', calculator: null },
])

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
