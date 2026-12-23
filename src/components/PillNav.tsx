// ============ PillNav — pill navs with a sliding active indicator ============
// One mechanic for every pill nav (top nav, workspace tab bar): an absolutely
// positioned "glider" pill slides behind the active item instead of each item
// painting its own background, so switching reads as one continuous motion.
// The glider is measured from the active item, re-measured when the row
// reflows or the webfont swaps in, and skips its transition on first paint so
// pages don't animate on load.
//
import { Children, isValidElement, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { pillScrollToReveal, railOverflow } from '../lib/railOverflow'
import { gliderBox } from '../lib/pillGeometry'
import { scrollBehavior } from '../lib/motion'

function pillChildrenKey(children: ReactNode): string {
  const parts: string[] = []
  const visit = (node: ReactNode) => {
    Children.forEach(node, child => {
      if (!isValidElement(child)) return
      const props = child.props as { 'data-pill-key'?: unknown; children?: ReactNode }
      if (props['data-pill-key'] !== undefined) {
        parts.push(`${child.key ?? ''}:${String(props['data-pill-key'])}`)
      } else if (props.children !== undefined) {
        visit(props.children)
      }
    })
  }
  visit(children)
  return parts.join('|')
}

export function PillNav({ activeKey, className, role = 'presentation', 'aria-label': ariaLabel, ink, children }: {
  activeKey: string
  className?: string
  /** the workspace tab bar keeps its tablist semantics; navs use 'navigation' */
  role?: 'presentation' | 'tablist' | 'group' | 'navigation'
  'aria-label'?: string
  /**
   * A second copy of the items, painted in the ink that reads ON the fill and
   * clipped to the fill's own box. Pass it when the fill is a different colour
   * from the rail behind it, so one ink cannot serve both surfaces.
   *
   * The copies are decoration: they carry no key, no handler and no semantics.
   * The real items keep the rail's ink at all times, so the label is legible
   * before the fill arrives, after it leaves, and under its leading edge.
   */
  ink?: ReactNode
  children: ReactNode
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const gliderRef = useRef<HTMLSpanElement>(null)
  const inkWinRef = useRef<HTMLSpanElement>(null)
  const inkRowRef = useRef<HTMLSpanElement>(null)
  const scrollTarget = useRef<number | null>(null)
  /** The last placed box in the rail.
      A ref, not state — it is read and written during layout, and none of it
      should cost a render. */
  const prevRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null)
  /** Distinguishes "the active key changed" (glide) from every other re-measure
      (snap) — the two arrive through the same effect. */
  const firstRunRef = useRef(true)
  const lastKeyRef = useRef<string | null>(null)

  const childrenKey = pillChildrenKey(children)
  useLayoutEffect(() => {
    const wrap = wrapRef.current
    const glider = gliderRef.current
    if (!wrap || !glider) return
    const inkWin = inkWinRef.current
    const inkRow = inkRowRef.current

    /**
     * The ink copies are laid out in the SAME flex row as the real items, so a
     * copy's own offset inside that row is identical to its item's. That is what
     * makes the mechanism exact: the row is offset by `origin - fill`, so a copy
     * lands at `origin + ownOffset` — its item's position — whatever the fill's
     * box is now. Only the clip window moves; the glyphs never do.
     *
     * `origin` is the first item's position, not the wrap's content origin: the
     * wrap may carry padding (the workspace rail carries `--space-3`), and the
     * row has to start where the items do.
     */
    const inkOrigin = { x: 0, y: 0 }
    const syncInkOrigin = () => {
      if (!inkRow) return
      const first = wrap.querySelector<HTMLElement>('[data-pill-key]')
      if (!first) return
      const box = wrap.getBoundingClientRect()
      const item = first.getBoundingClientRect()
      inkOrigin.x = item.left - box.left + wrap.scrollLeft - wrap.clientLeft
      inkOrigin.y = item.top - box.top + wrap.scrollTop - wrap.clientTop
    }

    const active = wrap.querySelector<HTMLElement>(`[data-pill-key="${CSS.escape(activeKey)}"]`)
    const reveal = (el: HTMLElement, animate: boolean) => {
      if (wrap.scrollWidth <= wrap.clientWidth) return
      const box = wrap.getBoundingClientRect()
      const item = el.getBoundingClientRect()
      const itemLeft = item.left - box.left + wrap.scrollLeft - wrap.clientLeft
      const itemRight = item.right - box.left + wrap.scrollLeft - wrap.clientLeft
      const next = pillScrollToReveal(
        wrap.scrollLeft,
        wrap.scrollWidth,
        wrap.clientWidth,
        itemLeft,
        itemRight,
        Number.parseFloat(getComputedStyle(wrap).getPropertyValue('--pill-edge-fade')) || 0,
      )
      if (Math.abs(next - wrap.scrollLeft) > 0.5) {
        const behavior = animate ? scrollBehavior() : 'instant'
        scrollTarget.current = behavior === 'smooth' ? next : null
        wrap.scrollTo({ left: next, behavior })
      } else if (scrollTarget.current !== null) {
        // A reversal can select a tab already in view while the previous
        // scroll still heads away from it. Stop that scroll at this frame.
        scrollTarget.current = null
        wrap.scrollTo({ left: next, behavior: 'instant' })
      }
    }

    const place = (animate: boolean) => {
      const el = wrap.querySelector<HTMLElement>(`[data-pill-key="${CSS.escape(activeKey)}"]`)
      if (!el) { glider.style.opacity = '0'; return }
      // getBoundingClientRect rather than offsetLeft/offsetWidth: those round to
      // whole pixels while flex and text layout are fractional, which leaves a
      // sub-pixel sliver at the pill's edge on fractional-DPR and zoomed
      // viewports.
      //
      // A rect difference is a VIEWPORT delta, but the glider's own box is
      // resolved in the wrap's padding box. So the conversion has to add back
      // the scroller's scroll offset (a horizontally scrolling .tabbar would
      // otherwise drag the glider along with it) and drop the wrap's border,
      // since the padding box starts inside it.
      const box = wrap.getBoundingClientRect()
      const item = el.getBoundingClientRect()
      // The glider follows the active item's border box, with no paint inset.
      // An inset here used to be a hardcoded `+4` / `-8`, invented for one
      // control shape and then applied to all fifteen: a 44px item got a 36px
      // fill, and inside the workspace rail (6px padding, 1px border) the fill
      // sat 11px in where the source has 7 — flat instead of concentric.
      // A nested capsule is concentric when its inset is the rail's padding
      // plus border, and the rail already carries both. See lib/pillGeometry.ts.
      const { x, y, w, h } = gliderBox(item, {
        left: box.left,
        top: box.top,
        scrollLeft: wrap.scrollLeft,
        scrollTop: wrap.scrollTop,
        clientLeft: wrap.clientLeft,
        clientTop: wrap.clientTop,
      })

      const prev = prevRef.current
      glider.style.opacity = '1'
      // A re-measure that found the same box has nothing to correct, and acting
      // on it would be worse than ignoring it: ResizeObserver fires once on
      // observe(), so an unguarded re-place here would animate a correction that
      // nobody asked for.
      if (!animate && prev && Math.abs(prev.x - x) < 0.25 && Math.abs(prev.y - y) < 0.25 &&
        Math.abs(prev.w - w) < 0.25 && Math.abs(prev.h - h) < 0.25) return

      // The glide animates the glider's own BOX - left/top/width/height together -
      // and NOT a transform. Resizing a rounded pill with `scaleX` stretches its
      // ends into ellipses; at a 76px -> 146px tab change that is a scaleX of
      // 1.93, and it read as the animation breaking rather than the pill gliding.
      // It is also not the layout cost it looks like: the glider is absolutely
      // positioned, so its own box cannot reflow its siblings - the work is this
      // one element's layout and paint, which is why the original animation was
      // cheap all along.
      // A non-glide write (first paint, or a correction) suppresses the
      // transition so it places instantly instead of animating into position.
      const canAnimate = animate && !!prev
      if (!canAnimate) glider.style.transition = 'none'
      glider.style.left = `${x}px`
      glider.style.top = `${y}px`
      glider.style.width = `${w}px`
      glider.style.height = `${h}px`

      // The ink WINDOW is the fill's box — the same four numbers, written in the
      // same pass — and the copy row inside it is offset by `origin - fill`, so
      // each copy lands on its own item. Only the window moves; the glyphs never
      // do. Both elements carry the same transition declaration, so the two
      // values are read on the same clock: two independently-timed elements were
      // measured 7.5px out of step on a 60ms reversal, which is exactly the
      // half-covered label this exists to avoid.
      if (inkWin && inkRow) {
        if (!canAnimate) { inkWin.style.transition = 'none'; inkRow.style.transition = 'none' }
        inkWin.style.left = `${x}px`
        inkWin.style.top = `${y}px`
        inkWin.style.width = `${w}px`
        inkWin.style.height = `${h}px`
        inkRow.style.left = `${inkOrigin.x - x}px`
        inkRow.style.top = `${inkOrigin.y - y}px`
      }
      if (!canAnimate) {
        // Commit the fill and its ink in one layout before restoring motion.
        void glider.offsetWidth
        glider.style.transition = ''
        if (inkWin && inkRow) {
          inkWin.style.transition = ''
          inkRow.style.transition = ''
        }
      }

      prevRef.current = { x, y, w, h }
    }

    // The rail can overflow at phone width, and it hides its scrollbar. So the
    // rail's own scroll position is published for CSS to paint the edge fade on
    // a side that still holds hidden tabs.
    const readOverflow = () => railOverflow(wrap.scrollLeft, wrap.scrollWidth, wrap.clientWidth)
    const paintOverflow = (state: ReturnType<typeof railOverflow>) => {
      if (wrap.dataset.overflow !== state) wrap.dataset.overflow = state
    }
    const syncOverflow = () => {
      if (scrollTarget.current !== null && Math.abs(wrap.scrollLeft - scrollTarget.current) <= 1) {
        scrollTarget.current = null
      }
      paintOverflow(readOverflow())
    }
    const measureWidth = () => `${wrap.clientWidth}:${wrap.scrollWidth}:${active?.offsetLeft}:${active?.offsetWidth}`
    const layout = (animate: boolean) => {
      const overflow = readOverflow()
      syncInkOrigin()
      place(animate)
      paintOverflow(overflow)
    }

    // Only a change of activeKey glides; the first paint and every later
    // re-measure snap.
    const keyChanged = lastKeyRef.current !== activeKey
    if (active && (firstRunRef.current || keyChanged)) reveal(active, !firstRunRef.current)
    layout(!firstRunRef.current && keyChanged)
    let width = ''
    firstRunRef.current = false
    lastKeyRef.current = activeKey

    // A pillbar can reflow with no viewport change, for example when a count
    // badge appears. Watch the rail and its items, and
    // re-measure once the webfont swaps in, because the first measurement can
    // run against fallback metrics. The font promise outlives this effect, so it
    // needs its own cancellation: without it a stale closure could write the
    // previous active key's geometry after the tab already changed.
    //
    // These are corrections, not switches, so they snap: gliding away from
    // wherever the row happened to be would read as a second, unasked-for
    // movement.
    let live = true
    const remeasure = () => { layout(false) }
    const revealAfterResize = () => {
      if (active) reveal(active, false)
      remeasure()
    }
    const revealFocused = (event: FocusEvent) => {
      const el = event.target
      // A pointer can land on a partially visible button. Moving it between
      // pointerdown and click loses the click when reduced motion is on.
      // Keyboard focus needs the reveal. Pointer selection reveals on change.
      if (el instanceof HTMLElement && el.parentElement === wrap && el.hasAttribute('data-pill-key') && el.matches(':focus-visible')) reveal(el, true)
    }
    let settleFrame = requestAnimationFrame(() => {
      settleFrame = requestAnimationFrame(() => { if (live) remeasure() })
    })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      const nextWidth = measureWidth()
      if (width && width !== nextWidth) {
        width = nextWidth
        revealAfterResize()
      } else {
        width = nextWidth
        remeasure()
      }
    })
    ro?.observe(wrap)
    if (ro) wrap.querySelectorAll('[data-pill-key]').forEach(item => ro.observe(item))
    if (document.fonts?.status === 'loading') {
      document.fonts.ready.then(() => {
        if (live) requestAnimationFrame(() => { if (live) revealAfterResize() })
      }).catch(() => {})
    }
    window.addEventListener('resize', revealAfterResize)
    // A sideways swipe is the common case, and it is the only one a resize
    // observer cannot see. The listener is passive: it never blocks the swipe.
    wrap.addEventListener('scroll', syncOverflow, { passive: true })
    wrap.addEventListener('focusin', revealFocused)
    return () => {
      live = false
      cancelAnimationFrame(settleFrame)
      ro?.disconnect()
      window.removeEventListener('resize', revealAfterResize)
      wrap.removeEventListener('scroll', syncOverflow)
      wrap.removeEventListener('focusin', revealFocused)
    }
  }, [activeKey, childrenKey])

  return (
    <div ref={wrapRef} className={`pill-nav ${className ?? ''}`} role={role} aria-label={ariaLabel}>
      <span ref={gliderRef} className="pill-glider" aria-hidden />
      {ink
        ? <span ref={inkWinRef} className="pill-ink" aria-hidden>
            <span ref={inkRowRef} className="pill-ink-row">{ink}</span>
          </span>
        : null}
      {children}
    </div>
  )
}
