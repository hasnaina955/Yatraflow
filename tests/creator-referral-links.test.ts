import { describe, expect, it } from 'vitest'
import {
  buildReferralUrl, checkReferralDraft, checkReferralLabel, LABEL_MAX, normaliseLabel,
  normaliseSlug, parseReferralReport, parseReferralRow, referralCampaign, referralPath,
  SLUG_MAX, validDays, validDestination, validLabel, validSlug,
} from '../src/lib/creatorReferralLinks'
import { PUBLIC_ORIGIN } from '../src/lib/shareUrl'

const id = '11111111-1111-4111-8111-111111111111'
const creatorId = '22222222-2222-4222-8222-222222222222'
const createdAt = '2026-12-05T10:00:00.000Z'
const row = { id, label: 'Bio link', destination: 'profile', source: 'instagram', content: 'bio', created_at: createdAt }

describe('form checks', () => {
  it('trims a label and keeps the 1 to 70 limit', () => {
    expect(normaliseLabel('  Spring routes  ')).toBe('Spring routes')
    expect(validLabel('x')).toBe(true)
    expect(validLabel('x'.repeat(LABEL_MAX))).toBe(true)
    expect(validLabel('')).toBe(false)
    expect(validLabel(' ')).toBe(false)
    expect(validLabel('x'.repeat(LABEL_MAX + 1))).toBe(false)
    expect(validLabel('bad\u0000label')).toBe(false)
    expect(checkReferralLabel('  Bio  ')).toEqual({ ok: true, value: 'Bio' })
    expect(checkReferralLabel('   ').ok).toBe(false)
  })

  it('makes a lower-case slug and refuses other shapes', () => {
    expect(normaliseSlug('  Instagram  ')).toBe('instagram')
    expect(validSlug('reel-2')).toBe(true)
    expect(validSlug('story_1')).toBe(true)
    expect(validSlug('a'.repeat(SLUG_MAX))).toBe(true)
    expect(validSlug('')).toBe(false)
    expect(validSlug('Upper')).toBe(false)
    expect(validSlug('-start')).toBe(false)
    expect(validSlug('a'.repeat(SLUG_MAX + 1))).toBe(false)
    expect(validSlug('two words')).toBe(false)
    expect(validSlug('café')).toBe(false)
  })

  it('allows only the three destinations and the three windows', () => {
    expect(validDestination('home')).toBe(true)
    expect(validDestination('explore')).toBe(true)
    expect(validDestination('profile')).toBe(true)
    expect(validDestination('/explore')).toBe(false)
    expect(validDestination('https://evil.example')).toBe(false)
    expect(validDays(7)).toBe(true)
    expect(validDays(30)).toBe(true)
    expect(validDays(90)).toBe(true)
    expect(validDays(14)).toBe(false)
    expect(validDays('30')).toBe(false)
  })

  it('checks the whole draft before a write', () => {
    expect(checkReferralDraft({ label: '  Bio  ', destination: 'explore', source: '  Instagram ', content: ' Reel ' }))
      .toEqual({ ok: true, value: { label: 'Bio', destination: 'explore', source: 'instagram', content: 'reel' } })
    expect(checkReferralDraft({ label: '', destination: 'home', source: 'instagram', content: 'bio' }).ok).toBe(false)
    expect(checkReferralDraft({ label: 'Bio', destination: 'other', source: 'instagram', content: 'bio' }).ok).toBe(false)
    expect(checkReferralDraft({ label: 'Bio', destination: 'home', source: 'Bad Source', content: 'bio' }).ok).toBe(false)
    expect(checkReferralDraft({ label: 'Bio', destination: 'home', source: 'instagram', content: '' }).ok).toBe(false)
  })
})

