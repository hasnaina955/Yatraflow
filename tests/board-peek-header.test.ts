// ============ Board "View map" peek shows each day's full header ============
// Each day column fits its own stops, so a percentage translateY cuts headers
// at different heights. BoardView measures each column and its .board-col-header
// to set --board-peek-y in px, and board-04.css consumes that variable.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

describe('board map-focus peek header', () => {
  const boardCss = read('../src/styles/components/board-04.css')
  const boardView = read('../src/components/BoardView.tsx')

  it('replaces the fixed 88% translateY with --board-peek-y in board-04.css', () => {
    expect(boardCss).not.toContain('translateY(88%)')
    expect(boardCss).toMatch(/\.board--mapfocus\s+\.board-col\s*\{\s*transform:\s*translateY\(var\(--board-peek-y/)
  })

  it('preserves the column slide transition, stagger, and reduced-motion rules', () => {
    expect(boardCss).toContain('transform var(--motion-slow) var(--ease-glide)')
    expect(boardCss).toContain('.board--mapfocus .board-col:nth-child(2)')
    expect(boardCss).toContain('@media (prefers-reduced-motion: reduce)')
  })

  it('measures each column header in BoardView and writes --board-peek-y directly', () => {
    expect(boardView).toContain('.board-col-header')
    expect(boardView).toContain("setProperty('--board-peek-y'")
    expect(boardView).toContain('ResizeObserver')
  })
})
