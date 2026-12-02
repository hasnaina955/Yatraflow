// Traveller-facing summaries of older releases. Dates follow CHANGELOG.md.
// Do not copy internal notes into the public page.
export interface ArchivedRelease {
  version: string
  date: string
  title: string
  summary: string
}

export const ARCHIVED_RELEASES: readonly ArchivedRelease[] = [
  {
    version: '0.88.0', date: '2026-11-17',
    title: 'Timed decisions and a crew quiz',
    summary: 'Set a time for a decision to close, add options before it closes, and compare the group’s answers to a short interests quiz.',
  },
  {
    version: '0.87.1', date: '2026-11-16',
    title: 'Road lines follow the route again',
    summary: 'The map draws the route along roads again instead of relying on straight lines.',
  },
  {
    version: '0.87.0', date: '2026-11-16',
    title: 'More context on creator pages',
    summary: 'Creator pages show saved picks, planning notes, planned kilometres and review dates.',
  },
  {
    version: '0.86.0', date: '2026-11-14',
    title: 'Meet Chakra the koel',
    summary: 'Chakra appears on empty and status screens across YatraFlow.',
  },
  {
    version: '0.85.0', date: '2026-11-14',
    title: 'A map that helps you fix the plan',
    summary: 'The Map tab brings its planning views together and only offers fixes it can check against the schedule.',
  },
  {
    version: '0.84.0', date: '2026-11-11',
    title: 'Artwork for 50 destinations',
    summary: 'Fifty destinations get their own illustration. Stops added to a time slot follow the road order.',
  },
  {
    version: '0.83.0', date: '2026-11-03',
    title: 'Android update delivery',
    summary: 'The Android build can read the published update feed.',
  },
  {
    version: '0.82.0', date: '2026-11-03',
    title: 'A smoother Timeline',
    summary: 'Day cards open and close smoothly, and the switch between Day by day and Whole trip is easier to follow.',
  },
  {
    version: '0.81.0', date: '2026-10-30',
    title: 'Compare your budget before you start',
    summary: 'When you create a trip, see how the estimate compares with your budget target per person.',
  },
  {
    version: '0.80.0', date: '2026-10-27',
    title: 'The AI companion goes live',
    summary: 'Ask the companion about your trip. Trip cards also show artwork that better matches the destination.',
  },
  {
    version: '0.79.2', date: '2026-10-24',
    title: 'Overnight stops agree with the schedule',
    summary: 'Night halts on the map match the journey clock, and a slow search reply no longer replaces a newer result.',
  },
  {
    version: '0.79.1', date: '2026-10-24',
    title: 'Six steps to plan a trip',
    summary: 'The setup form guides you through six steps. It also accepts more ways to enter a phone number.',
  },
  {
    version: '0.79.0', date: '2026-10-24',
    title: 'Choose when the travel day starts',
    summary: 'The trip form asks what time each day begins, and a screen reader announces each departure-time change once.',
  },
  {
    version: '0.78.0', date: '2026-10-21',
    title: 'See what an itinerary includes',
    summary: 'Public plans explain what is inside before you buy. Creator pages show a bio and links to their itineraries.',
  },
  {
    version: '0.77.1', date: '2026-10-18',
    title: 'Flight details stay with your trip',
    summary: 'Backups and snapshot links retain flights and transport choices. Printouts show flights and airport transfers.',
  },
  {
    version: '0.77.0', date: '2026-10-16',
    title: 'Plan the full flight journey',
    summary: 'Add the flight you are taking and plan the ground travel as part of the same trip.',
  },
  {
    version: '0.76.0', date: '2026-10-12',
    title: 'A new YatraFlow logo',
    summary: 'The Ribbon Y becomes the app’s logo, and more links from the home page open their intended pages.',
  },
  {
    version: '0.75.0', date: '2026-10-12',
    title: 'Explore ranks plans and creators',
    summary: 'Explore uses activity to rank plans and creators, and only shows a section when it has data.',
  },
  {
    version: '0.74.1', date: '2026-10-12',
    title: 'Join with an invite code',
    summary: 'A trip invite now needs its code to add a member.',
  },
  {
    version: '0.74.0', date: '2026-10-07',
    title: 'Shared plans and restored listings',
    summary: 'Shared plans get the same repair checks as imported files. Undoing a deletion makes a published plan visible in Explore again.',
  },
  {
    version: '0.73.0', date: '2026-10-06',
    title: 'A clearer sign-up flow',
    summary: 'Sign-up asks for a date of birth, and a fix stops the Profile page from crashing on a full load.',
  },
  {
    version: '0.72.0', date: '2026-10-01',
    title: 'Share a plan to WhatsApp',
    summary: 'Send a published plan to a WhatsApp group in one tap. The card shows the same cover as the plan’s page.',
  },
  {
    version: '0.71.0', date: '2026-09-29',
    title: 'Explore tells you when it cannot load',
    summary: 'A failed catalog load shows an error instead of looking like an empty list.',
  },
  {
    version: '0.70.0', date: '2026-09-28',
    title: 'A clearer budget pace',
    summary: 'The Budget tab says what its spending pace measures. Adding a found place uses the same placement rules across views.',
  },
  {
    version: '0.69.0', date: '2026-09-27',
    title: 'Read the whole trip in one timeline',
    summary: 'See all your days in one plan, insert a stop between two others, or find a place without leaving the map.',
  },
  {
    version: '0.68.0', date: '2026-09-26',
    title: 'Change a stop without leaving the Board',
    summary: 'Set a stop’s status on the Board or undo a deletion. The plan also warns you when an overnight break is short.',
  },
  {
    version: '0.67.0', date: '2026-09-25',
    title: 'Keep costs from counting twice',
    summary: 'An expense tied to a stop replaces its estimate, and a transport fare you enter is included in the budget.',
  },
  {
    version: '0.66.0', date: '2026-09-24',
    title: 'See search results on the map',
    summary: 'Search along your route and select places from map markers. Clear the search to remove the markers.',
  },
  {
    version: '0.65.0', date: '2026-09-22',
    title: 'Start with a route template',
    summary: 'A guided trip setup offers curated routes, a budget range and a checklist before you start planning.',
  },
  {
    version: '0.64.0', date: '2026-09-21',
    title: 'Trip covers and group discussions',
    summary: 'Creators can upload a cover photo, the discussion stays with its decision, and the budget shows how much is still owed.',
  },
  {
    version: '0.63.0', date: '2026-09-20',
    title: 'Read the journey clock on the map',
    summary: 'Road labels show travel milestones. Return labels appear only when you turn on Return home.',
  },
  {
    version: '0.62.0', date: '2026-09-19',
    title: 'See your crew while planning',
    summary: 'See who is on the trip, get a warning when someone changes the stop you are editing, and mark expenses as settled.',
  },
  {
    version: '0.61.0', date: '2026-09-18',
    title: 'Paid itinerary access and better imports',
    summary: 'Buy access to a full published plan. Older itinerary files now get repaired during import instead of rejected.',
  },
  {
    version: '0.60.0', date: '2026-09-18',
    title: 'Clearer forms and map controls',
    summary: 'A rejected profile save points to the relevant field, and map controls are easier to read in dark mode.',
  },
  {
    version: '0.59.1', date: '2026-09-17',
    title: 'Route lines reach the destination',
    summary: 'The map no longer cuts a route line short.',
  },
  {
    version: '0.59.0', date: '2026-09-17',
    title: 'The map measures the road ahead',
    summary: 'The day filter measures only the visible day. Return home affects suggested stops as well as the route line.',
  },
  {
    version: '0.58.0', date: '2026-09-17',
    title: 'A share card even without a cover',
    summary: 'Shared itineraries still show a preview card when the plan has no cover.',
  },
  {
    version: '0.57.0', date: '2026-09-17',
    title: 'Import a trip from My Trips',
    summary: 'Import an itinerary file in one step. Shared plans also get their own titles and details when links are previewed.',
  },
  {
    version: '0.56.0', date: '2026-09-17',
    title: 'Vehicle and crew settings stay saved',
    summary: 'Trip settings has its own tab. Vehicle choices stay saved and help determine the gap between fuel stops.',
  },
  {
    version: '0.55.0', date: '2026-09-16',
    title: 'The first curated trips arrive',
    summary: 'The trip gallery gets routes with budget estimates, including a five-day Coorg loop from Bangalore.',
  },
  {
    version: '0.54.0', date: '2026-09-15',
    title: 'Plan breaks on long drives',
    summary: 'The travel clock recommends rest by time on the road, includes a breakfast window, and can suggest splitting a long drive.',
  },
  {
    version: '0.53.0', date: '2026-09-13',
    title: 'Show just one day on the map',
    summary: 'Pick a day to see only its route. The app also improves contrast and accessibility across screens.',
  },
  {
    version: '0.52.0', date: '2026-09-12',
    title: 'Three ways to view the map',
    summary: 'Switch between 2D, terrain and 3D views.',
  },
  {
    version: '0.51.0', date: '2026-09-11',
    title: 'Stops follow your finger',
    summary: 'Reordering feels more direct. Location and calendar pickers are refreshed, and quick budget amounts can be toggled off.',
  },
  {
    version: '0.50.2', date: '2026-09-11',
    title: 'Less chrome on Android',
    summary: 'The signed-in Android app removes its top bar and moves account controls to Profile.',
  },
  {
    version: '0.50.1', date: '2026-09-11',
    title: 'A cleaner Android launch',
    summary: 'The app no longer flashes the website at startup. Unknown links return you to the app home.',
  },
  {
    version: '0.50.0', date: '2026-09-11',
    title: 'Stop edits stay saved',
    summary: 'Keeping a reorder, move or deletion no longer silently discards it.',
  },
  {
    version: '0.49.0', date: '2026-09-11',
    title: 'Edit stops directly on the Board',
    summary: 'Add, edit or delete stops without leaving the Board. Drag-and-drop changes stay after you save.',
  },
  {
    version: '0.48.0', date: '2026-09-11',
    title: 'Bottom navigation on Android',
    summary: 'The Android app gets a bottom navigation bar.',
  },
  {
    version: '0.47.0', date: '2026-09-10',
    title: 'More ways to find trips and places',
    summary: 'Explore adds more pages of itineraries, the map gains place search, and the app adds a feedback link.',
  },
  {
    version: '0.46.0', date: '2026-09-09',
    title: 'Admin tools release',
    summary: 'This release added tools for the YatraFlow team. There were no changes to trip planning.',
  },
  {
    version: '0.45.0', date: '2026-09-09',
    title: 'Change trip dates in Plan Bench',
    summary: 'Edit dates after creating a trip, and the day grid follows. My Trips brings back search, sorting and filters.',
  },
  {
    version: '0.44.0', date: '2026-09-08',
    title: 'See what you can spend each day',
    summary: 'Budget shows a daily spending guide and the timeline shows each day’s cost and time at stops.',
  },
  {
    version: '0.43.0', date: '2026-09-07',
    title: 'Find things to see along the road',
    summary: 'Sightseeing suggestions appear on the map and in the list. Adding one puts it in road order.',
  },
  {
    version: '0.42.0', date: '2026-09-07',
    title: 'Save several stops at once',
    summary: 'Add all keeps the selected stops, and detour estimates include the stops you already added.',
  },
]

// The roadmap groups the early work by period. Use those ranges instead
// of treating every version as a separately dated changelog entry.
export const EARLY_MILESTONES = [
  {
    id: 'first-planner',
    period: '23 to 28 Aug 2026',
    versions: 'v0.1.0 to v0.16.0',
    title: 'The first trip planner',
    summary: 'The first version planned days, schedules and budgets. The group could later join by link, vote on ideas and save plans to shared accounts.',
  },
  {
    id: 'live-planning',
    period: '29 Aug to 3 Sep 2026',
    versions: 'v0.17.0 to v0.25.0',
    title: 'Live group planning and a better route map',
    summary: 'Group edits began to appear live. Vehicle profiles, a shared travel clock and plans for rest stops made road trips easier to plan.',
  },
  {
    id: 'plan-bench',
    period: '4 to 7 Sep 2026',
    versions: 'v0.26.0 to v0.41.1',
    title: 'Plan Bench, creator pages and route suggestions',
    summary: 'A new homepage and Plan Bench led into clearer budget and group tools, public creator pages and suggestions along the route.',
  },
] as const
