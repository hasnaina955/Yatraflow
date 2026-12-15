// ============ Invite recipient copy ============
// The words on /join/<code>. The reader was told by a friend to tap a link, is
// probably on a phone, and has never heard of YatraFlow. Every state is one
// screen: headline, facts, one primary action, one reassurance.
//
// The builder is pure so the rules are testable without a router or a store:
//   - An optional fact that the trip does not have is dropped, never printed as
//     "0 stops", "₹0", "undefined" or a raw id.
//   - A missing owner name degrades the sentence instead of leaving a hole.
//   - The invite's role decides the two role lines. The preview read carries no
//     role, so a role it does not know says what both roles share.
import type { PublishedItinerary } from '../data/types'
import { formatInr } from './engine'

/** The role the invite link admits. Null means the read did not carry it. */
export type InviteRole = 'editor' | 'viewer' | null

/** What the invite screen knows about the trip. Every field but the title is optional. */
export interface InviteFacts {
  tripTitle?: string | null
  /** The route line, already joined ("Goa → Coorg"). */
  route?: string | null
  /** How many people plan it. Absent when the read did not carry a crew. */
  crew?: number | null
  ownerFirstName?: string | null
  startDate?: string | null
  endDate?: string | null
  days?: number | null
  stops?: number | null
  /** The trip's stated spend per person. It is the crew's target, never a
   *  computed estimate, so the copy calls it a budget. */
  perPersonBudget?: number | null
  role?: InviteRole
  /** A paid guide's price, in rupees. Absent means no locked days. */
  paidGuidePrice?: number | null
}

export interface InviteRecipientCopy {
  headline: string
  /** The facts line. Never empty: a trip with no facts says what it is. */
  facts: string
  roleLine: string
  primary: string
  underPrimary: string
  lookFirst: string
  nextSteps: string[]
  /** The paid-guide note, or null when no guide is priced. */
  paidGuideNote: string | null
  /** The quiet FAQ link under the next steps. Its target is a real FAQ section. */
  faqLabel: string
  faqHref: `/${string}`
}

export interface InviteConfirmCopy {
  headline: string
  sub: string
  primary: string
  quiet: string
}

export interface InviteExpiredCopy {
  headline: string
  body: string
  codeLabel: string
  codePlaceholder: string
  codeAction: string
  helpLabel: string
  helpHref: `/${string}`
}

export interface InviteMemberCopy {
  headline: string
  action: string
}

/** The read-only rows behind "Just look at it first": what the invite knows,
 *  with every absent row dropped. */
export function inviteReadOnlyFacts(facts: InviteFacts): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = []
  const route = typeof facts.route === 'string' ? facts.route.trim() : ''
  if (route) rows.push({ label: 'Route', value: route })
  const dates = inviteDateRange(facts.startDate, facts.endDate)
  if (dates) rows.push({ label: 'Dates', value: dates })
  const days = dayNumber(facts.days)
  if (days) rows.push({ label: 'Days', value: String(days) })
  const stops = dayNumber(facts.stops)
  if (stops) rows.push({ label: 'Stops', value: String(stops) })
  const crew = dayNumber(facts.crew)
  if (crew) rows.push({ label: 'Crew', value: `${crew} ${crew === 1 ? 'planner' : 'planners'}` })
  const perPerson = perPersonBudget(facts)
  if (perPerson) rows.push({ label: 'Budget', value: `${formatInr(perPerson)} per person` })
  return rows
}

/** The quiet secondary path. It is always present and always quieter than joining. */
export const INVITE_LOOK_FIRST = 'Just look at it first'

/** Only the head of a name reaches this screen: first name or handle, never a full name.
 *  The server normalises the same way (20261126c_invite_preview_projection.sql), so this
 *  is the render-side half of one rule and not the only guard: a leading '@' comes off a
 *  handle, and a token that still reads as an address, a URL or a phone number is not a
 *  name, so the screen keeps its anonymous wording instead of printing it. */
