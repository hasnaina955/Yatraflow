// ============ Bottom navigation (native shell and phone web) ============
// The installed app's primary navigation. The website's floating pill
// (.nav-links) is hidden in the shell — a phone app navigates from a fixed
// bar at the thumb, not from a pill at the top of the screen — so these
// destinations are what the shell shows instead. Android grammar throughout:
// fixed bar above the gesture bar, equal columns, icon over an 11px label,
// 58px of tap height, the active destination tinted.
//
// Four destinations for everyone: Home, My trips, Explore and Profile. A
// creator reaches Creator hub from a row at the top of Profile, so the bottom
// bar stays five columns with the universal Add slot in the centre.
//
// Row 27a: App.tsx mounts it when showTabBar() says so (src/lib/phoneChrome.ts):
// signed in, in the native shell or on the website at phone width. Desktop web
// keeps the pill nav. Both skins step aside (`hide`) for the full-screen Map,
// a sheet or dialog, and the keyboard. It hides with opacity, transform and
// pointer-events only, never display or inert: a dialog that focused the Add
// button in the centre slot must be able to focus it again on close.
//
// #1064: the centre slot. Between My trips and Explore sits the universal Add
// control (UniversalAdd), passed in as `centre`. It is not a destination, so it
// stays out of navDestinations() and areaOf(); `data-centre` adds its column.
//
// It is NOT an overlay: it does not join App.tsx's registerAndroidBack
// overlay-close contract, because closing "nothing" is the right answer for
// a navigation bar — back should walk history, not hide the nav.

import { type ReactNode } from 'react'
import type { TabBarHide } from '../lib/phoneChrome'
import { Compass, House, Tent, User } from 'lucide-react'

export interface NavDestination {
  to: string
  label: string
  /** The full name, for the accessible label when the visible label is short. */
  title?: string
  Icon: typeof House
}

const HOME: NavDestination = { to: '/', label: 'Home', Icon: House }
const TRIPS: NavDestination = { to: '/trips', label: 'My trips', Icon: Tent }
const EXPLORE: NavDestination = { to: '/explore', label: 'Explore', Icon: Compass }
const PROFILE: NavDestination = { to: '/profile', label: 'Profile', Icon: User }

/** The ordered destinations for everyone: Profile always last. */
export function navDestinations(): NavDestination[] {
  return [HOME, TRIPS, EXPLORE, PROFILE]
}

/** Where the user is, for active-state purposes. */
export type Area = 'home' | 'trips' | 'explore' | 'profile' | null

/**
 * Map a hash route onto a destination. Query strings ride on the segment
 * (`/explore?style=beach`, App.tsx strips them the same way), so drop them
 * first. A trip workspace belongs to My trips — it is opened from that list
 * and back returns there; `/creator-hub` is reached from Profile, so it lights
 * Profile; every other route (/new, /creator/:id, /admin, /pub/:slug, …)
 * lights nothing, which is honest: the nav has no such tab.
 */
export function areaOf(route: string): Area {
  const path = route.split('?')[0]
  if (path === '/') return 'home'
  if (path === '/trips' || path.startsWith('/trip/')) return 'trips'
  if (path === '/explore') return 'explore'
  if (path === '/profile' || path === '/creator-hub') return 'profile'
  return null
}

export function badgeText(unread: number): string | null {
  if (!Number.isFinite(unread) || unread <= 0) return null
  return unread > 9 ? '9+' : String(Math.floor(unread))
}

export function BottomNav({ route, onNavigate, unread = 0, centre, web = false, hide = null, noFade = false }: {
  route: string
  onNavigate: (r: string) => void
  unread?: number
  /** The universal Add control, detached on the right of the split pill. */
  centre?: ReactNode
  /** The website skin (row 27a): the bar can step aside, see `hide`. */
  web?: boolean
  /** Why the bar is out of the way (map, overlay or keyboard), or null when it
   *  shows. Both skins step aside: the native shell bar too (row 27a). */
  hide?: TabBarHide
  /** Omit the top paper fade on Map and full-bleed cover or hero pages. */
  noFade?: boolean
}) {
  void unread
  const current = areaOf(route)
  const items = navDestinations()
  const activeIdx = items.findIndex(({ to }) => current === areaOf(to))
  return (
    <nav
      className="bottom-nav bar-opt3-wrap"
      role="navigation"
      aria-label="Primary"
      data-web={web ? 'true' : undefined}
      data-hide={hide ? hide : undefined}
      data-no-fade={noFade ? 'true' : undefined}
      aria-hidden={hide ? true : undefined}
    >
      <div className="bar-opt3-pill">
        <div
          className="bar-opt3-glider"
          aria-hidden="true"
          style={activeIdx >= 0 ? { transform: `translateX(${activeIdx * 100}%)`, opacity: 1 } : { opacity: 0 }}
        />
        {items.map(({ to, label, title, Icon }) => {
          // areaOf() never returns null for a destination, so a null `current`
          // (any route the nav does not own) leaves every item unlit.
          const active = current === areaOf(to)
          return (
            <button
              key={to}
              type="button"
              className={`bottom-nav-item bar-opt3-tab${active ? ' active is-active' : ''}`}
              aria-current={active ? 'page' : undefined}
              tabIndex={hide ? -1 : undefined}
              aria-label={title}
              onClick={() => onNavigate(to)}
            >
              <span className="bottom-nav-icon"><Icon size={20} aria-hidden /></span>
              <span className="bottom-nav-label">{label}</span>
            </button>
          )
        })}
      </div>
      {centre}
    </nav>
  )
}
