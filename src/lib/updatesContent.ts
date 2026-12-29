// ============ What's new content ============
// The recent cards on /updates. One entry per release, newest first. Each entry
// is written for travellers: a version, its date, a one-line title and two to
// four short bullets. Each bullet has a kind, which the page shows as a labelled chip:
//   new    a capability that did not exist before;
//   better an existing thing that works more clearly or more completely;
//   fixed  a bug, privacy or safety fix.
// Internal, CI, test and refactor work is left out.
//
// Copy carries no em dash, because the app's copy gate forbids it in source literals.

export type UpdateKind = 'new' | 'better' | 'fixed'

export interface UpdateBullet {
  kind: UpdateKind
  text: string
}

export interface UpdateEntry {
  /** The release version, without its leading v. */
  version: string
  /** The release date, ISO (YYYY-MM-DD). */
  date: string
  title: string
  bullets: readonly UpdateBullet[]
}

export { UPDATES_TITLE, UPDATES_DESCRIPTION } from './pageMetadata'

// List a release here, not in UPDATES_ENTRIES, when no traveller can see its change.
export const UPDATES_SKIPPED_VERSIONS: readonly string[] = []

/** The text label a reader sees on each bullet. It sits beside an icon, so colour is never the only cue. */
export const UPDATE_KIND_LABEL: Record<UpdateKind, string> = {
  new: 'New',
  better: 'Better',
  fixed: 'Fixed',
}

