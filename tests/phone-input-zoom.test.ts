// ============ Phone input zoom guard (pointer: coarse) ============
// Source pins keep touch text fields at 16px in portrait and landscape.
// Each file reads with CRLF folded to LF for Windows and CI parity.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import postcss from 'postcss'

const read = (rel: string) =>
  readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const PINS = [
  ['src/styles/pages/auth.css', '.auth-form input'],
  ['src/styles/legacy/08-map-review.css', '.day-slot-search .input'],
  ['src/styles/legacy/08-map-review.css', '.created-crew-add input'],
  ['src/styles/legacy/08-map-review.css', '.namebox-input'],
  ['src/styles/legacy/13-phone-polish-and-guided-create.css', '.trip-starter .ct-bud-exact input'],
  ['src/styles/pages/admin-tabs.css', '.admt-search-input'],
  ['src/styles/legacy/04-mobile-usability.css', 'input, select, textarea'],
  ['src/styles/components/input.css', '.input, .textarea'],
  ['src/styles/components/select.css', '.select'],
  ['src/styles/legacy/05-share-and-trip-ticket.css', '.unit-input .input'],
  ['src/styles/pages/admin.css', '.adm-global-search input'],
  ['src/styles/pages/admin-analytics-audit.css', '.admaa-snapshot'],
] as const

const norm = (value: string) => value.replace(/\s+/g, ' ').trim()

describe('touch text fields keep a 16px floor', () => {
  it.each(PINS)('%s pins %s inside @media (pointer: coarse)', (file, selector) => {
    const root = postcss.parse(read(file), { from: file })
    const matches: { important: boolean }[] = []

    root.walkAtRules('media', atRule => {
      if (norm(atRule.params) !== '(pointer: coarse)') return
      atRule.walkRules(rule => {
        if (norm(rule.selector) !== norm(selector)) return
        rule.walkDecls('font-size', decl => {
          if (norm(decl.value) === '16px') {
            matches.push({ important: !!decl.important })
          }
        })
      })
    })

    expect(matches).toHaveLength(1)
    expect(matches[0].important).toBe(false)
  })
})
