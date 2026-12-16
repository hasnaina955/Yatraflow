import type { MouseEvent } from 'react'
import { shouldHandleAppLink } from './appLink'
import { extractGuideId } from './guideAddress'
import { routeParts } from './pageTitle'

interface GuideOrigin {
  session: string
  from: string
  guideId: string
  top: number
}

export interface CreatorReturn extends GuideOrigin {
  shelf: 'featured' | 'library' | 'seasonal' | 'posts'
  start: string | null
  thisMonth: boolean
  newestFirst?: boolean
  preview: boolean
}

export interface ExploreReturn extends GuideOrigin {
  savedOnly: boolean
  freeOnly: boolean
  visibleCount: number
}

// Compare the publication identity, including keyword slugs and legacy
// addresses. The public page can update its slug after reading the guide.
function guideIdOf(route: string) {
  const [page, segment] = routeParts(route.replace(/^#/, ''))
  if (page === 'trip') return extractGuideId(segment)
  return page === 'pub' ? segment : null
}

export function keepsExplore(saved: GuideOrigin, session: string, route: string): boolean {
  return saved.session === session && (route === saved.from || guideIdOf(route) === saved.guideId)
}

// Offset positions ignore the entrance animation and the card's hover lift.
function layoutTop(link: HTMLAnchorElement) {
  let top = 0
  for (let node: HTMLElement | null = link; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop
  return top
}

export function exploreDeparture(event: MouseEvent<HTMLDivElement>) {
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (!link || !shouldHandleAppLink(event, link.target, link.hasAttribute('download'))) return
  const guideId = guideIdOf(link.getAttribute('href') ?? '')
  if (guideId) return { guideId, top: layoutTop(link) - window.scrollY }
}

export function restoreExploreLink(root: HTMLElement, saved: ExploreReturn | CreatorReturn) {
  const scope = 'shelf' in saved ? root.querySelector(`.cr-store-${saved.shelf}`) : root
  const link = scope && Array.from(scope.querySelectorAll<HTMLAnchorElement>('a[href]'))
    .find(a => guideIdOf(a.getAttribute('href') ?? '') === saved.guideId && !a.closest('[inert]'))
  if (!link) {
    // The guide may have left the catalog or the reader's Saved list.
    root.querySelector<HTMLElement>('shelf' in saved ? '#creator-library' : '#explore-results')?.focus()
    return
  }
  link.focus({ preventScroll: true })
  window.scrollTo({ top: layoutTop(link) - saved.top, behavior: 'instant' })
}
