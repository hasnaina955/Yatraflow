// ============ Post caption for a published guide ============
// Use the public title, duration, and canonical link for a published guide.

import type { PublishedItinerary } from '../data/types'

/** The only publication fields a caption may read. */
export type CaptionPublication = Pick<PublishedItinerary, 'title' | 'durationDays'>

/** "1 day" / "3 days". Null when the row carries no usable duration. */
function durationLabel(days: number): string | null {
  if (!Number.isFinite(days) || days < 1) return null
  const count = Math.round(days)
  return `${count} ${count === 1 ? 'day' : 'days'}`
}

/**
 * The caption for one published guide. `url` is the canonical public guide
 * address, built by `currentPublicShareUrl` at the call site so this stays pure.
 *
 * Shape: one title line, one public-facts line when the row has any, one link
 * line. No price, no traveller count, no stop names and no hashtags. Each of
 * those either adds a claim the public page does not make or ages badly.
 */
export function postCaption(pub: CaptionPublication, url: string): string {
  const title = String(pub.title ?? '').replace(/\s+/g, ' ').trim()
  const duration = durationLabel(pub.durationDays)
  const link = String(url ?? '').trim()
  const lines = [
    title ? `A route on YatraFlow: “${title}”.` : 'A route on YatraFlow.',
    duration ? `${duration}.` : null,
    link ? `See the route: ${link}` : null,
  ]
  return lines.filter((line): line is string => Boolean(line)).join('\n')
}
