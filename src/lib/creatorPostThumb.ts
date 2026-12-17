// ============ Creator post thumbnails ============
// YouTube supplies a public thumbnail URL. If an Instagram embed fails,
// the fallback uses local artwork named by the case-sensitive post shortcode.
const instagramCovers = import.meta.glob<string>('../assets/instagram/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
})

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/
const YOUTUBE_HOSTS: ReadonlySet<string> = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'])
const SHORT_HOST = 'youtu.be'
const PATH_KINDS: ReadonlySet<string> = new Set(['shorts', 'embed', 'live'])
const THUMB_BASE = 'https://i.ytimg.com/vi/'
const THUMB_NAME = '/hqdefault.jpg'
const INSTAGRAM_HOSTS: ReadonlySet<string> = new Set(['instagram.com', 'www.instagram.com'])
const INSTAGRAM_POST_RE = /^\/(p|reel|tv)\/([A-Za-z0-9_-]{1,64})\/?$/
const INSTAGRAM_REEL_ALIAS_RE = /^\/(?:reels|(?!share\/)[A-Za-z0-9_.]{1,30}\/reels?)\/([A-Za-z0-9_-]{1,64})\/?$/
const INSTAGRAM_ORIGIN = 'https://www.instagram.com'
const INSTAGRAM_EMBED_BASE = INSTAGRAM_ORIGIN + '/'

export function postThumbnailUrl(post: { kind: string; url: string }, failedUrl: string | null = null): string | null {
  if (post.url === failedUrl) return null
  if (post.kind === 'youtube') return youtubeThumbUrl(post.url)
  if (post.kind !== 'instagram') return null
  const embed = instagramEmbedUrl(post.url)
  if (!embed) return null
  // The canonical path is /p|reel|tv/<shortcode>/embed/.
  const shortcode = new URL(embed).pathname.split('/')[2]
  return instagramCovers[`../assets/instagram/${shortcode}.webp`] ?? null
}

/** The path segments with empty ones removed, so a trailing slash is harmless. */
function pathSegments(pathname: string): string[] {
  return pathname.split('/').filter(segment => segment.length > 0)
}

/**
 * The 11 character video id of a YouTube link, or null.
 * Shapes: /watch?v=ID, /shorts/ID, /embed/ID, /live/ID and youtu.be/ID.
 * Extra query parameters are ignored; a host that only looks like YouTube is not.
 */
export function youtubeVideoId(url: string): string | null {
  if (typeof url !== 'string') return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.port !== '') return null
  if (!YOUTUBE_HOSTS.has(parsed.hostname)) return null
  const segments = pathSegments(parsed.pathname)
  if (parsed.hostname === SHORT_HOST) {
    return segments.length === 1 && VIDEO_ID_RE.test(segments[0]) ? segments[0] : null
  }
  if (segments.length === 1 && segments[0] === 'watch') {
    const id = parsed.searchParams.get('v')
    return id !== null && VIDEO_ID_RE.test(id) ? id : null
  }
  if (segments.length === 2 && PATH_KINDS.has(segments[0])) {
    return VIDEO_ID_RE.test(segments[1]) ? segments[1] : null
  }
  return null
}

/** The static thumbnail of a YouTube link, or null when the link gives no video id. */
export function youtubeThumbUrl(url: string): string | null {
  const id = youtubeVideoId(url)
  return id === null ? null : `${THUMB_BASE}${id}${THUMB_NAME}`
}

/**
 * The embed URL of a public Instagram post, reel or legacy TV link, or null.
 * Only the canonical path is used: tracking queries and fragments never reach
 * the iframe, and the visitor's URL is never passed through as the iframe src.
 */
export function instagramEmbedUrl(url: string): string | null {
  if (typeof url !== 'string') return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.port !== '') return null
  if (parsed.username !== '' || parsed.password !== '') return null
  if (!INSTAGRAM_HOSTS.has(parsed.hostname)) return null
  const match = INSTAGRAM_POST_RE.exec(parsed.pathname)
  if (match) return `${INSTAGRAM_EMBED_BASE}${match[1]}/${match[2]}/embed/`
  const reel = INSTAGRAM_REEL_ALIAS_RE.exec(parsed.pathname)
  return reel ? `${INSTAGRAM_EMBED_BASE}reel/${reel[1]}/embed/` : null
}

/** Only the matching Instagram frame may resize its own card. */
export function instagramEmbedHeight(event: Pick<MessageEvent, 'origin' | 'source' | 'data'>, frame: Window | null): number | null {
  if (!frame || event.source !== frame || event.origin !== INSTAGRAM_ORIGIN) return null
  let data: unknown = event.data
  if (typeof data === 'string') {
    if (data.length > 1024) return null
    try { data = JSON.parse(data) } catch { return null }
  }
  if (!data || typeof data !== 'object' || !('type' in data) || data.type !== 'MEASURE' || !('details' in data)) return null
  const { details } = data
  if (!details || typeof details !== 'object' || !('height' in details)) return null
  const { height } = details
  return typeof height === 'number' && height >= 100 && height <= 2000 ? Math.ceil(height) : null
}
