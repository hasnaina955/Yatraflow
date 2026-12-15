import { afterEach, expect, it, vi } from 'vitest'
import { useWeatherRefresh, WEATHER_REFRESH_MS } from '../src/hooks/useWeatherRefresh'
import { clearWeatherCacheForTests, fetchDailyWeather } from '../src/lib/weather'

// Keep one instance of the refresh hook across timer, focus and retry updates.
const state = vi.hoisted(() => ({
  tick: 0,
  ref: { current: 0 },
  stop: null as (() => void) | null,
}))
vi.mock('react', () => ({
  useState: () => [state.tick, (update: (n: number) => number) => { state.tick = update(state.tick) }],
  useEffect: (effect: () => () => void) => { state.stop ??= effect() },
  useRef: () => state.ref,
  useCallback: (callback: () => boolean) => callback,
}))

afterEach(() => {
  state.stop?.()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  clearWeatherCacheForTests()
})

it('uses a forced forecast once per timer, focus, visible tab or retry', async () => {
  vi.useFakeTimers()
  const tab = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  vi.stubGlobal('document', tab)
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval, clearInterval }))
  const request = vi.fn(async () => Response.json({ daily: {} }))
  vi.stubGlobal('fetch', request)
  let retries = 0
  const read = (lat = 11) => {
    const force = useWeatherRefresh(retries)()
    return fetchDailyWeather(lat, 76, '2026-11-01', 1, { force })
  }
  await read()
  await read()
  expect(request).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(WEATHER_REFRESH_MS)
  await read()
  await read()
  expect(request).toHaveBeenCalledTimes(2)
  window.dispatchEvent(new Event('focus'))
  await read()
  await read()
  expect(request).toHaveBeenCalledTimes(3)
  tab.dispatchEvent(new Event('visibilitychange'))
  await read()
  await read()
  expect(request).toHaveBeenCalledTimes(4)
  retries++
  await read()
  await read()
  expect(request).toHaveBeenCalledTimes(5)
  await read(12)
  await read()
  expect(request).toHaveBeenCalledTimes(6)
})
