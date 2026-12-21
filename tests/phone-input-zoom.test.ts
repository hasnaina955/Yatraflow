// ============ Phone input zoom guard (pointer: coarse) ============
// Source pins keep touch text fields at 16px in portrait, landscape, and tablet sizes.
// Each override must sit after its base rule with no !important flag.
// Each file reads with CRLF folded to LF for Windows and CI parity.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import postcss from 'postcss'

const read = (rel: string) =>
  readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const norm = (value: string) => value.replace(/\s+/g, ' ').trim()

type Pin = {
  file: string
  overrideSelector: string
  baseFile?: string
  baseSelector: string
  baseProp: 'font-size' | 'font'
}

const PINS: Pin[] = [
  { file: 'src/styles/pages/auth.css', overrideSelector: '.auth-form input', baseSelector: '.auth-form input', baseProp: 'font-size' },
  { file: 'src/styles/legacy/08-map-review.css', overrideSelector: '.day-slot-search .input', baseSelector: '.day-slot-search .input', baseProp: 'font-size' },
  { file: 'src/styles/legacy/08-map-review.css', overrideSelector: '.created-crew-add input', baseSelector: '.created-crew-add input', baseProp: 'font-size' },
  { file: 'src/styles/legacy/08-map-review.css', overrideSelector: '.namebox-input', baseSelector: '.namebox-input', baseProp: 'font-size' },
  { file: 'src/styles/legacy/13-phone-polish-and-guided-create.css', overrideSelector: '.gcf :is(.input, .loc-input, .namebox-in)', baseSelector: '.gcf :is(.input, .loc-input, .namebox-in)', baseProp: 'font-size' },
  { file: 'src/styles/legacy/13-phone-polish-and-guided-create.css', overrideSelector: '.trip-starter .ct-bud-exact input', baseSelector: '.trip-starter .ct-bud-exact input', baseProp: 'font-size' },
  { file: 'src/styles/legacy/12-pages.css', overrideSelector: '.inp > input', baseSelector: '.inp > input', baseProp: 'font' },
  { file: 'src/styles/pages/admin-tabs.css', overrideSelector: '.admt-search-input', baseSelector: '.admt-search-input', baseProp: 'font-size' },
  { file: 'src/styles/pages/admin-people.css', overrideSelector: '.adm-ppl-search-input, .adm-drawer-confirm-input', baseSelector: '.adm-ppl-search-input', baseProp: 'font-size' },
  { file: 'src/styles/pages/admin-people.css', overrideSelector: '.adm-ppl-search-input, .adm-drawer-confirm-input', baseSelector: '.adm-drawer-confirm-input', baseProp: 'font-size' },
  { file: 'src/styles/legacy/05-share-and-trip-ticket.css', overrideSelector: '.unit-input .input', baseSelector: '.unit-input .input', baseProp: 'font-size' },
  { file: 'src/styles/pages/admin.css', overrideSelector: '.adm-global-search input', baseSelector: '.adm-global-search input', baseProp: 'font' },
  { file: 'src/styles/pages/admin-analytics-audit.css', overrideSelector: '.admaa-snapshot', baseSelector: '.admaa-snapshot', baseProp: 'font-size' },
  { file: 'src/styles/components/input.css', overrideSelector: '.input, .textarea', baseSelector: '.input--compact', baseProp: 'font-size' },
  { file: 'src/styles/legacy/04-mobile-usability.css', overrideSelector: 'input, select, textarea', baseFile: 'src/styles/legacy/01-foundations.css', baseSelector: 'input, select, textarea', baseProp: 'font-size' },
  { file: 'src/styles/components/select.css', overrideSelector: '.select', baseFile: 'src/styles/legacy/01-foundations.css', baseSelector: 'input, select, textarea', baseProp: 'font-size' },
]

function importIndex(relPath: string): number {
  const entry = read('src/styles.css')
  const target = relPath.replace(/^src\//, './')
  const idx = entry.indexOf(`@import '${target}'`)
  return idx
}

function findOverrideOffset(file: string, selector: string): { offset: number; important: boolean }[] {
  const root = postcss.parse(read(file), { from: file })
  const matches: { offset: number; important: boolean }[] = []
  root.walkAtRules('media', atRule => {
    if (norm(atRule.params) !== '(pointer: coarse)') return
    atRule.walkRules(rule => {
      if (norm(rule.selector) !== norm(selector)) return
      rule.walkDecls('font-size', decl => {
        if (norm(decl.value) === '16px') {
          matches.push({ offset: decl.source?.start?.offset ?? -1, important: !!decl.important })
        }
      })
    })
  })
  return matches
}

function findBaseOffset(file: string, selector: string, prop: 'font-size' | 'font'): number {
  const root = postcss.parse(read(file), { from: file })
  let lastOffset = -1
  root.walkRules(rule => {
    // Only base rules outside @media blocks.
    if (rule.parent?.type === 'atrule' && rule.parent.name === 'media') return
    if (norm(rule.selector) !== norm(selector)) return
    rule.walkDecls(prop, decl => {
      lastOffset = Math.max(lastOffset, decl.source?.start?.offset ?? -1)
    })
  })
  return lastOffset
}

describe('touch text fields keep a 16px floor after their base rule', () => {
  it.each(PINS)('$file pins $overrideSelector after $baseSelector', pin => {
    const overrides = findOverrideOffset(pin.file, pin.overrideSelector)
    expect(overrides).toHaveLength(1)
    expect(overrides[0].important).toBe(false)

    const baseFile = pin.baseFile ?? pin.file
    const baseOffset = findBaseOffset(baseFile, pin.baseSelector, pin.baseProp)
    expect(baseOffset).toBeGreaterThanOrEqual(0)

    if (baseFile === pin.file) {
      expect(overrides[0].offset).toBeGreaterThan(baseOffset)
    } else {
      const baseImport = importIndex(baseFile)
      const overrideImport = importIndex(pin.file)
      expect(baseImport).toBeGreaterThanOrEqual(0)
      expect(overrideImport).toBeGreaterThan(baseImport)
    }
  })
})
