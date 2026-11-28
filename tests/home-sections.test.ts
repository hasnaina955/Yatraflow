// Native Home rows 27c, 27d and 27e: the Upcoming/Earlier split, the "Bought
// from" label and the route cards. All three are pure rules, so they run here
// in node. The last block pins what the components must not do.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { capHomeSections, splitHomeTrips } from '../src/lib/homeSections'
import { boughtFromLabel, forkedPubIds } from '../src/lib/homeProvenance'
import {
  TRIP_TEMPLATES, createPanelKey, queryWithoutTemplate, templateFromQuery, templateFromRange, templateHref, templateRouteCards,
} from '../src/lib/tripTemplates'

// Noon on Sat 28 Nov 2026, local time: the same clock the app's own date rule reads.
const NOW = new Date(2026, 10, 28, 12, 0, 0)
const trip = (name: string, startDate: string, endDate: string, updatedAt = 0) => ({ name, startDate, endDate, updatedAt })
const names = (rows: { name: string }[]) => rows.map(r => r.name)

describe('splitHomeTrips (27c)', () => {
  it('puts a trip that starts today in Upcoming: today is the boundary', () => {
    const out = splitHomeTrips([trip('today', '2026-11-28', '2026-11-30')], NOW)
    expect(names(out.upcoming)).toEqual(['today'])
    expect(out.earlier).toEqual([])
  })

  it('keeps a trip that ends today in Upcoming, and moves it to Earlier the day after', () => {
    const t = trip('ends-today', '2026-11-25', '2026-11-28')
    expect(names(splitHomeTrips([t], NOW).upcoming)).toEqual(['ends-today'])
    expect(names(splitHomeTrips([t], new Date(2026, 10, 29, 0, 5)).earlier)).toEqual(['ends-today'])
  })

  it('treats a trip that ended yesterday as Earlier', () => {
    const out = splitHomeTrips([trip('yesterday', '2026-11-25', '2026-11-27')], NOW)
    expect(names(out.earlier)).toEqual(['yesterday'])
    expect(out.upcoming).toEqual([])
  })

  it('puts a live trip first in Upcoming, then later starts nearest first', () => {
    const out = splitHomeTrips([
      trip('december', '2026-12-20', '2026-12-25'),
      trip('live', '2026-11-26', '2026-11-30'),
      trip('next-week', '2026-12-03', '2026-12-05'),
    ], NOW)
    expect(names(out.upcoming)).toEqual(['live', 'next-week', 'december'])
  })

  it('orders Earlier by end date, newest first', () => {
    const out = splitHomeTrips([
      trip('old', '2026-01-02', '2026-01-09'),
      trip('recent', '2026-11-01', '2026-11-10'),
      trip('middle', '2026-06-01', '2026-06-04'),
    ], NOW)
    expect(names(out.earlier)).toEqual(['recent', 'middle', 'old'])
  })

  it('uses the start date as the end when a trip has no end date', () => {
    expect(names(splitHomeTrips([trip('one-day-today', '2026-11-28', '')], NOW).upcoming)).toEqual(['one-day-today'])
    expect(names(splitHomeTrips([trip('one-day-past', '2026-11-20', '')], NOW).earlier)).toEqual(['one-day-past'])
  })

  it('puts a trip with no dates in Earlier, after the ended trips, most recently edited first', () => {
    const out = splitHomeTrips([
      trip('draft-old', '', '', 10),
      trip('ended', '2026-11-01', '2026-11-05', 1),
      trip('draft-new', '', '', 99),
    ], NOW)
    expect(names(out.earlier)).toEqual(['ended', 'draft-new', 'draft-old'])
    expect(out.upcoming).toEqual([])
  })

  it('treats a date that is not a real calendar day as no date', () => {
    const out = splitHomeTrips([trip('bad-day', '2026-02-31', '2026-03-02'), trip('junk', 'soon', 'later')], NOW)
    expect(out.upcoming).toEqual([])
    expect(names(out.earlier).sort()).toEqual(['bad-day', 'junk'])
  })

  it('breaks a tie on the same dates by the most recent edit', () => {
    const out = splitHomeTrips([trip('a', '2026-12-01', '2026-12-03', 1), trip('b', '2026-12-01', '2026-12-03', 2)], NOW)
    expect(names(out.upcoming)).toEqual(['b', 'a'])
  })

  it('does not change the list it is given', () => {
    const input = [trip('b', '2026-12-09', '2026-12-10'), trip('a', '2026-12-01', '2026-12-02')]
    splitHomeTrips(input, NOW)
    expect(names(input)).toEqual(['b', 'a'])
  })

  it('returns two empty sections for no trips: that is the empty Home, not an error', () => {
    expect(splitHomeTrips([], NOW)).toEqual({ upcoming: [], earlier: [] })
  })
})