/** Recent release cards, newest first. See updatesArchive for earlier releases. */
export const UPDATES_ENTRIES: readonly UpdateEntry[] = [
  {
    version: '0.107.0',
    date: '2026-12-29',
    title: 'Rain, climbs and train journeys on your timeline',
    bullets: [
      { kind: 'new', text: 'When a hill appears on a Timeline day, tap it to see contour lines for the climb.' },
      { kind: 'new', text: 'When rain is likely, it appears on the day cover. A saved train departure adds a view from the train window.' },
      { kind: 'fixed', text: 'Select a day on the map to see its flights, even before you add any stops.' },
      { kind: 'fixed', text: 'If you clear your map shortlist and add more places, Undo now keeps both the old and the new picks.' },
    ],
  },
  {
    version: '0.106.0',
    date: '2026-12-26',
    title: 'Honest road estimates and drive times',
    bullets: [
      { kind: 'new', text: 'The page footer and the Contact page link to our Telegram channel.' },
      { kind: 'better', text: 'The trip map shows route estimates as dashed lines. Open a day in Google Maps to navigate.' },
      { kind: 'better', text: 'Our privacy policy covers product update emails, and signed-in travellers are asked to accept it.' },
      { kind: 'fixed', text: 'Your trip and its unsaved changes stay as they were when you open its public guide.' },
    ],
  },
  {
    version: '0.105.3',
    date: '2026-12-25',
    title: 'Lighter big trips and clearer labels',
    bullets: [
      { kind: 'better', text: 'My Trips and long trips do less work in the background when you have many trips or stops.' },
      { kind: 'fixed', text: 'Create Trip shows one clear focus ring when you move through it with a keyboard.' },
      { kind: 'fixed', text: 'Map day numbers, stop marks and badges are easier to read in light and dark mode.' },
    ],
  },
  {
    version: '0.105.2',
    date: '2026-12-25',
    title: 'The 2026 recap page finds more places',
    bullets: [
      { kind: 'better', text: 'Type a village or a sight on yatraflow.in/2026recap and choose it from the list.' },
      { kind: 'better', text: 'Pasted routes can name places outside the built-in list. The page asks when a name is not clear.' },
    ],
  },
  {
    version: '0.105.1',
    date: '2026-12-25',
    title: 'The 2026 recap page has the YatraFlow look',
    bullets: [
      { kind: 'better', text: 'The page at yatraflow.in/2026recap, your saved video and its link preview now carry the YatraFlow logo and colours.' },
      { kind: 'new', text: 'A card at the foot of that page takes you to YatraFlow to plan your next trip.' },
    ],
  },
  {
    version: '0.105.0',
    date: '2026-12-25',
    title: 'Make a video of your 2026 trips',
    bullets: [
      { kind: 'new', text: 'Open yatraflow.in/2026recap, enter your places and watch your routes on a map. No sign-in.' },
      { kind: 'new', text: 'Save a vertical video, a cover image and a distance quiz to share with friends.' },
    ],
  },
  {
    version: '0.104.0',
    date: '2026-12-23',
    title: 'Smoother map days, clearer timeline, and one look across the app',
    bullets: [
      { kind: 'new', text: 'In the Ladakh bike trip cost calculator, add the ride or fare from your own city and back.' },
      { kind: 'better', text: 'The Map glides between days in one move, then draws the chosen day route once per visit.' },
      { kind: 'better', text: 'The Timeline states each fact once, gives each stop one menu, and shows visit and buffer times.' },
      { kind: 'better', text: 'DM Serif Display is the one accent font, dark screens share graphite, and marigold marks purchase buttons only.' },
    ],
  },
  {
    version: '0.103.1',
    date: '2026-12-23',
    title: 'Easier typing on phones',
    bullets: [
      { kind: 'fixed', text: 'On iPhone and iPad, tapping a text field no longer zooms the page.' },
      { kind: 'fixed', text: 'Budget no longer shows the Play the charts preview button.' },
    ],
  },
  {
    version: '0.103.0',
    date: '2026-12-21',
    title: 'Clearer map days, budget tools, and smoother menus',
    bullets: [
      { kind: 'new', text: 'In Map, fit the selected day in view and see which meal a place fits, with other picks nearby.' },
      { kind: 'new', text: 'In Budget, test or remove optional lines with confirmation and Undo.' },
      { kind: 'better', text: 'Drawers and menus animate out smoothly when closed, and the creator landing page previews Ladakh, Goa and Meghalaya trips.' },
      { kind: 'fixed', text: 'My Trips moves completed trips to Memories at local midnight without a reload, and existing accounts see a one-time privacy-policy notice.' },
    ],
  },
  {
    version: '0.102.4',
    date: '2026-12-20',
    title: 'Clearer, more reliable creator invitations',
    bullets: [
      { kind: 'new', text: 'The creator invitation form checks fields inline, shows request size limits, and adds name search and status filters.' },
      { kind: 'better', text: 'The claim page shows verified YouTube and Instagram links and lets creators switch accounts.' },
      { kind: 'fixed', text: 'Creator invitations stay valid after slow email confirmations, for up to 180 days.' },
      { kind: 'fixed', text: 'Failed creator claims recover after lost replies, explain errors, and let admins revoke expired invitations.' },
    ],
  },
  {
    version: '0.102.3',
    date: '2026-12-20',
    title: 'Faster return to your trips and steadier drives',
    bullets: [
      { kind: 'better', text: 'Signed-in visitors on the website now open straight to My trips.' },
      { kind: 'better', text: 'Creator pages separate the guide price from the trip estimate and compare views, forks and unlocks over equal periods.' },
      { kind: 'fixed', text: 'Map suggestions cover the middle of long drives, and trip totals count each drive once.' },
      { kind: 'fixed', text: 'Old trip links need crew access, and checkout honors lower open orders when a price rises.' },
    ],
  },
  {
    version: '0.102.2',
    date: '2026-12-17',
    title: 'Clearer map days and readable landing text',
    bullets: [
      { kind: 'better', text: 'The Map tab opens with your day plan, so a meal gap and the next fixed time show together.' },
      { kind: 'fixed', text: 'The map keeps booked times and selected days, and Fill the day checks bookings and opening times first.' },
      { kind: 'fixed', text: 'Map search on phones has more room, and a failed search offers Retry.' },
      { kind: 'fixed', text: 'Landing page text stays readable over artwork in dark mode.' },
    ],
  },
  {
    version: '0.102.1',
    date: '2026-12-16',
    title: 'A steadier trip map',
    bullets: [
      { kind: 'fixed', text: 'Switching tabs away from a trip map no longer shows the Something went wrong screen.' },
      { kind: 'fixed', text: 'The sign-up and log-in page now shows the 18+ consent line once.' },
    ],
  },
  {
    version: '0.102.0',
    date: '2026-12-15',
    title: 'Share trips and join polls with less friction',
    bullets: [
      { kind: 'better', text: 'Open a snapshot link to review the route before you import it. An import saves a separate copy in My trips.' },
      { kind: 'better', text: 'In Share, owners can review a member’s access before they save it, and add a poll question to a WhatsApp or email invite.' },
      { kind: 'fixed', text: 'Invite links now open pending votes after you join, and the vote button stays in view on small screens.' },
      { kind: 'fixed', text: 'Copy buttons now report a clipboard failure. The first page also loads faster, with fewer files.' },
    ],
  },
  {
    version: '0.101.0',
    date: '2026-12-14',
    title: 'Find time for a stop before your next train',
    bullets: [
      { kind: 'new', text: 'In Timeline, tap Plan my day to find sights and meals that fit around booked departures. Check travel times and the group cost before you save.' },
      { kind: 'better', text: 'On your phone, tap the stop count in Overview to see the day’s schedule. Tap a stop to jump to it in Timeline.' },
      { kind: 'fixed', text: 'Create Trip keeps your edits if you need to try saving again.' },
      { kind: 'new', text: 'Look for Install YatraFlow on the home page or in the phone menu. On iPhone and iPad, it shows how to add YatraFlow to your Home Screen.' },
    ],
  },
  {
    version: '0.100.0',
    date: '2026-12-12',
    title: 'A new home page you can play with',
    bullets: [
      { kind: 'new', text: 'The home page on the web shows a sample four-day Kerala trip. Vote with a sample group, move a stop and pull off a cost receipt to share.' },
      { kind: 'new', text: 'A new page at yatraflow.in/ladakh-bike-rent compares bike rent per day in Manali, Leh and Delhi.' },
      { kind: 'better', text: 'The Ladakh calculator now starts bike rent at ₹1,200 to ₹2,500 a day, from the same rates as the new page.' },
    ],
  },
  {
    version: '0.99.1',
    date: '2026-12-11',
    title: 'Delete your account yourself, from your profile',
    bullets: [
      { kind: 'new', text: 'You can delete your account in Profile, under Account. Type your account email to confirm, and the deletion starts at once.' },
      { kind: 'new', text: 'A new page at yatraflow.in/delete-account gives the steps, how to ask by email, and what we keep after a deletion.' },
      { kind: 'better', text: 'Ready-made itineraries have short addresses, such as /trip/goa-itinerary-4-days. Old links still work.' },
    ],
  },
  {
    version: '0.98.0',
    date: '2026-12-11',
    title: 'Clearer trip cost estimates and guides linked from every calculator',
    bullets: [
      { kind: 'better', text: 'Each trip cost calculator shows its default estimate in the search result, such as ₹15,400 each for 2 riders in Ladakh.' },
      { kind: 'new', text: 'Each calculator lists the ready-made itineraries for its destination, and each itinerary links back to its calculator.' },
      { kind: 'new', text: 'The Ladakh calculator answers bike rent questions for Manali and Leh, and gives the fuel cost for riders who start in the east.' },
      { kind: 'fixed', text: 'My purchases no longer shows a refund for an order that never paid. A Shipping and Delivery Policy page is now public.' },
    ],
  },
  {
    version: '0.97.0',
    date: '2026-12-09',
    title: 'The Golden Triangle, a four-day Goa route and cover artwork by hand',
    bullets: [
      { kind: 'new', text: 'The Golden Triangle is a new golden itinerary by road. It covers Delhi, Agra and Jaipur, with a night in Bharatpur.' },
      { kind: 'better', text: 'Goa is now a four-day route from Mopa to Dabolim. Jaipur to Delhi drive times follow the NE-4 expressway.' },
      { kind: 'new', text: 'Trip owners can choose any cover artwork scene on the Share tab. The Choose artwork button opens a grid with suggested fits first.' },
      { kind: 'new', text: 'The terms, refund and contact pages are now public. Signup records the privacy policy you accept.' },
    ],
  },
  {
    version: '0.96.0',
    date: '2026-12-08',
    title: 'Six new golden itineraries, faster expressway times and smoother phones',
    bullets: [
      { kind: 'new', text: 'Six new golden itineraries cover Ladakh, Spiti, Kutch, Hampi and Badami, Ooty and Kodaikanal, and the Andamans. Each carries late-2026 fees, timings and closures.' },
      { kind: 'better', text: 'Drive times on the Delhi–Agra–Jaipur expressways are more accurate. Listed fast corridors use a faster speed, and every other road keeps its speed.' },
      { kind: 'better', text: 'Public itineraries fit phones and desktops, and Creator Hub keeps publications compact with full-width traffic details.' },
      { kind: 'better', text: 'Returning users see the phone top bar and bottom navigation at once. The route height chart marks paid days in yellow.' },
    ],
  },
  {
    version: '0.95.0',
    date: '2026-12-07',
    title: 'Track creator links, open creator handles and run a Trip Check',
    bullets: [
      { kind: 'new', text: 'Creator pages use unique handles under /creators/<handle>, and legacy links redirect to the new page.' },
      { kind: 'new', text: 'Create, rename and copy tracked referral links. Creator Hub shows visits, unique browsers and first-touch signups for 7, 30 or 90 days.' },
      { kind: 'new', text: 'Trip Check runs five checks on your device. It can check risks, rain, costs, the heaviest day or a travel buffer, and no trip data reaches a provider.' },
      { kind: 'better', text: 'Trip Overview and public itineraries share one animated elevation chart with a sun in light mode and a moon in dark mode.' },
    ],
  },
  {
    version: '0.94.0',
    date: '2026-12-04',
    title: 'Pick a calculator, save a route postcard and travel offline',
    bullets: [
      { kind: 'new', text: 'A three-question quiz suggests a trip cost calculator. It also names a runner-up.' },
      { kind: 'new', text: 'Save a route postcard as a PNG from Share. Saving it does not publish the trip.' },
      { kind: 'new', text: 'Save a trip for offline use. The read-only copy shows day plans, stop times and the budget estimate.' },
      { kind: 'better', text: 'Plan trips without dates, keep destination drafts and carry calculator choices into the trip plan.' },
    ],
  },
  {
    version: '0.93.0',
    date: '2026-12-02',
    title: 'A What’s new page, a clearer calculator and a real 404',
    bullets: [
      { kind: 'new', text: 'A new What’s new page lists recent releases in plain words. A link to it sits in the footer, beside FAQ.' },
      { kind: 'new', text: 'A wrong link now shows a short 404 page with a way back to Home, Explore and the calculators.' },
      { kind: 'better', text: 'The trip cost calculators put planning and share actions beside the estimate, with stepper controls and a mobile action bar.' },
      { kind: 'fixed', text: 'A published itinerary no longer shows an exact start address, a home pin or a stop note from the preview.' },
    ],
  },
  {
    version: '0.92.1',
    date: '2026-11-30',
    title: 'Home shows the next stop on a live trip',
    bullets: [
      { kind: 'new', text: 'On the app Home, a live trip shows its next stop with the planned arrival time.' },
      { kind: 'new', text: 'After the last stop, Home shows the first stop of the next day.' },
      { kind: 'better', text: 'On a phone, a drag near the edge of the Board scrolls the day columns sideways.' },
      { kind: 'fixed', text: 'A link to another tab of the same trip opens that tab. A link to a day and stop on the timeline opens that day and stop.' },
    ],
  },
  {
    version: '0.92.0',
    date: '2026-11-28',
    title: 'Home splits trips into Upcoming and Earlier',
    bullets: [
      { kind: 'better', text: 'Upcoming holds trips that are live now or start today or later, nearest start first.' },
      { kind: 'better', text: 'Earlier holds trips that have ended, newest end first. A trip with no dates goes last.' },
      { kind: 'new', text: 'Home has a “Got an invite?” card for a pasted link or a join code.' },
      { kind: 'new', text: 'The phone web app has a bottom tab bar, with Add in the centre.' },
    ],
  },
  {
    version: '0.91.0',
    date: '2026-11-27',
    title: 'Phone stops open in one sheet, and invite previews are safer',
    bullets: [
      { kind: 'better', text: 'Phone stops open in one bottom sheet, which shows the stop status and its actions.' },
      { kind: 'new', text: 'The Timeline flags early arrivals.' },
      { kind: 'fixed', text: 'Chat apps show a general invite card for a shared invite link. Invite previews no longer show trip details to people who are not signed in.' },
      { kind: 'better', text: 'Visitors find How it works and the calculators from the home page, the top menu and the footer.' },
    ],
  },
  {
    version: '0.90.0',
    date: '2026-11-26',
    title: 'New FAQ, How it works and About pages',
    bullets: [
      { kind: 'new', text: 'The FAQ page answers the questions people ask before they invite their friends.' },
      { kind: 'new', text: 'How it works walks you from a rough budget to a settled trip.' },
      { kind: 'new', text: 'The About page tells the YatraFlow story.' },
      { kind: 'better', text: 'An invite link now explains the trip before it asks anyone to join.' },
    ],
  },
  {
    version: '0.89.0',
    date: '2026-11-21',
    title: 'Chakra marks key moments and My trips has a new look',
    bullets: [
      { kind: 'new', text: 'Chakra marks the night halt, the day’s warnings, the budget cap and the offline banner.' },
      { kind: 'better', text: 'Chakra is now the face of the AI companion.' },
      { kind: 'better', text: 'My trips has a new look. Cards across the app lift and settle when you hover over them.' },
      { kind: 'fixed', text: 'A downloaded trip file no longer includes the join code or the crew list.' },
    ],
  },
  {
    version: '0.88.1',
    date: '2026-11-18',
    title: 'Removed members need an owner to restore access',
    bullets: [
      { kind: 'fixed', text: 'A removed trip member needs an owner to restore their access.' },
      { kind: 'fixed', text: 'Existing trip members keep their access when someone new joins through an invite.' },
    ],
  },
]

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** The release date as a reader sees it, for example 30 Nov 2026. */
export function formatUpdateDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  return `${day} ${MONTHS[month - 1]} ${year}`
}

/** The month a release falls in, as a reader sees it, for example November 2026. */
export function formatUpdateMonth(iso: string): string {
  const [year, month] = iso.split('-').map(Number)
  return `${MONTHS_LONG[month - 1]} ${year}`
}

/** The year and month of a release as YYYY-MM. Releases in one month share a key. */
export function updateMonthKey(iso: string): string {
  return iso.slice(0, 7)
}

export interface UpdateMonth {
  key: string
  label: string
  /** How many releases fall in this month. */
  count: number
  /** The version of the newest release in this month, the target of its jump link. */
  firstVersion: string
}

/** Group the releases by month, in the order the entries give (newest first). Every count comes from the entries. */
export function groupUpdatesByMonth(entries: readonly UpdateEntry[]): UpdateMonth[] {
  const months = new Map<string, UpdateMonth>()
  for (const entry of entries) {
    const key = updateMonthKey(entry.date)
    const seen = months.get(key)
    if (seen) {
      seen.count += 1
    } else {
      months.set(key, {
        key,
        label: formatUpdateMonth(entry.date),
        count: 1,
        firstVersion: entry.version,
      })
    }
  }
  return [...months.values()]
}
