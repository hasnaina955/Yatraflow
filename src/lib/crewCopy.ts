// ============ Crew wording ============
// The people planning a trip are the crew. The people going are travellers.
// "Member" stays for an access role (Share, settings, admin, store), never for
// a count of the people planning. One helper keeps the visible text and the
// aria label of each count in step.

/** "1 crew member" for one person, "3 in the crew" for more. */
export function crewCountLabel(count: number): string {
  return count === 1 ? '1 crew member' : `${count} in the crew`
}
