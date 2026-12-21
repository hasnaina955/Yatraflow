import './admin-sandbox'
import { supabase } from '../src/lib/supabase'
import React, { useEffect } from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/sora/500.css'
import '@fontsource/sora/600.css'
import '@fontsource/sora/700.css'
import '@fontsource/plus-jakarta-sans/400.css'
import '@fontsource/plus-jakarta-sans/500.css'
import '@fontsource/plus-jakarta-sans/600.css'
import '@fontsource/plus-jakarta-sans/700.css'
import '@fontsource/plus-jakarta-sans/800.css'
import '../src/styles.css'
import '../src/styles/pages/admin.css'
import type { ActivityEntry, PrivateUser, PublishedItinerary, Trip } from '../src/data/types'
import { seedData } from '../src/data/seed'
import { getSnapshot, _installUsersForTest, type AdminAuditEntry } from '../src/store/store'
import { setAdminForTest } from '../src/lib/adminSession'
import { ToastZone } from '../src/components/ui'
import { AdminPage } from '../src/pages/AdminPage'

const params = new URLSearchParams(location.search)
const THEME = params.get('theme') === 'dark' ? 'dark' : 'light'
const DAY = 86400000
const NOW = Date.now()
const ME_ID = 'fx-admin'

function mkUser(
  id: string,
  name: string,
  email: string,
  joinedDaysAgo: number,
  opts: { isCreator?: boolean; isDisabled?: boolean; homeCity?: string } = {},
): PrivateUser {
  return {
    id,
    kind: 'private',
    email,
    createdAt: NOW - joinedDaysAgo * DAY,
    profile: {
      name,
      isCreator: Boolean(opts.isCreator),
      isDisabled: Boolean(opts.isDisabled),
      creatorAvailable: !opts.isDisabled,
      homeCity: opts.homeCity,
      languages: ['en'],
      travelStyles: ['balanced'],
    },
  }
}

const sampleUsers: PrivateUser[] = [
  mkUser(ME_ID, 'Has9 Admin', 'has9@yatraflow.in', 1, { isCreator: true, homeCity: 'Kochi' }),
  mkUser('fx-ruchi', 'Ruchi K', 'ruchi.k@example.in', 2, { isCreator: true, homeCity: 'Bengaluru' }),
  mkUser('fx-jyothi', 'Jyothi T', 'jyothi.t@example.in', 4, { isCreator: true, homeCity: 'Mysuru' }),
  mkUser('fx-meera', 'Meera S', 'meera.s@example.in', 12, { homeCity: 'Pune' }),
  mkUser('fx-karan', 'Karan D', 'karan.d@example.in', 22, { isDisabled: true, homeCity: 'Mumbai' }),
  mkUser('fx-anand', 'Anand', 'anand@example.in', 35, { homeCity: 'Chennai' }),
]

const baseTrip = seedData.trips[0]
const sampleTrips: Trip[] = [
  {
    ...baseTrip,
    id: 'fx-trip-1',
    name: 'Kerala backwaters & Munnar loop', destinations: ['Kochi, Kerala'],
    visibility: 'public',
    members: [
      { userId: 'fx-ruchi', role: 'owner', joinedAt: NOW - 15 * DAY },
      { userId: 'fx-meera', role: 'editor', joinedAt: NOW - 2 * DAY },
      { userId: 'fx-anand', role: 'viewer', joinedAt: NOW - 5 * DAY },
    ],
    createdAt: NOW - 15 * DAY,
    updatedAt: NOW - DAY,
  },
  {
    ...baseTrip,
    id: 'fx-trip-2',
    name: 'Manali to Leh road trip', destinations: ['Manali, Himachal Pradesh'],
    visibility: 'private',
    members: [
      { userId: ME_ID, role: 'owner', joinedAt: NOW - 20 * DAY },
      { userId: 'fx-jyothi', role: 'editor', joinedAt: NOW - 3 * DAY },
      { userId: 'fx-karan', role: 'viewer', joinedAt: NOW - 8 * DAY },
    ],
    createdAt: NOW - 20 * DAY,
    updatedAt: NOW - 2 * DAY,
  },
  {
    ...baseTrip,
    id: 'fx-trip-3',
    name: 'Coorg coffee-country weekend', destinations: ['Coorg, Karnataka'],
    visibility: 'public',
    members: [
      { userId: 'fx-jyothi', role: 'owner', joinedAt: NOW - 30 * DAY },
    ],
    createdAt: NOW - 30 * DAY,
    updatedAt: NOW - 4 * DAY,
  },
]

