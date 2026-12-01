// ============ Phone chrome: Variant B header, card drawer, account popover ============
import { useEffect, useRef, type MouseEvent, type RefObject } from 'react'
import {
  Bell, ChevronRight, CircleHelp, Compass, LogOut, Menu, MessageSquare, Moon,
  Plus, Settings, Sparkles, Sun, Tent, X,
} from 'lucide-react'
import type { PrivateUser } from '../data/types'
import { appLink } from '../lib/appLink'
import { feedbackHref } from '../lib/feedback'
import { CREATE_PATH } from '../lib/routes'

function PhoneAvatarCircle({ me, size }: { me: PrivateUser; size: number }) {
  if (me.profile.avatarUrl) {
    return <img className="avatar-circle" src={me.profile.avatarUrl} alt={me.profile.name} width={size} height={size} />
  }
  const initials = (me.profile.name || '?').split(' ').map((w: string) => w[0]).slice(0, 2).join('').toUpperCase()
  return <span className="avatar-circle" aria-hidden="true">{initials}</span>
}

/** Variant B slim 48px header for signed-in phone web. */
export function PhoneTopHeader({
  me,
  unread,
  drawerOpen,
  popoverOpen,
  onToggleDrawer,
  onTogglePopover,
  menuBtnRef,
  avatarBtnRef,
}: {
  me: PrivateUser
  unread: number
  drawerOpen: boolean
  popoverOpen: boolean
  onToggleDrawer: () => void
  onTogglePopover: () => void
  menuBtnRef: RefObject<HTMLButtonElement | null>
  avatarBtnRef: RefObject<HTMLButtonElement | null>
}) {
  const menuLabel = unread > 0 ? `Menu, ${unread} unread` : 'Menu'
  return (
    <div className="chrome-slim-bar">
      <button
        ref={menuBtnRef}
        type="button"
        className="slim-icon-btn"
        onClick={onToggleDrawer}
        aria-label={menuLabel}
        aria-expanded={drawerOpen}
        aria-controls="phone-drawer"
      >
        <Menu size={20} aria-hidden="true" />
        {unread > 0 && <span className="unread-dot" aria-hidden="true" />}
      </button>

      <a className="slim-brand" {...appLink('/')} aria-label="YatraFlow home">
        <span className="slim-brand-mark" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2.5C7.8 2.5 4.5 5.8 4.5 10c0 5.3 7.5 11.5 7.5 11.5S19.5 15.3 19.5 10c0-4.2-3.3-7.5-7.5-7.5z" />
            <circle cx="12" cy="10" r="2.7" />
          </svg>
        </span>
        <span>YatraFlow</span>
      </a>

      <button
        ref={avatarBtnRef}
        type="button"
        className={`slim-avatar-btn${popoverOpen ? ' is-active' : ''}`}
        onClick={onTogglePopover}
        aria-label="Account menu"
        aria-expanded={popoverOpen}
        aria-controls="phone-account-popover"
      >
        <PhoneAvatarCircle me={me} size={36} />
      </button>
    </div>
  )
}

