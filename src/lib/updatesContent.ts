// ============ What's new content ============
// The one list behind /updates. One entry per release, newest first. Each entry
// is written for travellers: a version, its date, a one-line title and two to
// four short bullets. Internal, CI, test and refactor work is left out.
//
// Copy carries no em dash, because the app's copy gate forbids it in source literals.

export interface UpdateEntry {
  /** The release version, without its leading v. */
  version: string
  /** The release date, ISO (YYYY-MM-DD). */
  date: string
  title: string
  bullets: readonly string[]
}

export const UPDATES_TITLE = 'What’s new · YatraFlow'
export const UPDATES_DESCRIPTION =
  'Recent YatraFlow releases in plain words, newest first, for planning a trip with your group.'

/** Every release on the page, newest first. */
export const UPDATES_ENTRIES: readonly UpdateEntry[] = [
  {
    version: '0.92.1',
    date: '2026-11-30',
    title: 'Home shows the next stop on a live trip',
    bullets: [
      'On the app Home, a live trip shows its next stop with the planned arrival time.',
      'After the last stop, Home shows the first stop of the next day.',
      'On a phone, a drag near the edge of the Board scrolls the day columns sideways.',
      'A link to another tab of the same trip opens that tab. A link to a day and stop on the timeline opens that day and stop.',
    ],
  },
  {
    version: '0.92.0',
    date: '2026-11-28',
    title: 'Home splits trips into Upcoming and Earlier',
    bullets: [
      'Upcoming holds trips that are live now or start today or later, nearest start first.',
      'Earlier holds trips that have ended, newest end first. A trip with no dates goes last.',
      'Home has a “Got an invite?” card for a pasted link or a join code.',
      'The phone web app has a bottom tab bar, with Add in the centre.',
    ],
  },
  {
    version: '0.91.0',
    date: '2026-11-27',
    title: 'Phone stops open in one sheet, and invite previews are safer',
    bullets: [
      'Phone stops open in one bottom sheet, which shows the stop status and its actions.',
      'The Timeline flags early arrivals.',
      'Chat apps show a general invite card for a shared invite link. Invite previews no longer show trip details to people who are not signed in.',
      'Visitors find How it works and the calculators from the home page, the top menu and the footer.',
    ],
  },
  {
    version: '0.90.0',
    date: '2026-11-26',
    title: 'New FAQ, How it works and About pages',
    bullets: [
      'The FAQ page answers the questions people ask before they invite their friends.',
      'How it works walks you from a rough budget to a settled trip.',
      'The About page tells the YatraFlow story.',
      'An invite link now explains the trip before it asks anyone to join.',
    ],
  },
  {
    version: '0.89.0',
    date: '2026-11-21',
    title: 'Chakra marks key moments and My trips has a new look',
    bullets: [
      'Chakra marks the night halt, the day’s warnings, the budget cap and the offline banner.',
      'Chakra is now the face of the AI companion.',
      'My trips has a new look. Cards across the app lift and settle when you hover over them.',
      'A downloaded trip file no longer includes the join code or the crew list.',
    ],
  },
  {
    version: '0.88.1',
    date: '2026-11-18',
    title: 'Removed members need an owner to restore access',
    bullets: [
      'A removed trip member needs an owner to restore their access.',
      'Existing trip members keep their access when someone new joins through an invite.',
    ],
  },
]

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The release date as a reader sees it, for example 30 Nov 2026. */
export function formatUpdateDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  return `${day} ${MONTHS[month - 1]} ${year}`
}
