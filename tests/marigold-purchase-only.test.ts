// ============ Filled marigold is for purchase only ============
// The filled marigold button (btn-saffron) marks a price or an unlock. Every
// other primary action is filled teal (btn-primary). Where a filled teal already
// sits beside an action, that action is an outline. This scan reads the source
// and fails when a file outside the allowlist takes the marigold class.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

/** The only files that may render a filled marigold button. Each one is a purchase. */
const PURCHASE_FILES = ['src/pages/PublicItinerary.tsx']

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) return sourceFiles(full)
    return /\.(tsx|ts)$/.test(name) ? [full] : []
  })
}

/** The code lines of a file, with comment lines removed, so prose cannot match. */
function codeLines(file: string): string {
  return readFileSync(file, 'utf8')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter(line => !/^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line))
    .join('\n')
}

describe('btn-saffron is the purchase marigold', () => {
  it('only the purchase files render a filled marigold button', () => {
    const found = sourceFiles(path.join(ROOT, 'src'))
      .filter(file => /\bbtn-saffron\b/.test(codeLines(file)))
      .map(file => path.relative(ROOT, file).split(path.sep).join('/'))
      .sort()
    expect(found).toEqual([...PURCHASE_FILES].sort())
  })

  it('the Overview fix action never takes marigold, in any state', () => {
    const css = readFileSync(path.join(ROOT, 'src/styles/legacy/16-motion-and-cover-v2.css'), 'utf8').replace(/\r\n/g, '\n')
    const blocks = [...css.matchAll(/\.ovw2-health-act \.ovw-btn(?:--primary)?[^{]*\{([^}]*)\}/g)].map(m => m[0])
    expect(blocks.length).toBeGreaterThan(3)
    for (const block of blocks) {
      expect(block, block).not.toMatch(/marigold|saffron/)
    }
  })
})
