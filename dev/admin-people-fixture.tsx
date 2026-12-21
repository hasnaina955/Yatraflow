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
import '../src/styles.css'
import type { ActivityEntry, PrivateUser, PublishedItinerary, Trip } from '../src/data/types'
import { seedData } from '../src/data/seed'
import { getSnapshot, _installUsersForTest, type AdminAuditEntry } from '../src/store/store'
import { setAdminForTest } from '../src/lib/adminSession'
import { ToastZone } from '../src/components/ui'
import { AdminPeople } from '../src/components/admin/AdminPeople'

const params = new URLSearchParams(location.search)
const THEME = params.get('theme') === 'dark' ? 'dark' : 'light'
const VARIANT = params.get('variant') === 'full' ? 'full' : 'overview'
const STATE = params.get('state') ?? 'ready' // ready | empty | loading | failed
const OPEN_DRAWER = params.get('drawer')
const NO_ACTIVITY = params.get('noactivity') === '1'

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
  mkUser(ME_ID, 'Has9', 'has9@yatraflow.in', 1, { isCreator: true, homeCity: 'Kochi' }),
  mkUser('fx-ruchi', 'Ruchi K', 'ruchi.k@example.in', 2, { isCreator: true, homeCity: 'Bengaluru' }),
  mkUser('fx-jyothi', 'Jyothi T', 'jyothi.t@example.in', 4, { isCreator: true, homeCity: 'Mysuru' }),
  mkUser('fx-meera', 'Meera S', 'meera.s@example.in', 12, { homeCity: 'Pune' }),
  mkUser('fx-karan', 'Karan D', 'karan.d@example.in', 22, { isDisabled: true, homeCity: 'Mumbai' }),
  mkUser('fx-anand', 'Anand', 'anand@example.in', 35, { homeCity: 'Chennai' }),
  mkUser('fx-priya', 'Priya V', 'priya.v@example.in', 48, { isCreator: true, homeCity: 'Hyderabad' }),
  mkUser('fx-dev', 'Dev S', 'dev.s@example.in', 64, { homeCity: 'Delhi' }),
  mkUser('fx-nisha', 'Nisha K', 'nisha.k@example.in', 91, { homeCity: 'Jaipur' }),
]

const baseTrip = seedData.trips[0]
function mkTripsFor(ownerId: string, count: number, prefix: string): Trip[] {
  return Array.from({ length: count }, (_, i) => ({
    ...baseTrip,
    id: `${prefix}-${i + 1}`,
    name: `${prefix.replace('fx-', '').toUpperCase()} route ${i + 1}`,
    members: [{ userId: ownerId, role: 'owner', joinedAt: NOW - (i + 5) * DAY }],
    createdAt: NOW - (i + 5) * DAY,
    updatedAt: NOW - i * DAY,
  }))
}

const sampleTrips: Trip[] = [
  ...mkTripsFor(ME_ID, 14, 'fx-has9'),
  ...mkTripsFor('fx-ruchi', 9, 'fx-ruchi'),
  ...mkTripsFor('fx-jyothi', 7, 'fx-jyothi'),
  ...mkTripsFor('fx-meera', 4, 'fx-meera'),
  ...mkTripsFor('fx-karan', 1, 'fx-karan'),
  ...mkTripsFor('fx-priya', 3, 'fx-priya'),
]

const basePub = seedData.published[0]
const samplePublished: PublishedItinerary[] = [
  { ...basePub, id: 'fx-pub-1', tripId: 'fx-ruchi-1', creatorId: 'fx-ruchi', title: 'Kerala backwaters loop', views: 4200, copies: 214, publishedAt: NOW - 12 * DAY },
  { ...basePub, id: 'fx-pub-2', tripId: 'fx-ruchi-2', creatorId: 'fx-ruchi', title: 'Hampi in two days', views: 2100, copies: 98, publishedAt: NOW - 4 * DAY },
  { ...basePub, id: 'fx-pub-3', tripId: 'fx-ruchi-3', creatorId: 'fx-ruchi', title: 'Coorg weekend drive', views: 1560, copies: 63, publishedAt: NOW - 28 * DAY },
  { ...basePub, id: 'fx-pub-4', tripId: 'fx-jyothi-1', creatorId: 'fx-jyothi', title: 'Coorg coffee-country loop', views: 6200, copies: 412, publishedAt: NOW - 18 * DAY },
]

