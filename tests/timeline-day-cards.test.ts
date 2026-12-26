// ============ Timeline day cards — wiring (#340, #347) ============
// The pure half lives in tests/day-cards.test.ts and tests/weather.test.ts.
// What node can still check is that the SURFACES consume it: the card takes
// pre-resolved facts instead of the whole trip, only the open day is handed a
// live trip at all, the weather chip asks about its own day, and the handlers
// the memo compares hold a stable identity.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { seedData } from '../src/data/seed'
import { collectWarnings, computeHealth, groupWarnings, legKey } from '../src/lib/engine'
import { timelineAddAvailability } from '../src/pages/trip/timeline/timelineAddAvailability'

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const tab = read('src/pages/trip/TimelineTab.tsx')
const day = read('src/pages/trip/timeline/DaySection.tsx')
const producer = read('src/pages/trip/journey/journeyDays.ts')

describe('TimelineTab hands each day its facts (#347)', () => {
  it('reads the producer cards and keeps the reusable builder + day reuse', () => {
    expect(tab).toMatch(/const cards = journeyDays\.cards/)
    expect(producer).toMatch(/buildDayCards\(trip, trip\.days, input\.legCorrections, input\.prev\?\.cards \?\? null\)/)
    expect(producer).toMatch(/previous\.revision === revision/)
    expect(producer).toMatch(/previous && previous\.revision === revision/)
  })

  it('passes the resolved facts to the card instead of a fresh day-scoped slice', () => {
    expect(tab).toMatch(/facts=\{cards\.byDay\.get\(day\.index\)!\}/)
    expect(tab).not.toMatch(/totals\.byDay\.find\(b => b\.dayIndex === day\.index\)/)
  })

  it('hands a live trip to the OPEN day only — a closed card cannot read one', () => {
    // #421 extends the same rule instead of breaking it: in review every day is
    // open, so the live trip goes to the days actually on screen (at most a card
    // or two), which is what keeps the memo biting and the provider calls bounded.
    expect(tab).toMatch(/trip=\{openDayIndex === day\.index \|\| \(reviewAll && visibleDays\.has\(day\.index\)\) \? trip : undefined\}/)
    // Whole trip opens its days one beat apart, so `open` follows the reveal step
    // in review and the accordion's open day otherwise.
    expect(tab).toMatch(/open=\{openDayIndex === day\.index \|\| \(reviewAll && revealStep > Math\.min\(ordinal, REVEAL_STEPS - 1\)\)\}/)
  })

  it('keeps the money and warning props reference-stable across commits', () => {
    expect(tab).toMatch(/reuseDayTotals\(totalsCache\.current, totals\.byDay \?\? \[\]\)/)
    expect(tab).toMatch(/reuseWarningGroups\(warningsCache\.current, byDay\)/)
    expect(tab).toMatch(/warnings=\{dayWarnings\.get\(day\.index\) \?\? NO_WARNINGS\}/)
  })

  it('passes each card its own stable saved state', () => {
    expect(tab).toMatch(/reuseDaySavedIds\(savedCache\.byDay, days, savedIds\)/)
    expect(tab).toMatch(/^const NO_SAVED_IDS: string\[\] = \[\]$/m)
    expect(tab).toContain('savedIds={savedIdsByDay.get(day.id) ?? NO_SAVED_IDS}')
    expect(tab).not.toMatch(/savedIds=\{savedIds\}/)
  })

  it('does not rebuild a day card from a handler that flips on every edit', () => {
    // applyChange/trip are re-created per save, so the handlers that need them
    // read through a latest-value ref and keep an empty (stable) dep list.
    expect(tab).toMatch(/const latest = useRef\(\{ applyChange, trip \}\)/)
    // and the editor opener (onAdd/onEdit's source) reads the live trip the same
    // way, so a store commit does not hand every card a new pair of handlers
    const conflict = read('src/components/useStopConflict.ts')
    expect(conflict).toMatch(/const tripRef = useRef\(trip\)\r?\n  tripRef\.current = trip/)
    expect(conflict).toMatch(/for \(const d of tripRef\.current\.days\)/)
    expect(conflict).toMatch(/\}, \[\]\)\r?\n\r?\n  const liveStop/)
    expect(tab).toMatch(/const handleDelete = useCallback\(\(stopId: string, dayIndex: number\) => \{\r?\n    const \{ applyChange, trip \} = latest\.current/)
    for (const name of ['handleMoveWithinDay', 'handleReorderDay', 'handleCopyDay', 'handleAddQuickStop']) {
      const body = tab.slice(tab.indexOf(`const ${name} = useCallback`))
      expect(body.slice(0, body.indexOf('}, [') + 6)).toContain('latest.current.applyChange')
      expect(body.slice(0, body.indexOf('}, [') + 6)).toContain('}, [])')
    }
  })
})

