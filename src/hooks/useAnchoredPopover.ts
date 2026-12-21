import { useEffect, useLayoutEffect, useRef } from 'react'

interface PopoverSize {
  minWidth: number
  maxWidth?: number
  maxHeight?: number
  align?: 'start' | 'end'
  /** Keep the top-layer popup positioned while its exit animation runs. */
  leaving?: boolean
}

/** Anchor a manual popover to the first button in its wrapper. */
export function useAnchoredPopover<T extends HTMLElement>(
  shown: boolean,
  setOpen: (open: boolean) => void,
  { minWidth, maxWidth = Infinity, maxHeight = Infinity, align = 'start', leaving = false }: PopoverSize,
) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const popupRef = useRef<T>(null)
  const mounted = shown || leaving

  useEffect(() => {
    if (!shown) return
    function dismiss(event: Event) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('focusin', dismiss)
    }
  }, [shown, setOpen])

  // The top layer keeps the popup inside the dialog DOM and above clipped cards.
  // Older web views keep the inline popup.
  useLayoutEffect(() => {
    const menu = popupRef.current
    const trigger = wrapRef.current?.querySelector('button')
    if (!mounted || !menu || !trigger || typeof menu.showPopover !== 'function') return
    if (!menu.matches(':popover-open')) menu.showPopover()
    const viewport = window.visualViewport
    const place = () => {
      const box = trigger.getBoundingClientRect()
      const left = viewport?.offsetLeft ?? 0
      const top = viewport?.offsetTop ?? 0
      const bottom = top + (viewport?.height ?? window.innerHeight)
      const right = left + (viewport?.width ?? document.documentElement.clientWidth)
      if (box.bottom <= top || box.top >= bottom || !box.width) {
        setOpen(false)
        return
      }
      const width = Math.min(Math.max(box.width, minWidth), maxWidth, right - left - 24)
      menu.style.width = width + 'px'
      const anchor = align === 'end' ? box.right - width : box.left
      menu.style.left = Math.max(left + 12, Math.min(anchor, right - width - 12)) + 'px'
      const below = bottom - box.bottom - 18
      const above = box.top - top - 18
      const up = below < Math.min(maxHeight, menu.scrollHeight + 2) && above > below
      menu.style.maxHeight = Math.max(0, Math.min(maxHeight, up ? above : below)) + 'px'
      menu.style.top = (up ? box.top - 6 - menu.offsetHeight : box.bottom + 6) + 'px'
    }
    place()
    const onScroll = (event: Event) => { if (event.target !== menu) place() }
    const observer = new ResizeObserver(place)
    observer.observe(trigger)
    observer.observe(menu)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', place)
    viewport?.addEventListener('resize', place)
    viewport?.addEventListener('scroll', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', place)
      viewport?.removeEventListener('resize', place)
      viewport?.removeEventListener('scroll', place)
      if (menu.isConnected) menu.hidePopover()
    }
  }, [mounted, setOpen, minWidth, maxWidth, maxHeight, align])

  return { wrapRef, popupRef }
}
