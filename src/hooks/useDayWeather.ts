// ============ One trip day's forecast ============
// The chip and the day's cover both read this. `fetchDailyWeather` joins equal
// requests and keeps the answer, so two readers of one day make one request.
import { useEffect, useMemo, useState } from 'react'
import type { ItineraryDay } from '../data/types'
import { fetchDailyWeather, forecastAvailable, isoAddDays, weatherAnchor, type DayWeather } from '../lib/weather'
import { useWeatherRefresh } from './useWeatherRefresh'

export function useDayWeather(day: ItineraryDay, startDate: string): { weather: DayWeather | null; pending: boolean } {
  // The last answer, tagged with the place and the date it is for, so another
  // day's forecast never shows here.
  const [answer, setAnswer] = useState<{ key: string; weather: DayWeather | null } | null>(null)
  const date = isoAddDays(startDate, day.index)
  // #340: ask about THIS day's own anchor, and depend on the resolved
  // coordinates instead of suppressing exhaustive-deps. A moved stop or a new
  // city re-fetches, and a day with no anchor has no forecast at all rather
  // than another city's weather.
  const anchor = useMemo(() => weatherAnchor(day), [day])
  const lat = anchor?.lat
  const lng = anchor?.lng
  // Re-pull on the refresh cadence and whenever the tab regains focus, so the
  // day never shows a forecast that is hours stale.
  const takeRefresh = useWeatherRefresh()
  useEffect(() => {
    const force = takeRefresh()
    // Gate on THIS day's date, not the trip's start: a 15-day window that opens
    // on day 1 still leaves day 12 beyond the forecast, and Open-Meteo answers
    // that with a 400 rather than a forecast (#340).
    if (lat == null || lng == null || !forecastAvailable(date)) return
    let cancelled = false
    const asked = `${lat},${lng},${date}`
    fetchDailyWeather(lat, lng, date, 1, { force })
      .then(res => { if (!cancelled) setAnswer({ key: asked, weather: new Map(Object.entries(res)).get(date) ?? null }) })
      // A failed refresh keeps the forecast that is already on screen.
      .catch(() => { if (!cancelled) setAnswer(old => (old?.key === asked ? old : { key: asked, weather: null })) })
    return () => { cancelled = true }
  }, [lat, lng, date, takeRefresh])
  const key = lat != null && lng != null && forecastAvailable(date) ? `${lat},${lng},${date}` : null
  const settled = key != null && answer?.key === key
  return { weather: settled ? answer.weather : null, pending: key != null && !settled }
}
