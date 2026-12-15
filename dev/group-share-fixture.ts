// This transport lives only on the synthetic workspace page. The real store
// handles the optimistic ballot, rollback and access version checks.
import { supabase } from '../src/lib/supabase'
import type { Trip } from '../src/data/types'

export function installGroupShareFixture(trip: Trip, userId: string, params: URLSearchParams) {
  const access = {
    version: 1, inviteCode: 'SAMPLE-ABCDEF', inviteRole: params.get('invite') === 'editor' ? 'editor' : 'viewer',
    members: trip.members?.map(member => ({ ...member, revision: 1 })), removed: [],
  }
  const unavailable = { data: null, error: { code: 'fixture' } }
  const pause = () => new Promise(resolve => window.setTimeout(resolve, 900))
  let failVote = params.get('ballot') === 'retry'
  let unavailableReads = 0
  async function ballot() {
    await pause()
    if (failVote) {
      failVote = false
      return unavailable
    }
    return { data: { status: 'applied', tripRevision: 2 }, error: null }
  }
  Object.assign(supabase.auth, {
    getSession: async () => ({ data: { session: { user: { id: userId }, access_token: 'fixture' } }, error: null }),
  })
  Object.assign(supabase, {
    rpc(name: string, args: { p_trip_id: string; p_action?: string; p_role?: string; p_user_id?: string; p_expected_revision?: number; p_command?: { type?: string } }) {
      if (name === 'is_approved_seller') return { data: false, error: null }
      if (args.p_trip_id !== trip.id) throw new Error('Unknown fixture trip')
      if (name === 'submit_collab_command' && args.p_command?.type === 'decision.ballot') return ballot()
      return { async setHeader() {
        if (name === 'trip_access_state') {
          if (params.get('invite') === 'failed') return unavailable
          if (unavailableReads > 0) {
            unavailableReads--
            return unavailable
          }
          return { data: structuredClone(access), error: null }
        }
        if (name !== 'change_trip_access') return unavailable
        if (args.p_action === 'role') {
          const member = access.members?.find(m => m.userId === args.p_user_id)
          const next = args.p_role
          if (!member || member.role === 'owner' || member.revision !== args.p_expected_revision ||
            (next !== 'editor' && next !== 'commenter' && next !== 'viewer')) return unavailable
          await pause()
          const levels = ['viewer', 'commenter', 'editor']
          if (levels.indexOf(next) < levels.indexOf(member.role)) access.inviteCode = 'SAMPLE-ROLE-' + access.version
          member.role = next
          member.revision++
          access.version++
        } else if (args.p_action === 'invite_role' || args.p_action === 'invite_reset') {
          await pause()
          if (args.p_action === 'invite_reset' || args.p_role === 'editor') {
            access.inviteCode = 'SAMPLE-NEW-' + access.version
          }
          if (args.p_role) access.inviteRole = args.p_role
          access.version++
          if (params.get('invite') === 'unknown') {
            // Lose the receipt, the store reconciliation and the automatic
            // access check. The manual retry can then recover the new code.
            unavailableReads = 2
            return unavailable
          }
        } else if (args.p_action !== 'invite') return unavailable
        return { data: { status: 'applied', state: structuredClone(access) }, error: null }
      } }
    },
    from(table: string) {
      if (table === 'crew_preferences') return { select: () => ({ eq: async () => ({ data: [], error: null }) }) }
      if (table !== 'trip_join_requests') throw new Error('Unknown fixture table')
      return {
        select() { return this }, eq() { return this }, order() { return this },
        setHeader: async () => ({ data: [], error: null }),
      }
    },
  })
}
