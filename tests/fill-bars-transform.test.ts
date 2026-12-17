import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// #680: the six fill bars move on transform, not on width. Each fill is as wide as
// its track and slides on translateX. The track has `overflow: hidden`, so it clips
// the part of the fill outside it, and the fill keeps its round end at every value.
// A width transition makes the browser lay the page out again on each frame.

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '')

/** Bodies of the top-level rules whose selector is exactly `selector`. */
function rules(css: string, selector: string): string[] {
  const out: string[] = []
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const m of css.matchAll(new RegExp(`(?:^|\\n|\\})\\s*${esc}\\s*\\{([^}]*)\\}`, 'g'))) out.push(m[1])
  return out
}

const FILLS: Array<[file: string, selector: string, track: [file: string, selector: string]]> = [
  ['src/styles/components/board-02.css', '.board-load-fill', ['src/styles/components/board-02.css', '.board-load-track']],
  ['src/styles/components/map-v2-rail.css', '.mv2-lens-rail-progress-fill', ['src/styles/components/map-v2-rail.css', '.mv2-lens-rail-progress']],
  ['src/styles/components/map-v2-rail.css', '.mv2-budget-progress-fill', ['src/styles/components/map-v2-rail.css', '.mv2-budget-progress']],
  ['src/styles/legacy/01-foundations.css', '.health-bar > i', ['src/styles/legacy/01-foundations.css', '.health-bar']],
  ['src/styles/pages/group-input.css', '.gin-fill', ['src/styles/pages/group-input.css', '.gin-track']],
  ['src/styles/components/creator-kit.css', '.cr-meter__fill', ['src/styles/components/creator-kit.css', '.cr-meter__track']],
]

const STYLE_FILES = [...new Set([...FILLS.map((f) => f[0]), 'src/styles/pages/creator.css'])]

describe('#680: fill bars slide on transform', () => {
  for (const [file, selector, [trackFile, trackSel]] of FILLS) {
    it(`${selector} is full width, placed by transform, and its track clips it`, () => {
      const body = rules(read(file), selector).join(';')
      expect(body, selector).toMatch(/width:\s*100%/)
      expect(body, selector).toMatch(/transform:\s*translateX\(/)
      expect(body, selector).not.toMatch(/transform-origin/)
      expect(rules(read(trackFile), trackSel).join(';'), trackSel).toMatch(/overflow:\s*hidden/)
    })
  }

  it('no rule for a fill bar transitions width', () => {
    for (const file of STYLE_FILES) {
      const css = read(file)
      for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
        const sel = m[1].trim()
        if (!FILLS.some(([, s]) => sel.includes(s))) continue
        expect(m[2], `${file}: ${sel}`).not.toMatch(/transition:[^;]*\bwidth\b/)
        // A width set by a value step or class would undo the full-width fill.
        expect(m[2], `${file}: ${sel}`).not.toMatch(/(?:^|;)\s*width:(?!\s*100%)/)
      }
    }
  })

  it('the entrance keyframes slide the fill in and end at its own value', () => {
    // No `to` frame: the animation ends at the fill's value transform.
    const css = STYLE_FILES.map(read).join('\n')
    for (const name of ['board-load-in', 'gin-grow-x', 'crMeterGrow']) {
      expect(css).toMatch(new RegExp(`@keyframes ${name}\\s*\\{\\s*from\\s*\\{\\s*transform:\\s*translateX\\(-100%\\);\\s*\\}\\s*\\}`))
    }
  })

  it('reduced motion stops the movement but keeps the value transform', () => {
    const kit = read('src/styles/components/creator-kit.css')
    const reduce = kit.slice(kit.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
    const fill = reduce.match(/\.cr-meter__fill\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(fill).toMatch(/animation:\s*none/)
    expect(fill).toMatch(/transition:\s*none/)
    expect(fill).not.toMatch(/transform:\s*none/)
  })
})
