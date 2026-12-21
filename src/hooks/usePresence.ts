import { useEffect, useState } from 'react'
import { motionExitTiming, prefersReducedMotion } from '../lib/motion'

type MotionToken = '--motion-instant' | '--motion-fast' | '--motion-med' | '--motion-slow' | '--motion-slower'

/**
 * Keep a closing part mounted while its exit plays.
 *
 * `mounted` stays true from the close until the exit time ends, and `leaving`
 * is true in that window, so the part can wear an exit class. The time comes
 * from `durationToken` (default `--motion-med`), which is zero under reduced
 * motion.
 */
export function usePresence(open: boolean, durationToken: MotionToken = '--motion-med'): { mounted: boolean; leaving: boolean } {
  const [previous, setPrevious] = useState(open)
  const [leaving, setLeaving] = useState(false)
  // React's pattern for state that follows a prop: compare with the last render.
  if (open !== previous) {
    setPrevious(open)
    setLeaving(!open && !prefersReducedMotion() && motionExitTiming(durationToken).duration > 0)
  }
  useEffect(() => {
    if (!leaving) return
    const duration = prefersReducedMotion() ? 0 : motionExitTiming(durationToken).duration
    const timer = window.setTimeout(() => { setLeaving(false) }, duration)
    return () => { window.clearTimeout(timer) }
  }, [leaving, durationToken])
  return { mounted: open || leaving, leaving: !open && leaving }
}
