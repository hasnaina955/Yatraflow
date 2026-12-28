// The footer looks the same under every page. The home page once painted it dark
// teal and swapped some of its tokens, so the scene's own ink could not be read.
// No page may recolour the footer, and its text must clear AA on its paper.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import postcss, { type Rule } from 'postcss'

const root = new URL('../', import.meta.url)
const read = (rel: string) => readFileSync(new URL(rel, root), 'utf8').replace(/\r\n/g, '\n')
const sheets = readdirSync(new URL('src/', root), { recursive: true, encoding: 'utf8' })
  .map(name => `src/${name.replaceAll('\\', '/')}`)
  .filter(name => name.endsWith('.css'))

const OWNERS = new Set(['src/styles/components/site-footer.css', 'src/styles/components/footer-crew.css'])
const BASE = 'src/styles/legacy/02-select-and-print.css'
const PAINT = /^(--.*|color|background.*|filter|opacity|mix-blend-mode)$/

/** Rules that reach the shared footer, or something inside it. */
function footerRules(file: string): Rule[] {
  const found: Rule[] = []
  postcss.parse(read(file), { from: file }).walkRules(rule => {
    if (/\.(footer|footer-(?!route-mark)[\w-]+)(?![\w-])/.test(rule.selector)) found.push(rule)
  })
  return found
}

function tokens(theme: 'light' | 'dark'): Map<string, string> {
  const found = new Map<string, string>()
  postcss.parse(read('src/styles/tokens.css')).walkRules(rule => {
    if (rule.parent?.type !== 'root') return
    const applies = rule.selectors.some(selector => selector === ':root'
      || (theme === 'dark' && /^(:root)?(:where\()?\[data-theme='dark'\]\)?$/.test(selector)))
    if (applies) rule.walkDecls(/^--/, decl => { found.set(decl.prop, decl.value) })
  })
  return found
}
function luminance(name: string, theme: Map<string, string>): number {
  let value = `var(${name})`
  for (let step = 0; step < 8 && value.startsWith('var('); step++) value = theme.get(value.slice(4, -1)) ?? ''
  expect(value, name).toMatch(/^#[0-9A-Fa-f]{6}$/)
  const [r, g, b] = [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16) / 255)
    .map(part => part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (ink: string, paper: string, theme: Map<string, string>) => {
  const [high, low] = [luminance(ink, theme), luminance(paper, theme)].sort((a, b) => b - a)
  return (high + 0.05) / (low + 0.05)
}
const colourOf = (file: string, selector: string) => {
  const rule = footerRules(file).find(each => each.selector === selector && each.parent?.type === 'root')
  let value = ''
  rule?.walkDecls('color', decl => { value = decl.value })
  return /^var\((--[\w-]+)\)$/.exec(value)?.[1] ?? ''
}

describe('the footer keeps its own colours on every page', () => {
  it('lets no page stylesheet paint the footer or change its tokens', () => {
    const paints = sheets.filter(file => !OWNERS.has(file) && file !== BASE).flatMap(file =>
      footerRules(file).flatMap(rule => (rule.nodes ?? []).flatMap(node =>
        node.type === 'decl' && PAINT.test(node.prop) ? [`${file}: ${rule.selector} { ${node.prop} }`] : [])))
    expect(paints).toEqual([])
  })

  it('sits on the page paper, so nothing behind it shows through', () => {
    const base = footerRules(BASE).find(rule => rule.selector === '.footer')
    expect(base?.toString()).toContain('background: var(--pw-paper);')
  })

  it.each(['light', 'dark'] as const)('is readable on that paper in the %s theme', theme => {
    const map = tokens(theme)
    const crew = 'src/styles/components/footer-crew.css'
    const site = 'src/styles/components/site-footer.css'
    const inks = [
      [crew, '.footer-crew-line'], [crew, '.footer-crew-count'], [crew, '.footer-crew-count b'], [crew, '.footer-crew-again'],
      [site, '.footer-brand'], [site, '.footer-brand p + p'], [site, '.footer-group-title'],
      [site, '.footer-group-list .footer-link'], [site, '.footer-legal .footer-link'],
    ]
    for (const [file, selector] of inks) {
      expect(contrast(colourOf(file, selector), '--pw-paper', map), `${selector} in ${theme}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast('--pw-on-sea', '--pw-sea-700', map)).toBeGreaterThanOrEqual(4.5)
  })
})
