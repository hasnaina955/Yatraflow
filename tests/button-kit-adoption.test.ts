import { readFileSync } from 'node:fs'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'

const css = readFileSync('src/styles/components/button.css', 'utf8').replace(/\r\n/g, '\n')
const root = postcss.parse(css)
const rules = (selector: string) => {
  const found: { media: string | undefined; declarations: Record<string, string> }[] = []
  root.walkRules(rule => {
    if (!rule.selectors.includes(selector)) return
    const declarations: Record<string, string> = {}
    rule.walkDecls(decl => { declarations[decl.prop] = decl.value })
    found.push({ media: rule.parent?.type === 'atrule' ? rule.parent.params : undefined, declarations })
  })
  return found
}

describe('shared button recipes', () => {
  it('keeps secondary and quiet controls used by Explore and Trips', () => {
    expect(rules('.btn-secondary')[0].declarations).toMatchObject({
      background: 'var(--lagoon-paper)', 'border-color': 'var(--lagoon-stroke)', 'box-shadow': 'var(--lagoon-lift)',
    })
    expect(rules('.btn-quiet')[0].declarations.color).toBe('var(--lagoon-brand)')
    const pressed = rules(".btn-quiet[aria-pressed='true']")[0].declarations
    expect(pressed).toMatchObject({
      background: 'var(--lagoon-soft)', 'border-color': 'var(--lagoon-edge)', color: 'var(--lagoon-brand)',
    })
    // The selected fill must leave the keyboard outline intact.
    expect(pressed).not.toHaveProperty('outline')
  })

  it('keeps size, focus and disabled behavior', () => {
    expect(rules('.btn-sm')[0].declarations['min-height']).toBe('36px')
    expect(rules('.btn-lg')[0].declarations).toMatchObject({ 'min-height': '52px', 'white-space': 'normal' })
    expect(rules('.btn:focus-visible')[0].declarations).toMatchObject({
      outline: '3px solid var(--lagoon-focus)', 'outline-offset': '3px',
    })
    expect(rules(".btn[aria-disabled='true']")[0].declarations.cursor).toBe('not-allowed')
    expect(rules('.btn:disabled')[0].declarations.cursor).toBe('not-allowed')
    expect(rules('.btn').some(rule => rule.media?.includes('pointer: coarse') && rule.declarations['min-height'] === '44px')).toBe(true)
  })

  it('mirrors each shared transform in reduced motion', () => {
    for (const selector of ['.btn:hover', '.btn:active']) {
      expect(rules(selector).some(rule => rule.media === '(prefers-reduced-motion: reduce)' && rule.declarations.transform === 'none')).toBe(true)
    }
  })
})