const basePub = seedData.published[0]
const samplePublished: PublishedItinerary[] = [
  { ...basePub, id: 'fx-pub-1', tripId: 'fx-trip-1', creatorId: 'fx-ruchi', title: 'Kerala backwaters loop', stateCodes: ['KL'], routeSummary: ['', 'Kochi', 'Munnar'], durationDays: 5, premiumPriceInr: 499, views: 4200, copies: 214, publishedAt: NOW - 12 * DAY },
  { ...basePub, id: 'fx-pub-2', tripId: 'fx-trip-2', creatorId: 'fx-ruchi', title: 'Hampi in two days', routeSummary: ['', 'Hampi'], views: 2100, copies: 98, publishedAt: NOW - 4 * DAY, unpublishedAt: NOW - DAY },
  { ...basePub, id: 'fx-pub-3', tripId: 'fx-trip-3', creatorId: 'fx-jyothi', title: 'Coorg coffee weekend', stateCodes: ['KA'], routeSummary: ['', 'Coorg'], durationDays: 2, premiumPriceInr: 299, views: 6200, copies: 412, publishedAt: NOW - 18 * DAY },
]

const sampleActivity: ActivityEntry[] = [
  { id: 'fx-act-1', tripId: 'fx-trip-1', actorId: 'fx-ruchi', verb: 'Updated a stop in', target: 'Kerala loop', at: NOW - DAY },
  { id: 'fx-act-2', tripId: 'fx-trip-1', actorId: ME_ID, verb: 'Raised a vote in', target: 'Kerala loop', at: NOW - 2 * DAY },
]

const sampleAudit: AdminAuditEntry[] = [
  { id: 'fx-aud-1', actorId: ME_ID, action: 'user.disable', targetType: 'user', targetId: 'fx-karan', detail: { disabled: true }, at: NOW - 2 * 3600000 },
  { id: 'fx-aud-2', actorId: ME_ID, action: 'user.set_creator', targetType: 'user', targetId: 'fx-ruchi', detail: { is_creator: true }, at: NOW - 3 * DAY },
  { id: 'fx-aud-3', actorId: ME_ID, action: 'pub.unpublish', targetType: 'published', targetId: 'fx-pub-2', detail: { reason: 'outdated stops' }, at: NOW - 6 * DAY },
]

Object.assign(supabase.auth, {
  getSession: async () => ({ data: { session: { access_token: 'sample' } }, error: null }),
})
setAdminForTest(true)
const db = getSnapshot()
db.sessionUserId = ME_ID
db.ready = true
db.users = sampleUsers
db.trips = sampleTrips
db.published = samplePublished
db.activity = sampleActivity
db.adminAudit = sampleAudit
db.adminAuditFailed = false
db.sliceReads = {
  'admin profiles': 'ok',
  profiles: 'ok',
  trips: 'ok',
  'suggested itineraries': 'ok',
  activity: 'ok',
  audit: 'ok',
  suggestions: 'ok',
  decisions: 'ok',
}

document.documentElement.dataset.theme = THEME

if (params.has('crew')) {
  for (let i = 0; i < 7; i++) {
    const id = 'sample-guest-' + i
    sampleUsers.push(mkUser(id, 'Guest ' + (i + 1), id + '@example.org', 35))
    sampleTrips[0].members?.push({ userId: id, role: 'viewer', joinedAt: NOW - DAY })
  }
}
if (!params.has('sparse')) {
  const daily = [1, 2, 2, 1, 2, 3, 2, 3, 4, 3, 3, 2, 1, 3, 3, 4, 3, 2, 2, 4, 5, 4, 3, 4, 5, 6, 4, 3, 4, 5]
  db.activity = daily.flatMap((count, day) => sampleUsers.slice(0, count).map((user, index) => ({
    id: 'fx-activity-' + day + '-' + index, tripId: sampleTrips[day % 3].id, actorId: user.id,
    verb: ['updated a stop in', 'voted in', 'edited the plan for'][index % 3],
    target: ['Kerala loop', 'Manali to Leh', 'Coorg weekend'][day % 3],
    at: NOW - (29 - day) * DAY - index * 60000,
  })))
}
_installUsersForTest(sampleUsers)

function FixtureShell() {
  useEffect(() => {
    const tab = params.get('tab')
    if (tab) document.getElementById('admin-tab-' + tab)?.click()
    const query = params.get('q')
    if (query) {
      const input = document.querySelector<HTMLInputElement>('.adm-global-search input')
      if (input) {
        input.setRangeText(query, 0, input.value.length, 'end')
        input.dispatchEvent(new Event('input', { bubbles: true }))
        queueMicrotask(() => input.form?.requestSubmit())
      }
    }
  }, [])
  return (
    <>
      <ToastZone />
      <p className="muted" style={{ textAlign: 'center', fontSize: 12, margin: '8px 0' }}>
        Local preview · Sample data · Changes reset on reload
      </p>
      <AdminPage onNavigate={() => {}} />
    </>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing admin preview root')
ReactDOM.createRoot(root).render(<FixtureShell />)
