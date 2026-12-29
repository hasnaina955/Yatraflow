import type { PublicUserProfile } from '../data/types'

/** Older profiles can contain bare domains. Never resolve them against the app URL. */
function socialUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const text = value.trim()
  if (!text || /[\s\\]/.test(text)) return
  const withoutScheme = text.replace(/^https?:\/\//i, '')
  const authority = withoutScheme.split(/[/?#]/, 1)[0]
  if (!authority || authority.includes('@')) return
  const bare = withoutScheme === text
  if (bare && (!authority.includes('.') || authority.includes(':'))) return
  try {
    const url = new URL(bare ? `https://${text}` : text)
    if (url.hostname.split('.').some(part => !part)) return
    return url.href
  } catch {
    return
  }
}

export function creatorSocialLinks(links: PublicUserProfile['socialLinks']) {
  return { youtube: socialUrl(links?.youtube), instagram: socialUrl(links?.instagram) }
}
