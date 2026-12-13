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
  let stableFrames = 0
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
    stableFrames = settled ? stableFrames + 1 : 0
    lastTop = top
    lastHeight = rect.height
    if (stableFrames >= 3) {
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
