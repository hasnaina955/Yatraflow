// ============ The money path, executed on a real engine (#776) ============
//
// The API tests in payments-functions.test.ts drive the three payment
// functions against a fake gateway and a fake database. This file runs the
// real SQL. The chain below is the order a live database followed. It starts
// with schema.sql and ends with the migration that is live today.
//
// What it proves, and why each one is here:
//   * a client role reads its own money rows and writes neither table. This
//     is the control behind "the browser never writes the entitlement".
//   * only the server role can grant, refund and mint a pending order. Only a
//     signed-in buyer can claim.
//   * a full refund ends an order in both orders of events, and no path
//     grants afterwards. The webhook grant is one of them (#868).
//   * a paid row that carries a full refund grants nothing. Such a row can
//     only be older than the transition trigger.
//   * a partial refund keeps the grant.
//   * one pending order exists per buyer and publication, and a new one fits
//     after the old one ends (#1214).
//   * a grant repeated by the other path is a no-op.
//
// It does not prove two-connection contention. PGlite runs one connection.
// Each test uses its own buyer, because a buyer holds one grant per plan.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8').replace(/\r\n/g, '\n')

const CHAIN = [
  'supabase/schema.sql',
  'supabase/migrations/20260916_admin_delete_user.sql',
  'supabase/migrations/20260918_payments_rail.sql',
  'supabase/migrations/20260918_payments_security.sql',
  'supabase/migrations/20260921_admin_revenue.sql',
  'supabase/migrations/20260929_claim_paid_order_opaque.sql',
  'supabase/migrations/20261002_claim_paid_order_marker_guard.sql',
  'supabase/migrations/20261003_partial_refund_record.sql',
  'supabase/migrations/20261004_single_live_order.sql',
  'supabase/migrations/20261019b_atomic_entitlement_grant.sql',
  'supabase/migrations/20261020_trip_owner_and_delete_guards.sql',
  'supabase/migrations/20261115_creator_page_views.sql',
  'supabase/migrations/20261116_creator_publication_facts.sql',
  'supabase/migrations/20261116_creator_yatraflow_follows.sql',
  'supabase/migrations/20261117_creator_post_links.sql',
  'supabase/migrations/20261126b_paywall_visibility_authorship.sql',
  'supabase/migrations/20261126c_invite_preview_projection.sql',
  'supabase/migrations/20261126d_public_trip_trash_order.sql',
  'supabase/migrations/20261127a_paid_access_boundary.sql',
  'supabase/migrations/20261127c_gate_091_paid_access_fixes.sql',
  'supabase/migrations/20261128a_public_trip_privacy.sql',
  'supabase/migrations/20261201_yatraflow_only_seller.sql',
  'supabase/migrations/20261206d_retain_purchase_orders_on_delete.sql',
  'supabase/migrations/20261207_google_maps_free_tier.sql',
]
// The last migration runs twice: a database that already has it must accept it.
const LAST = 'supabase/migrations/20261210_account_deletion.sql'

const id = (n: number) => `77600000-0000-4000-8000-${String(n).padStart(12, '0')}`
const SELLER = id(1)
const BUYER = id(2)
const SECOND_BUYER = id(3)
const STRANGER = id(4)
const LEGACY = id(5)
const PARTIAL = id(6)
const IDEM = id(7)
const IDEM2 = id(8)
const TRIP = id(101)
const PUB = 'pub_gate_776'
const PRICE = 499
const FULL = PRICE * 100

let db: PGlite

