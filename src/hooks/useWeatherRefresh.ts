import { useCallback, useEffect, useRef, useState } from 'react'

/** How often open forecasts are re-pulled so they never go stale on screen. */
export const WEATHER_REFRESH_MS = 5 * 60 * 1000

/**
 * Call the returned function once at the start of a forecast effect. Its
 * identity changes on a timer, focus, visibility or retry. Only that refresh
 * bypasses the cache. An unrelated change of date or place can use it again.
 */
export function useWeatherRefresh(retries = 0): () => boolean {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const bump = () => setTick(t => t + 1)
    const id = window.setInterval(bump, WEATHER_REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') bump() }
    window.addEventListener('focus', bump)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('focus', bump)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const version = tick + retries
  const consumed = useRef(0)
  return useCallback(() => {
    const force = consumed.current !== version
    consumed.current = version
    return force
  }, [version])
}
