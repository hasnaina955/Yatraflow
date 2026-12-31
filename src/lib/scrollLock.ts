// Shared page scroll lock for modals, drawers, and sheets (#1401).
//
// `html { overflow-x: clip; }` stops `body` overflow from reaching the viewport.
// Lock `document.documentElement` so scrolling stops on every device.

export interface ScrollLockElement {
  clientWidth: number
  style: {
    overflow: string
    scrollbarGutter: string
    paddingRight: string
  }
}

export interface ScrollLockDocument<E extends ScrollLockElement = ScrollLockElement> {
  documentElement: E
}

export interface ScrollLockWindow<E extends ScrollLockElement = ScrollLockElement> {
  innerWidth: number
  getComputedStyle?: (el: E) => { paddingRight?: string }
}

interface SavedStyles {
  overflow: string
  scrollbarGutter: string
  paddingRight: string
  paddingChanged: boolean
}

interface LockState {
  active: Set<symbol>
  saved: SavedStyles | null
}

const lockStates = new WeakMap<object, LockState>()

function getState(doc: object): LockState {
  let state = lockStates.get(doc)
  if (!state) {
    state = { active: new Set<symbol>(), saved: null }
    lockStates.set(doc, state)
  }
  return state
}

function parsePx(value: string | undefined): number {
  if (!value) return 0
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/** Lock viewport scrolling on `<html>` until the returned function runs. */
export function lockPageScroll<E extends ScrollLockElement = HTMLElement>(
  doc: ScrollLockDocument<E> = document as unknown as ScrollLockDocument<E>,
  win: ScrollLockWindow<E> = window as unknown as ScrollLockWindow<E>,
): () => void {
  const html = doc.documentElement
  const state = getState(doc)
  const token = Symbol('scroll-lock')

  if (state.active.size === 0) {
    const scrollbarWidth = Math.max(0, win.innerWidth - html.clientWidth)
    const saved: SavedStyles = {
      overflow: html.style.overflow,
      scrollbarGutter: html.style.scrollbarGutter,
      paddingRight: html.style.paddingRight,
      paddingChanged: scrollbarWidth > 0,
    }
    const basePadding = scrollbarWidth > 0
      ? parsePx(win.getComputedStyle?.(html).paddingRight)
      : 0

    // Let the scrim span the full window while keeping the page width unchanged.
    html.style.overflow = 'hidden'
    html.style.scrollbarGutter = 'auto'
    if (saved.paddingChanged) {
      html.style.paddingRight = `${basePadding + scrollbarWidth}px`
    }
    state.saved = saved
  }

  state.active.add(token)

  return () => {
    if (!state.active.delete(token)) return
    if (state.active.size > 0 || !state.saved) return

    const saved = state.saved
    state.saved = null
    html.style.overflow = saved.overflow
    html.style.scrollbarGutter = saved.scrollbarGutter
    if (saved.paddingChanged) {
      html.style.paddingRight = saved.paddingRight
    }
  }
}

/** True while an overlay holds a lock or `<html>` sets `overflow: hidden`. */
export function isPageScrollLocked(
  doc: ScrollLockDocument = document,
): boolean {
  const state = lockStates.get(doc)
  return (state?.active.size ?? 0) > 0 || doc.documentElement.style.overflow === 'hidden'
}
