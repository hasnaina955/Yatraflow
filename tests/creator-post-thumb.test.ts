import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StorePosts } from '../src/components/creator/StorePosts'
import type { PublishedItinerary } from '../src/data/types'
import type { CreatorPost } from '../src/lib/creatorPosts'
import { instagramEmbedHeight, instagramEmbedUrl, postThumbnailUrl, youtubeThumbUrl, youtubeVideoId } from '../src/lib/creatorPostThumb'

const ID = 'dQw4w9WgXcQ'
const THUMB = 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'

describe('post thumbnail choice', () => {
  const post = { kind: 'youtube', url: `https://youtu.be/${ID}` }
  it('shows a valid YouTube thumbnail until that URL fails', () => {
    expect(postThumbnailUrl(post)).toBe(THUMB)
    expect(postThumbnailUrl(post, post.url)).toBeNull()
    expect(postThumbnailUrl(post, 'https://youtu.be/another0001')).toBe(THUMB)
  })
  it('keeps other platforms and invalid links as text cards', () => {
    for (const kind of ['instagram', 'threads']) expect(postThumbnailUrl({ ...post, kind })).toBeNull()
    expect(postThumbnailUrl({ ...post, url: 'https://youtu.be/invalid' })).toBeNull()
  })
})

describe('youtubeVideoId', () => {
  it('reads /watch?v=', () => {
    expect(youtubeVideoId(`https://youtube.com/watch?v=${ID}`)).toBe(ID)
  })

  it('reads /watch?v= on www', () => {
    expect(youtubeVideoId(`https://www.youtube.com/watch?v=${ID}`)).toBe(ID)
  })

  it('reads /watch?v= on m', () => {
    expect(youtubeVideoId(`https://m.youtube.com/watch?v=${ID}`)).toBe(ID)
  })

  it('reads /shorts/', () => {
    expect(youtubeVideoId(`https://www.youtube.com/shorts/${ID}`)).toBe(ID)
  })

  it('reads /embed/', () => {
    expect(youtubeVideoId(`https://www.youtube.com/embed/${ID}`)).toBe(ID)
  })

  it('reads /live/', () => {
    expect(youtubeVideoId(`https://www.youtube.com/live/${ID}`)).toBe(ID)
  })

  it('reads youtu.be', () => {
    expect(youtubeVideoId(`https://youtu.be/${ID}`)).toBe(ID)
  })

  it('ignores extra query parameters', () => {
    expect(youtubeVideoId(`https://www.youtube.com/watch?v=${ID}&t=42&si=AbCdEf`)).toBe(ID)
  })

  it('accepts a trailing slash on a short link', () => {
    expect(youtubeVideoId(`https://youtu.be/${ID}/`)).toBe(ID)
  })

  it('refuses http', () => {
    expect(youtubeVideoId(`http://www.youtube.com/watch?v=${ID}`)).toBeNull()
  })

  it('refuses a lookalike host', () => {
    expect(youtubeVideoId(`https://youtube.com.evil.com/watch?v=${ID}`)).toBeNull()
  })

  it('refuses a 10 character id', () => {
    expect(youtubeVideoId('https://youtu.be/dQw4w9WgXc')).toBeNull()
  })

  it('refuses a 12 character id', () => {
    expect(youtubeVideoId('https://youtu.be/dQw4w9WgXcQQ')).toBeNull()
  })

  it('refuses a playlist without v', () => {
    expect(youtubeVideoId('https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI')).toBeNull()
  })

  it('refuses a watch link without v', () => {
    expect(youtubeVideoId('https://www.youtube.com/watch')).toBeNull()
  })

  it('refuses an id with a dot', () => {
    expect(youtubeVideoId('https://youtu.be/dQw4w9WgXc.')).toBeNull()
  })

  it('refuses an Instagram link', () => {
    expect(youtubeVideoId('https://www.instagram.com/p/Cabcdef1234/')).toBeNull()
  })

  it('refuses a Threads link', () => {
    expect(youtubeVideoId('https://www.threads.net/@creator/post/Cabcdef1234')).toBeNull()
  })
})

describe('youtubeThumbUrl', () => {
  it('builds the static thumbnail', () => {
    expect(youtubeThumbUrl(`https://www.youtube.com/watch?v=${ID}`)).toBe(THUMB)
  })

  it('builds the same thumbnail from a short link', () => {
    expect(youtubeThumbUrl(`https://youtu.be/${ID}`)).toBe(THUMB)
  })

  it('returns null for a bad link', () => {
    expect(youtubeThumbUrl(`http://www.youtube.com/watch?v=${ID}`)).toBeNull()
  })

  it('returns null for Instagram and Threads', () => {
    expect(youtubeThumbUrl('https://www.instagram.com/p/Cabcdef1234/')).toBeNull()
    expect(youtubeThumbUrl('https://www.threads.net/@creator/post/Cabcdef1234')).toBeNull()
  })
})

