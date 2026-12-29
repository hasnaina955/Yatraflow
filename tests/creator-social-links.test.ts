import { describe, expect, it } from 'vitest'
import { creatorSocialLinks } from '../src/lib/creatorSocialLinks'

describe('creator social links', () => {
  it('adds HTTPS once and keeps the path, query and fragment', () => {
    const links = creatorSocialLinks({
      youtube: '  www.youtube.com/@Arun?view=1#videos  ',
      instagram: 'http://instagram.com/arun/',
    })
    expect(links).toEqual({
      youtube: 'https://www.youtube.com/@Arun?view=1#videos',
      instagram: 'http://instagram.com/arun/',
    })
    expect(creatorSocialLinks(links)).toEqual(links)
  })

  it.each([
    '', '  ', '@handle', '@devika.roams', 'https://@devika.roams', '/local', '../profile', '//example.org/name', 'https:///missing',
    'not a.site', 'user@example.org', 'https://user:password@example.org',
    'ftp://example.org/file', 'javascript:alert(1)', 'data:text/plain,test', 'mailto:user@example.org',
  ])('drops %j without losing the other channel', instagram => {
    const links = creatorSocialLinks({ youtube: 'youtube.com/@Arun', instagram })
    expect(links.instagram).toBeUndefined()
    expect(links.youtube).toBe('https://youtube.com/@Arun')
  })
})
