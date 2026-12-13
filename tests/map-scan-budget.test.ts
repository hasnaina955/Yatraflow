import { describe, expect, it } from 'vitest'
import { MapScanBudget } from '../src/lib/providers/mapScanBudget'

function deferred() {
  let resolve!: () => void
  const settled = new Promise<void>(done => { resolve = done })
  return { settled, resolve }
}

describe('shared Map Places request budget', () => {
  it('runs at most eight unique requests and at most two at once', async () => {
    const budget = new MapScanBudget(() => false)
    let total = 0
    let active = 0
    let max = 0
    const invoke = (id: number) => budget.request(String(id), async () => {
      total++
      max = Math.max(max, ++active)
      await new Promise(resolve => setImmediate(resolve))
      active--
      return { id }
    })
    const requests = Array.from({ length: 15 }, (_, id) => invoke(id))
    const duplicate = invoke(1)
    expect(duplicate).toBe(requests[1])
    const results = await Promise.all(requests)
    expect(total).toBe(8)
    expect(max).toBe(2)
    expect(results[8]).toEqual({})
  })

  it('does not dispatch the queued batch after the provider refuses quota', async () => {
    const quota = new Error('quota')
    const budget = new MapScanBudget(error => error === quota)
    const second = deferred()
    let sent = 0
    const batch = Array.from({ length: 8 }, (_, id) => budget.request(String(id), async () => {
      sent++
      if (id === 0) throw quota
      await second.settled
      return {}
    }))
    const outcome = Promise.allSettled(batch)
    await new Promise(resolve => setImmediate(resolve))
    expect(sent).toBe(2)
    second.resolve()
    expect((await outcome).filter(result => result.status === 'rejected')).toHaveLength(7)
  })
})

describe('adaptive Map Places spend', () => {
  it('holds at four until expanded, then reuses the first pass', async () => {
    const budget = new MapScanBudget(() => false, undefined, 4)
    const calls: number[] = []
    const run = () => Promise.all(Array.from({ length: 10 }, (_, id) => budget.request(String(id), async () => {
      calls.push(id)
      return { id }
    })))
    await run()
    expect(calls).toEqual([0, 1, 2, 3])
    expect(budget.canExpand()).toBe(true)
    expect(budget.expand()).toBe(true)
    const results = await run()
    expect(calls).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(results.slice(0, 8).map(result => result.id)).toEqual(calls)
    expect(budget.canExpand()).toBe(false)
  })
})
