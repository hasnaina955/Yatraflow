import type { MouseEvent } from 'react'
import type { Trip } from '../data/types'
import type { TripsLayout } from './tripsCard'
import { shouldHandleAppLink } from './appLink'

export type TripSort = 'recent' | 'soonest' | 'name' | 'budget-asc' | 'budget-desc' | 'length-desc'

export interface TripListReturn {
  session: string
  q: string
  style: 'all' | Trip['travelStyle']
  sortKey: TripSort
  layout: TripsLayout
  tripId: string
  href: string
  linkIndex: number
  top: number
}

// The search belongs to a single round trip in memory. A different trip,
// another page or a new sign-in ends it, even for the same account.
export function keepsTripList(saved: TripListReturn, session: string, parts: string[]): boolean {
  if (saved.session !== session) return false
  if (parts[0] === 'trips') return !parts[1]
  return parts[0] === 'mytrips' && (!parts[1] || parts[1] === saved.tripId)
}

function tripIdOf(href: string) {
  return href.match(/^#?\/mytrips\/([^/?#]+)/)?.[1]
}

// Offset positions ignore the entrance and hover transforms. An edit can
// move the card within the sorted list, so preserve its viewport position.
function layoutTop(element: HTMLElement): number {
  let top = 0
  for (let node: HTMLElement | null = element; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop
  return top
}

function links(root: HTMLElement, href: string) {
  return Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(a => a.getAttribute('href') === href)
}

export function tripListDeparture(event: MouseEvent<HTMLDivElement>) {
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (!link || !shouldHandleAppLink(event, link.target, link.hasAttribute('download'))) return
  const href = link.getAttribute('href') ?? ''
  const tripId = tripIdOf(href)
  if (!tripId) return
  // The Up next title and its Open trip button have the same destination.
  const linkIndex = links(event.currentTarget, href).indexOf(link)
  return { tripId, href, linkIndex, top: layoutTop(link) - window.scrollY }
}

export function restoreTripLink(root: HTMLElement, saved: TripListReturn) {
  const matches = links(root, saved.href)
  const link = matches[saved.linkIndex] ?? matches[0] ??
    Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]')).find(a => tripIdOf(a.getAttribute('href') ?? '') === saved.tripId)
  if (!link) {
    // A renamed or deleted trip may no longer match this search.
    root.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
    return
  }
  link.focus({ preventScroll: true })
  window.scrollTo({ top: layoutTop(link) - saved.top, behavior: 'instant' })
}