describe('capHomeSections (27c)', () => {
  const sections = { upcoming: ['u1', 'u2', 'u3'], earlier: ['e1', 'e2', 'e3'] }
  it('fills Upcoming first, then Earlier, and counts the rows it cut', () => {
    expect(capHomeSections(sections, 4)).toEqual({ upcoming: ['u1', 'u2', 'u3'], earlier: ['e1'], hidden: 2 })
    expect(capHomeSections(sections, 2)).toEqual({ upcoming: ['u1', 'u2'], earlier: [], hidden: 4 })
  })
  it('cuts nothing when every row fits', () => {
    expect(capHomeSections(sections, 6).hidden).toBe(0)
    expect(capHomeSections(sections, 60).earlier).toEqual(['e1', 'e2', 'e3'])
  })
  it('treats a zero or negative limit as no room, never as a negative slice', () => {
    expect(capHomeSections(sections, 0)).toEqual({ upcoming: [], earlier: [], hidden: 6 })
    expect(capHomeSections(sections, -3).hidden).toBe(6)
  })
})

describe('boughtFromLabel (27d)', () => {
  const forked = { creationKind: 'forked' as const, sourcePubId: 'pub_a' }
  const pubs = [{ id: 'pub_a', creatorId: 'u_creator' }, { id: 'pub_free', creatorId: 'u_creator' }]
  const users = [{ id: 'u_creator', profile: { name: 'Jyothi Rao' } }] as never[]
  const owned = [{ pubId: 'pub_a' }]

  it('names the creator by first name for a fork of a plan this user bought', () => {
    expect(boughtFromLabel(forked, owned, pubs, users)).toBe('Bought from Jyothi')
  })
  it('gives no label for a fork with no entitlement: a free plan, or a refunded one', () => {
    expect(boughtFromLabel(forked, [], pubs, users)).toBeNull()
    expect(boughtFromLabel({ creationKind: 'forked', sourcePubId: 'pub_free' }, owned, pubs, users)).toBeNull()
  })
  it('gives no label for a trip that was not forked, even with an entitlement for the id', () => {
    expect(boughtFromLabel({ creationKind: 'copied', sourcePubId: 'pub_a' }, owned, pubs, users)).toBeNull()
    expect(boughtFromLabel({ creationKind: 'created' }, owned, pubs, users)).toBeNull()
    expect(boughtFromLabel({}, owned, pubs, users)).toBeNull()
  })
  it('gives no label when the publication is not in the cache', () => {
    expect(boughtFromLabel(forked, owned, [], users)).toBeNull()
  })
  it('gives no label when the creator name is missing or blank: no label with a blank in it', () => {
    expect(boughtFromLabel(forked, owned, pubs, [])).toBeNull()
    expect(boughtFromLabel(forked, owned, pubs, [{ id: 'u_creator', profile: { name: '   ' } }] as never[])).toBeNull()
  })
  it('uses the whole name when it is one word', () => {
    expect(boughtFromLabel(forked, owned, pubs, [{ id: 'u_creator', profile: { name: 'Jyothi' } }] as never[])).toBe('Bought from Jyothi')
  })
})

describe('forkedPubIds (27d)', () => {
  it('lists each forked source once, sorted, and ignores every other trip', () => {
    expect(forkedPubIds([
      { creationKind: 'forked', sourcePubId: 'pub_b' },
      { creationKind: 'forked', sourcePubId: 'pub_a' },
      { creationKind: 'forked', sourcePubId: 'pub_b' },
      { creationKind: 'forked' },
      { creationKind: 'copied', sourcePubId: 'pub_c' },
      {},
    ])).toEqual(['pub_a', 'pub_b'])
  })
  it('is empty when no trip was forked, so the page makes no read', () => {
    expect(forkedPubIds([{ creationKind: 'created' }, {}])).toEqual([])
    expect(forkedPubIds([])).toEqual([])
  })
})