describe('first-party Instagram covers', () => {
  const preview = (url: string) => postThumbnailUrl({ kind: 'instagram', url })
  const reel = 'https://www.instagram.com/reel/Dg-HNPCPn11/'

  it('maps the exact post code to a bundled cover, including shared Reel aliases', () => {
    expect(preview(reel)).toMatch(/Dg-HNPCPn11\.webp$/)
    expect(preview('https://instagram.com/yatraflow.in/reels/Dg-HNPCPn11/?igsh=tracking')).toBe(preview(reel))
    expect(preview('https://instagram.com/p/DgcuE1Dk5pz/#details')).toMatch(/DgcuE1Dk5pz\.webp$/)
    expect(preview(reel)).not.toContain('instagram.com')
  })

  it('skips unknown, failed and untrusted covers without guessing an image URL', () => {
    expect(preview('https://instagram.com/p/dgcue1dk5pz/')).toBeNull()
    expect(preview('https://instagram.com/p/UnknownPost/')).toBeNull()
    expect(preview('https://other.example/p/DgcuE1Dk5pz/')).toBeNull()
    expect(preview('https://instagram.com/share/reel/Dg-HNPCPn11/')).toBeNull()
    expect(postThumbnailUrl({ kind: 'instagram', url: reel }, reel)).toBeNull()
    expect(postThumbnailUrl({ kind: 'threads', url: reel })).toBeNull()
  })
})

describe('instagramEmbedUrl', () => {
  const embed = 'https://www.instagram.com/p/Cabcdef1234/embed/'

  it('builds the canonical embed for a post link', () => {
    expect(instagramEmbedUrl('https://www.instagram.com/p/Cabcdef1234/')).toBe(embed)
    expect(instagramEmbedUrl('https://instagram.com/p/Cabcdef1234')).toBe(embed)
  })

  it('builds the same embed for a reel and a legacy TV link', () => {
    expect(instagramEmbedUrl('https://www.instagram.com/reel/Cabcdef1234/')).toBe('https://www.instagram.com/reel/Cabcdef1234/embed/')
    expect(instagramEmbedUrl('https://www.instagram.com/reels/Cabcdef1234/')).toBe('https://www.instagram.com/reel/Cabcdef1234/embed/')
    expect(instagramEmbedUrl('https://www.instagram.com/asha.travels/reel/Cabcdef1234/')).toBe('https://www.instagram.com/reel/Cabcdef1234/embed/')
    expect(instagramEmbedUrl('https://www.instagram.com/tv/Cabcdef1234/')).toBe('https://www.instagram.com/tv/Cabcdef1234/embed/')
  })

  it('drops tracking queries and fragments from the frame source', () => {
    expect(instagramEmbedUrl('https://www.instagram.com/p/Cabcdef1234/?utm_source=copy&igsh=abc#frag')).toBe(embed)
  })

  it('keeps profile links, shortcuts and non-post pages as external links only', () => {
    for (const url of [
      'https://www.instagram.com/asha.travels/',
      'https://www.instagram.com/asha.travels',
      'https://www.instagram.com/explore/tags/kerala/',
      'https://www.instagram.com/stories/asha.travels/123/',
      'https://www.instagram.com/share/reel/BAOpaque1/',
      'https://www.instagram.com/p/Cabcdef1234/embed/',
    ]) expect(instagramEmbedUrl(url)).toBeNull()
  })

  it('refuses http, lookalike hosts, user info and a non-default port', () => {
    for (const url of [
      'http://www.instagram.com/p/Cabcdef1234/',
      'https://instagram.com.evil.com/p/Cabcdef1234/',
      'https://instagram.com@evil.com/p/Cabcdef1234/',
      'https://www.instagram.com:8443/p/Cabcdef1234/',
      'https://evil.com/www.instagram.com/p/Cabcdef1234/',
    ]) expect(instagramEmbedUrl(url)).toBeNull()
    // The URL parser drops an explicit default port, so :443 is the same origin.
    expect(instagramEmbedUrl('https://www.instagram.com:443/p/Cabcdef1234/')).toBe(embed)
  })

  it('refuses an empty or malformed shortcode', () => {
    expect(instagramEmbedUrl('https://www.instagram.com/p/')).toBeNull()
    expect(instagramEmbedUrl(`https://www.instagram.com/p/${'a'.repeat(65)}/`)).toBeNull()
    expect(instagramEmbedUrl('https://www.instagram.com/p/Cabc/def/')).toBeNull()
    expect(instagramEmbedUrl('not a url')).toBeNull()
  })

  it('never frames a Threads or YouTube link', () => {
    expect(instagramEmbedUrl('https://www.threads.net/@creator/post/Cabcdef1234')).toBeNull()
    expect(instagramEmbedUrl(`https://youtu.be/${ID}`)).toBeNull()
  })
})

