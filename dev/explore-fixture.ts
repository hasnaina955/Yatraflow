// The five-guide seed fits on one page. These free variations use only
// the three complete sample trips. Each address opens its own public row.
import { seedData } from '../src/data/seed'
import type { PublishedItinerary } from '../src/data/types'
import { supabase } from '../src/lib/supabase'
import { tripToRow } from '../src/lib/tripRow'

const editions = [
  ['Kerala by ferry and car', 'A weekend in North Goa', 'Rajasthan in seven days'],
  ['Kochi to the tea hills', 'Goa with friends', 'The forts of Jaipur and Jodhpur'],
  ['The road to Munnar', 'Old Goa and the Mandovi', 'Jaipur to Udaipur by road'],
  ['Kerala after the rains', 'North Goa at sunset', 'A week of palaces and stepwells'],
  ['Tea estates and a night on the backwaters', 'Three days between the beaches of North Goa and the lanes of Old Goa', 'Rajasthan from Jaipur to the lakes of Udaipur'],
]

export function installExploreFixture() {
  const originals = seedData.published.filter(pub => seedData.trips.some(t => t.id === pub.tripId))
  const plans = editions.flatMap((titles, edition) => originals.map((pub, i): PublishedItinerary => ({
    ...pub, id: `pub_sample${edition}${i}`, tripId: `sample-${edition}-${i}`, title: titles[i],
    publishedAt: pub.publishedAt - edition * 86_400_000,
    copies: 30 - 5 * edition - i, views: 120 - 10 * edition - i,
    premiumPriceInr: undefined, freeDayIndexes: Array.from({ length: pub.durationDays }, (_, day) => day),
  })))
  const catalog = [...originals, ...plans]
  const rows = new Map(catalog.map((pub, index) => {
    const source = originals[index % originals.length]
    const trip = seedData.trips.find(t => t.id === source.tripId)!
    const days = trip.days.map(day => pub.freeDayIndexes.includes(day.index)
      ? day : { id: day.id, index: day.index, title: '', stops: [] })
    return [pub.id, tripToRow({ ...trip, id: pub.tripId, days }, pub.creatorId)]
  }))

  // Keep public reads on this page local. Exercise the real publication
  // decoder and never load the source trips into the viewer's private list.
  Object.assign(supabase, {
    async rpc(name: string, args: { p_pub_id?: string } = {}) {
      if (name === 'get_public_trip') {
        const row = rows.get(args.p_pub_id ?? '')
        return { data: row ? [structuredClone(row)] : [], error: null }
      }
      if (name === 'get_public_seller_approved') return { data: true, error: null }
      if (name === 'bump_published_stats') return { data: null, error: null }
      return { data: null, error: { code: 'fixture' } }
    },
    from(table: string) {
      if (table !== 'entitlements') throw new Error('Unknown sample table')
      return { select: () => ({ eq: () => ({ abortSignal: async () => ({ data: [], error: null }) }) }) }
    },
  })
  return catalog
}
