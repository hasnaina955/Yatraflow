// The privacy policy text, word for word, from the approved copy dated 3 December 2026.
// Each block is a heading, a paragraph, a list or the one table.
// PrivacyPage.tsx lays them out. Keep the words as approved.

export type PolicyBlock =
  | { kind: 'h1' | 'h2' | 'h3'; text: string }
  | { kind: 'p'; lines: readonly string[] }
  | { kind: 'ul'; items: readonly string[] }
  | { kind: 'table'; head: readonly string[]; rows: readonly (readonly string[])[] }

/** The browser-tab title of /privacy. */
export const PRIVACY_TITLE = 'Privacy Policy · YatraFlow'
/** The meta description of /privacy. */
export const PRIVACY_DESCRIPTION = 'How YatraFlow handles your personal data, who else receives it, and how to contact us about it.'

/** The policy, in reading order. */
export const PRIVACY_POLICY: readonly PolicyBlock[] = [
  { kind: 'h1', text: 'Privacy Policy' },
  { kind: 'p', lines: ['Last updated: 3 December 2026'] },
  { kind: 'p', lines: ['This policy tells you what data YatraFlow collects, why we collect it, who else gets it, and how you control it. We wrote it in plain words. If something is not clear, email us at privacy@yatraflow.in.'] },
  { kind: 'h2', text: 'Who we are' },
  { kind: 'p', lines: ['YatraFlow (www.yatraflow.in and the YatraFlow Android app) is a trip-planning service for India. YatraFlow is run by Hasnain Ali, an individual founder based in India. Under India\'s Digital Personal Data Protection Act, 2023 (DPDP Act), we are the Data Fiduciary for your personal data.'] },
  { kind: 'p', lines: ['Contact for all privacy questions, requests and complaints: privacy@yatraflow.in'] },
  { kind: 'h2', text: 'The short version' },
  { kind: 'ul', items: [
    'We collect what we need to run your account and plan your trips. Nothing more.',
    'We do not sell your data. We do not show ads. We do not use ad trackers.',
    'Your trips are private unless you share them or publish them.',
    'You can ask us to show, correct or delete your data at any time.',
  ] },
  { kind: 'h2', text: 'What we collect and why' },
  { kind: 'h3', text: 'Your account' },
  { kind: 'ul', items: [
    '**Email address and password.** You use these to sign in. Our authentication provider (Supabase) stores your password in hashed form. We cannot read it.',
    '**Name and profile picture.** We show these to people you plan trips with.',
    '**Optional profile details.** Home city, languages, travel styles and planning notes, if you add them. We use them to suggest better plans.',
    '**Creator profile.** If you become a creator: your bio and social links. These are public on your creator page.',
  ] },
  { kind: 'h3', text: 'Your age' },
  { kind: 'p', lines: ['YatraFlow is for people aged 18 and over. When you sign up, we ask you to confirm your age. We check your date of birth in your browser and we do not store it.'] },
  { kind: 'h3', text: 'Your trips' },
  { kind: 'ul', items: [
    '**Trip details.** Destinations, dates, start location, stops, schedule, transport, vehicle details, budget and expenses.',
    '**People on the trip.** The members you invite, their roles, and the names you add for companions without an account.',
    '**Activity on shared trips.** Changes, suggestions, votes and comments, with the name of the member who made them. Other members of that trip can see them.',
    '**Your planning preferences.** A short log of your choices, so the planner can learn what you like. It stays on your device and, when you are signed in, in your account.',
  ] },
  { kind: 'h3', text: 'Purchases' },
  { kind: 'p', lines: ['When you unlock a paid itinerary, we keep a record of the order: the itinerary, the amount, the date, the status, and the order and payment reference from Razorpay. Razorpay collects and processes your card, UPI or bank details. We never see or store them.'] },
  { kind: 'h3', text: 'How you use YatraFlow' },
  { kind: 'ul', items: [
    '**Product events.** We record steps in the trip-creation flow (for example, "started a trip" or "chose a template"). These events do not contain trip names, destinations, budgets or the names or numbers of people. We use them to find where the app is hard to use.',
    '**Itinerary views.** We count views and sales of published itineraries, and the type of source that sent the visit. Creators see these totals for their own itineraries.',
    '**Website analytics.** We use Vercel Web Analytics to count page visits. Before any page address is sent, we remove the private parts of shared-trip and claim links.',
  ] },
  { kind: 'h3', text: 'Your location' },
  { kind: 'p', lines: ['If you tap a "locate me" control, we ask for your device location one time to show where you are on the map or to fill a start point. We do not track your location in the background.'] },
  { kind: 'h2', text: 'Sign in with Google' },
  { kind: 'p', lines: ['If you choose "Continue with Google", Google shares your name, email address and profile picture with us. We use them only to create your YatraFlow account and sign you in. We do not get your Google password, and we do not get access to your Gmail, Drive, contacts or other Google data.'] },
  { kind: 'p', lines: ['YatraFlow\'s use and transfer of information received from Google APIs will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.'] },
  { kind: 'h2', text: 'Who else gets data' },
  { kind: 'p', lines: ['We use these services to run YatraFlow. Each one gets only what it needs.'] },
  { kind: 'table', head: ['Service', 'What it does', 'What it gets'], rows: [
    ['Supabase', 'Accounts, database, sign-in emails', 'Your account, trips and the records above'],
    ['Vercel', 'Hosts the website and app server; web analytics', 'Your IP address and browser details when you visit; page visit counts'],
    ['Razorpay', 'Payments', 'Payment details you enter, the order amount and reference'],
    ['Google', 'Sign-in (if you choose it); places and routes (when enabled)', 'Sign-in: see above. Places and routes: the search text or map area and route points'],
    ['OpenStreetMap services (Nominatim, Overpass, Photon)', 'Place search and map data', 'The search text or map area'],
    ['OSRM', 'Driving routes', 'Route points'],
    ['Open-Meteo', 'Weather and place lookup', 'Coordinates and dates, or the search text'],
    ['Mappls (MapmyIndia)', 'Places and opening hours in India', 'The place being looked up'],
    ['Wikipedia', 'Place descriptions', 'The place name'],
    ['OpenFreeMap and AWS (terrain tiles)', 'Map images', 'The map area on your screen'],
  ] },
  { kind: 'p', lines: ['Map and place services receive what you search for and the map area you look at. They do not receive your name, email or account.'] },
  { kind: 'p', lines: ['If you connect your own AI provider in your profile, your device sends your questions and the trip details you ask about straight to that provider. They do not pass through YatraFlow\'s servers. Your key stays on your device. That provider\'s own privacy policy applies.'] },
  { kind: 'p', lines: ['We share data with authorities only when Indian law requires it.'] },
  { kind: 'h2', text: 'What other people can see' },
  { kind: 'ul', items: [
    '**Trip members** see the trip, its plan, its activity and the names and pictures of other members.',
    '**Invite links** let anyone who has the link see a preview of the trip and ask to join.',
    '**Public trips and published itineraries** are visible to anyone, including search engines, until you make them private or remove them.',
    '**Snapshot links** carry a copy of the trip inside the link itself. Anyone with the link can open it. Share it only with people you trust.',
    '**Creator pages** show your creator name, picture, bio, social links and published itineraries to anyone.',
  ] },
  { kind: 'h2', text: 'Storage on your device' },
  { kind: 'p', lines: ['YatraFlow saves some data in your browser\'s local storage or in the app on your device. This includes your theme, time format, which days are open or closed, drafts, offline copies of trips, your planning preference log and, if you add one, your AI provider settings. This data stays on your device. You can clear it in your browser or app settings.'] },
  { kind: 'p', lines: ['We do not use advertising cookies. Sign-in uses local storage to keep you signed in.'] },
  { kind: 'h2', text: 'How long we keep data' },
  { kind: 'ul', items: [
    '**Account data and trips:** while your account is open.',
    '**Deleted trips:** in your trash for 30 days, so you can restore them. After 30 days we delete them permanently.',
    '**Purchase records:** while your account is open. Razorpay keeps its own record of each payment, as Indian law requires.',
    '**When you delete your account:** we delete your profile, the trips you own, your trip memberships, your activity on trips, your order records and your creator page. A trip you own is deleted for all its members too. Copies that other people already saved, such as snapshot links, are outside our control.',
  ] },
  { kind: 'h2', text: 'Your rights' },
  { kind: 'p', lines: ['Under the DPDP Act you can:'] },
  { kind: 'ul', items: [
    '**Access** a summary of the personal data we hold about you.',
    '**Correct or update** your data. You can edit most of it yourself in your profile and trips.',
    '**Delete** your account and personal data.',
    '**Withdraw consent.** If you withdraw consent, we stop the processing that depends on it. You may not be able to use some features.',
    '**Nominate** a person to use these rights for you if you die or cannot act.',
    '**Make a complaint** (grievance) to us.',
  ] },
  { kind: 'p', lines: ['To use any of these rights, email privacy@yatraflow.in from the email address of your account. We reply within 30 days. If you are not satisfied with our reply, you can complain to the Data Protection Board of India.'] },
  { kind: 'h2', text: 'Children' },
  { kind: 'p', lines: ['YatraFlow is only for people aged 18 and over. We do not knowingly collect data from children. If you think a child has made an account, email us and we will delete it.'] },
  { kind: 'h2', text: 'Security' },
  { kind: 'p', lines: ['We use encrypted connections (HTTPS) everywhere. Database rules limit each account to its own data and the trips it is a member of. Payment details stay with Razorpay. No system is perfectly secure. If a breach affects your data, we will tell you and the Data Protection Board as the law requires.'] },
  { kind: 'h2', text: 'Changes to this policy' },
  { kind: 'p', lines: ['When we change this policy, we update the date at the top. If a change is important, we tell you in the app or by email before it starts.'] },
  { kind: 'h2', text: 'Contact' },
  { kind: 'p', lines: ['Hasnain Ali, YatraFlow', 'Email: privacy@yatraflow.in'] },
]
