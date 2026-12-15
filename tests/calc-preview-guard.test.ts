// ============ Gate Condition 1 + Wave 2 contracts ============
// Enforces Gate condition 1 (CalcPreview is a separate client-only component:
// walks the full value-import graph from src/pages/CalcPreview.tsx, failing on
// geocode, routing, providers/google, providers/free, store/store, supabase,
// createDraft, CreateTrip, consume_provider_quota, .rpc( or fetch(), plus a
// known-bad proof case), Gate condition 2, 8, 11, D3, D4, D5 and R5/R6.
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ts from 'typescript'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CalcPreviewPage } from '../src/pages/CalcPreview'
import {
  CALC_PREVIEW_FIXTURES,
  buildCalcPreview,
  resolveFixtureStops,
} from '../src/lib/calcPreviewFixture'
import { defaultFuelEconomyKmL, resolveTransportPricing } from '../src/lib/engine'
import { MEALS_PER_HEAD_DAY } from '../src/lib/rates'
import { defaultVehicleProfile } from '../src/lib/vehicleProfile'
import { fmtDay } from '../src/components/DateRangeCalendar'
import { monthOfIso } from '../src/lib/seasonality'
import { dayCountForRange } from '../src/lib/dayCount'
import { forecastAvailable, isoAddDays } from '../src/lib/weather'
import { estimateTripStarter } from '../src/lib/tripStarter'
import { CreateFlowBill, CreateFlowTicket } from '../src/components/CreateFlowTicket'
import { coverPlanFor } from '../src/lib/regionArt'
import { validateCreate, type CreateInput } from '../src/lib/createSteps'
import { createReadiness } from '../src/lib/createReadiness'
import { calcDraftScope, prefillFromSearch } from '../src/lib/calcPrefillCore'
import { reviewLines } from '../src/lib/createReview'
import {
  saveDraft,
  loadDraft,
  clearDraft,
  draftScopeFor,
  type DraftStore,
} from '../src/lib/createDraft'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const BANNED_MODULE_PATTERNS: RegExp[] = [
  /(^|\/)geocode(\.[^/]+)?$/,
  /(^|\/)routing(\.[^/]+)?$/,
  /(^|\/)providers(\/|$)/,
  /(^|\/)store\/store(\.[^/]+)?$/,
  /(^|\/)supabase(\.[^/]+)?$/,
  /(^|\/)createDraft(\.[^/]+)?$/,
  /(^|\/)CreateTrip(\.[^/]+)?$/,
]

