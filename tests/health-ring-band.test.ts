// ============ My trips health ring: the band word is visible, and read once ============
// The ring's svg carries the full label (score and band). The band word under the ring is
// visible text, so it is hidden from assistive tech to avoid a second announcement.
// Source-level pins, read with CRLF folded to LF.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')

describe('My trips health ring band word', () => {
  const RING = read('src/components/trips/HealthRing.tsx')
  const CSS = read('src/styles/legacy/09-trips-list.css')

  it('keeps the full label on the svg, so the ring is still named for assistive tech', () => {
    expect(RING).toContain('role="img" aria-label={label}')
    expect(RING).toContain('<title>{label}</title>')
  })

  it('shows the band word as visible text and hides it from assistive tech', () => {
    expect(RING).toMatch(/<span className=\{`mt-ring-band mt-ring-band--\$\{tone\}`\} aria-hidden="true">\{health\.band\}<\/span>/)
  })

  it('styles the band word at 12px or larger, which fits a 320px card', () => {
    expect(CSS).toMatch(/\.mt-ring-band \{ font-size: 12px;/)
  })
})
