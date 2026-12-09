// #1199 — a member who joins mid-session must show by name, not "Traveller".
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { missingCardIds } from '../src/lib/profileCardIds'

describe('missingCardIds', () => {
  it('returns an unknown id', () => {
    expect(missingCardIds(['a'], new Set())).toEqual(['a'])
  })

  it('does not return a known id, including the signed-in user id passed in knownIds', () => {
    expect(missingCardIds(['a'], new Set(['a']))).toEqual([])
    expect(missingCardIds(['me', 'other'], new Set(['me']))).toEqual(['other'])
  })

  it('collapses duplicate ids', () => {
    expect(missingCardIds(['a', 'a', 'b', 'a'], new Set())).toEqual(['a', 'b'])
  })

  it('drops empty and blank ids', () => {
    expect(missingCardIds(['', '   ', 'a'], new Set())).toEqual(['a'])
  })

  it('keeps first-seen order', () => {
    expect(missingCardIds(['c', 'a', 'b'], new Set(['a']))).toEqual(['c', 'b'])
  })

  it('returns an empty list when every id is known', () => {
    expect(missingCardIds(['a', 'b'], new Set(['a', 'b']))).toEqual([])
  })
})

describe('mid-session profile card fetch wiring (#1199)', () => {
  const store = readFileSync('src/store/store.ts', 'utf8').replace(/\r\n/g, '\n')

  it('defines fetchMissingProfileCards', () => {
    expect(store).toMatch(/async function fetchMissingProfileCards\(memberIds: readonly string\[\]\)/)
  })

  it('calls the helper from the trip_members realtime case', () => {
    const start = store.indexOf("case 'trip_members': {")
    expect(start).toBeGreaterThan(-1)
    const end = store.indexOf('case ', start + 1)
    const branch = store.slice(start, end)
    expect(branch).toMatch(/if \(event === 'INSERT'\) void fetchMissingProfileCards\(\[userId\]\)/)
    // The call sits on the cached-trip path, AFTER the join guards and after the
    // member is merged into the trip. A stale echo of a retired join returns
    // before it and fetches nothing. An uncached trip gets its cards from
    // fetchTripIntoCache instead (pinned below).
    const call = branch.indexOf('fetchMissingProfileCards')
    expect(call).toBeGreaterThan(branch.indexOf('if (hadWindow && !expectation) return'))
    expect(call).toBeGreaterThan(branch.indexOf('observeOwnMembershipRole('))
    expect(call).toBeGreaterThan(branch.indexOf('applyMemberChange('))
  })

  it('loads the cards of every member after a full trip fetch', () => {
    const start = store.indexOf('async function fetchTripIntoCache')
    const body = store.slice(start, store.indexOf('\n}\n', start))
    expect(body).toMatch(/fetchMissingProfileCards\(\(memRes\.data \?\? \[\]\)\.map\(m => String\(m\.user_id\)\)\)/)
    expect(body.indexOf('fetchMissingProfileCards')).toBeGreaterThan(body.indexOf('admitFullRow('))
  })

  it('asks the RPC for the specific missing ids', () => {
    expect(store).toMatch(/supabase\.rpc\('get_public_profile_cards', \{ p_ids: missing \}\)/)
  })

  it('drops the answer when the account changed during the read', () => {
    // A card read for one account must never land in another account's cache.
    // The identity epoch moves only on a real account change, so the guard
    // uses it, as the trash and admin audit reads do.
    const start = store.indexOf('async function fetchMissingProfileCards')
    const body = store.slice(start, store.indexOf('\n}\n', start))
    expect(body).toContain('const scope = identityScope()')
    expect(body.indexOf('isCurrentIdentity(scope)')).toBeGreaterThan(body.indexOf('await supabase.rpc'))
    expect(body.indexOf('isCurrentIdentity(scope)')).toBeLessThan(body.indexOf("feedSynthetic('profile_cards'"))
  })
})