describe('route cards (27e)', () => {
  const cards = templateRouteCards()

  it('makes one card per create-form template, with no route of its own', () => {
    expect(cards.map(c => c.id)).toEqual(TRIP_TEMPLATES.map(t => t.id))
  })
  it('builds each title from the template stops, city names only', () => {
    expect(cards.find(c => c.id === 'kerala-backwaters')?.title).toBe('Kochi → Munnar → Alleppey')
    expect(cards.find(c => c.id === 'goa-weekend')?.title).toBe('Panaji → Palolem → Gokarna')
  })
  it('takes the figure from the engine: the low end of the template band, never typed', () => {
    for (const card of cards) {
      const t = TRIP_TEMPLATES.find(x => x.id === card.id)!
      const { low } = templateFromRange(t)
      expect(low).toBeGreaterThan(0)
      expect(card.meta).toContain(`${t.prefill.days} days`)
      expect(card.meta).toMatch(/~₹[\d.]+[kL]?\/person$/)
    }
  })
  it('leaves the figure out when the engine has none', () => {
    const unpriced = { ...TRIP_TEMPLATES[0], prefill: { ...TRIP_TEMPLATES[0].prefill, startLocation: 'Nowhere, Void', destinations: ['Also Nowhere, Void'] } }
    const [card] = templateRouteCards([unpriced])
    expect(card.meta).not.toMatch(/₹/)
    expect(card.meta).toContain('days')
  })
  it('opens the create form with the template id only', () => {
    for (const card of cards) expect(card.href).toBe(templateHref(card.id))
    expect(templateHref('kerala-backwaters')).toBe('/new?template=kerala-backwaters')
  })
})

describe('template query (27e)', () => {
  it('finds a known template from a URLSearchParams or a string', () => {
    expect(templateFromQuery(new URLSearchParams('template=goa-weekend'))?.id).toBe('goa-weekend')
    expect(templateFromQuery('?x=1&template=goa-weekend'.slice(1))?.id).toBe('goa-weekend')
  })
  it('refuses an unknown id, an empty value and no key', () => {
    expect(templateFromQuery('template=made-up')).toBeNull()
    expect(templateFromQuery('template=')).toBeNull()
    expect(templateFromQuery('step=when')).toBeNull()
    expect(templateFromQuery('')).toBeNull()
  })
  it('does not trust a key that only looks like a template id', () => {
    expect(templateFromQuery('template=GOA-WEEKEND')).toBeNull()
    expect(templateFromQuery('template=goa-weekend%00')).toBeNull()
    expect(templateFromQuery('template=__proto__')).toBeNull()
  })
  it('drops only the template key, so the step and the share ref stay', () => {
    expect(queryWithoutTemplate('template=goa-weekend&step=when&ref=x')).toBe('step=when&ref=x')
    expect(queryWithoutTemplate(new URLSearchParams('template=goa-weekend'))).toBe('')
    expect(queryWithoutTemplate('')).toBe('')
  })
})

describe('the Home parts stay read-only', () => {
  const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
  const route = read('src/components/home/StartFromRoute.tsx')
  const bought = read('src/components/home/useBoughtFrom.ts')
  const home = read('src/pages/NativeHome.tsx')

  it('the route card only navigates: no store, database or network call', () => {
    expect(route).not.toMatch(/supabase|fetch\(|store\/store|\.insert\(|\.update\(|\.upsert\(|\.delete\(|\.rpc\(/)
  })
  it('the bought-from hook reads entitlements with one SELECT helper and writes nothing', () => {
    expect(bought).toMatch(/fetchMyEntitlements/)
    expect(bought).not.toMatch(/supabase|\.insert\(|\.update\(|\.upsert\(|\.delete\(|\.rpc\(/)
  })
  it('Home reads the entitlements only through the forked-trip key, and shows the route card only on a ready, empty read', () => {
    expect(bought).toMatch(/if \(!meId \|\| !key\) return/)
    expect(home).toMatch(/trips\.length === 0 && tripsRead === 'ready' && !retrying && createFunnelOn\('templates'\)/)
  })
})

describe('createPanelKey (27e: the form stays mounted after a template arrival)', () => {
  // Capy on #1083: replaceRoute clears ?template= without telling App, so the
  // first Next went /new?template=x -> /new?step=when and remounted the form.
  it('gives the arrival and every guided step the same page key', () => {
    const arrival = createPanelKey('/new?template=goa-weekend', true)
    expect(arrival).toBe('/new')
    expect(createPanelKey('/new?step=when', true)).toBe(arrival)
    expect(createPanelKey('/new?step=crew', true)).toBe(arrival)
    expect(createPanelKey('/new', true)).toBe(arrival) // Back to the first step
  })
  it('ignores the template with the guided flow off too, and keeps the step then', () => {
    expect(createPanelKey('/new?template=goa-weekend', false)).toBe('/new')
    expect(createPanelKey('/new?step=when', false)).toBe('/new?step=when')
  })
  it('keeps every other query value as page identity', () => {
    expect(createPanelKey('/new?template=goa-weekend&seed=x&step=when', true)).toBe('/new?seed=x')
  })
  it('is what App keys the Create page on', () => {
    const app = readFileSync('src/App.tsx', 'utf8').replace(/\r\n/g, '\n')
    expect(app).toContain("? createPanelKey(route, createFunnelOn('guided'))")
  })
})