const BANNED_CALL_PATTERNS: { label: string; re: RegExp }[] = [
  { label: 'consume_provider_quota', re: /\bconsume_provider_quota\b/ },
  { label: '.rpc(', re: /\.rpc\s*\(/ },
  { label: 'fetch(', re: /\bfetch\s*\(/ },
]

function relRepo(absPath: string): string {
  return path.relative(REPO_ROOT, absPath).split(path.sep).join('/')
}

function resolveImportFile(fromAbs: string, spec: string, virtualFiles?: Record<string, string>): string | null {
  if (!spec.startsWith('.')) return null
  const base = path.resolve(path.dirname(fromAbs), spec)
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ]
  for (const cand of candidates) {
    const rel = relRepo(cand)
    if (virtualFiles && rel in virtualFiles) return cand
    if (existsSync(cand)) return cand
  }
  return null
}

function collectValueSpecifiers(filePath: string, sourceText: string): {
  specs: string[]
  unsafeDynamicImports: string[]
} {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const specs: string[] = []
  const unsafeDynamicImports: string[] = []
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause
      if (!clause) {
        // Side-effect import (e.g. `import './x'`) executes at runtime.
        specs.push(node.moduleSpecifier.text)
      } else if (!clause.isTypeOnly) {
        const hasNamedValue = clause.namedBindings
          ? ts.isNamespaceImport(clause.namedBindings) || clause.namedBindings.elements.length === 0 || clause.namedBindings.elements.some(el => !el.isTypeOnly)
          : false
        if (clause.name || hasNamedValue) {
          specs.push(node.moduleSpecifier.text)
        }
      }
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.exportClause
      const hasValueExport = !clause
        || ts.isNamespaceExport(clause)
        || (ts.isNamedExports(clause) && (clause.elements.length === 0 || clause.elements.some(el => !el.isTypeOnly)))
      if (hasValueExport) {
        specs.push(node.moduleSpecifier.text)
      }
    } else if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length >= 1
    ) {
      const arg0 = node.arguments[0]
      if (ts.isStringLiteral(arg0) || ts.isNoSubstitutionTemplateLiteral(arg0)) {
        specs.push(arg0.text)
      } else {
        unsafeDynamicImports.push(sf.text.slice(node.getStart(sf), node.getEnd()))
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return { specs, unsafeDynamicImports }
}

export interface WalkResult {
  visited: string[]
  bannedImports: { from: string; target: string }[]
  bannedCalls: { file: string; call: string }[]
  unsafeDynamicImports: { file: string; expr: string }[]
}

function walkValueImports(entryRel: string, virtualFiles?: Record<string, string>): WalkResult {
  const queue = [path.resolve(REPO_ROOT, entryRel)]
  const seen = new Set<string>()
  const visited: string[] = []
  const bannedImports: { from: string; target: string }[] = []
  const bannedCalls: { file: string; call: string }[] = []
  const unsafeDynamicImports: { file: string; expr: string }[] = []

  while (queue.length > 0) {
    const abs = queue.shift()!
    const rel = relRepo(abs)
    if (seen.has(rel)) continue
    seen.add(rel)
    visited.push(rel)

    const text = virtualFiles && rel in virtualFiles ? virtualFiles[rel] : readFileSync(abs, 'utf8')
    for (const { label, re } of BANNED_CALL_PATTERNS) {
      if (re.test(text)) bannedCalls.push({ file: rel, call: label })
    }

    const collected = collectValueSpecifiers(abs, text)
    for (const expr of collected.unsafeDynamicImports) {
      unsafeDynamicImports.push({ file: rel, expr })
    }
    for (const spec of collected.specs) {
      const targetAbs = resolveImportFile(abs, spec, virtualFiles)
      const targetRel = targetAbs ? relRepo(targetAbs) : spec
      if (BANNED_MODULE_PATTERNS.some(re => re.test(targetRel))) {
        bannedImports.push({ from: rel, target: targetRel })
      } else if (targetAbs) {
        queue.push(targetAbs)
      }
    }
  }

  return { visited, bannedImports, bannedCalls, unsafeDynamicImports }
}

describe('Gate condition 1: CalcPreview value-import graph guard', () => {
  it('walks value imports from src/pages/CalcPreview.tsx with zero banned modules or calls', () => {
    const result = walkValueImports('src/pages/CalcPreview.tsx')
    expect(result.visited.length).toBeGreaterThan(5)
    expect(result.visited.some(f => /(^|\/)providers(\/|$)/.test(f))).toBe(false)
    expect(result.bannedImports).toEqual([])
    expect(result.bannedCalls).toEqual([])
    expect(result.unsafeDynamicImports).toEqual([])
  })

  it('catches side-effect imports, template dynamic imports, dynamic imports with options and providers/*, while skipping inline type-only re-exports', () => {
    const badResult = walkValueImports('src/pages/__bad_preview_probe.tsx', {
      'src/pages/__bad_preview_probe.tsx': [
        "import '../lib/geocode'",
        "import '../lib/providers/hits'",
        "export { type PlaceHit } from '../lib/providers/hits'",
        'export async function loadMod(x: string) {',
        '  const a = await import(`../lib/routing`)',
        '  const b = await import(`../lib/${x}`)',
        "  const c = await import('../lib/providers/free', { with: { type: 'json' } })",
        '  const d = await import(x, { with: { type: "json" } })',
        '  return [a, b, c, d]',
        '}',
      ].join('\n'),
    })
    expect(badResult.bannedImports).toEqual([
      { from: 'src/pages/__bad_preview_probe.tsx', target: 'src/lib/geocode.ts' },
      { from: 'src/pages/__bad_preview_probe.tsx', target: 'src/lib/providers/hits.ts' },
      { from: 'src/pages/__bad_preview_probe.tsx', target: 'src/lib/routing.ts' },
      { from: 'src/pages/__bad_preview_probe.tsx', target: 'src/lib/providers/free.ts' },
    ])
    expect(badResult.unsafeDynamicImports).toEqual([
      { file: 'src/pages/__bad_preview_probe.tsx', expr: 'import(`../lib/${x}`)' },
      { file: 'src/pages/__bad_preview_probe.tsx', expr: 'import(x, { with: { type: "json" } })' },
    ])

    const typeOnlySafe = walkValueImports('src/pages/__type_only_probe.ts', {
      'src/pages/__type_only_probe.ts': "export { type PlaceHit } from '../lib/providers/hits'\nexport const ok = 1\n",
    })
    expect(typeOnlySafe.bannedImports).toEqual([])
    expect(typeOnlySafe.unsafeDynamicImports).toEqual([])
  })

  it('follows empty import and export clauses at runtime', () => {
    const result = walkValueImports('src/pages/__empty_probe.ts', {
      'src/pages/__empty_probe.ts': "import {} from '../lib/geocode'\nexport {} from '../lib/routing'\n",
    })
    expect(result.bannedImports.map(item => item.target)).toEqual(['src/lib/geocode.ts', 'src/lib/routing.ts'])
  })
})

describe('Gate conditions 2, 3, 4, 8, 11 & R6: static fixtures and CalcPreview states', () => {
  it('prices Goa scooty rent for the party without an arrival fare', () => {
    const preview = buildCalcPreview({ calc: 'goa', days: 4, people: 4, mode: 'train', localMode: 'scooty', stay: 'comfort', route: null, stops: null, mileage: null, fuelPrice: null, rental: 500 })
    expect(preview?.cost.transportInr).toBe(4000)
    expect(preview?.cost.transportSource).toContain('Scooty rental')
  })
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
    // G4: prototype keys must fail closed via Object.hasOwn
    expect(resolveFixtureStops('toString')).toBeNull()
    expect(resolveFixtureStops('constructor')).toBeNull()
  })

  it('fails closed for an unknown slug', () => {
    expect(resolveFixtureStops('andaman')).toBeNull()
    expect(buildCalcPreview({
      calc: 'andaman', days: 4, people: 2, mode: 'car', stay: 'comfort',
      route: null, stops: null, mileage: null, fuelPrice: null, rental: null,
    })).toBeNull()
  })

  it('uses shared MEALS_PER_HEAD_DAY, fixture-only h1, Preview estimate sources and assumed labels', () => {
    const failedHtml = renderToStaticMarkup(createElement(CalcPreviewPage, { onNavigate: () => {} }))
    expect(failedHtml).toContain('Could not build this calculator preview')
    expect(failedHtml).toContain('Start planning free')

    const loadedHtml = renderToStaticMarkup(createElement(CalcPreviewPage, {
      onNavigate: () => {},
      // G3: free-text dest must not leak into h1; G2: omitted fields show (assumed)
      searchOverride: '?ref=calculator&calc=ladakh&dest=Spiti+Evil+Text&days=8&route=manali&rental=2000&mileage=30&fuelPrice=105&budget=19000',
    }))
    expect(loadedHtml).toMatch(/<h1\b[^>]*>8-day Ladakh trip<\/h1>/)
    expect(loadedHtml).not.toContain('Spiti Evil Text')
    expect(loadedHtml).toContain('2 people (assumed)')
    expect(loadedHtml).toContain('Car (assumed)')
    expect(loadedHtml).toContain('Comfort stay (assumed)')
    expect(loadedHtml).toContain('Preview estimate per person')
    expect(loadedHtml).toContain('Excludes travel to Ladakh.')
    expect(loadedHtml).toContain('Local travel between stops')
    expect(loadedHtml).not.toContain('Engine estimate')
    expect(loadedHtml).toContain(`Shared meal baseline (₹${MEALS_PER_HEAD_DAY}/person/day)`)
    expect(loadedHtml).toContain('Road span: ≈ ')
    expect(loadedHtml).not.toContain('Approximate road span')
    expect(loadedHtml).toContain('Calculator budget target:')
    expect(loadedHtml).toContain('Start planning free')

    // Item 8: fallback fuel price marked as assumed when mileage given without fuelPrice
    const assumedFuelHtml = renderToStaticMarkup(createElement(CalcPreviewPage, {
      onNavigate: () => {},
      searchOverride: '?ref=calculator&calc=ladakh&dest=Ladakh&days=8&people=2&mode=motorcycle&mileage=30&route=manali',
    }))
    expect(assumedFuelHtml).toContain('assumed)')

    const ladakh = buildCalcPreview({
      calc: 'ladakh', days: 8, people: 2, mode: 'rented-motorcycle', stay: 'comfort',
      route: 'manali', stops: null, mileage: 30, fuelPrice: 105, rental: 2000,
    })
    expect(ladakh).not.toBeNull()
    expect(ladakh!.dayOutline).toHaveLength(8)
    expect(ladakh!.cost.mealInr).toBe(8 * 2 * MEALS_PER_HEAD_DAY)
    expect(ladakh!.cost.previewPerPersonInr).toBeGreaterThan(0)
    // An older link with no bike count or distance still prices one bike on the stop span.
    expect(ladakh!.cost.vehicles).toBe(1)
    expect(ladakh!.cost.pricedKm).toBe(ladakh!.cost.approxRoadKm)
  })

  it('prices rent and fuel for every bike, on the calculator distance, rounded to ₹100', () => {
    // The Ladakh calculator's own hand-off for 2 people on 2 rented bikes, Manali loop.
    const p = prefillFromSearch('?ref=calculator&calc=ladakh&dest=Ladakh&days=8&people=2&mode=rented-motorcycle&stay=comfort&rental=2000&mileage=30&fuelPrice=105&route=manali&km=1600&vehicles=2')
    expect(p?.vehicles).toBe(2)
    expect(p?.km).toBe(1600)
    const preview = buildCalcPreview({
      calc: p!.calc, days: p!.days, people: p!.people, mode: p!.mode, stay: p!.stay,
      route: p!.route, stops: p!.stops, mileage: p!.mileage, fuelPrice: p!.fuelPrice,
      rental: p!.rental, vehicles: p!.vehicles, km: p!.km,
    })!
    // Fuel: 1,600 km / 30 km/L x ₹105 x 2 bikes = ₹11,200. Rent: ₹2,000 x 8 days x 2 bikes = ₹32,000.
    expect(preview.cost.transportInr).toBe(43200)
    expect(preview.cost.transportLabel).toBe('Road travel')
    expect(preview.cost.transportSource).toContain('1,600 km from your calculator')
    expect(preview.cost.transportSource).toContain('for 2 bikes')
    expect(preview.cost.previewGroupTotalInr % 100).toBe(0)
    expect(preview.cost.previewPerPersonInr % 100).toBe(0)
    expect(preview.cost.previewGroupTotalInr).toBe(preview.cost.transportInr + preview.cost.stayInr + preview.cost.mealInr)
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

describe('D4, Gate 10 & R5: dateless save, empty-string date readers and no ₹0 total', () => {
  it('handles empty date strings safely across client readers', () => {
    expect(fmtDay('')).toBe('')
    expect(monthOfIso('')).toBeNull()
    expect(dayCountForRange('', '')).toBe(0)
    expect(forecastAvailable('')).toBe(false)
    expect(isoAddDays('', 1)).toBe('')
  })

  it('keeps total and perHead null when a Decide later trip has 0 days, never showing ₹0', () => {
    const bill = estimateTripStarter({
      startDate: '',
      endDate: '',
      plannedDays: undefined,
      travellers: 2,
      mode: 'car',
      orderedPoints: [{ lat: 15.49, lng: 73.82 }, { lat: 15.55, lng: 73.75 }],
      returnCount: 0,
      roundTrip: false,
      stayStyle: 'comfort',
    })
    expect(bill.days).toBe(0)
    expect(bill.perHead).toBeNull()

    const emptyTicketHtml = renderToStaticMarkup(createElement(CreateFlowTicket, {
      title: 'Goa', route: 'Panaji → Baga', dates: 'Decide later', departure: '',
      mode: 'car', travel: 'Car', fuel: '', party: '2 travellers', budget: '₹10,000 per person',
      total: null, perHead: null, failed: false, review: false,
      cover: coverPlanFor({ region: 'goa', seed: 'Goa', placeCount: 1, destinations: ['Goa'] }),
      onChange: () => {},
    }))
    expect(emptyTicketHtml).toContain('Not priced yet')
    expect(emptyTicketHtml).toContain('Add days and a mapped stop to see the bill.')
    expect(emptyTicketHtml).not.toContain('Total for 2 travellers')

    const failedTicketHtml = renderToStaticMarkup(createElement(CreateFlowTicket, {
      title: 'Goa', route: 'Panaji → Baga', dates: 'Decide later', departure: '',
      mode: 'car', travel: 'Car', fuel: '', party: '2 travellers', budget: '₹10,000 per person',
      total: null, perHead: null, failed: true, review: false,
      cover: coverPlanFor({ region: 'goa', seed: 'Goa', placeCount: 1, destinations: ['Goa'] }),
      onChange: () => {},
    }))
    expect(failedTicketHtml).toContain('Trip not created yet')
    expect(failedTicketHtml).not.toContain('Not priced yet')

    const emptyBillHtml = renderToStaticMarkup(createElement(CreateFlowBill, {
      days: 0, travellers: 2, perHead: null, budgetPerHead: 10000, transport: null, stay: 0, meal: 0,
    }))
    expect(emptyBillHtml).toContain('Not priced yet')
    expect(emptyBillHtml).toContain('Add days and a mapped stop to see the bill.')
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

  it('keeps the Goa draft when an unknown slug names Goa', () => {
    const store = memStore()
    saveDraft({ form: { name: 'Goa draft' }, dests: [], returnCount: 0 }, { store, scope: 'goa' })
    const scope = calcDraftScope(prefillFromSearch('?ref=calculator&calc=unknown&dest=Goa'))
    expect(scope).toBeNull()
    expect(loadDraft({ store, scope })).toBeNull()
    saveDraft({ form: { name: 'Legacy draft' }, dests: [], returnCount: 0 }, { store, scope })
    clearDraft({ store, scope })
    expect(loadDraft({ store, scope: 'goa' })?.form.name).toBe('Goa draft')
  })

  it('routes preview header auth chrome through the hand-off and gates printed bills on billPriced', () => {
    const appSrc = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(appSrc).toContain('appLink(calcPreviewArrival ? previewLoginPath : loginPath)')
    expect(appSrc).toContain('appLink(calcPreviewArrival ? previewSignupPath : signupPath)')
    expect(appSrc).toContain("const loginPath = inviteTarget ? inviteLoginNext(inviteTarget, parts[0] === 'invite') : '/auth'")
    expect(appSrc).toContain("const signupPath = inviteTarget ? inviteSignupNext(inviteTarget, parts[0] === 'invite') : '/auth?mode=signup'")
    expect(appSrc).toContain('onClickCapture={handlePreviewAuthClick}')
    expect(appSrc).toContain('stashCalcPrefillFromSearch(currentQuery().toString())')

    const createSrc = readFileSync(new URL('../src/pages/CreateTrip.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(createSrc).toContain('{billPrinted && billPriced && <div className="gcf-printed-bill"')
    expect(createSrc).toContain('{billPrinted && billPriced && (')
    expect(createSrc).toContain('clearDraft({ scope: initialCalcMeta.scope })')
  })
})