export function inviteFirstName(name: string | null | undefined): string | null {
  if (typeof name !== 'string') return null
  const token = name.trim().split(/\s+/)[0]
  // A trailing full stop is the end of a sentence, not part of a name.
  const first = token.replace(/^@+/, '').replace(/\.+$/, '')
  if (!first) return null
  if (/[@/:]/.test(first)) return null
  // Digits and phone separators alone are a phone number in any shape
  // (+91.98765.43210, (022).123.4567) or a stray separator ("-", "("). The test
  // names the shapes that cannot be a name, so a name in any script passes.
  if (/^[0-9 ()+.-]+$/.test(first)) return null
  // A dotted alphanumeric token is a web address or a dotted phone number, not a
  // first name: "www.example.com" and "98765.43210" both answer no name.
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(first)) return null
  return first.length > 24 ? `${first.slice(0, 23)}…` : first
}

/** The stated per-person budget, or null. `budgetPerPersonInr` is what the crew
 *  aimed for, so no surface may show it as a computed estimate. */
function perPersonBudget(facts: InviteFacts): number | null {
  const value = facts.perPersonBudget
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null
}

function dayNumber(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null
}

function parseDay(iso: string | null | undefined): Date | null {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
  const date = new Date(`${iso}T00:00:00`)
  return Number.isNaN(date.getTime()) ? null : date
}

function shortDate(date: Date): string {
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

/** "12–17 Dec", "28 Dec – 3 Jan", or "28 Dec 2026 – 3 Jan 2027" across years. */
export function inviteDateRange(startDate: string | null | undefined, endDate: string | null | undefined): string | null {
  const start = parseDay(startDate)
  if (!start) return null
  const end = parseDay(endDate)
  if (!end || end.getTime() === start.getTime()) return shortDate(start)
  const acrossYears = start.getFullYear() !== end.getFullYear()
  if (!acrossYears && start.getMonth() === end.getMonth()) return `${start.getDate()} – ${shortDate(end)}`
  const left = acrossYears
    ? start.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : shortDate(start)
  return `${left} – ${shortDate(end)}`
}

/** The facts parts, in the order the copy lists them. Missing facts are absent here. */
export function inviteFactParts(facts: InviteFacts): string[] {
  const parts: string[] = []
  const dates = inviteDateRange(facts.startDate, facts.endDate)
  if (dates) parts.push(dates)
  const days = dayNumber(facts.days)
  if (days) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`)
  const stops = dayNumber(facts.stops)
  if (stops) parts.push(`${stops} ${stops === 1 ? 'stop' : 'stops'}`)
  const perPerson = perPersonBudget(facts)
  if (perPerson) parts.push(`${formatInr(perPerson)} per person budget`)
  return parts
}

function tripName(facts: InviteFacts): string {
  const name = typeof facts.tripTitle === 'string' ? facts.tripTitle.trim() : ''
  return name || 'a trip'
}

/** State A: a valid invite, signed out. The common case. */
export function recipientInviteCopy(facts: InviteFacts): InviteRecipientCopy {
  const owner = inviteFirstName(facts.ownerFirstName)
  const name = tripName(facts)
  const parts = inviteFactParts(facts)
  const price = typeof facts.paidGuidePrice === 'number' && Number.isFinite(facts.paidGuidePrice) && facts.paidGuidePrice > 0
    ? facts.paidGuidePrice
    : null
  return {
    headline: owner ? `Join ${owner}'s trip.` : `Join ${name}.`,
    facts: [
      ...(owner && facts.tripTitle?.trim() ? [name] : []),
      ...parts,
    ].join(' · ') || 'A group trip on YatraFlow.',
    roleLine: facts.role === 'editor'
      ? 'You’ll see the whole plan: days, stops, drive times and the ₹ split, and you can vote on the open decisions.'
      : facts.role === 'viewer'
        // The role the server enforces (can_comment, is_editor): a viewer reads
        // the plan but cannot edit it, comment on it or vote. The line promises
        // no more than that — notifications reach every member, viewers included.
        ? 'You’ll see the whole plan: days, stops, drive times and the ₹ split. You can’t edit it, comment or vote.'
        : 'You’ll see the whole plan: days, stops, drive times and the ₹ split.',
    primary: 'Join the plan',
    underPrimary: facts.role === 'editor'
      ? 'Free. Sign in or create an account so your vote counts once.'
      : 'Free. Sign in or create an account to see the plan.',
    lookFirst: INVITE_LOOK_FIRST,
    nextSteps: [
      'You can open the trip plan.',
      facts.role === 'editor'
        ? 'Vote on open decisions and see the results.'
        : 'See the stops and travel times for each day.',
      'Everyone sees who paid what, settled at the end, in as few transfers as possible.',
    ],
    paidGuideNote: price
      ? `Part of this plan is a paid guide (${formatInr(price)}). An invite does not unlock the paid guide.`
      : null,
    faqLabel: 'Questions? See the FAQ',
    // Getting started answers the reader's own question: whether an account is needed.
    faqHref: '/faq?section=getting-started',
  }
}

