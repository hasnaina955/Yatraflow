import { useEffect, useState } from 'react'
import type { RoadFailureInfo } from '../lib/routing'

/**
 * True while a daily quota refusal's reset time has not passed yet.
 * Updates on a timer so Retry returns when the reset arrives (#1381).
 */
export function useRoadRetryBlocked(failure: RoadFailureInfo | undefined): boolean {
  const resetAt = failure?.reason === 'daily_quota' && failure.resetAt != null && Number.isFinite(failure.resetAt)
    ? failure.resetAt
    : null
  const [expiredAt, setExpiredAt] = useState<number | null>(null)
  useEffect(() => {
    if (resetAt == null) return
    const remaining = resetAt - Date.now()
    const timer = window.setTimeout(
      () => { setExpiredAt(resetAt) },
      remaining > 0 ? Math.min(remaining, 2_147_483_647) : 0,
    )
    return () => { window.clearTimeout(timer) }
  }, [resetAt])
  return resetAt != null && expiredAt !== resetAt
}
