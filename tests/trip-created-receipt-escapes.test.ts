import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync('src/pages/TripCreated.tsx', 'utf8').replace(/\r\n/g, '\n')

describe('rough-take receipt text (#1364)', () => {
  it('types the middle dot in JSX text', () => {
    expect(source).toContain('{trip.days.length} days · {trip.travellers} travellers')
    expect(source).toContain(": ''} · {trip.days.length} days")
    expect(source).toContain('Every number shows its math · YatraFlow')
  })
})
