import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync('src/styles/tokens.css', 'utf8').replace(/\r\n/g, '\n')

describe('primary button states (#1371)', () => {
  it('gives hover and pressed their own colours', () => {
    expect(css).toContain('--color-primary-hover: var(--pw-sea-900);')
    expect(css).toContain('--color-primary-active: color-mix(in srgb, var(--pw-sea-900) 82%, #000);')
    expect(css).not.toContain('--color-primary-hover: var(--pw-sea-700);')
    expect(css).not.toContain('--color-primary-active: var(--pw-sea-700);')
  })
})
