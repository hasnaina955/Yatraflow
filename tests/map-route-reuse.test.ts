import { describe, expect, it, vi } from 'vitest'
import { createDayRoadSlicer } from '../src/lib/mapStyles/routeTreatment'
import type { MapRouteProps } from '../src/components/mapcn/map'

// Replay MapRoute's refs and effects across commits in the node test runner.
// A style reload, a paint change, and a new route have different upload costs.
const { map, hooks, setData } = vi.hoisted(() => {
  const setData = vi.fn()
  const map = {
    style: {} as object | undefined,
    addSource: vi.fn(), removeSource: vi.fn(), getSource: () => ({ setData }),
    addLayer: vi.fn(), getLayer: () => true, moveLayer: vi.fn(), removeLayer: vi.fn(),
    setPaintProperty: vi.fn(), addImage: vi.fn(), removeImage: vi.fn(),
    // MapLibre's hasImage reads this.style.getImage, so it throws after map.remove().
    hasImage(this: { style?: object }) { if (!this.style) throw new TypeError("Cannot read properties of undefined (reading 'getImage')"); return true },
  }
  const hooks = {
    ready: true, ref: 0, effect: 0,
    refs: [] as { current: unknown }[],
    effects: [] as { deps: unknown[]; clean?: () => void }[],
  }
  return { map, hooks, setData }
})

vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useContext: () => ({ map, isLoaded: hooks.ready }),
  useId: () => 'day',
  useRef: (current: unknown) => hooks.refs[hooks.ref++] ??= { current },
  useEffect(effect: () => (() => void) | undefined, deps: unknown[]) {
    const i = hooks.effect++
    const old = hooks.effects[i]
    if (old && deps.every((dep, k) => Object.is(dep, old.deps[k]))) return
    old?.clean?.()
    hooks.effects[i] = { deps, clean: effect() }
  },
}))

import { MapRoute } from '../src/components/mapcn/map'
import { DayRouteLayers } from '../src/components/map/DayRouteLayers'

const road: [number, number][] = [[76, 10], [76.1, 10], [76.2, 10], [76.3, 10], [76.4, 10]]
const rides = {
  '1': [{ lat: 10, lng: 76 }, { lat: 10, lng: 76.2 }],
  '2': [{ lat: 10, lng: 76.2 }, { lat: 10, lng: 76.4 }],
}

describe('measured all-days route', () => {
  it('retains each day until its endpoints, road or segment limit change', () => {
    const cut = createDayRoadSlicer(road)
    const first = cut(rides, 1)
    const edited = structuredClone(rides)
    const selected = cut(edited, 2)
    expect(selected[0].coordinates).toBe(first[1].coordinates)
    expect(selected[1].coordinates).toBe(first[0].coordinates)
    expect(selected[1].selected).toBe(true)
    edited['1'][0].lng = 76.1
    const changed = cut(edited, 2)
    expect(changed[0].coordinates).toEqual(road.slice(1, 3))
    expect(changed[1].coordinates).toBe(selected[1].coordinates)
    expect(createDayRoadSlicer(road, 1)(rides, 2)).toEqual([])
    expect(createDayRoadSlicer(road, Infinity)(rides, 2)).toHaveLength(2)
  })

  it('uploads once, reuses the source across camera and selection changes, then updates a reroute', () => {
    const cut = createDayRoadSlicer(road)
    function render(selected: number, slice = cut) {
      const rows = DayRouteLayers({ slices: slice(rides, selected), dark: false, colorFor: () => '#333' })
      const line = rows.props.children.find((el: { props: MapRouteProps }) => el.props.id === 'yf-all-day-1')
      hooks.ref = hooks.effect = 0
      MapRoute(line.props)
    }
    render(1)
    expect(map.addSource).toHaveBeenCalledTimes(1)
    expect(map.addSource.mock.calls[0][1].data.geometry.coordinates).toEqual(road.slice(0, 3))
    expect(map.addLayer.mock.calls.map(([layer]) => layer.source)).toEqual(Array(3).fill('route-source-yf-all-day-1'))
    for (let i = 0; i < 20; i++) render(1)
    expect(map.addImage).toHaveBeenCalledTimes(1)
    render(2)
    expect(map.removeImage).toHaveBeenCalledTimes(1)
    render(1)
    render(1, createDayRoadSlicer(structuredClone(road)))
    expect(map.addSource).toHaveBeenCalledTimes(1)
    expect(setData).not.toHaveBeenCalled()
    const reroute = structuredClone(road)
    reroute[1][1] += 0.03 // same start and end
    const next = createDayRoadSlicer(reroute)
    render(1, next)
    expect(setData).toHaveBeenCalledTimes(1)
    expect(setData.mock.calls[0][0].geometry.coordinates).toEqual(reroute.slice(0, 3))
    hooks.ready = false
    render(1, next)
    expect(map.removeSource).toHaveBeenCalledTimes(1)
    hooks.ready = true
    render(1, next)
    expect(map.addSource).toHaveBeenCalledTimes(2)
    expect(map.addSource.mock.calls[1][1].data.geometry.coordinates).toEqual(reroute.slice(0, 3))
    expect(setData).toHaveBeenCalledTimes(1)
  })

  it('unmounts a decorated route after the parent map was removed', () => {
    const slices = createDayRoadSlicer(road)(rides, 1)
    const rows = DayRouteLayers({ slices, dark: true, colorFor: () => '#333' })
    const line = rows.props.children.find((el: { props: MapRouteProps }) => el.props.id === 'yf-all-day-1')
    hooks.ready = true
    hooks.ref = hooks.effect = 0
    hooks.refs = []
    hooks.effects = []
    MapRoute(line.props)
    // The parent Map's cleanup runs first and calls map.remove(), which clears the style.
    const style = map.style
    map.style = undefined
    try {
      expect(() => { for (const effect of hooks.effects) effect.clean?.() }).not.toThrow()
    } finally {
      map.style = style
    }
  })

  it('swallows a throwing decorate teardown once and does not run it again', () => {
    const teardown = vi.fn(() => { throw new Error('gone') })
    hooks.ready = true
    hooks.ref = hooks.effect = 0
    hooks.refs = []
    hooks.effects = []
    MapRoute({ id: 'x', coordinates: road, decorate: () => teardown, interactive: false })
    expect(() => { for (const effect of hooks.effects) effect.clean?.() }).not.toThrow()
    expect(teardown).toHaveBeenCalledTimes(1)
  })
})
