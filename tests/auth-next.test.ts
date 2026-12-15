import { describe, expect, it } from 'vitest'
import { authNext, inviteEmailRedirect, isInviteNext } from '../src/lib/authNext'

describe('the invite cue gate', () => {
  it.each(['/join/GOA-ABCD', '/invite/00000000-0000-0000-0000-000000000001'])('is on for %s', path => {
    expect(isInviteNext(authNext(path))).toBe(true)
  })
  it.each([null, '/trips', '/pub/pub_growth', '/joint/x', '//join/x', 'https://example.com/join/x'])('is off for %s', path => {
    expect(isInviteNext(authNext(path))).toBe(false)
  })
})

it('keeps the local invite on confirmation without accepting another address or query', () => {
  const origin = 'https://app.test'
  expect(inviteEmailRedirect('/join/GOA-K7QF', origin)).toBe(origin + '/join/GOA-K7QF')
  expect(inviteEmailRedirect('/invite/abc', origin)).toBe(origin + '/invite/abc')
  for (const path of ['//other.test', '/join/a/b', '/join/../trips', '/join/x?next=y', '/trips']) {
    expect(inviteEmailRedirect(path, origin)).toBeUndefined()
  }
  expect(inviteEmailRedirect('/join/GOA-K7QF', 'null')).toBeUndefined()
})

describe('safe auth return paths', () => {
  it.each(['/pub/pub_growth', '/join/GOA-ABCD', '/invite/00000000-0000-0000-0000-000000000001', '/trips'])('keeps %s', path => {
    expect(authNext(path)).toBe(path)
    expect(authNext(encodeURIComponent(path))).toBe(path)
  })
  it.each([null, 'https://example.com', '//example.com', '/pub/x?ref=wa', '/pub/x#part', '/pub/%2F%2Fexample.com', '/pub/%zz', '/\nexample.com'])('refuses unsafe next values: %s', path => {
    expect(authNext(path)).toBe('/trips')
  })
})
