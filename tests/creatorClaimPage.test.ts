import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  claimAccountLabel,
  claimError,
  readClaimError,
  readClaimPreview,
  readClaimSocialLinks,
} from '../src/lib/creatorClaim'

const basePreview = {
  found: true,
  status: 'unclaimed',
  expires_at: '2027-06-30T00:00:00.000Z',
  creator: {
    name: 'Devika Nair',
    avatar_url: null,
    home_city: 'Kochi',
    creator_bio: 'Coastal drives across South India.',
  },
  trips: [
    {
      id: 'trip-1',
      name: 'Konkan Coast',
      destinations: ['Alibaug'],
      days: [{ index: 0, title: 'Day one', stops: [{ title: 'Kolaba Fort', arrivalTime: '10:00' }] }],
    },
  ],
}

describe('claim preview social links validator', () => {
  it('accepts valid HTTPS links on allowed YouTube and Instagram hosts', () => {
    const links = readClaimSocialLinks({
      youtube: 'https://www.youtube.com/@DevikaRoams',
      instagram: 'https://instagram.com/devikaroams/',
    })
    expect(links).toEqual([
      {
        platform: 'youtube',
        label: 'YouTube',
        href: 'https://www.youtube.com/@DevikaRoams',
        display: 'youtube.com/@DevikaRoams',
      },
      {
        platform: 'instagram',
        label: 'Instagram',
        href: 'https://instagram.com/devikaroams/',
        display: 'instagram.com/devikaroams',
      },
    ])
  })

  it('accepts m.youtube.com, youtu.be, www.instagram.com, and uppercase HTTPS schemes', () => {
    const links = readClaimSocialLinks({
      youtube: '  HTTPS://youtu.be/abc123  ',
      instagram: 'HTTPS://WWW.INSTAGRAM.COM/roam.india',
    })
    expect(links).toEqual([
      {
        platform: 'youtube',
        label: 'YouTube',
        href: 'https://youtu.be/abc123',
        display: 'youtu.be/abc123',
      },
      {
        platform: 'instagram',
        label: 'Instagram',
        href: 'https://www.instagram.com/roam.india',
        display: 'instagram.com/roam.india',
      },
    ])
    const mobile = readClaimSocialLinks({ youtube: 'https://m.youtube.com/@MobileCreator' })
    expect(mobile[0]?.display).toBe('m.youtube.com/@MobileCreator')
  })

  it('shows the host alone when the URL has no path', () => {
    const links = readClaimSocialLinks({ instagram: 'https://instagram.com/' })
    expect(links[0]?.display).toBe('instagram.com')
  })

  it('drops insecure, protocol-relative, javascript, data, credentialed, ported, and off-host URLs', () => {
    const badUrls = [
      'http://youtube.com/@devika',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '//youtube.com/@devika',
      '//instagram.com/devika',
      'https://youtube.com.evil.test/@devika',
      'https://evil-youtube.com/@devika',
      'https://example.com/@devika',
      'https://user:pass@youtube.com/@devika',
      'https://youtube.com:8443/@devika',
      'https://instagram.com/@devika', // valid host — checked separately below
    ]
    for (const bad of badUrls.slice(0, -1)) {
      expect(readClaimSocialLinks({ youtube: bad, instagram: bad }), bad).toEqual([])
    }
    expect(readClaimSocialLinks({ youtube: badUrls[badUrls.length - 1] })).toEqual([])
  })

  it('ignores empty, missing, non-string, and unreviewed keys', () => {
    expect(readClaimSocialLinks(undefined)).toEqual([])
    expect(readClaimSocialLinks(null)).toEqual([])
    expect(readClaimSocialLinks('https://youtube.com/@x')).toEqual([])
    expect(readClaimSocialLinks(['https://youtube.com/@x'])).toEqual([])
    expect(readClaimSocialLinks({
      youtube: '   ',
      instagram: 42,
      threads: 'https://threads.net/@devika',
      website: 'https://example.com',
    })).toEqual([])
  })

  it('keeps sanitized social_links on readClaimPreview and tolerates malformed entries', () => {
    const valid = readClaimPreview({
      ...basePreview,
      creator: {
        ...basePreview.creator,
        social_links: {
          youtube: 'https://www.youtube.com/@DevikaRoams',
          instagram: 'javascript:alert(1)',
          extra: 'https://evil.test',
        },
      },
    })
    expect(valid?.status).toBe('unclaimed')
    if (valid?.status === 'unclaimed') {
      expect(valid.creator.social_links).toEqual({
        youtube: 'https://www.youtube.com/@DevikaRoams',
      })
    }

    const malformed = readClaimPreview({
      ...basePreview,
      creator: { ...basePreview.creator, social_links: 'not-an-object' },
    })
    expect(malformed?.status).toBe('unclaimed')
    if (malformed?.status === 'unclaimed') {
      expect(malformed.creator.social_links).toBeNull()
    }
  })
})

describe('wrong-account error mapping and account label', () => {
  it.each(['invalid_claimer', 'claimer_ineligible'])('maps %s to a switch-account message', code => {
    const info = readClaimError({ code, error: 'Server message' }, 'Fallback')
    expect(info).toEqual({
      code,
      message: 'This account cannot claim this profile. Use a different account to continue.',
      offerSwitchAccount: true,
    })
    expect(claimError({ code, error: 'Server message' }, 'Fallback')).toBe(info.message)
  })

  it('keeps other errors without offering an account switch', () => {
    expect(readClaimError({ code: 'claim_expired', error: 'Expired link.' }, 'Fallback')).toEqual({
      code: 'claim_expired',
      message: 'Expired link.',
      offerSwitchAccount: false,
    })
    expect(readClaimError(null, 'Fallback')).toEqual({
      code: null,
      message: 'Fallback',
      offerSwitchAccount: false,
    })
  })

  it('formats the signed-in account label cleanly', () => {
    expect(claimAccountLabel('Riya Sharma', 'riya@example.test')).toBe('Riya Sharma (riya@example.test)')
    expect(claimAccountLabel('Traveller', 'riya@example.test')).toBe('riya@example.test')
    expect(claimAccountLabel('  ', 'riya@example.test')).toBe('riya@example.test')
    expect(claimAccountLabel('riya@example.test', 'riya@example.test')).toBe('riya@example.test')
    expect(claimAccountLabel('Riya Sharma', '')).toBe('Riya Sharma')
    expect(claimAccountLabel(null, null)).toBe('Unnamed account')
  })
})

describe('claim page ownership button on the wrong account', () => {
  it('disables the claim button while the switch-account offer shows', () => {
    const source = readFileSync(new URL('../src/pages/ClaimProfilePage.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    const button = source.split('\n').find(line => line.includes('Claim and take ownership') || line.includes('setConfirmOpen(true)'))
    expect(button).toBeDefined()
    expect(button).toMatch(/disabled=\{[^}]*switchOffer[^}]*\}/)
  })
})