/** Run the next statements as `role` with the claim sub `uid`. No role is the owner. */
async function as(role: 'anon' | 'authenticated' | 'service_role' | null, uid?: string) {
  await db.exec('reset role')
  await db.exec("select set_config('request.jwt.claim.sub', '', false)")
  if (role) await db.exec(`set role ${role}`)
  if (uid) await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false)`)
}

/** A paid order, written the way the gateway-confirmed mark leaves it. */
async function paidOrder(user: string, rzp: string) {
  await as(null)
  await db.query(
    `insert into public.purchase_orders
       (user_id, pub_id, razorpay_order_id, amount_inr, currency, status,
        razorpay_payment_id, paid_at, price_snapshot_inr)
     values ($1, $2, $3, $4, 'INR', 'paid', $3 || '_pay', now(), $4)`,
    [user, PUB, rzp, PRICE],
  )
}

/** A pending order, written through the same insert guard the server uses. */
async function pendingOrder(user: string, rzp: string) {
  await as(null)
  await db.query(
    `insert into public.purchase_orders
       (user_id, pub_id, razorpay_order_id, amount_inr, currency, status, price_snapshot_inr)
     values ($1, $2, $3, $4, 'INR', 'pending', $4)`,
    [user, PUB, rzp, PRICE],
  )
}

async function orderState(rzp: string): Promise<{ status: string; refunded: number }> {
  const r = await db.query<{ status: string; refunded: number }>(
    'select status, refunded_paise::int as refunded from public.purchase_orders where razorpay_order_id = $1', [rzp])
  return r.rows[0]
}

async function grantCount(rzp: string): Promise<number> {
  const r = await db.query<{ n: number }>(
    `select count(*)::int as n from public.entitlements e
     join public.purchase_orders o on o.id = e.order_id where o.razorpay_order_id = $1`, [rzp])
  return r.rows[0].n
}

async function refundFull(rzp: string): Promise<string> {
  await as('service_role')
  const r = await db.query<{ r: string }>('select public.apply_order_refund($1, $2, $2) as r', [rzp, FULL])
  return r.rows[0].r
}

/** The grant the webhook makes. */
async function grant(rzp: string): Promise<string> {
  await as('service_role')
  const r = await db.query<{ r: string }>('select public.grant_paid_order($1) as r', [rzp])
  return r.rows[0].r
}

/** The claim the browser makes, as the order's buyer. It answers null on a repeat. */
async function claim(user: string, rzp: string): Promise<string | null> {
  await as('authenticated', user)
  const r = await db.query<{ ent: string | null }>('select public.claim_paid_order($1) as ent', [rzp])
  return r.rows[0].ent
}

/** The mark every payment function makes: it matches a pending row or nothing. */
async function markPaid(rzp: string): Promise<number> {
  await as('service_role')
  const r = await db.query(
    `update public.purchase_orders set status = 'paid', razorpay_payment_id = $1 || '_pay', paid_at = now()
     where razorpay_order_id = $1 and status = 'pending'`, [rzp])
  return r.affectedRows ?? 0
}

/** The access level the guide reader asks for, for `user`. The owner asks, and
 *  the claim sets whose access is read. No client role may call the function. */
async function accessLevel(user: string): Promise<string> {
  await as(null, user)
  const r = await db.query<{ level: string }>('select public.trip_access_level($1) as level', [TRIP])
  return r.rows[0].level
}

const moved = (r: { affectedRows?: number }) => r.affectedRows ?? 0

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (
      id uuid primary key,
      email text,
      raw_user_meta_data jsonb not null default '{}'::jsonb,
      raw_app_meta_data jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
    $$;
    create function auth.role() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.role', true), '')
    $$;
    create function auth.email() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.email', true), '')
    $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    create publication supabase_realtime;
    -- Supabase gives each API role every privilege on each new table, function
    -- and sequence. The test does the same, so a migration's own grants and
    -- revokes land on the same starting state as on the hosted database.
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `)
  for (const file of CHAIN) await db.exec(read(file))
  await db.exec(read(LAST))
  await db.exec(read(LAST))

  await db.exec(`
    insert into auth.users (id, email) values
      ('${SELLER}', 'seller-776@example.com'),
      ('${BUYER}', 'buyer-776@example.com'),
      ('${SECOND_BUYER}', 'second-776@example.com'),
      ('${STRANGER}', 'stranger-776@example.com'),
      ('${LEGACY}', 'legacy-776@example.com'),
      ('${PARTIAL}', 'partial-776@example.com'),
      ('${IDEM}', 'idem-776@example.com'),
      ('${IDEM2}', 'idem2-776@example.com');
    insert into public.approved_sellers (user_id, note) values ('${SELLER}', 'fixture');
    insert into public.trips (id, owner_id, name, visibility) values ('${TRIP}', '${SELLER}', 'Gate trip', 'public');
    insert into public.published_itineraries
      (id, trip_id, creator_id, title, tagline, duration_days,
       estimated_budget_per_person_inr, premium_price_inr, free_day_indexes)
    values ('${PUB}', '${TRIP}', '${SELLER}', 'Gate route', 'Gate', 3, 12000, ${PRICE}, '[0]'::jsonb);
  `)
}, 240_000)

afterAll(async () => {
  await db?.close()
})

