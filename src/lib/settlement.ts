// Settlement math (M6 · B4) — the one part of the settle-up feature that is
// arithmetic rather than wiring, extracted from BudgetTab so it can carry unit
// tests (the store-action tests never reach this code). Pure: no store, no
// React, no dates — members in, balances and transfers out.
//
// Semantics (I-19 re-based the first one; the component and these tests moved
// with it):
//  - Fair share is the OPEN (unsettled) TAGGED lines split per head, and those
//    same lines credit whoever fronted them. Both sides come from one
//    population, so the balances net to zero and the settlement transfers
//    balance exactly. It used to be the whole trip estimate
//    (`totals.totalCostInr`), which made "mark settled" a pure record: the right
//    behaviour for a planner, the wrong one for settling up. The estimate still
//    lives in the Budget tab's metric strip, where a planning figure belongs.
//  - SETTLED lines are dropped in here rather than by the caller, so no call
//    site can quietly re-introduce them (the I-19 invariant, pinned by tests).
//  - Only lines TAGGED with a payer move a balance; untagged lines stay in the
//    shared kitty and move nobody — they are outside the fair share too.
//  - The fair share is split across the ACCOUNTS (members), not the traveller
//    count (#548): a guardian account shoulders the share of the travellers
//    who have no account of their own. Balances are rows over members, so the
//    split and the rows must measure the same population or the card can
//    never net to zero.
//  - A per-person line is multiplied by the trip's TRAVELLER count — whoever
//    fronted it paid for every human, accounted or not — with a floor of 1 so
//    a 0/undefined head count cannot divide by zero. Only the split is per
//    account; the expansion follows travellers, so the card's total still
//    matches the expense table's group-total display.
//  - A payer who is not a member (stale row, removed crew member) sits
//    outside the card entirely (#548): openTaggedLines drops their lines, so
//    they feed neither the fair share nor a credit. A line whose credit
//    landed nowhere would strand its own share on the other rows and break
//    the net-zero sum again. The line still shows in the settle strip, where
//    it can be marked settled.
import type { Expense, ID, CachedUser } from '../data/types'
import { allowedAmount } from './expenseAmount'

export interface BalanceRow {
  id: ID
  user?: CachedUser
  /** Total amount this member fronted (tagged lines, perPerson expanded). */
  paid: number
  /** paid − fairShare. Positive = owed money; negative = owes. */
  bal: number
}

export interface Transfer {
  from: { id: ID; user?: CachedUser }
  to: { id: ID; user?: CachedUser }
  amount: number
}

/** The fair share each account owes: the total divided across `splitAcross`
 *  shares, floored at 1 (#548: the balances card passes its member count, so
 *  a family of four travellers on two accounts splits the total two ways).
 *  Exported for the card's copy, which prints it even when balances are
 *  hidden. */
export function fairSharePerHead(splitAcross: number, totalCostInr: number): number {
  return totalCostInr / Math.max(1, splitAcross)
}

/** One line's credited amount: a per-person line covers the whole head count.
 *  #382: an amount the store would refuse counts as zero here rather than
 *  poisoning every balance — the rule is the writers' own
 *  (lib/expenseAmount), so the settlement math and the Budget tab can never
 *  disagree about what a line is worth. */
function lineAmount(e: Expense, heads: number): number {
  const amount = allowedAmount(e.amountInr)
  if (amount === null) return 0
  return e.perPerson ? amount * heads : amount
}

/** Total of a set of lines, with per-person amounts expanded. No policy of its
 *  own — callers choose the population (the card sums the settled history with
 *  this to print what has already left the balances). */
export function linesTotal(expenses: Expense[], travellers: number): number {
  const heads = Math.max(1, travellers)
  let total = 0
  for (const e of expenses) total += lineAmount(e, heads)
  return total
}

/**
 * The population the balances measure: the OPEN lines whose payer is in the
 * crew. Settled lines are done, untagged ones sit in the shared kitty without
 * owing anybody anything, and a payer who has left the trip credits nobody —
 * #548: such a line must not feed the fair share either, or its unclaimed
 * credit strands the share on the remaining rows and the card stops netting
 * to zero. One predicate, both consumers (the balances and the card's "still
 * to square up" total), so the two figures can never disagree.
 */
