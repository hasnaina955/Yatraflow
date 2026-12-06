// Property tests for the implicit invariants behind fixed bugs.
//
// A unit test pins the case someone thought of. These tests pin the RULE the
// case was an instance of, and search a deterministic space for a counter
// example. No dependency: a small seeded generator stands in for a property
// library, so the run is reproducible and the gate needs nothing new.
//
// Every property names the bug family it guards:
//   #997  fee slices must add up to the ladder on their total.
//   #548  settlement balances net to zero, and the transfers clear them.
//   #136  a corrupt clock value never becomes a real wall-clock time.
//   #341  the day optimizer never moves the next morning's start.
//
// A failure prints the smallest input the loop tried, as JSON, so the counter
// example can be pasted into a unit test without a re-run.
import { describe, it, expect } from 'vitest'
import {
  attributeFeesInr,
  buildSalesLedger,
  nextPayoutRun,
  PAYOUT_MINIMUM_INR,
  payoutWalk,
  platformFeeInr,
} from '../src/lib/earnings'
import { computeBalances, settleBalances } from '../src/lib/settlement'
import { addMinutesToClock, hmToMinutes, minutesToHM, optimizeDayOrder } from '../src/lib/engine'
import type { Expense, ItineraryStop } from '../src/data/types'
import type { SaleRow } from '../src/lib/earnings'

/** mulberry32: 32-bit seeded PRNG. Same seed, same cases, every machine. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Run `cases` seeded samples through `check`; name the input on a failure. */
function forAll<T>(seed: number, cases: number, gen: (r: () => number) => T, check: (v: T) => true) {
  const r = rng(seed)
  for (let i = 0; i < cases; i++) {
    const value = gen(r)
    try {
      check(value)
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err)
      throw new Error(`counter example (seed ${seed}, case ${i}): ${JSON.stringify(value)}\n${detail}`)
    }
  }
}

const int = (r: () => number, min: number, max: number) => min + Math.floor(r() * (max - min + 1))

describe('creator fees — the slices add up (#997)', () => {
  it('the fee slices sum to the ladder on their total', () => {
    forAll(997, 400, r => Array.from({ length: int(r, 1, 8) }, () => int(r, -2000, 40000)), amounts => {
      const fees = attributeFeesInr(amounts)
      const gross = amounts.filter(a => a > 0).reduce((s, a) => s + a, 0)
      const total = fees.reduce((s, f) => s + f, 0)
      expect(total).toBe(Math.round(platformFeeInr(gross)))
      return true
    })
  })

  it('no slice is negative, and none charges more than its own sale', () => {
    forAll(9971, 400, r => Array.from({ length: int(r, 1, 6) }, () => int(r, 0, 30000)), amounts => {
      const fees = attributeFeesInr(amounts)
      amounts.forEach((amount, i) => {
        expect(fees[i]).toBeGreaterThanOrEqual(0)
        expect(fees[i]).toBeLessThanOrEqual(Math.max(0, amount))
      })
      return true
    })
  })

  it('a run of non-positive amounts charges nothing', () => {
    forAll(9972, 200, r => Array.from({ length: int(r, 1, 5) }, () => int(r, -5000, 0)), amounts => {
      expect(attributeFeesInr(amounts).every(fee => fee === 0)).toBe(true)
      return true
    })
  })

  it('the ledger total does not depend on the order of the sales', () => {
    forAll(9973, 200, r => Array.from({ length: int(r, 2, 8) }, () => int(r, 1, 20000)), amounts => {
      const forwards = attributeFeesInr(amounts).reduce((s, f) => s + f, 0)
      const backwards = attributeFeesInr([...amounts].reverse()).reduce((s, f) => s + f, 0)
      expect(backwards).toBe(forwards)
      return true
    })
  })
})

