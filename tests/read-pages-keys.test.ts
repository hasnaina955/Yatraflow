import { describe, expect, it } from 'vitest'
import { readPages } from '../src/store/readPages'

type Row = Record<string, unknown>
const fullRow = (i: number) => ({ id: `id-${i}`, payload: 'x'.repeat(200) })

function pagedServer(rows: Row[], keyRows: Row[] = rows.map(row => ({ id: row.id })), cap = 2) {
  const queries: number[] = []
  const keyQueries: number[] = []
  const page = (source: Row[]) => (offset: number) => ({
    order() { return this },
    range(first: number, last: number) {
      return Promise.resolve({
        data: source.slice(first, Math.min(first + cap, last + 1)),
        count: source.length,
        error: null,
      })
    },
    setHeader() { return this },
  })
  return {
    queries, keyQueries,
    query: (offset: number) => { queries.push(offset); return page(rows)(offset) },
    keyQuery: (offset: number) => { keyQueries.push(offset); return page(keyRows)(offset) },
  }
}

describe('readPages keys-only stability pass', () => {
  it('returns the full rows from the first pass and reads only keys in the second pass', async () => {
    const rows = [0, 1, 2, 3, 4].map(fullRow)
    const s = pagedServer(rows)
    const result = await readPages(s.query as never, { live: () => true }, ['id'], s.keyQuery as never)
    expect(result.error).toBeNull()
    expect(result.data).toEqual(rows)
    expect(s.queries).toEqual([0, 2, 4])
    expect(s.keyQueries).toEqual([0, 2, 4])
  })

  it('still rejects a list whose keys changed between the two passes', async () => {
    const rows = [0, 1, 2, 3, 4].map(fullRow)
    const shifted = [0, 1, 2, 3, 9].map(fullRow).map(row => ({ id: row.id }))
    const s = pagedServer(rows, shifted)
    const result = await readPages(s.query as never, { live: () => true }, ['id'], s.keyQuery as never)
    expect(result.data).toBeNull()
    expect((result.error as Error).message).toBe('Unstable list')
  })

  it('rejects a keys-only pass that returns a changed total', async () => {
    const rows = [0, 1, 2, 3, 4].map(fullRow)
    const keys = rows.map(row => ({ id: row.id }))
    let calls = 0
    const keyQuery = (offset: number) => {
      calls += 1
      const total = calls > 2 ? keys.length + 1 : keys.length
      return {
        order() { return this },
        range(first: number, last: number) {
          return Promise.resolve({
            data: keys.slice(first, Math.min(first + 2, last + 1)),
            count: total,
            error: null,
          })
        },
        setHeader() { return this },
      }
    }
    const s = pagedServer(rows)
    const result = await readPages(s.query as never, { live: () => true }, ['id'], keyQuery as never)
    expect(result.data).toBeNull()
    expect(result.error).toBeTruthy()
  })
})
