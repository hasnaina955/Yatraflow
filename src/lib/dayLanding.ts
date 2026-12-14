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
    window.removeEventListener('touchstart', cancel)
    window.removeEventListener('wheel', cancel)
    window.removeEventListener('keydown', cancel)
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
  window.addEventListener('touchstart', cancel, { passive: true })
  window.addEventListener('wheel', cancel, { passive: true })
  window.addEventListener('keydown', cancel)
  frame = requestAnimationFrame(measure)
  return cancel
}