function mkActivity(actorId: string, counts: number[]): ActivityEntry[] {
  const rows: ActivityEntry[] = []
  let seq = 0
  counts.forEach((n, dayOffset) => {
    for (let k = 0; k < n; k += 1) {
      seq += 1
      rows.push({
        id: `fx-act-${actorId}-${seq}`,
        tripId: 'fx-ruchi-1',
        actorId,
        verb: k % 2 === 0 ? 'Raised a vote in' : 'Updated a stop in',
        target: 'Kerala loop',
        at: NOW - dayOffset * DAY - k * 3600000,
      })
    }
  })
  return rows
}

const sampleActivity: ActivityEntry[] = NO_ACTIVITY ? [] : [
  ...mkActivity(ME_ID, [2, 1, 3, 0, 2, 1, 1, 0, 2, 3, 1, 0, 2, 1]),
  ...mkActivity('fx-ruchi', [3, 4, 2, 5, 3, 1, 2, 4, 3, 1, 2, 3, 4, 2, 1, 3, 2, 0, 1, 3, 2, 1, 4, 2, 1, 0, 2, 1, 3, 2]),
  ...mkActivity('fx-jyothi', [3, 2, 1, 3, 0, 2, 2, 1, 0, 3, 1, 2, 0, 1]),
  ...mkActivity('fx-meera', [1, 2, 2, 1, 0, 1, 0, 1, 2, 0, 1, 0, 1, 0]),
  ...mkActivity('fx-karan', [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
  ...mkActivity('fx-anand', [2, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
]

const sampleAudit: AdminAuditEntry[] = [
  { id: 'fx-aud-1', actorId: ME_ID, action: 'user.disable', targetType: 'user', targetId: 'fx-karan', detail: { disabled: true }, at: NOW - 2 * 3600000 },
  { id: 'fx-aud-2', actorId: ME_ID, action: 'user.set_creator', targetType: 'user', targetId: 'fx-ruchi', detail: { is_creator: true }, at: NOW - 6 * DAY },
]

Object.assign(supabase.auth, {
  getSession: async () => ({ data: { session: { access_token: 'sample' } }, error: null }),
})
setAdminForTest(true)
const db = getSnapshot()
db.sessionUserId = ME_ID
db.ready = true
db.users = STATE === 'empty' || STATE === 'loading' || STATE === 'failed' ? [] : sampleUsers
db.trips = STATE === 'ready' ? sampleTrips : []
db.published = STATE === 'ready' ? samplePublished : []
db.activity = STATE === 'ready' ? sampleActivity : []
db.adminAudit = STATE === 'ready' ? sampleAudit : []
db.adminAuditFailed = false
db.sliceReads = STATE === 'loading'
  ? {}
  : STATE === 'failed'
    ? { 'admin profiles': 'failed', trips: 'failed', activity: 'failed' }
    : {
        'admin profiles': 'ok',
        profiles: 'ok',
        trips: 'ok',
        'suggested itineraries': 'ok',
        activity: NO_ACTIVITY ? 'ok' : 'ok',
        audit: 'ok',
      }

_installUsersForTest(db.users)

document.documentElement.dataset.theme = THEME

function FixtureShell() {
  useEffect(() => {
    if (!OPEN_DRAWER) return
    const target = sampleUsers.find(u => u.id === OPEN_DRAWER)
    if (!target) return
    const btn = document.querySelector<HTMLButtonElement>(`button[aria-label="View account details for ${target.profile.name}"]`)
    btn?.click()
  }, [])

  return (
    <main className="container yf-page adm-page" style={{ maxWidth: 1180, margin: '0 auto', padding: '24px 16px 48px' }}>
      <ToastZone />
      <AdminPeople variant={VARIANT} />
      <div
        style={{
          position: 'fixed',
          left: 12,
          bottom: 12,
          zIndex: 2147483647,
          padding: '6px 10px',
          borderRadius: 999,
          background: '#0C1420',
          color: '#FCFEFD',
          font: '700 11px/1.2 "Plus Jakarta Sans", sans-serif',
          letterSpacing: '.08em',
          textTransform: 'uppercase',
          pointerEvents: 'none',
        }}
      >
        Dev only - synthetic admin data
      </div>
    </main>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing admin preview root')
ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <FixtureShell />
  </React.StrictMode>,
)