describe('the money path on a real engine (#776)', () => {
  it('a client reads its own money rows and writes neither table', async () => {
    await paidOrder(BUYER, 'order_rlc')
    await paidOrder(STRANGER, 'order_other')
    // The roles hold every privilege on both tables. So row-level security is
    // the only guard on the writes below, and it is the guard under test.
    const held = await db.query<{ r: string; p: string }>(`
      select r, p from unnest(array['anon', 'authenticated']) as r,
        unnest(array['select', 'insert', 'update', 'delete']) as p
      where has_table_privilege(r, 'public.entitlements', p)
        and has_table_privilege(r, 'public.purchase_orders', p)`)
    expect(held.rows).toHaveLength(8)

    await as('authenticated', BUYER)
    const own = await db.query<{ razorpay_order_id: string }>('select razorpay_order_id from public.purchase_orders')
    expect(own.rows.map(r => r.razorpay_order_id)).toEqual(['order_rlc'])
    // The buyer cannot write a grant.
    await expect(db.query(`insert into public.entitlements (user_id, pub_id, order_id, amount_paid_inr)
      select $1, pub_id, id, $2 from public.purchase_orders where razorpay_order_id = 'order_rlc'`, [BUYER, PRICE]))
      .rejects.toThrow(/row-level security/)
    // The buyer cannot write an order, or change the state of one.
    await expect(db.query(`insert into public.purchase_orders
      (user_id, pub_id, razorpay_order_id, amount_inr, currency, status, price_snapshot_inr)
      values ($1, $2, 'order_forged', $3, 'INR', 'pending', $3)`, [BUYER, PUB, PRICE]))
      .rejects.toThrow(/row-level security/)
    expect(moved(await db.query(`update public.purchase_orders set status = 'failed', refunded_paise = 0
      where razorpay_order_id = 'order_rlc'`))).toBe(0)
    expect(moved(await db.query(`delete from public.purchase_orders where razorpay_order_id = 'order_rlc'`))).toBe(0)

    // A signed-out caller reads nothing and writes nothing.
    await as('anon')
    expect((await db.query<{ n: number }>('select count(*)::int as n from public.purchase_orders')).rows[0].n).toBe(0)
    await expect(db.query(`insert into public.purchase_orders
      (user_id, pub_id, razorpay_order_id, amount_inr, currency, status, price_snapshot_inr)
      values ($1, $2, 'order_anon', $3, 'INR', 'pending', $3)`, [BUYER, PUB, PRICE]))
      .rejects.toThrow(/row-level security/)

    await as(null)
    expect(await orderState('order_rlc')).toEqual({ status: 'paid', refunded: 0 })
    expect(await grantCount('order_rlc')).toBe(0)
  })

  it('only the server role can grant, refund and mint. Only a signed-in buyer can claim.', async () => {
    const priv = await db.query<{ fn: string; role: string; can: boolean }>(`
      select f as fn, r as role, has_function_privilege(r, f, 'execute') as can
      from unnest(array[
        'public.grant_paid_order(text)',
        'public.apply_order_refund(text,bigint,bigint)',
        'public.create_pending_purchase_order(uuid,text,text,integer)',
        'public.revoke_refunded_entitlement(text)',
        'public.claim_paid_order(text)'
      ]) as f,
      unnest(array['anon', 'authenticated', 'service_role']) as r
      order by 1, 2`)
    const can = (fn: string, role: string) => priv.rows.find(r => r.fn === fn && r.role === role)?.can
    for (const serverOnly of ['public.grant_paid_order(text)', 'public.apply_order_refund(text,bigint,bigint)',
      'public.create_pending_purchase_order(uuid,text,text,integer)', 'public.revoke_refunded_entitlement(text)']) {
      expect(can(serverOnly, 'anon'), `${serverOnly} anon`).toBe(false)
      expect(can(serverOnly, 'authenticated'), `${serverOnly} authenticated`).toBe(false)
      expect(can(serverOnly, 'service_role'), `${serverOnly} service_role`).toBe(true)
    }
    expect(can('public.claim_paid_order(text)', 'anon')).toBe(false)
    expect(can('public.claim_paid_order(text)', 'authenticated')).toBe(true)
  })

  it('refund first: a pending order ends, and no later path grants (#868)', async () => {
    await pendingOrder(BUYER, 'order_premark')
    expect(await refundFull('order_premark')).toBe('revoked')
    expect(await orderState('order_premark')).toEqual({ status: 'failed', refunded: FULL })

    // The mark that every payment function makes matches no pending row.
    expect(await markPaid('order_premark')).toBe(0)
    // A mark with no filter is refused by the trigger. `failed` is final.
    await as('service_role')
    await expect(db.query(`update public.purchase_orders set status = 'paid' where razorpay_order_id = 'order_premark'`))
      .rejects.toThrow(/failed order is final/)
    // The buyer's claim is refused.
    await expect(claim(BUYER, 'order_premark')).rejects.toThrow(/claim refused/)
    // The webhook grant refuses too. This is the path #868 left without a test.
    expect(await grant('order_premark')).toBe('not-paid')
    expect(await grantCount('order_premark')).toBe(0)
  })

  it('capture first: a full refund ends a paid order, removes its grant, and repeats safely', async () => {
    await paidOrder(BUYER, 'order_paid')
    expect(await claim(BUYER, 'order_paid')).toBeTruthy()
    expect(await grantCount('order_paid')).toBe(1)

    expect(await refundFull('order_paid')).toBe('revoked')
    expect(await orderState('order_paid')).toEqual({ status: 'failed', refunded: FULL })
    expect(await grantCount('order_paid')).toBe(0)
    // Neither path gives the access back.
    expect(await grant('order_paid')).toBe('not-paid')
    await expect(claim(BUYER, 'order_paid')).rejects.toThrow(/claim refused/)
    // A repeated delivery of the same refund is a harmless repeat.
    expect(await refundFull('order_paid')).toBe('revoked')
    expect(await grantCount('order_paid')).toBe(0)
  })

  it('a paid row that carries a full refund grants nothing, and reads as no access', async () => {
    // Only the owner can write this row. The trigger refuses a move into
    // `paid` with a full refund, so such a row is older than the trigger.
    await paidOrder(LEGACY, 'order_legacy')
    await as(null)
    await db.query(`update public.purchase_orders set refunded_paise = $1 where razorpay_order_id = 'order_legacy'`, [FULL])
    expect(await orderState('order_legacy')).toEqual({ status: 'paid', refunded: FULL })

    // The claim names the refund, not the status: the row is still `paid`.
    await expect(claim(LEGACY, 'order_legacy')).rejects.toThrow(/claim refused/)
    expect(await grant('order_legacy')).toBe('not-paid')

    // A grant that was written before the refund no longer opens the guide.
    await as(null)
    await db.query(`insert into public.entitlements (user_id, pub_id, order_id, amount_paid_inr)
      select $1, pub_id, id, $2 from public.purchase_orders where razorpay_order_id = 'order_legacy'`, [LEGACY, PRICE])
    expect(await accessLevel(LEGACY)).toBe('outsider')
  })

  it('a partial refund keeps the grant, the paid status and the greatest total', async () => {
    await paidOrder(PARTIAL, 'order_partial')
    expect(await claim(PARTIAL, 'order_partial')).toBeTruthy()

    await as('service_role')
    const first = await db.query<{ r: string }>('select public.apply_order_refund($1, 5000, $2) as r', ['order_partial', FULL])
    expect(first.rows[0].r).toBe('recorded')
    // An older delivery with a smaller total does not erase the larger one.
    await db.query('select public.apply_order_refund($1, 3000, $2)', ['order_partial', FULL])
    expect(await orderState('order_partial')).toEqual({ status: 'paid', refunded: 5000 })
    expect(await grantCount('order_partial')).toBe(1)

    expect(await grant('order_partial')).toBe('already-granted')
    expect(await accessLevel(PARTIAL)).toBe('buyer')
  })

  it('one pending order per buyer and publication, and a new one fits after the old one ends (#1214)', async () => {
    await pendingOrder(SECOND_BUYER, 'order_p1')
    // A second pending row for the same buyer and plan is refused by the index.
    await expect(pendingOrder(SECOND_BUYER, 'order_p2')).rejects.toThrow(/duplicate key/)
    // A skipped row that stays pending keeps the next order out. That is why
    // checkout ends a dead order before it mints a new one.
    await as('service_role')
    expect(moved(await db.query(`update public.purchase_orders set status = 'failed'
      where razorpay_order_id = 'order_p1' and status = 'pending'`))).toBe(1)
    await pendingOrder(SECOND_BUYER, 'order_p2')
    // A paid row and a pending row can share a buyer and plan.
    expect(await markPaid('order_p2')).toBe(1)
    await pendingOrder(SECOND_BUYER, 'order_p3')
    const states = await db.query<{ razorpay_order_id: string; status: string }>(
      `select razorpay_order_id, status from public.purchase_orders
       where user_id = $1 order by razorpay_order_id`, [SECOND_BUYER])
    expect(states.rows).toEqual([
      { razorpay_order_id: 'order_p1', status: 'failed' },
      { razorpay_order_id: 'order_p2', status: 'paid' },
      { razorpay_order_id: 'order_p3', status: 'pending' },
    ])
  })

  it('a grant repeated by the other path is a no-op, and leaves one grant', async () => {
    await paidOrder(IDEM, 'order_idem')
    expect(await grant('order_idem')).toBe('granted')
    // The claim finds the row and answers null. It does not fail.
    expect(await claim(IDEM, 'order_idem')).toBeNull()
    expect(await grant('order_idem')).toBe('already-granted')
    expect(await grantCount('order_idem')).toBe(1)

    await paidOrder(IDEM2, 'order_idem2')
    expect(await claim(IDEM2, 'order_idem2')).toBeTruthy()
    expect(await grant('order_idem2')).toBe('already-granted')
    expect(await grantCount('order_idem2')).toBe(1)
  })
})