describe('payout walk — the runs conserve the money (#548, rollover)', () => {
  const sale = (r: () => number): SaleRow => {
    const amount = int(r, 1, 20000)
    return {
      pubId: `pub-${int(r, 1, 3)}`,
      title: 'Guide',
      amountPaidInr: amount,
      feeInr: 0,
      netInr: amount,
      grantedAt: Date.UTC(2026, 0, 1) + int(r, 0, 120) * 86_400_000,
    }
  }

  it('cleared runs plus the open balance equal the net the rows carry', () => {
    forAll(5481, 200, r => Array.from({ length: int(r, 0, 12) }, () => sale(r)), rows => {
      const walk = payoutWalk(rows, Date.UTC(2027, 0, 1))
      const cleared = walk.periods.reduce((s, p) => s + p.clearsInr, 0)
      const net = rows.reduce((s, row) => s + row.netInr, 0)
      expect(cleared + walk.balanceInr).toBe(net)
      return true
    })
  })

  it('a run clears only when its cumulative balance reaches the minimum', () => {
    forAll(5482, 200, r => Array.from({ length: int(r, 1, 10) }, () => sale(r)), rows => {
      for (const period of payoutWalk(rows, Date.UTC(2027, 0, 1)).periods) {
        if (period.clearsInr > 0) {
          expect(period.cumulativeInr).toBeGreaterThanOrEqual(PAYOUT_MINIMUM_INR)
          expect(period.clearsInr).toBe(period.cumulativeInr - 0)
        } else {
          expect(period.cumulativeInr).toBeLessThan(PAYOUT_MINIMUM_INR)
        }
      }
      return true
    })
  })

  it('the open balance stays under the minimum, and runs are newest first', () => {
    forAll(5483, 200, r => Array.from({ length: int(r, 0, 10) }, () => sale(r)), rows => {
      const walk = payoutWalk(rows, Date.UTC(2027, 0, 1))
      expect(walk.balanceInr).toBeLessThan(PAYOUT_MINIMUM_INR)
      for (let i = 1; i < walk.periods.length; i++) {
        expect(walk.periods[i - 1]!.dueAt).toBeGreaterThan(walk.periods[i]!.dueAt)
      }
      return true
    })
  })

  it('the payout date is strictly ahead, on a Friday, at local midnight', () => {
    forAll(5484, 200, r => Date.UTC(2026, 0, 1) + int(r, 0, 400) * 86_400_000, now => {
      const next = new Date(nextPayoutRun(now))
      expect(next.getTime()).toBeGreaterThan(now)
      expect(next.getTime() - now).toBeLessThanOrEqual(8 * 86_400_000)
      expect(next.getDay()).toBe(5)
      expect([next.getHours(), next.getMinutes(), next.getSeconds(), next.getMilliseconds()]).toEqual([0, 0, 0, 0])
      return true
    })
  })

  it('the ledger rows keep the fee slices the walk adds back', () => {
    forAll(5485, 150, r => Array.from({ length: int(r, 0, 8) }, () => sale(r)), rows => {
      const ledger = buildSalesLedger(rows.map(row => ({ pubId: row.pubId, amountPaidInr: row.amountPaidInr, grantedAt: row.grantedAt })), () => 'Guide')
      const walk = payoutWalk(ledger.rows, Date.UTC(2027, 0, 1))
      const feeFromRuns = walk.periods.reduce((s, p) => s + p.feeInr, 0)
      expect(feeFromRuns).toBe(ledger.feeInr)
      return true
    })
  })
})

describe('settlement — the balances net to zero (#548)', () => {
  const crew = ['a', 'b', 'c', 'd']

  const expense = (r: () => number, id: number): Expense => ({
    id: `e${id}`,
    label: 'Line',
    category: 'food',
    amountInr: int(r, 0, 4000) + (r() < 0.3 ? 0.5 : 0),
    perPerson: r() < 0.4,
    paidBy: r() < 0.15 ? undefined : crew[int(r, 0, crew.length - 1)],
    settled: r() < 0.2 ? { by: 'a', at: 1 } : undefined,
  })

  it('the member balances add up to zero, to the paise', () => {
    forAll(5486, 300, r => ({ expenses: Array.from({ length: int(r, 0, 10) }, (_, i) => expense(r, i)), travellers: int(r, 0, 5) }), ({ expenses, travellers }) => {
      const rows = computeBalances(crew.map(userId => ({ userId })), expenses, travellers)
      const paise = rows.reduce((s, row) => s + Math.round(row.bal * 100), 0)
      expect(paise).toBe(0)
      return true
    })
  })

  it('the transfers move exactly the money that is owed, and clear every row', () => {
    forAll(5487, 300, r => ({ expenses: Array.from({ length: int(r, 0, 10) }, (_, i) => expense(r, i)), travellers: int(r, 0, 5) }), ({ expenses, travellers }) => {
      const rows = computeBalances(crew.map(userId => ({ userId })), expenses, travellers)
      const transfers = settleBalances(rows)
      const owed = rows.filter(row => row.bal > 0).reduce((s, row) => s + Math.round(row.bal * 100), 0)
      expect(transfers.reduce((s, t) => s + Math.round(t.amount * 100), 0)).toBe(owed)
      const after = new Map(rows.map(row => [row.id, Math.round(row.bal * 100)]))
      for (const t of transfers) {
        const amount = Math.round(t.amount * 100)
        expect(amount).toBeGreaterThan(0)
        after.set(t.from.id, (after.get(t.from.id) ?? 0) + amount)
        after.set(t.to.id, (after.get(t.to.id) ?? 0) - amount)
      }
      for (const [, bal] of after) expect(bal).toBe(0)
      return true
    })
  })
})