export function openTaggedLines(expenses: Expense[], memberIds: ID[]): Expense[] {
  const inCrew = new Set(memberIds)
  return expenses.filter(e => !e.settled && e.paidBy != null && inCrew.has(e.paidBy))
}

/**
 * Per-member balances for a trip: everyone's fair share is the OPEN
 * crew-tagged lines' total split across the MEMBERS (floor 1), and those same
 * lines credit whoever fronted them. Per-person lines expand to the trip's
 * traveller count, not the member count — the money fronted is real either
 * way — while the split follows the accounts (#548), so a guardian account
 * shoulders the travellers who have no account of their own. Both sides of
 * the subtraction draw on one population with one expansion, so the balances
 * net to zero across the crew and the settlement transfers balance exactly;
 * settle every line and every row reads 0.
 *
 * `travellers` drives the per-person expansion only; the split ignores it.
 * Pass the trip's WHOLE expense list — settled and non-member lines are
 * filtered in here (I-19 and #548), never by the caller. Sorted richest-first
 * (the balances card's display order). `getUser` is an injected lookup so
 * this module never imports the store.
 */
export function computeBalances(
  members: { userId: ID }[],
  expenses: Expense[],
  travellers: number,
  getUser?: (id: ID) => CachedUser | undefined,
): BalanceRow[] {
  const heads = Math.max(1, travellers)
  const open = openTaggedLines(expenses, members.map(m => m.userId))
  const paidPaise = new Map<ID, number>()
  let totalPaise = 0
  for (const e of open) {
    const paise = Math.round(lineAmount(e, heads) * 100)
    if (!Number.isSafeInteger(paise) || !Number.isSafeInteger(totalPaise + paise)) continue
    const payer = e.paidBy as ID
    paidPaise.set(payer, (paidPaise.get(payer) ?? 0) + paise)
    totalPaise += paise
  }
  const count = Math.max(1, members.length)
  const sharePaise = Math.floor(totalPaise / count)
  const remainder = totalPaise % count
  // Use stable account IDs so the extra paise go to the same members on every device.
  const extraPaise = new Set(members.map(m => m.userId).sort().slice(0, remainder))
  return members
    .map(({ userId }) => {
      const paid = paidPaise.get(userId) ?? 0
      const share = sharePaise + (extraPaise.has(userId) ? 1 : 0)
      return { id: userId, user: getUser?.(userId), paid: paid / 100, bal: (paid - share) / 100 }
    })
    .sort((a, b) => b.bal - a.bal)
}

const settlementFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })

export function formatSettlementInr(amount: number): string {
  if (!Number.isFinite(amount)) return 'Not available'
  return settlementFormatter.format(amount).replace(/\.00$/, '')
}

/** Match the biggest remaining debtor and creditor using integer paise. */
export function settleBalances(balances: BalanceRow[]): Transfer[] {
  const amounts = balances
    .map(row => ({ row, paise: Math.round(row.bal * 100) }))
    .filter(entry => Number.isSafeInteger(entry.paise))
  const creditors = amounts.filter(entry => entry.paise > 0).sort((a, b) => b.paise - a.paise)
  const debtors = amounts.filter(entry => entry.paise < 0).sort((a, b) => a.paise - b.paise)
  const transfers: Transfer[] = []
  let ci = 0, di = 0
  while (ci < creditors.length && di < debtors.length) {
    const creditor = creditors[ci]
    const debtor = debtors[di]
    const paise = Math.min(creditor.paise, -debtor.paise)
    transfers.push({ from: { id: debtor.row.id, user: debtor.row.user }, to: { id: creditor.row.id, user: creditor.row.user }, amount: paise / 100 })
    creditor.paise -= paise
    debtor.paise += paise
    if (creditor.paise === 0) ci++
    if (debtor.paise === 0) di++
  }
  return transfers
}
