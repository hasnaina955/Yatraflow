// ============ Gate Condition 1 + Wave 2 contracts ============
// Enforces Gate condition 1 (CalcPreview is a separate client-only component:
// no CreateTrip mount, no geocoding/routing/quota calls, no createDraft writes),
// Gate condition 2 (static fixture per slug, unknown slug fails closed),
// Gate condition 8 & 11 (labelled money + separate empty/failed/loaded states),
// D3 (rented-motorcycle mode + default mileage), D4 (empty-date readers),
// D5 (per-destination draft isolation).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CalcPreviewPage } from '../src/pages/CalcPreview'
import {
  CALC_PREVIEW_FIXTURES,
  buildCalcPreview,
  resolveFixtureStops,
} from '../src/lib/calcPreviewFixture'
import { defaultFuelEconomyKmL, resolveTransportPricing } from '../src/lib/engine'
import { defaultVehicleProfile } from '../src/lib/vehicleProfile'
import { fmtDay } from '../src/components/DateRangeCalendar'
import { monthOfIso } from '../src/lib/seasonality'
import { dayCountForRange } from '../src/lib/dayCount'
import { forecastAvailable, isoAddDays } from '../src/lib/weather'
import { validateCreate, type CreateInput } from '../src/lib/createSteps'
import { createReadiness } from '../src/lib/createReadiness'
import { reviewLines } from '../src/lib/createReview'
import {
  saveDraft,
  loadDraft,
  clearDraft,
  draftScopeFor,
  draftMatchesDestination,
  type DraftStore,
} from '../src/lib/createDraft'