describe('StorePosts first paint', () => {
  const pub: PublishedItinerary = {
    id: 'pub_creator1', creatorId: 'creator', tripId: 'trip', title: 'Kerala Backwaters', tagline: '',
    routeSummary: [], durationDays: 4, estimatedBudgetPerPersonInr: 0, travelStyle: 'balanced',
    travelTips: [], warningsAndAssumptions: [], freeDayIndexes: [0], publishedAt: 1, views: 0, copies: 0,
  }
  const post: CreatorPost = {
    id: '17110000-0000-4000-8000-0000000000b1', creator: 'creator', url: 'https://www.instagram.com/p/Cabcdef1234/',
    kind: 'instagram', pubId: pub.id, dayIndex: 1, caption: 'Backwater morning', createdAt: 1,
  }
  const render = (posts: CreatorPost[]) => renderToStaticMarkup(createElement(StorePosts, {
    creatorName: 'Asha', posts: { kind: 'ready', value: posts }, pubs: [pub], isOwner: false, retry: () => {},
  }))

  it('renders a lazy, sandboxed post with both links and no action to reveal it', () => {
    const html = render([post])
    expect(html).toContain('href="https://www.instagram.com/p/Cabcdef1234/"')
    expect(html).toContain('href="/trip/kerala-backwaters-pub_creator1"')
    expect(html).toContain('<iframe')
    expect(html).toContain('src="https://www.instagram.com/p/Cabcdef1234/embed/"')
    expect(html).toContain('loading="lazy"')
    expect(html).toContain('referrerPolicy="no-referrer"')
    expect(html).toContain('sandbox="allow-scripts allow-same-origin"')
    expect(html).not.toContain('<button')
  })

  it('loads a Reel without a local cover request or sharing parameters', () => {
    const html = render([{ ...post, url: 'https://www.instagram.com/reel/Dg-HNPCPn11/?igsh=tracking' }])
    expect(html).toContain('src="https://www.instagram.com/reel/Dg-HNPCPn11/embed/"')
    expect(html).not.toContain('Dg-HNPCPn11.webp')
    expect(html).not.toContain('<button')
    expect(html).toContain('Instagram Reel')
    expect(html).toContain('Linked route · Day 2')
    expect(html).toContain('Backwater morning')
    expect(html).toContain('href="/trip/kerala-backwaters-pub_creator1"')
  })

  it('keeps an unsupported profile link external, with no button and no frame', () => {
    const html = render([{ ...post, url: 'https://www.instagram.com/asha.travels/' }])
    expect(html).toContain('href="https://www.instagram.com/asha.travels/"')
    expect(html).not.toContain('<button')
    expect(html).not.toContain('<iframe')
  })
})

describe('the Instagram frame boundary', () => {
  const source = readFileSync(new URL('../src/components/creator/StorePosts.tsx', import.meta.url), 'utf8')

  it('frames the cross-origin Instagram origin with its own sandbox, not the raw post URL', () => {
    const embed = instagramEmbedUrl('https://www.instagram.com/p/Cabcdef1234/?utm_source=copy#frag')
    expect(embed).not.toBeNull()
    expect(new URL(embed as string).origin).toBe('https://www.instagram.com')
    expect(embed).not.toContain('utm_source')
    expect(embed).not.toContain('#')
  })

  it('grants the frame scripts inside its own origin but no parent navigation or injection', () => {
    // allow-same-origin is safe here only because the frame is cross-origin:
    // instagram.com cannot read or script the parent document. The sandbox
    // string stays exact, and no script or inline document enters our page.
    expect(source).toContain('sandbox="allow-scripts allow-same-origin"')
    expect(source).not.toMatch(/allow-top-navigation|allow-popups|allow-modals|allow-forms|allow-downloads/)
    expect(source).not.toMatch(/<script|srcDoc|dangerouslySetInnerHTML/)
  })
})

describe('Instagram embed sizing', () => {
  const frame = {} as Window
  const origin = 'https://www.instagram.com'
  const measure = { type: 'MEASURE', details: { height: 608 } }

  it('accepts size updates only from the exact frame and Instagram origin', () => {
    const event = { origin, source: frame, data: JSON.stringify(measure) }
    expect(instagramEmbedHeight(event, frame)).toBe(608)
    expect(instagramEmbedHeight({ ...event, data: measure }, frame)).toBe(608)
    expect(instagramEmbedHeight({ ...event, origin: origin + '.example.org' }, frame)).toBeNull()
    expect(instagramEmbedHeight(event, {} as Window)).toBeNull()
    expect(instagramEmbedHeight({ ...event, source: null }, null)).toBeNull()
  })

  it('ignores unrelated messages and invalid or excessive heights', () => {
    for (const data of [null, 'invalid', { ...measure, type: 'MOUNTED' }, { type: 'MEASURE' },
      ...[0, -20, Infinity, NaN, 999999, '608px'].map(height => ({ type: 'MEASURE', details: { height } }))]) {
      expect(instagramEmbedHeight({ data, origin, source: frame }, frame)).toBeNull()
    }
  })
})
