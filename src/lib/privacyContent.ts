// The revised consent wording awaits legal review (#1237).
// Each block is a heading, a paragraph, a list or the one table.
// PrivacyPage.tsx lays them out.

import { PRIVACY_POLICY_VERSION } from './privacyConsent'
export { PRIVACY_POLICY_VERSION }

export type PolicyBlock =
  | { kind: 'h2' | 'h3'; text: string }
  | { kind: 'p'; lines: readonly string[] }
  | { kind: 'ul'; items: readonly string[] }
  | { kind: 'table'; head: readonly string[]; rows: readonly (readonly string[])[] }

export { PRIVACY_TITLE, PRIVACY_DESCRIPTION } from './pageMetadata'

/** The page h1. PageHeader renders it. */
export const PRIVACY_HEADING = 'Privacy Policy'
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const
/** Format the ISO version for the policy page. */
function policyDateLabel(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  return `${day} ${MONTH_NAMES[month - 1]} ${year}`
}
/** The date line under the h1. */
export const PRIVACY_UPDATED = `Last updated: ${policyDateLabel(PRIVACY_POLICY_VERSION)}`

/** The policy body under the header, in reading order. */
export const PRIVACY_POLICY: readonly PolicyBlock[] = [
  { kind: 'p', lines: ['This policy explains what personal data YatraFlow collects and why. It also explains who receives your data and how you control it. We wrote it in plain words. If something is not clear, email us at privacy@yatraflow.in.'] },
  { kind: 'h2', text: 'Who we are' },
  { kind: 'p', lines: ['YatraFlow (www.yatraflow.in and the YatraFlow Android app) is a trip-planning service for India. It is run by its co-founders, Hasnain Ali and Shabtab Qaiser, based in Kolkata, West Bengal, India. YatraFlow is not a registered company yet. Under India\'s Digital Personal Data Protection Act, 2023 (DPDP Act), the founders are the Data Fiduciary for your personal data.'] },
  { kind: 'p', lines: ['Privacy and grievance contact: Hasnain Ali, privacy@yatraflow.in'] },
  { kind: 'h2', text: 'The short version' },
  { kind: 'ul', items: [
    'We collect what we need to run your account, plan your trips and send our emails.',
    'We do not sell your data. We do not show ads. We do not use ad networks or ad cookies.',
    'Your trips are private unless you share them or publish them.',
    'You can ask us to show, correct, complete or delete your data at any time.',
  ] },
  { kind: 'h2', text: 'Why we process your data' },
  { kind: 'p', lines: [
    'When you create an account, you consent to our use of your personal data to set up and manage it. This includes signing you in, saving your trips and helping you plan with others. It also includes product updates by email. You can unsubscribe from them at any time.',
    'We also use information you choose to share for specific features, as explained below. We keep or share data when Indian law says we must. See “Your rights” for how to withdraw consent.',
  ] },
  { kind: 'h2', text: 'What we collect and why' },
  { kind: 'h3', text: 'Your account' },
  { kind: 'ul', items: [
    '**Email address and password.** You use these to sign in. We also send product updates to this address. Our authentication provider (Supabase) stores your password in hashed form. We cannot read it.',
    '**Name and profile picture.** We show these to people you plan trips with. If you become a creator, we also show them on your creator page.',
    '**Optional profile details.** You can add your home city, languages, travel styles and planning notes. We use them to suggest better plans.',
    '**Creator profile.** If you become a creator, we collect your bio and social links. We show them publicly on your creator page.',
  ] },
  { kind: 'h3', text: 'Your age' },
  { kind: 'p', lines: [
    'When you create or use a YatraFlow account, you confirm that you are 18 or older.',
    'For email sign-up, we also ask for your date of birth. Your browser or app checks it on your device. We do not retain your date of birth.',
    'For Google sign-in on the web, we rely on your age declaration. We do not use Google sign-in to verify your age.',
  ] },
  { kind: 'h3', text: 'Your trips' },
  { kind: 'p', lines: ['We keep trip data so that you and your group can plan trips together.'] },
  { kind: 'ul', items: [
    '**Trip details.** Destinations, dates, start location and its coordinates, days and stops, transport, vehicle details, budget, expenses, visibility and invite code.',
    '**Trip members.** The members of each trip and their roles.',
    '**Activity on shared trips.** Changes, suggestions, votes and comments, with the member who made them. Other members of that trip can see them.',
    '**Notifications and crew preferences.** Your trip notifications and the interests you choose for your crew.',
    '**Your planning preferences.** A short log of your choices, so the planner can learn what you like. It stays on your device. When you are signed in, we also keep one copy in your account.',
  ] },
  { kind: 'h3', text: 'Purchases' },
  { kind: 'p', lines: ['We keep order records to unlock paid itineraries, handle refunds and give you access to what you bought.'] },
  { kind: 'p', lines: ['When you unlock a paid itinerary, we store the itinerary, the amount in INR, the status, any refunded amount and the order dates. We also store the Razorpay order and payment references, and a record of the itineraries you can open. Razorpay collects and processes your card, UPI or bank details. Those details never reach YatraFlow.'] },
  { kind: 'h3', text: 'How you use YatraFlow' },
  { kind: 'ul', items: [
    '**Product events.** We record steps in the trip-creation flow to find where the app is hard to use. Each event stores the step name, a session ID, and your account ID and trip ID when you are signed in. The other details are only counts, fixed choices and yes/no values. Events never contain names, destinations, budgets or phone numbers.',
    '**Itinerary views.** We count views and sales of published itineraries, and the type of source that sent the visit. These records do not include who viewed. Creators see these totals for their own itineraries.',
    '**Website analytics.** We use Vercel Web Analytics to count page visits. Before we send a page address, we remove the private parts of snapshot and claim links.',
    '**Campaign links.** Some of our links carry campaign tags (utm tags), for example the name of the site that shared the link. When you open such a link, we store the tags, the page path or its first part, and the name of the site that sent you. We link them to a random ID that we keep in your browser storage. We do not use cookies for this, and we do not store your IP address or device details. If you sign up, we link the first campaign tags to your account. From time to time, during later visits, we delete campaign visits that are older than 90 days. The campaign tags that we link to your account stay.',
  ] },
  { kind: 'h3', text: 'Your location' },
  { kind: 'p', lines: ['If you tap "locate me", we ask for your device location one time. We use it to show where you are on the map or to fill a start point. While the trip map is open, you can also turn on your live position. The map then follows your position until you close the map or turn it off. We never track your location in the background.'] },
  { kind: 'h2', text: 'Emails about YatraFlow' },
  { kind: 'p', lines: [
    'We can send you product updates and YatraFlow news at your account email. Each of these emails has an unsubscribe link.',
    'Brevo sends these emails for us. For these, Brevo gets your email address. It records if you open an email or click a link.',
    'If you unsubscribe, we stop the updates. We can still send emails that your account needs, such as a password reset.',
    'Brevo also sends us an alert when someone signs up. The alert holds your name, email, sign-up time, sign-in method and campaign link.',
  ] },
  { kind: 'h2', text: 'Sign in with Google' },
  { kind: 'p', lines: ['"Continue with Google" is available on the website. The Android app uses email login.'] },
  { kind: 'p', lines: ['When you choose it, we ask Google only for basic sign-in access (openid, email and profile). Google shares your name, email address and profile picture with us through Supabase. We do not get your Google password. We do not get access to your Gmail, Drive, contacts or any other Google data.'] },
  { kind: 'p', lines: ['We use this data only to create your YatraFlow account, sign you in, tell us that you signed up and send you the emails in this policy. We store it with your account in Supabase. We show your name and picture only to the members of your trips, and on your creator page if you publish one. We do not sell this data, use it for ads, or use it to train AI models.'] },
  { kind: 'p', lines: ['We keep this data while your account is open. You can remove YatraFlow\'s access at any time in your Google Account settings. To delete the data from YatraFlow, ask us to delete your account (see "Your rights").'] },
  { kind: 'p', lines: ['YatraFlow\'s use and transfer to any other app of information received from Google APIs will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.'] },
  { kind: 'h2', text: 'Who else gets data' },
  { kind: 'p', lines: ['We use these services to run YatraFlow. Each one gets only what it needs. Some of these services work worldwide, so your data can be processed outside India.'] },
  { kind: 'table', head: ['Service', 'What it does', 'What it gets'], rows: [
    ['Supabase', 'Accounts, sign-in and database', 'Your account, trips, orders and the records above'],
    ['Vercel', 'Hosts the website and app server; web analytics', 'Your IP address and browser details when you visit; page visit counts'],
    ['Brevo', 'Sends product update emails and our sign-up alerts', 'Your name and email address; sign-up time, sign-in method and campaign link; whether you open an email or click a link'],
    ['Razorpay', 'Payments in INR', 'Payment details you enter, the order amount and reference'],
    ['Google', 'Sign-in (if you choose it); places (when enabled)', 'Sign-in: see above. Places: the search text, map area or trip stop coordinates'],
    ['Ola Maps', 'Road routes', 'Your start, stop and destination coordinates, sent through our server proxy'],
    ['OpenStreetMap services (Nominatim, Overpass) and Photon (Komoot)', 'Place search and map data', 'The search text or map area'],
    ['Overpass via maps.mail.ru', 'Map points of interest and opening hours', 'The map area searched, or the place name and coordinates; your IP address and the request'],
    ['YouTube', 'Thumbnail images on creator pages', 'Your IP address and the request for the video thumbnail'],
    ['Instagram', 'Embedded posts on creator pages', 'Your IP address and the request for the embedded post'],
    ['Open-Meteo', 'Weather and place lookup', 'Coordinates and dates, or the search text'],
    ['Mappls (MapmyIndia)', 'Places and opening hours in India', 'The place being looked up'],
    ['Wikipedia', 'Place descriptions', 'The place name'],
    ['OpenFreeMap and AWS (terrain tiles)', 'Map images', 'The map area on your screen'],
  ] },
  { kind: 'p', lines: ['Google place requests and Ola Maps route requests go through a YatraFlow server proxy. They do not go straight from your device. Google and Ola Maps do not get your name, email or account. Your device calls the other map and place services directly. They receive what you search for, the map area you look at, and normal network details such as your IP address. They do not receive your name, email or account.'] },
  { kind: 'p', lines: ['Razorpay processes payments under its own privacy policy.'] },
  { kind: 'p', lines: ['If you connect your own AI provider in your profile, your device sends your questions and the trip details you ask about straight to that provider. They do not pass through YatraFlow\'s servers. Your key stays on your device. That provider\'s own privacy policy applies.'] },
  { kind: 'p', lines: ['We share data with authorities only when Indian law requires it.'] },
  { kind: 'h2', text: 'What other people can see' },
  { kind: 'ul', items: [
    '**Trip members** see the trip, its plan, its activity and the names and pictures of other members.',
    '**Invite links** let anyone who has the link see a preview of the trip and join it.',
    '**Public trips and published itineraries** are visible to anyone, including search engines, until you make them private or remove them.',
    '**Snapshot links** carry a copy of the trip inside the link itself. Anyone with the link can open it. Share it only with people you trust.',
    '**Creator pages** show your creator name, picture, bio, social links and published itineraries to anyone.',
  ] },
  { kind: 'h2', text: 'Storage on your device' },
  { kind: 'p', lines: ['YatraFlow saves some data in your browser\'s local storage or in the app on your device. This includes your theme, time format, which days are open or closed, drafts and offline copies of trips. It also includes your planning preference log, your sign-in session and, if you add one, your AI provider settings. This data stays on your device. The one exception is your planning preference log: when you are signed in, a copy is also kept in your account. You can clear local data in your browser or app settings.'] },
  { kind: 'p', lines: ['We do not use advertising cookies. Sign-in uses local storage to keep you signed in.'] },
  { kind: 'h2', text: 'How long we keep data' },
  { kind: 'ul', items: [
    '**Account data and trips:** while your account is open.',
    '**Deleted trips:** in your trash for 30 days, so you can restore them. A daily job then deletes them permanently. If a deleted trip still has a publication, we keep it in the trash until the publication is removed.',
    '**Purchase records:** we keep order and payment records, even after you delete your account. The records hold the amount, currency, item reference, payment status and Razorpay IDs. Indian tax and accounting law, and Razorpay refund or dispute handling, are why we keep them. When you delete your account, we set `user_id` on each order to `NULL`. Razorpay also keeps its own record of each payment, as Indian law says.',
    '**Product events:** a daily job deletes product events that are older than 90 days.',
    '**Backups:** we do not keep scheduled backups of your data. When you delete data, it leaves our live database. If our database fails, we may not be able to recover recent data.',
    '**When you delete your account:** select Delete account in the Account section of your profile, or email privacy@yatraflow.in. [www.yatraflow.in/delete-account](https://www.yatraflow.in/delete-account) gives the steps. We delete your profile, the trips you own, your trip memberships, your activity on trips and your creator page. We remove your address from our email list before we send the next update. A trip you own is deleted for all its members too. We keep your order records in unlinked form: they hold no `user_id`, email or name. We also keep a deletion record for 8 years. It holds your account email, the date, and how many trips and plans we deleted or kept. Cover images that you already uploaded stay until we remove them by hand. Anonymous product and campaign records stay. They have no link to your account. If a buyer paid for a plan you published, we keep that plan and its trip, so the buyer keeps what they paid for. We remove your name, picture and profile from it, and other members lose access to that trip. The DPDP Act (s. 8(7)(a)) allows us to keep data when another law says we must. Tax, accounting, refund and dispute rules need these records. Copies that other people already saved, such as snapshot links, are outside our control.',
  ] },
  { kind: 'h2', text: 'Your rights' },
  { kind: 'p', lines: ['Under the DPDP Act, you can:'] },
  { kind: 'ul', items: [
    '**Access** a summary of the personal data we hold about you, what we do with it, and the services and other parties that received it.',
    '**Correct, complete or update** your data. You can edit most of it yourself in your profile and trips.',
    '**Delete** your account and personal data.',
    '**Withdraw consent.** If you withdraw consent, we stop the processing that depends on it. You may not be able to use some features.',
    '**Nominate** another person to use these rights for you if you die or cannot act.',
    '**Make a complaint** (grievance) to Hasnain Ali at privacy@yatraflow.in.',
  ] },
  { kind: 'p', lines: ['To delete your account, you can also use Delete account in your profile. It works at once.'] },
  { kind: 'p', lines: ['To use any of these rights, email privacy@yatraflow.in from the email address of your account. We reply within 30 days. Please contact us first: the DPDP Act asks you to use our grievance process before you go to the Data Protection Board of India. If you are not satisfied with our reply, you can then complain to the Board.'] },
  { kind: 'p', lines: ['To read this policy in Hindi or another language of the Eighth Schedule to the Constitution of India, email us and we will send you a translation.'] },
  { kind: 'h2', text: 'Children' },
  { kind: 'p', lines: [
    'People under 18 cannot have a YatraFlow account. We do not knowingly collect data from anyone under 18. If you think a child has an account, email privacy@yatraflow.in.',
    'If we learn that someone under 18 has an account, we may restrict or close it. We will take steps to delete their personal data, subject to applicable law.',
  ] },
  { kind: 'h2', text: 'Security' },
  { kind: 'p', lines: ['We use encrypted connections (HTTPS) for the website, the app and our servers. Database rules limit each account to its own data and the trips it is a member of. Supabase stores your password in hashed form. Payment details go straight to Razorpay and never reach YatraFlow. No system is perfectly secure. If a personal data breach affects your data, we will tell you and the Data Protection Board of India, as the law requires.'] },
  { kind: 'p', lines: ['To report a security problem, email privacy@yatraflow.in with the subject "Security report". We reply within 3 working days. Please do not share the problem in public until we have fixed it.'] },
  { kind: 'h2', text: 'Changes to this policy' },
  { kind: 'p', lines: ['When we change this policy, we update the date at the top. If a change is important, we tell you in the app or by email before it starts.'] },
  { kind: 'h2', text: 'Contact' },
  { kind: 'p', lines: [
    'Hasnain Ali, co-founder, YatraFlow (privacy and grievance contact)',
    'Kolkata, West Bengal, India',
    'Email: privacy@yatraflow.in',
  ] },
]
