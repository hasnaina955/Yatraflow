import { describe, expect, it } from 'vitest'
import { localWorkerLimit } from '../scripts/test-workers'

describe('local Vitest workers', () => {
  it.each([
    [12, 0, 1],
    [12, 1.8, 1],
    [12, 2, 2],
    [12, 3.9, 2],
    [12, 4, 3],
    [32, 64, 3],
    [4, 16, 2],
    [2, 16, 1],
    [1, 16, 1],
  ])('limits %i CPUs with %s GiB free to %i workers', (cpus, free, expected) => {
    expect(localWorkerLimit(cpus, free * 2 ** 30)).toBe(expected)
  })
})
