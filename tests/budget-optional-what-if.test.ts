import { describe, expect, it } from 'vitest'
import { computeOptionalWhatIf } from '../src/lib/budgetOptionalWhatIf'

const OPTIONAL_LINES = [
  { id: 'op1', label: 'Periyar boat safari', amountInr: 1800, perPerson: false },
  { id: 'op2', label: 'Spice garden walk', amountInr: 200, perPerson: true },
  { id: 'op3', label: 'Kalaripayattu show', amountInr: 1400, perPerson: false },
]

describe('computeOptionalWhatIf', () => {
  it('shows the without-all preview when nothing is unticked', () => {
    const res = computeOptionalWhatIf({
      totalCostInr: 62250,
      groupTargetInr: 60000,
      travellers: 4,
      optionalLines: OPTIONAL_LINES,
      untickedIds: new Set(),
    })

    // 1800 + (200 * 4) + 1400 = 4000
    expect(res.hasSelection).toBe(false)
    expect(res.excludedCount).toBe(0)
    expect(res.excludedInr).toBe(0)
    expect(res.allOptionalInr).toBe(4000)
    expect(res.whatIfTotalInr).toBe(62250)
    expect(res.withoutAllOptionalInr).toBe(58250)
    expect(res.displayTotalInr).toBe(58250)
    expect(res.displayTargetRoomInr).toBe(1750)
  })

  it('subtracts only the unticked lines, scaling per-person items by travellers', () => {
    const res = computeOptionalWhatIf({
      totalCostInr: 62250,
      groupTargetInr: 60000,
      travellers: 4,
      optionalLines: OPTIONAL_LINES,
      untickedIds: new Set(['op1', 'op2']),
    })

    // 1800 + (200 * 4) = 2600
    expect(res.hasSelection).toBe(true)
    expect(res.excludedCount).toBe(2)
    expect(res.excludedLines.map(l => l.id)).toEqual(['op1', 'op2'])
    expect(res.excludedInr).toBe(2600)
    expect(res.whatIfTotalInr).toBe(59650)
    expect(res.displayTotalInr).toBe(59650)
    expect(res.displayTargetRoomInr).toBe(350)
  })

  it('reports negative target room when the what-if total stays over target', () => {
    const res = computeOptionalWhatIf({
      totalCostInr: 62250,
      groupTargetInr: 60000,
      travellers: 4,
      optionalLines: OPTIONAL_LINES,
      untickedIds: new Set(['op3']),
    })

    expect(res.excludedInr).toBe(1400)
    expect(res.displayTotalInr).toBe(60850)
    expect(res.displayTargetRoomInr).toBe(-850)
  })

  it('ignores stale unticked IDs that are no longer on the optional list', () => {
    const res = computeOptionalWhatIf({
      totalCostInr: 62250,
      groupTargetInr: 60000,
      travellers: 4,
      optionalLines: OPTIONAL_LINES,
      untickedIds: new Set(['deleted-id']),
    })

    expect(res.hasSelection).toBe(false)
    expect(res.excludedCount).toBe(0)
    expect(res.excludedInr).toBe(0)
    expect(res.displayTotalInr).toBe(58250)
  })

  it('returns null target room when no budget target is set and guards invalid inputs', () => {
    const res = computeOptionalWhatIf({
      totalCostInr: 1000,
      groupTargetInr: 0,
      travellers: 0,
      optionalLines: [
        { id: 'op-bad', label: 'Corrupt', amountInr: Number.NaN, perPerson: false },
        { id: 'op-ok', label: 'Tea', amountInr: 300, perPerson: true },
      ],
      untickedIds: new Set(['op-bad', 'op-ok']),
    })

    expect(res.excludedCount).toBe(2)
    expect(res.excludedInr).toBe(300)
    expect(res.whatIfTotalInr).toBe(700)
    expect(res.displayTargetRoomInr).toBeNull()
  })

  it('preserves non-finite totalCostInr without inventing a number', () => {
    const res = computeOptionalWhatIf({
      totalCostInr: Number.NaN,
      groupTargetInr: 50000,
      travellers: 2,
      optionalLines: OPTIONAL_LINES,
      untickedIds: new Set(['op1']),
    })

    expect(Number.isNaN(res.displayTotalInr)).toBe(true)
    expect(res.displayTargetRoomInr).toBeNull()
  })
})