describe('public address', () => {
  it('uses the canonical origin and the four fixed UTM params', () => {
    const url = buildReferralUrl({ id, destination: 'home', source: 'instagram', content: 'bio' }, creatorId)
    expect(new URL(url).origin).toBe(PUBLIC_ORIGIN)
    expect(url).toBe(`${PUBLIC_ORIGIN}/?utm_source=instagram&utm_medium=creator&utm_campaign=creator_${id}&utm_content=bio`)
    expect(Array.from(new URL(url).searchParams.keys())).toEqual(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'])
  })

  it('maps the three destinations to fixed public paths', () => {
    expect(referralPath('home')).toBe('/')
    expect(referralPath('explore')).toBe('/explore')
    expect(referralPath('profile', creatorId)).toBe(`/creator/${creatorId}`)
    expect(buildReferralUrl({ id, destination: 'explore', source: 'youtube', content: 'reel' }, creatorId))
      .toBe(`${PUBLIC_ORIGIN}/explore?utm_source=youtube&utm_medium=creator&utm_campaign=creator_${id}&utm_content=reel`)
  })

  it('takes source and content from the saved row, never from a redirect value', () => {
    const saved = { id, destination: 'profile' as const, source: 'threads', content: 'story', url: 'https://evil.example/steal' }
    const url = buildReferralUrl(saved, creatorId)
    expect(url).toContain('utm_source=threads')
    expect(url).toContain('utm_content=story')
    expect(url).not.toContain('evil.example')
    expect(url).not.toContain('redirect')
    expect(url).not.toContain('next=')
  })

  it('uses the signed-in creator id for a profile path and refuses other ids', () => {
    expect(referralCampaign(id)).toBe(`creator_${id}`)
    expect(() => referralCampaign('not-a-uuid')).toThrow()
    expect(() => referralPath('profile', 'not-a-uuid')).toThrow()
    expect(() => referralPath('profile')).toThrow()
    // A form value cannot change the path. Only the signed-in id is used.
    expect(buildReferralUrl({ id, destination: 'profile', source: 'instagram', content: 'bio' }, creatorId))
      .toContain(`/creator/${creatorId}?`)
  })

  it('refuses to build an address from bad tags', () => {
    expect(() => buildReferralUrl({ id, destination: 'home', source: 'Bad', content: 'bio' }, creatorId)).toThrow()
    expect(() => buildReferralUrl({ id, destination: 'home', source: 'instagram', content: '' }, creatorId)).toThrow()
  })
})

describe('RPC answers fail closed', () => {
  it('reads one saved link and converts its date', () => {
    expect(parseReferralRow(row, null)).toEqual({
      id, label: 'Bio link', destination: 'profile', source: 'instagram', content: 'bio',
      createdAt: Date.parse(createdAt),
    })
  })

  it('rejects a bad row or a carried error', () => {
    expect(() => parseReferralRow(row, new Error('rpc failed'))).toThrow('rpc failed')
    expect(() => parseReferralRow({ ...row, id: 'bad' }, null)).toThrow()
    expect(() => parseReferralRow({ ...row, destination: 'evil' }, null)).toThrow()
    expect(() => parseReferralRow({ ...row, source: 'Upper' }, null)).toThrow()
    expect(() => parseReferralRow({ ...row, content: '' }, null)).toThrow()
    expect(() => parseReferralRow({ ...row, created_at: 'not a date' }, null)).toThrow()
    expect(() => parseReferralRow({ ...row, extra: 1 }, null)).toThrow()
    const { label: _label, ...missing } = row
    expect(() => parseReferralRow(missing, null)).toThrow()
  })

  it('reads report counts and rejects wrong shapes', () => {
    const reportRow = { ...row, visits: '12', unique_visitors: 5, signups: 1 }
    expect(parseReferralReport([reportRow], null)).toEqual([{
      id, label: 'Bio link', destination: 'profile', source: 'instagram', content: 'bio',
      createdAt: Date.parse(createdAt), visits: 12, uniqueVisitors: 5, signups: 1,
    }])
    expect(() => parseReferralReport([reportRow], new Error('rpc failed'))).toThrow('rpc failed')
    expect(() => parseReferralReport(reportRow, null)).toThrow()
    expect(() => parseReferralReport([{ ...reportRow, visits: -1 }], null)).toThrow()
    expect(() => parseReferralReport([{ ...reportRow, signups: '1.5' }], null)).toThrow()
    expect(() => parseReferralReport([{ ...reportRow, unique_visitors: null }], null)).toThrow()
    expect(() => parseReferralReport([reportRow, reportRow], null)).toThrow()
  })
})
