/** Let a new interaction take over from a pending day or stop jump. */
export function watchDayInteraction(cancel: () => void): () => void {
  const events = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const
  const onFocus = (event: FocusEvent) => {
    // A closing clip can return focus to its disclosure during this jump.
    if (event.target instanceof Element && event.target.closest('.day-section') && !event.target.matches('.day-collapse')) cancel()
  }
  const options = { passive: true, capture: true }
  for (const type of events) window.addEventListener(type, cancel, options)
  window.addEventListener('focusin', onFocus, options)
  return () => {
    for (const type of events) window.removeEventListener(type, cancel, options)
    window.removeEventListener('focusin', onFocus, options)
  }
}

/** A destination stays selected after scrollend. Only reader navigation
 * releases it. Enter and clicks on day controls leave selection alone. */
export function isReadingKey(key: string): boolean {
  return ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ', 'Tab'].includes(key)
}

/**
 * A day above the target can still be folding when navigation starts. Wait
 * for the position and height to settle. Near the end of the trip the page
 * may still be too short to scroll the next day up to the dock. Only
 * the last request can own focus. Manual scrolling cancels the pending jump.
 */
export function afterDayLayout(card: HTMLElement, land: () => void): () => void {
  let frame: number
  let lastTop = NaN
  let lastHeight = NaN
  const cancel = () => {
    cancelAnimationFrame(frame)
    stopWatching()
  }
  const measure = () => {
    if (!card.isConnected) return cancel()
    const rect = card.getBoundingClientRect()
    const top = rect.top + window.scrollY
    const settled = Math.abs(top - lastTop) < 0.5 && Math.abs(rect.height - lastHeight) < 0.5
    lastTop = top
    lastHeight = rect.height
    // Whole days now commit at their final height. Two matching samples
    // still catch late layout changes without waiting two more frames.
    if (settled) {
      cancel()
      land()
    } else {
      frame = requestAnimationFrame(measure)
    }
  }
  const stopWatching = watchDayInteraction(cancel)
  frame = requestAnimationFrame(measure)
  return cancel
}