describe('Gate condition 1: CalcPreview source guard', () => {
  const previewSrc = readFileSync(new URL('../src/pages/CalcPreview.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const fixtureSrc = readFileSync(new URL('../src/lib/calcPreviewFixture.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

  it('does not mount or import CreateTrip', () => {
    expect(previewSrc).not.toMatch(/CreateTrip/)
    expect(fixtureSrc).not.toMatch(/CreateTrip/)
  })

  it('makes no calls to searchPlaces, geocode, routing, consume_provider_quota or createDraft', () => {
    for (const src of [previewSrc, fixtureSrc]) {
      expect(src).not.toMatch(/\bsearchPlaces\b/)
      expect(src).not.toMatch(/\bgeocode\b/)
      expect(src).not.toMatch(/\brouting\b/)
      expect(src).not.toMatch(/\bconsume_provider_quota\b/)
      expect(src).not.toMatch(/\bcreateDraft\b/)
      expect(src).not.toMatch(/\bsaveDraft\b/)
      expect(src).not.toMatch(/from\s+['"][^'"]*store\/store['"]/)
      expect(src).not.toMatch(/from\s+['"][^'"]*supabase['"]/)
    }
  })

  it('imports only pure engine.ts, rates, calcPrefill and fixture helpers for planning math', () => {
    expect(previewSrc).toContain("from '../lib/engine'")
    expect(previewSrc).toContain("from '../lib/rates'")
    expect(previewSrc).toContain("from '../lib/calcPrefill'")
    expect(previewSrc).toContain("from '../lib/calcPreviewFixture'")
  })
})

describe('Gate conditions 2, 8, 11: static fixtures and CalcPreview states', () => {
  it('provides reviewed approximate town coordinates for all 4 calculator slugs', () => {
    for (const slug of ['ladakh', 'goa', 'meghalaya', 'rajasthan'] as const) {
      const resolved = resolveFixtureStops(slug)
      expect(resolved).not.toBeNull()
      expect(resolved!.stops.length).toBeGreaterThanOrEqual(2)
      for (const s of resolved!.stops) {
        expect(s.approximate).toBe(true)
        expect(Number.isFinite(s.lat) && s.lat > 5 && s.lat < 40).toBe(true)
        expect(Number.isFinite(s.lng) && s.lng > 65 && s.lng < 100).toBe(true)
      }
      expect(CALC_PREVIEW_FIXTURES[slug].defaultRoute).toBeTruthy()
    }
  })

  it('fails closed for an unknown slug', () => {
    expect(resolveFixtureStops('andaman')).toBeNull()
    expect(buildCalcPreview({
      calc: 'andaman', days: 4, people: 2, mode: 'car', stay: 'comfort',
      route: null, stops: null, mileage: null, fuelPrice: null, rental: null,
    })).toBeNull()
  })

  it('renders separate loaded and failed states with explicit money sources and approximate labels', () => {
    const failedHtml = renderToStaticMarkup(createElement(CalcPreviewPage, { onNavigate: () => {} }))
    expect(failedHtml).toContain('Could not build this calculator preview')
    expect(failedHtml).toContain('Start planning free')

    const loadedHtml = renderToStaticMarkup(createElement(CalcPreviewPage, {
      onNavigate: () => {},
      searchOverride: '?ref=calculator&calc=ladakh&dest=Ladakh&days=8&people=2&mode=rented-motorcycle&stay=comfort&budget=19000&rental=2000&mileage=30&fuelPrice=105&route=manali',
    }))
    expect(loadedHtml).toContain('8-day Ladakh trip')
    expect(loadedHtml).toContain('Rented motorcycle')
    expect(loadedHtml).toContain('(approximate)')
    expect(loadedHtml).toContain('Engine estimate per person')
    expect(loadedHtml).toContain('Calculator budget target:')
    expect(loadedHtml).toContain('Start planning free')

    const ladakh = buildCalcPreview({
      calc: 'ladakh', days: 8, people: 2, mode: 'rented-motorcycle', stay: 'comfort',
      route: 'manali', stops: null, mileage: 30, fuelPrice: 105, rental: 2000,
    })
    expect(ladakh).not.toBeNull()
    expect(ladakh!.dayOutline).toHaveLength(8)
    expect(ladakh!.cost.enginePerPersonInr).toBeGreaterThan(0)
  })
})

describe('D3: Rented motorcycle travel mode', () => {
  it('carries its own 30 km/L default and stacks daily rent in engine pricing', () => {
    expect(defaultFuelEconomyKmL('rented-motorcycle')).toBe(30)
    expect(defaultFuelEconomyKmL('motorcycle')).toBe(40)
    expect(defaultFuelEconomyKmL('car')).toBe(15)
    expect(defaultVehicleProfile('rented-motorcycle').economy).toBe(30)

    const p = resolveTransportPricing({
      transportMode: 'rented-motorcycle',
      fuelEconomyKmL: 30,
      fuelPricePerL: 105,
      rentPerDayInr: 2000,
    })
    expect(p.kmPerLiter).toBe(30)
    expect(p.inrPerKm).toBe(3.5)
    expect(p.rentPerDayInr).toBe(2000)
  })
})

describe('D4 & Gate condition 10: dateless save and empty-string date readers', () => {
  it('handles empty date strings safely across client readers', () => {
    expect(fmtDay('')).toBe('')
    expect(monthOfIso('')).toBeNull()
    expect(dayCountForRange('', '')).toBe(0)
    expect(forecastAvailable('')).toBe(false)
    expect(isoAddDays('', 1)).toBe('')
  })

  it('allows dateless submit only when datesLater is chosen', () => {
    const base: CreateInput = {
      name: 'Ladakh ride', startLocation: 'Manali', destInput: '', stopCount: 2,
      returnInput: '', returnOpen: false, composerTitle: '',
      startDate: '', endDate: '', datesLater: true,
      travellers: 2, budgetPerPersonInr: 19000, mustAnswerDriving: false,
      unpicked: {}, composerError: null,
    }
    expect(validateCreate(base)).toEqual({})
    expect(validateCreate({ ...base, datesLater: false })).toEqual({
      startDate: 'Pick a start date.',
      endDate: 'Pick an end date.',
    })

    const r = createReadiness({
      name: 'Ladakh ride', startLocation: 'Manali', stopCount: 2, roadKm: 500,
      startDate: '', endDate: '', datesLater: true, days: 8,
      travellers: 2, budgetPerPersonInr: 19000, hasCover: false, commitmentCount: 0,
    })
    expect(r.ready).toBe(true)

    const rev = reviewLines({
      name: 'Ladakh ride', startLocation: 'Manali', stopNames: ['Leh'],
      startDate: '', endDate: '', datesLater: true, days: 8,
      travellers: 2, transportLabel: 'Rented motorcycle', budgetPerPersonInr: 19000,
      hasCover: false, commitmentCount: 0,
    })
    expect(rev[2].value).toBe('Decide later · 8 days')
  })
})

describe('D5 & Gate condition 9: per-destination create drafts', () => {
  function memStore(): DraftStore {
    const m = new Map<string, string>()
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => { m.set(k, v) },
      removeItem: (k: string) => { m.delete(k) },
    }
  }

  it('isolates Ladakh and Goa drafts by destination scope', () => {
    const store = memStore()
    saveDraft({ form: { name: '8-day Ladakh trip' }, dests: [{ name: 'Leh' }], returnCount: 0 }, { store, scope: 'ladakh' })
    expect(loadDraft({ store, scope: 'goa' })).toBeNull()
    expect(loadDraft({ store, scope: 'ladakh' })?.form.name).toBe('8-day Ladakh trip')

    clearDraft({ store, scope: 'ladakh' })
    expect(loadDraft({ store, scope: 'ladakh' })).toBeNull()
  })

  it('detects destination mismatch for F-08', () => {
    expect(draftScopeFor('Goa')).toBe('goa')
    const ladakhDraft = {
      v: 1, savedAt: new Date().toISOString(),
      form: { name: '8-day Ladakh trip' }, dests: [{ name: 'Leh' }], returnCount: 0,
    }
    expect(draftMatchesDestination(ladakhDraft, { calc: 'ladakh', dest: 'Ladakh' })).toBe(true)
    expect(draftMatchesDestination(ladakhDraft, { calc: 'goa', dest: 'Goa' })).toBe(false)
  })
})
