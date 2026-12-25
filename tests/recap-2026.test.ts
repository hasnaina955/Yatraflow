import { existsSync, readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

const path = (file: string) => new URL('../' + file, import.meta.url)
const read = (file: string) => readFileSync(path(file), 'utf8').replace(/\r\n/g, '\n')
const address = '/2026recap'
const root = 'public' + address
const html = read(root + '/index.html')
const script = read(root + '/recap.js')
const config = JSON.parse(read('vercel.json'))

describe('2026 travel recap', () => {
  it('plays the connected sample before city data loads and leaves open trips alone', () => {
    const start = script.indexOf('let demo =')
    expect(start).toBeGreaterThan(0)
    const result = runInNewContext(script.slice(0, start) + `
      const plan = planReel(state)
      const routes = plan.legs.map(leg => leg.stops.map(p => p.n))
      const scenes = plan.legs.map(leg => {
        const scene = sceneAt(leg.start + leg.span / 2, plan, false)
        const [x,y,scale] = scene.cam
        const homeInFrame = Math.abs(x-plan.home.p[0])*scale < 480 && Math.abs(y-plan.home.p[1])*scale < 850
        return [homeInFrame, scene.active.i, scene.active.loop]
      })
      const custom = planReel({...state, trips:parse('Mumbai > Goa\\nDelhi > Jaipur')})
      return {
        routes, scenes, world:plan.world, duration:plan.duration,
        via:plan.legs.filter(l=>l.roads).map(l=>l.roads[0].via),
        bends:custom.legs[0].roads[0].points.filter(p=>Math.abs(p[1])>.01).length,
        rail:routeArcs(plan.legs[1],p=>p).every(a=>a.cx===0&&a.cy===0),
        flight:routeArcs(plan.legs[2],p=>p).every(a=>Math.hypot(a.cx,a.cy)>0),
        total:Math.round(sceneAt(plan.duration, plan, false).done),
        customHome:custom.home, customStops:custom.legs.map(l => l.stops.length)
      }
    })()`, {
      document: { createElement: () => ({}), querySelectorAll: () => [] },
      Image: class {},
    })
    expect(result.routes).toEqual(
      ['Shirdi', 'Nagpur', 'Goa', 'Hampi', 'Chennai', 'Colombo', 'Kathmandu', 'Dubai', 'Bangkok']
        .map(city => ['Hyderabad', city, 'Hyderabad']),
    )
    expect(result.world).toBe(true)
    expect(result.total).toBe(19790)
    expect(result.duration).toBeCloseTo(38.1464)
    expect(result.via).toEqual(['Udgir', 'Raichur'])
    expect(result.bends).toBeGreaterThan(10)
    expect(result.rail).toBe(true)
    expect(result.flight).toBe(true)
    for (let i = 0; i < 9; i++) expect(result.scenes[i]).toEqual([true, i, true])
    expect(result.customHome).toBeNull()
    expect(result.customStops).toEqual([2, 2])
  })

  it('opens on South Asia and settles at home before the first trip', () => {
    const result = runInNewContext(script.slice(0, script.indexOf('let demo =')) + `
      const plan = planReel(state)
      const first = plan.legs[0]
      const frames = Array.from({length:Math.ceil(first.start*30)}, (_,i) => sceneAt(i/30, plan, false))
      const [x,y,scale] = frames[0].cam
      const region = [[62,25],[74,36],[97,28],[81,6]].map(globalMerc)
      return {
        inside:region.every(([a,b])=>Math.abs(a-x)*scale < 510 && Math.abs(b-y)*scale < 440),
        anchored:frames.every(s=>s.cam[0]===x && s.cam[1]===y && !s.active && !s.done),
        scales:frames.map(s=>s.cam[2]),
        atStart:sceneAt(first.start,plan,false).cam,
        target:first.cam,
        start:first.start
      }
    })()`, {
      document: { createElement: () => ({}), querySelectorAll: () => [] },
      Image: class {},
    })
    expect(result.start).toBe(3.85)
    expect(result.inside).toBe(true)
    expect(result.anchored).toBe(true)
    const scales: number[] = result.scales
    expect(scales.at(-1)).toBeGreaterThan(scales[0] * 3)
    expect(scales.slice(0, 8).every(s => s === scales[0])).toBe(true)
    expect(scales.slice(-10).every(s => s === result.target[2])).toBe(true)
    expect(result.atStart).toEqual(result.target)
    const steps = scales.slice(1).map((s, i) => Math.log(s / scales[i]))
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...steps)).toBeLessThan(0.05)
  })

  it('keeps the signature in the renderer and the distance label short', () => {
    expect(html).not.toContain('id="credit"')
    expect(script).not.toMatch(/state\.credit\b|straight[- ]line/i)
    expect(script).toContain("fillText('Made with'")
    expect(script).toMatch(/^\s*credit\(g, \d+,/m)
    expect(html).toContain('id="shuffle"')
    expect(html).toContain('id="undoStyle"')
  })

  it('draws the video credit with the same logo as public/brand', () => {
    const start = script.indexOf('const brand = {')
    const brand = runInNewContext(`(${script.slice(start + 'const brand = '.length, script.indexOf('// "Made with"', start))})`)
    for (const [file, colours] of [['primary', brand.light], ['reversed', brand.dark]] as const) {
      const svg = read(`public/brand/yatraflow-logo-${file}.svg`)
      const [tx, ty, scale] = brand.mark
      expect(svg).toContain(`viewBox="0 ${brand.top} ${brand.width.toFixed(1)} ${brand.height}"`)
      expect(svg).toContain(`translate(${tx} ${ty}) scale(${scale})`)
      brand.stems.forEach((d: string, i: number) => expect(svg).toContain(`d="${d}" fill="none" stroke="${colours[i]}"`))
      expect(svg).toContain(`r="5.5" fill="${colours[2]}"`)
      brand.words.forEach((d: string, i: number) =>
        expect(svg).toContain(`translate(${brand.shift} 0)" fill="${colours[3 + i]}" d="${d}"`),
      )
    }
  })

  it('wears the YatraFlow brand with the app token values', () => {
    const css = read(root + '/recap.css')
    const tokens = read('src/styles/tokens.css')
    const light = [...css.matchAll(/^ {2}(--pw-[a-z0-9-]+): (#[0-9a-f]{6});$/gm)]
    expect(light.length).toBeGreaterThan(15)
    // The first declaration in tokens.css is the light theme.
    const app = new Map<string, string>()
    for (const [, name, value] of tokens.matchAll(/(--pw-[a-z0-9-]+): (#[0-9a-fA-F]{6});/g)) {
      if (!app.has(name!)) app.set(name!, value!.toLowerCase())
    }
    for (const [, name, value] of light) {
      expect([name, app.get(name!)]).toEqual([name, value])
    }
    expect(html).toContain('src="/brand/yatraflow-logo-primary.svg"')
    expect(html).toContain('href="/favicon.svg"')
    for (const match of html.matchAll(/(?:href|src)="(\/(?:brand\/[^"]+|favicon\.svg))"/g)) {
      expect(existsSync(path('public' + match[1]))).toBe(true)
    }
  })

  it.each(['car', 'train', 'fly', 'bike'])('keeps the %s on a smooth path around a return stop', (mode) => {
    // Exercise the shipped functions. A projection that accepts only stops
    // fails if the vehicle uses terrain samples to set its heading.
    const math = script.slice(script.indexOf('const clamp ='), script.indexOf('const merc ='))
    const motion = script.slice(script.indexOf('function legTimes('), script.indexOf('const artPaths ='))
    const frames = runInNewContext(`${math}
      ${motion}
      const stops = [[10, 25], [610, 425], [10, 25]].map(p => ({p}))
      const roads = mode === 'car' || mode === 'bike'
        ? [roadProfile([78,17],[76,15]), roadProfile([76,15],[78,17])]
        : null
      const leg = {stops, mode, roads, loop: true, span: 3.39, km: [50, 50], times: legTimes([50, 50], 100)}
      const arcs = routeArcs(leg, p => {
        if (!stops.some(stop => stop.p === p)) throw Error('Unexpected terrain sample')
        return p
      })
      leg.turns = turnAngles(arcs)
      const sample = t => [...routePose(arcs, leg, t < .5 ? 0 : 1, t), travelled(leg, t), vehicleOpacity(leg, t)]
      const samples = Array.from({length: 69}, (_, i) => sample(i / 68))
      samples.push(sample(.5))
      samples
    `, { mode, roadTracks: {} }) as number[][]
    expect(frames.pop()).toEqual(frames[34])
    expect(frames[0]?.slice(0, 2)).toEqual([10, 25])
    expect(frames[34]?.slice(0, 2)).toEqual([610, 425])
    expect(frames.at(-1)?.slice(0, 2)).toEqual([10, 25])
    expect(frames.at(-1)?.[3]).toBe(100)
    if (mode !== 'fly') {
      expect(frames[34]?.[4]).toBe(0)
      expect(frames[33]?.slice(0, 2)).toEqual(frames[35]?.slice(0, 2))
    }
    for (const [index, frame] of frames.entries()) {
      if (index === 0) continue
      const prior = frames[index - 1]!
      const delta = frame[2]! - prior[2]!
      if (frame[4] && prior[4]) {
        expect(Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)))).toBeLessThan(0.27)
      }
      if (mode !== 'fly') {
        const forward = Math.cos(frame[2]!) * (frame[0]! - prior[0]!) + Math.sin(frame[2]!) * (frame[1]! - prior[1]!)
        expect(forward).toBeGreaterThanOrEqual(-0.00001)
      }
      expect(frame[3]).toBeGreaterThanOrEqual(prior[3]!)
    }
  })

  it('finds places the built-in lists do not have, and searches nothing else', async () => {
    const urls: string[] = []
    const town = (name: string, admin1: string, latitude: number, longitude: number) =>
      ({ name, admin1, country: 'India', country_code: 'IN', latitude, longitude })
    const fetch = async (url: string) => {
      urls.push(url)
      const q = new URL(url).searchParams
      const text = q.get('name') || q.get('gsrsearch')
      const towns = text === 'Gandikota' ? [town('Gandikota', 'Andhra Pradesh', 14.81, 78.28)]
        : text === 'Rampur' ? [town('Rampur', 'Uttar Pradesh', 28.8, 79.02), town('Rampur', 'Himachal Pradesh', 31.45, 77.63)]
        : []
      const pages = text === 'Gandikota'
        ? { 7: { index: 1, title: 'Gandikota', description: 'Village in India', coordinates: [{ lat: 14.815, lon: 78.285 }] } }
        : {}
      return { ok: true, json: async () => (url.includes('open-meteo') ? { results: towns } : { query: { pages } }) }
    }
    const result = await runInNewContext(script.slice(0, script.indexOf('let demo =')) + `
      return (async () => {
        await lookUp(['Hyderabad', 'Gandikota', 'Rampur'])
        const trip = makeTrip('Jan', '', ['Hyderabad', 'Gandikota'], 'car')
        const label = where(trip.stops[1])
        let choices = []
        try { makeTrip('Jan', '', ['Hyderabad', 'Rampur'], 'car') }
        catch (e) { choices = [...e.ambiguous.values()][0].map(where) }
        return { label, again: matchesFor(label).length, choices }
      })()
    })()`, {
      document: { createElement: () => ({}), querySelectorAll: () => [] },
      Image: class {},
      fetch, URL, URLSearchParams, AbortController, setTimeout, clearTimeout,
    })
    expect(result.label).toBe('Gandikota (Andhra Pradesh · India)')
    expect(result.again).toBe(1)
    expect(result.choices).toEqual(['Rampur (Uttar Pradesh · India)', 'Rampur (Himachal Pradesh · India)'])
    expect(urls.length).toBe(4)
    for (const url of urls) expect(url).toMatch(/^https:\/\/(geocoding-api\.open-meteo\.com|en\.wikipedia\.org)\//)
  })

  it('keeps the public document separate from the app shell', () => {
    expect(config.rewrites).toContainEqual({ source: address, destination: address + '/index.html' })
    expect(config.redirects).toContainEqual({ source: address + '/', destination: address, permanent: true })
    expect(read('public/sw.js')).toContain("'/2026recap', '/2026recap/', '/2026recap/index.html'")
    expect(html).toContain('https://www.yatraflow.in/2026recap')
    expect(html).not.toContain('name="yatraflow-shell"')
    expect(html).not.toContain('<script>')
    for (const match of html.matchAll(/(?:href|src)="(\/2026recap\/[^"]+)"/g)) {
      expect(existsSync(path('public' + match[1]))).toBe(true)
    }
    for (const file of ['earth.webp', 'atlas.webp', 'share.jpg', 'credits.html']) {
      expect(existsSync(path(root + '/' + file))).toBe(true)
    }
  })

  it('ships terrain heights and independent world city records for duplicate names', () => {
    expect(readFileSync(path(root + '/alt.bin')).length).toBe(544 * 576)
    const cities = gunzipSync(readFileSync(path(root + '/places.bin'))).toString('utf8').split('\n')
    const region = JSON.parse(cities.shift()!) as string[][]
    const matches = cities.filter(line => line.startsWith('Paris|')).map(line => line.split('|'))
    expect(matches.map(row => region[Number(row[1])][0])).toEqual(expect.arrayContaining(['FR', 'US']))
    const paris = matches.find(row => region[Number(row[1])][0] === 'FR')!
    expect(Number(paris[2]) / 10000).toBeCloseTo(48.85, 1)
    expect(Number(paris[3]) / 10000).toBeCloseTo(2.35, 1)
    expect(read(root + '/recap.js')).not.toMatch(/\/api\/google-maps|places\.googleapis|localStorage|supabase\.auth/)
  })
})
