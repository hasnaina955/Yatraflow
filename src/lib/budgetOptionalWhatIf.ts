import type { Expense, ID } from '../data/types'
import { allowedAmount } from './expenseAmount'

export interface OptionalWhatIfSummary {
  /** Total estimated trip cost before any what-if exclusions. */
  savedTotalInr: number
  /** Optional lines currently unticked by the user. */
  excludedLines: readonly Pick<Expense, 'id' | 'label' | 'amountInr' | 'perPerson'>[]
  /** Number of currently unticked optional lines. */
  excludedCount: number
  /** Combined INR amount of the unticked optional lines. */
  excludedInr: number
  /** Combined INR amount of all optional lines in the list. */
  allOptionalInr: number
  /** True when at least one valid optional line is unticked. */
  hasSelection: boolean
  /** What-if trip total after subtracting the unticked optional lines. */
  whatIfTotalInr: number
  /** Trip total if all optional lines were dropped. */
  withoutAllOptionalInr: number
  /** Display total for the summary banner: selected what-if when unticked, else all-optional preview. */
  displayTotalInr: number
  /** Remaining room against groupTarget for displayTotalInr, or null when no target is set. */
  displayTargetRoomInr: number | null
}

function headsOf(travellers: number): number {
  return Number.isFinite(travellers) && travellers > 0 ? travellers : 1
}

function expenseGroupCost(e: Pick<Expense, 'amountInr' | 'perPerson'>, heads: number): number {
  const allowed = allowedAmount(e.amountInr)
  if (allowed === null) return 0
  return allowed * (e.perPerson ? heads : 1)
}

/**
 * Pure what-if calculation for unticked optional expense lines.
 * Never mutates the trip or expenses; ignores stale IDs not present in `optionalLines`.
 */
export function computeOptionalWhatIf(args: {
  totalCostInr: number
  groupTargetInr: number
  travellers: number
  optionalLines: readonly Pick<Expense, 'id' | 'label' | 'amountInr' | 'perPerson'>[]
  untickedIds: ReadonlySet<ID>
}): OptionalWhatIfSummary {
  const { totalCostInr, groupTargetInr, travellers, optionalLines, untickedIds } = args
  const heads = headsOf(travellers)
  const hasTarget = Number.isFinite(groupTargetInr) && groupTargetInr > 0

  let allOptionalInr = 0
  let excludedInr = 0
  const excludedLines: Pick<Expense, 'id' | 'label' | 'amountInr' | 'perPerson'>[] = []

  for (const line of optionalLines) {
    const lineCost = expenseGroupCost(line, heads)
    allOptionalInr += lineCost
    if (untickedIds.has(line.id)) {
      excludedLines.push(line)
      excludedInr += lineCost
    }
  }

  const excludedCount = excludedLines.length
  const hasSelection = excludedCount > 0
  const finiteTotal = Number.isFinite(totalCostInr)
  const whatIfTotalInr = finiteTotal ? Math.max(0, totalCostInr - excludedInr) : totalCostInr
  const withoutAllOptionalInr = finiteTotal ? Math.max(0, totalCostInr - allOptionalInr) : totalCostInr
  const displayTotalInr = hasSelection ? whatIfTotalInr : withoutAllOptionalInr
  const displayTargetRoomInr = hasTarget && Number.isFinite(displayTotalInr)
    ? groupTargetInr - displayTotalInr
    : null

  return {
    savedTotalInr: totalCostInr,
    excludedLines,
    excludedCount,
    excludedInr,
    allOptionalInr,
    hasSelection,
    whatIfTotalInr,
    withoutAllOptionalInr,
    displayTotalInr,
    displayTargetRoomInr,
  }
}
