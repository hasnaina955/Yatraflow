import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkFit } from '../dev/checkFit.mjs'

describe('group, share and expense fixture control sizes', () => {
  afterEach(() => vi.unstubAllGlobals())

  function sectionWithControl(width: number, height: number) {
    vi.stubGlobal('window', { innerWidth: 390 })
    const control = {
      tagName: 'INPUT',
      className: 'fixture-control',
      offsetWidth: width,
      offsetHeight: height,
      getBoundingClientRect: () => ({ x: 0, left: 0, right: width, width, height }),
    }
    const root = {
      getBoundingClientRect: () => ({ left: 0, right: 390 }),
      querySelectorAll: () => [control],
    }
    return { evaluate: async (measure: (root: unknown, query: string) => unknown, query: string) => measure(root, query) }
  }

  it('accepts a 44 px by 44 px control', async () => {
    await expect(checkFit(sectionWithControl(44, 44), 'input')).resolves.toBeUndefined()
  })

  it.each([[43, 44], [44, 43]])('rejects a %i px by %i px control', async (width, height) => {
    await expect(checkFit(sectionWithControl(width, height), 'input')).rejects.toThrow('44 px target')
  })
})
