// Synthetic transport only. The real store queues the trip, checks membership
// and version, and decides whether the copy may be sent again.
import type { Trip } from '../src/data/types'
import { supabase } from '../src/lib/supabase'
import { _seedServedCopyForTest, tripById } from '../src/store/store'

export function installSettingsWriteFixture(trip: Trip, userId: string, mode: string) {
  trip.writeVersion = 1
  let version = mode === 'conflict' ? 2 : 1
  let refuse = mode === 'retry'
  const writes: { name: string; travellers: number; base: number }[] = []
  if (mode === 'shared') {
    trip.travellers = 4
    Object.assign(window, {
      settingsFixture: {
        writes,
        receive(change: Partial<Pick<Trip, 'travellers' | 'name'>>) {
          const latest = tripById(trip.id)
          if (!latest) throw new Error('The shared trip is missing from the settings fixture')
          _seedServedCopyForTest({ ...latest, ...change, writeVersion: ++version }, latest.updatedAt + 1)
        },
      },
    })
  }
  const from = supabase.from.bind(supabase)
  Object.assign(supabase.auth, {
    getSession: async () => ({ data: { session: { user: { id: userId }, access_token: 'fixture' } }, error: null }),
  })
  Object.assign(supabase, {
    from(table: string) {
      if (table !== 'trips' && table !== 'trip_members') return from(table)
      const filters = new Map<string, unknown>()
      let update: Pick<Trip, 'name' | 'travellers'> | undefined
      return {
        select() { return this },
        async limit() { return { data: [], error: null } },
        update(fields: Pick<Trip, 'name' | 'travellers'>) { update = fields; return this },
        eq(key: string, value: unknown) { filters.set(key, value); return this },
        setHeader() {
          if (!update) return this
          return send()
        },
        async maybeSingle() {
          if (table === 'trip_members') {
            const member = trip.members?.find(m => m.userId === filters.get('user_id'))
            return { data: member && { user_id: member.userId, role: member.role }, error: null }
          }
          return { data: { id: trip.id, owner_id: userId, write_version: version, deleted_at: null }, error: null }
        },
      }
      async function send() {
        await new Promise(resolve => window.setTimeout(resolve, 700))
        if (refuse) {
          refuse = false
          return { data: null, error: { code: 'fixture' } }
        }
        if (filters.get('id') !== trip.id || filters.get('write_version') !== version) return { data: [], error: null }
        if (update) writes.push({ name: update.name, travellers: update.travellers, base: version })
        return { data: [{ id: trip.id, write_version: ++version, updated_at: new Date().toISOString() }], error: null }
      }
    },
  })
}
