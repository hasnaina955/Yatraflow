import { describe, it, expect, vi } from 'vitest'
import { readProfileCards, readPublications } from '../src/store/publicCatalogue'

const { client } = vi.hoisted(() => ({ client: { from: vi.fn(), rpc: vi.fn() } }))
vi.mock('../src/lib/supabase', () => ({ supabase: client }))

function server(size: number, cap: number) {
  const records = Array.from({ length: size }, (_, i) => ({ id: String(i).padStart(5, '0') }))
  const builder = {
    select: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    eq: vi.fn().mockResolvedValue({ data: records.slice(0, 1), error: null }),
    range: vi.fn(async (first: number, last: number) => ({
      data: records.slice(first, Math.min(first + cap, last + 1)), count: size, error: null,
    })),
  }
  client.from.mockReturnValue(builder)
  client.rpc.mockReturnValue(builder)
  return { builder, records }
}

describe('public catalogue requests', () => {
  it('continues after a short page and omits detail fields for guest lists', async () => {
    const { builder, records } = server(1201, 500)
    expect((await readPublications('browse')).data).toEqual(records)
    // A multi-page read repeats the pages to confirm that the list stayed stable.
    expect(builder.range.mock.calls.map(([start]) => start)).toEqual([0, 500, 1000, 0, 500, 1000])
    expect(builder.select.mock.calls[0][0]).not.toContain('travel_tips')
    // The stability pass reads only the key column.
    expect(builder.select.mock.calls.some(([columns]) => columns === 'id')).toBe(true)
    expect(builder.order).toHaveBeenCalledWith('id')
    expect((await readProfileCards()).data).toEqual(records)
  })
  it('opens a direct guide by ID with the full detail fields', async () => {
    const { builder } = server(100, 10)
    await readPublications('guide:00001')
    expect(builder.eq).toHaveBeenCalledWith('id', '00001')
    expect(builder.select.mock.calls[0][0]).toContain('travel_tips')
    expect(builder.range).not.toHaveBeenCalled()
  })
  it('rejects incomplete or repeated pages so a reconnect cannot delete good rows', async () => {
    const { builder, records } = server(3, 2)
    builder.range.mockResolvedValueOnce({ data: [], count: 3, error: null })
    expect((await readPublications()).data).toBeNull()
    builder.range.mockResolvedValue({ data: records.slice(0, 2), count: 3, error: null })
    expect((await readProfileCards()).error).toBeTruthy()
  })
})