describe('DaySection reads its facts, never the trip on a closed path (#347)', () => {
  it('takes the trip as optional and the facts as required', () => {
    expect(day).toMatch(/trip\?: Trip/)
    expect(day).toMatch(/facts: DayCardFacts/)
  })

  it('compares `day` by content, through the exhaustive comparator', () => {
    expect(day).toMatch(/\}, sameDaySectionProps\)/)
    expect(day).toMatch(/import \{ hasUserPlannedStop, sameDaySectionProps, type DayCardFacts, type DayTotals \}/)
  })

  it('takes the journey, schedule, origin, anchors and commitments from the facts', () => {
    expect(day).toMatch(/const sim = facts\.sim/)
    expect(day).toMatch(/const journey = facts\.journey/)
    expect(day).toMatch(/const A = facts\.assumptions/)
    expect(day).toMatch(/const hasNextDay = facts\.hasNextDay/)
    expect(day).toMatch(/const optOrigin = facts\.origin/)
    expect(day).toMatch(/const commitmentsToday = facts\.commitments/)
    expect(day).toMatch(/const alreadyAtNext = facts\.alreadyAtNext/)
  })

  it('does not re-run the engine per card render any more', () => {
    for (const call of ['simulateDay(', 'buildJourney(', 'originOf(', 'nextAfter(', 'predecessorOf(']) {
      expect(day).not.toContain(call)
    }
  })

  it('keeps the travel panel alive through the collapse animation', () => {
    expect(day).toMatch(/const bodyTrip = trip \?\? lastTrip\.current/)
    expect(day).toMatch(/\{bodyTrip && <TravelPanel trip=\{bodyTrip\}/)
  })
})

describe('the weather chip asks about its own day (#340)', () => {
  it('resolves the anchor from the day, with no trip and no guess-city fallback', () => {
    expect(day).toMatch(/<DayWeatherChip day=\{day\} startDate=\{facts\.startDate\} \/>/)
    expect(day).toMatch(/const anchor = useMemo\(\(\) => weatherAnchor\(day\), \[day\]\)/)
    expect(day).not.toMatch(/10\.5\b/)
    expect(day).not.toMatch(/76\.5\b/)
    expect(day).not.toMatch(/flatMap\(d => d\.stops\)\[0\]/)
  })

  it('depends on the resolved coordinates instead of suppressing exhaustive-deps', () => {
    const chip = day.slice(day.indexOf('function DayWeatherChip'), day.indexOf('function ClampedText'))
    expect(chip).toContain('}, [lat, lng, date, takeRefresh])')
    // and it gates on its OWN day's date, not the trip's start (#340)
    expect(chip).toContain('!forecastAvailable(date)')
    // and it re-pulls on the refresh cadence / tab focus, forcing past the cache
    expect(chip).toContain('const takeRefresh = useWeatherRefresh()')
    expect(chip).toContain('const force = takeRefresh()')
    expect(chip).toContain('fetchDailyWeather(lat, lng, date, 1, { force })')
    expect(chip).not.toContain('eslint-disable')
  })
})


describe('shared workspace inputs', () => {
  it('uses one summary for the effective trip and refreshes when measured legs change', () => {
    const workspace = read('src/pages/TripWorkspace.tsx')
    expect(workspace).toContain('const effectiveTrip = pending?.proposed ?? trip')
    expect(workspace).toContain('health: computeHealth(effectiveTrip, legCorrections)')
    expect(workspace).toContain('totals: computeTotals(effectiveTrip, legCorrections)')
    expect(workspace).toContain('} : null, [effectiveTrip, legCorrections])')
    expect(workspace).toMatch(/<TimelineTab[^>]*warnings=\{health.warnings\} totals=\{totals\}/)
    expect(tab).toContain('groupWarnings(warnings)')
    expect(tab).not.toMatch(/(?:collectWarnings|computeTotals)\(trip,/)
  })

  it.each(['car', 'flight'] as const)('shares all %s warnings for the plan and a changed preview', mode => {
    const trip = structuredClone(seedData.trips[0])
    trip.transportMode = mode
    const [a, b] = trip.days[0].stops
    const legs = { [legKey(a, b)]: { distanceKm: 200, durationMinutes: 720 } }
    const preview = structuredClone(trip)
    preview.fixedCommitments.push({ id: 'train', type: 'train-departure', title: 'Departure', dayIndex: 0, time: '09:00', stopId: b.id })
    for (const plan of [trip, preview]) {
      expect(groupWarnings(computeHealth(plan, legs).warnings)).toEqual(groupWarnings(collectWarnings(plan, legs)))
    }
  })

  it('keeps the Add verdict for the same grade and changes it when a route goes stale', () => {
    const available = timelineAddAvailability({ measured: true, routeKey: 'r1' })
    expect(timelineAddAvailability({ measured: true, routeKey: 'r2' })).toBe(available)
    const stale = { measured: false, routeKey: null, reason: 'stale-chain' } as const
    expect(timelineAddAvailability(stale)).toBe(timelineAddAvailability({ ...stale }))
    expect(timelineAddAvailability(stale)).not.toBe(available)
    expect(timelineAddAvailability(stale)).not.toBe(timelineAddAvailability(null))
  })
})