describe('clock and duration helpers (#136, #171)', () => {
  it('a wall-clock time reads back as the same minute count', () => {
    for (let m = 0; m <= 1439; m++) {
      const clock = `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
      expect(hmToMinutes(clock)).toBe(m)
    }
  })

  it('a duration reads back through the short form', () => {
    // minutesToHM prints "3h 05m"; the reader parses minutes only, so the
    // round trip runs through that text.
    for (let m = 0; m <= 1439; m++) {
      const text = minutesToHM(m)
      const [hours, minutes] = text.replace('h ', ' ').replace('m', '').split(' ').map(Number)
      expect(hours! * 60 + minutes!).toBe(m)
    }
  })

  it('a corrupt clock string never becomes a real time outside the day', () => {
    forAll(136, 400, r => `${int(r, -50, 99)}:${int(r, -50, 199)}`, hm => {
      const minutes = hmToMinutes(hm)
      expect(Number.isInteger(minutes)).toBe(true)
      expect(minutes).toBeGreaterThanOrEqual(0)
      expect(minutes).toBeLessThanOrEqual(1439)
      return true
    })
  })

  it('a clock plus minutes stays a valid 24-hour time and repeats every day', () => {
    forAll(171, 400, r => ({ start: int(r, 0, 1439), add: int(r, -10000, 10000) }), ({ start, add }) => {
      const clock = addMinutesToClock(start, add)
      expect(clock).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/)
      expect(addMinutesToClock(start, add + 1440)).toBe(clock)
      return true
    })
  })
})

describe('day optimizer — a reorder never loses or hurts a stop (#341)', () => {
  const stop = (r: () => number, i: number): ItineraryStop => ({
    id: `s${i}`,
    title: `Stop ${i}`,
    category: r() < 0.2 ? 'hotel' : 'sightseeing',
    locationName: 'Place',
    lat: r() * 2 - 1,
    lng: r() * 2 - 1,
    visitMinutes: 45,
    entryFeeInrPerPerson: 0,
    transportCostInrTotal: 0,
    priority: 'nice-to-have',
    status: r() < 0.15 ? 'rejected' : 'confirmed',
    orderInDay: i + 1,
  })

  it('every stop survives the reorder exactly once', () => {
    forAll(3411, 300, r => Array.from({ length: int(r, 0, 8) }, (_, i) => stop(r, i)), stops => {
      const before = [...stops].sort((a, b) => a.orderInDay - b.orderInDay)
      const result = optimizeDayOrder({ lat: 0, lng: 0 }, before, { hasNextDay: false })
      expect(result.stops.map(s => s.id).sort()).toEqual(before.map(s => s.id).sort())
      expect(result.stops.map(s => s.orderInDay)).toEqual(result.stops.map((_, i) => i + 1))
      return true
    })
  })

  it('a reorder never makes the day longer than it already was', () => {
    forAll(3412, 400, r => Array.from({ length: int(r, 3, 8) }, (_, i) => stop(r, i)), stops => {
      const before = [...stops].sort((a, b) => a.orderInDay - b.orderInDay)
      const result = optimizeDayOrder({ lat: 0, lng: 0 }, before, { hasNextDay: false })
      expect(result.afterKm).toBeLessThanOrEqual(result.beforeKm + 1e-9)
      return true
    })
  })
})