/** Side menu card drawer for signed-in phone web. */
export function PhoneDrawer({
  open,
  route,
  me,
  unread,
  dark,
  onClose,
  onNavigate,
  onOpenNotifications,
  onToggleTheme,
  onLogout,
  returnFocusRef,
}: {
  open: boolean
  route: string
  me: PrivateUser
  unread: number
  dark: boolean
  onClose: () => void
  onNavigate: (to: string) => void
  onOpenNotifications: () => void
  onToggleTheme: (e: MouseEvent<HTMLButtonElement>) => void
  onLogout: () => void
  returnFocusRef: RefObject<HTMLButtonElement | null>
}) {
  const cardRef = useRef<HTMLElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  const skipFocusReturn = useRef(false)
  const path = route.split('?')[0]

  useEffect(() => {
    if (!open) {
      if (wasOpen.current && !skipFocusReturn.current) {
        returnFocusRef.current?.focus({ preventScroll: true })
      }
      wasOpen.current = false
      skipFocusReturn.current = false
      return
    }
    wasOpen.current = true
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus({ preventScroll: true })

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key === 'Tab' && cardRef.current) {
        const focusables = Array.from(
          cardRef.current.querySelectorAll<HTMLElement>(
            'button, [href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])',
          ),
        ).filter(el => !el.hasAttribute('disabled') && !el.closest('[inert]'))
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [open, onClose, returnFocusRef])

  const go = (to: string) => {
    onClose()
    onNavigate(to)
  }

  const tripsActive = path === '/trips' || path.startsWith('/trip/')

  return (
    <>
      <div
        className={`drawer-scrim${open ? ' is-open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        ref={cardRef}
        id="phone-drawer"
        className={`drawer-card${open ? ' is-open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Navigation menu"
        aria-hidden={!open}
        inert={!open ? true : undefined}
      >
        <div className="drawer-profile">
          <div className="drawer-avatar" aria-hidden="true">
            <PhoneAvatarCircle me={me} size={44} />
          </div>
          <div className="drawer-user-meta">
            <div className="drawer-user-name">{me.profile.name}</div>
            <div className="drawer-user-email">{me.email}</div>
            {me.profile.isCreator && (
              <span className="creator-chip">
                <Sparkles size={12} aria-hidden="true" />
                Creator
              </span>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label="Close menu"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="drawer-body">
          <div className="drawer-group">
            <div className="drawer-group-label">Plan</div>
            <button
              type="button"
              className={`drawer-item${tripsActive ? ' is-active' : ''}`}
              aria-current={tripsActive ? 'page' : undefined}
              onClick={() => go('/trips')}
            >
              <Tent size={20} aria-hidden="true" />
              <span>My trips</span>
            </button>
            <button
              type="button"
              className={`drawer-item${path === CREATE_PATH ? ' is-active' : ''}`}
              aria-current={path === CREATE_PATH ? 'page' : undefined}
              onClick={() => go(CREATE_PATH)}
            >
              <Plus size={20} aria-hidden="true" />
              <span>Plan a trip</span>
            </button>
            <button
              type="button"
              className={`drawer-item${path === '/explore' ? ' is-active' : ''}`}
              aria-current={path === '/explore' ? 'page' : undefined}
              onClick={() => go('/explore')}
            >
              <Compass size={20} aria-hidden="true" />
              <span>Explore</span>
            </button>
          </div>

          {me.profile.isCreator && (
            <div className="drawer-group">
              <div className="drawer-group-label">Creators</div>
              <button
                type="button"
                className={`drawer-item${path === '/creator-hub' ? ' is-active' : ''}`}
                aria-current={path === '/creator-hub' ? 'page' : undefined}
                onClick={() => go('/creator-hub')}
              >
                <Sparkles size={20} aria-hidden="true" />
                <span>Creator hub</span>
                <span className="drawer-item-trail">
                  <ChevronRight size={16} aria-hidden="true" />
                </span>
              </button>
            </div>
          )}

          <div className="drawer-group">
            <div className="drawer-group-label">Help</div>
            <button
              type="button"
              className={`drawer-item${path === '/faq' ? ' is-active' : ''}`}
              aria-current={path === '/faq' ? 'page' : undefined}
              onClick={() => go('/faq')}
            >
              <CircleHelp size={20} aria-hidden="true" />
              <span>FAQ</span>
            </button>
            <a className="drawer-item" href={feedbackHref()} onClick={onClose}>
              <MessageSquare size={20} aria-hidden="true" />
              <span>Send feedback</span>
            </a>
          </div>

          <div className="drawer-utility">
            <button
              type="button"
              className="drawer-item"
              onClick={() => {
                skipFocusReturn.current = true
                onOpenNotifications()
              }}
            >
              <Bell size={20} aria-hidden="true" />
              <span>Notifications</span>
              {unread > 0 && (
                <span className="drawer-item-trail">
                  <span className="count-pill" aria-label={`${unread} unread`}>
                    {unread > 99 ? '99+' : unread}
                  </span>
                </span>
              )}
            </button>
            <div className="drawer-utility-sep" />
            <button
              type="button"
              className="drawer-item"
              role="switch"
              aria-checked={dark}
              onClick={onToggleTheme}
            >
              {dark ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
              <span>Dark mode</span>
              <span className="drawer-item-trail" aria-hidden="true">
                <span className={`toggle-track${dark ? ' is-on' : ''}`}>
                  <span className="toggle-thumb" />
                </span>
              </span>
            </button>
          </div>
        </div>

        <div className="drawer-footer">
          <button type="button" className="logout-btn" onClick={onLogout}>
            <LogOut size={20} aria-hidden="true" />
            <span>Log out</span>
          </button>
          <span className="drawer-foot-mark">YatraFlow</span>
        </div>
      </aside>
    </>
  )
}

/** Compact account popover anchored under the top-right avatar on phone web. */
export function PhoneAccountPopover({
  open,
  me,
  onClose,
  onNavigate,
  onLogout,
  returnFocusRef,
}: {
  open: boolean
  me: PrivateUser
  onClose: () => void
  onNavigate: (to: string) => void
  onLogout: () => void
  returnFocusRef: RefObject<HTMLButtonElement | null>
}) {
  const popRef = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(false)

  useEffect(() => {
    if (!open) {
      if (wasOpen.current) returnFocusRef.current?.focus({ preventScroll: true })
      wasOpen.current = false
      return
    }
    wasOpen.current = true
    popRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [open, onClose, returnFocusRef])

  return (
    <>
      <div
        className={`popover-scrim${open ? ' is-open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={popRef}
        id="phone-account-popover"
        className={`profile-popover${open ? ' is-open' : ''}`}
        role="menu"
        aria-label="Account menu"
        aria-hidden={!open}
        inert={!open ? true : undefined}
      >
        <div className="popover-head">
          <div className="popover-name">{me.profile.name}</div>
          <div className="popover-email">{me.email}</div>
        </div>
        <button
          type="button"
          className="popover-item"
          role="menuitem"
          onClick={() => { onClose(); onNavigate('/profile') }}
        >
          <Settings size={18} aria-hidden="true" />
          <span>Profile &amp; settings</span>
        </button>
        <a className="popover-item" role="menuitem" href={feedbackHref()} onClick={onClose}>
          <MessageSquare size={18} aria-hidden="true" />
          <span>Send feedback</span>
        </a>
        <div className="popover-sep" />
        <button
          type="button"
          className="popover-item popover-item--risk"
          role="menuitem"
          onClick={() => { onClose(); onLogout() }}
        >
          <LogOut size={18} aria-hidden="true" />
          <span>Log out</span>
        </button>
      </div>
    </>
  )
}