/** State B: a valid invite, signed in. One confirm, then the join. */
export function inviteConfirmCopy(facts: InviteFacts): InviteConfirmCopy {
  const owner = inviteFirstName(facts.ownerFirstName)
  const tail: string[] = []
  const days = dayNumber(facts.days)
  if (days) tail.push(`${days} ${days === 1 ? 'day' : 'days'}`)
  const stops = dayNumber(facts.stops)
  if (stops) tail.push(`${stops} ${stops === 1 ? 'stop' : 'stops'}`)
  const lead = owner ? `${owner} owns this trip.` : 'You were invited.'
  return {
    headline: `Join ${tripName(facts)}?`,
    sub: tail.length ? `${lead} ${tail.join(' · ')}.` : lead,
    primary: 'Join the trip',
    quiet: 'Not now',
  }
}

/** State C: the link is dead, reset, or unknown. The code box is the way back in. */
export function expiredInviteCopy(input: { ownerFirstName?: string | null } = {}): InviteExpiredCopy {
  const owner = inviteFirstName(input.ownerFirstName)
  return {
    headline: 'This invite link has expired.',
    body: owner
      ? `Links can be reset by whoever owns the trip. Ask ${owner} for a fresh one, or enter a new code.`
      : 'Links can be reset by whoever owns the trip. Ask whoever shared it for a fresh one, or enter the code they shared.',
    codeLabel: 'Trip code',
    codePlaceholder: 'GOA-K7QF',
    codeAction: 'Open the trip',
    helpLabel: 'How trip codes work',
    // A query, not a fragment: the native shell routes on the hash, so a
    // '#codes' tail would read as an unknown route.
    helpHref: '/faq?section=codes',
  }
}

/** State D, first half: this account is already on the trip. */
export function alreadyMemberCopy(): InviteMemberCopy {
  return { headline: 'You’re already on this trip.', action: 'Open the plan' }
}

/** The price of the paid guide backing a trip, or null. A published price is
 *  the only source: an unpublished or free publication locks nothing. */
export function paidGuidePriceFor(tripId: string | null | undefined, publications: readonly PublishedItinerary[]): number | null {
  if (!tripId) return null
  for (const pub of publications) {
    if (pub.tripId !== tripId || pub.unpublishedAt) continue
    const price = typeof pub.premiumPriceInr === 'number' && Number.isFinite(pub.premiumPriceInr) && pub.premiumPriceInr > 0
      ? pub.premiumPriceInr
      : null
    if (price) return price
  }
  return null
}

/** How many stops the plan holds. A locked day contributes none: the server
 *  withheld them, so counting its preview would invent a number. */
export function invitesStopCount(days: readonly { stops?: unknown[] | null; locked?: boolean }[] | null | undefined): number {
  if (!Array.isArray(days)) return 0
  let total = 0
  for (const day of days) {
    if (!day || day.locked) continue
    if (Array.isArray(day.stops)) total += day.stops.length
  }
  return total
}
