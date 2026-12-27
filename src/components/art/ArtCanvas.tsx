// ============ One canvas of drawn art ============
// Paints when it comes near the screen, then again only when the size, the
// theme or the picture changes. The art never moves by itself: motion comes
// from CSS on the finished canvas, so a still page costs nothing.
import { useEffect, useRef, useState } from 'react'

export interface ArtBox {
  /** Device pixels. */
  width: number
  height: number
  /** Device pixels for each CSS pixel. */
  scale: number
  /** Reads a CSS custom property from the canvas. */
  read: (name: string) => string
}

/** Grain reads the same above this density, and each step costs more pixels. */
const MAX_SCALE = 2
/** Paint before the canvas scrolls into view, so it never pops in. */
const NEAR_SCREEN = '240px 0px'

export function useNearScreen(ref: React.RefObject<Element | null>): boolean {
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const element = ref.current
    if (near || !element) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setNear(true)
    }, { rootMargin: NEAR_SCREEN })
    observer.observe(element)
    return () => { observer.disconnect() }
  }, [near, ref])
  return near
}

/** Counts the light and dark switches, so a paint effect can depend on them. */
function useThemeTick(): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const observer = new MutationObserver(() => { setTick(value => value + 1) })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => { observer.disconnect() }
  }, [])
  return tick
}

/**
 * `paint` must be stable (useCallback): a new function is a new picture.
 * The art is decoration. Words and values belong in the markup beside it.
 */
export function ArtCanvas({ paint, className }: {
  paint: (context: CanvasRenderingContext2D, box: ArtBox) => void
  className?: string
}) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const near = useNearScreen(ref)
  const theme = useThemeTick()
  const [size, setSize] = useState({ width: 0, height: 0 })

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const read = () => { setSize(old => (
      old.width === canvas.clientWidth && old.height === canvas.clientHeight
        ? old
        : { width: canvas.clientWidth, height: canvas.clientHeight }
    )) }
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(canvas)
    return () => { observer.disconnect() }
  }, [])

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !near || size.width === 0 || size.height === 0) return
    const scale = Math.min(MAX_SCALE, window.devicePixelRatio || 1)
    canvas.width = Math.round(size.width * scale)
    canvas.height = Math.round(size.height * scale)
    const context = canvas.getContext('2d')
    if (!context) return
    const style = getComputedStyle(canvas)
    paint(context, { width: canvas.width, height: canvas.height, scale, read: name => style.getPropertyValue(name).trim() })
  }, [paint, near, size, theme])

  return <canvas ref={ref} className={className} aria-hidden="true" />
}
