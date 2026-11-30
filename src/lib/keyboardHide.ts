// ============ Keyboard-only hiding for visible-but-covered layers ============
//
// Setting `inert` blocks touch and mouse along with keyboard and screen readers.
// When a partial cover leaves a visible strip of map above a full phone sheet,
// we hide the map from keyboard and assistive tech only so touch panning and
// pin taps on the visible strip continue to work.

export const KEYBOARD_HIDE_SELECTOR =
  'button, a[href], input, select, textarea, summary, [tabindex], canvas'

export const KEYBOARD_HIDE_ATTR = 'data-yf-kb-tabindex'

const NO_TABINDEX = '__none__'

export interface KeyboardHideElement {
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
  hasAttribute(name: string): boolean
  querySelectorAll?(selector: string): Iterable<KeyboardHideElement>
  matches?(selector: string): boolean
}

export interface KeyboardHideObserver {
  observe(target: KeyboardHideElement, options: { childList: boolean; subtree: boolean }): void
  disconnect(): void
}

export type KeyboardHideObserverFactory = (
  onMutations: (mutations: Iterable<{ addedNodes: Iterable<KeyboardHideElement> }>) => void,
) => KeyboardHideObserver

/** Return whether an element should be moved out of the keyboard tab order. */
export function shouldHideElement(el: KeyboardHideElement): boolean {
  if (el.hasAttribute(KEYBOARD_HIDE_ATTR)) return false
  return el.getAttribute('tabindex') !== '-1'
}

/** Save an element's current tabindex (or absence) and set tabindex="-1". */
export function hideElementFromKeyboard(el: KeyboardHideElement): boolean {
  if (!shouldHideElement(el)) return false
  const prev = el.getAttribute('tabindex')
  el.setAttribute(KEYBOARD_HIDE_ATTR, prev === null ? NO_TABINDEX : prev)
  el.setAttribute('tabindex', '-1')
  return true
}

/** Restore an element's saved tabindex and remove the tracking attribute. */
export function restoreElementForKeyboard(el: KeyboardHideElement): void {
  if (!el.hasAttribute(KEYBOARD_HIDE_ATTR)) return
  const prev = el.getAttribute(KEYBOARD_HIDE_ATTR)
  if (prev === null || prev === NO_TABINDEX) {
    el.removeAttribute('tabindex')
  } else {
    el.setAttribute('tabindex', prev)
  }
  el.removeAttribute(KEYBOARD_HIDE_ATTR)
}

function isElementLike(node: unknown): node is KeyboardHideElement {
  if (!node || typeof node !== 'object') return false
  const candidate = node as Partial<KeyboardHideElement>
  return typeof candidate.matches === 'function' || typeof candidate.querySelectorAll === 'function'
}

/**
 * Hide `root` from screen readers and move all focusable descendants out of
 * the tab order, watching `root` for newly added elements until the returned
 * restore function runs.
 */
export function hideFromKeyboard(
  root: KeyboardHideElement,
  createObserver?: KeyboardHideObserverFactory,
): () => void {
  const hidden = new Set<KeyboardHideElement>()

  const hideMatches = (container: KeyboardHideElement, includeSelf: boolean) => {
    if (includeSelf && container.matches?.(KEYBOARD_HIDE_SELECTOR)) {
      if (hideElementFromKeyboard(container)) hidden.add(container)
    }
    for (const el of container.querySelectorAll?.(KEYBOARD_HIDE_SELECTOR) ?? []) {
      if (hideElementFromKeyboard(el)) hidden.add(el)
    }
  }

  root.setAttribute('aria-hidden', 'true')
  hideMatches(root, false)

  const factory: KeyboardHideObserverFactory | null = createObserver
    ?? (typeof MutationObserver !== 'undefined'
      ? onMutations => new MutationObserver(onMutations as unknown as MutationCallback) as unknown as KeyboardHideObserver
      : null)

  let observer: KeyboardHideObserver | null = null
  if (factory) {
    observer = factory(mutations => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (isElementLike(node)) hideMatches(node, true)
        }
      }
    })
    observer.observe(root, { childList: true, subtree: true })
  }

  return () => {
    observer?.disconnect()
    root.removeAttribute('aria-hidden')
    for (const el of hidden) {
      restoreElementForKeyboard(el)
    }
    for (const el of root.querySelectorAll?.(`[${KEYBOARD_HIDE_ATTR}]`) ?? []) {
      restoreElementForKeyboard(el)
    }
    hidden.clear()
  }
}
