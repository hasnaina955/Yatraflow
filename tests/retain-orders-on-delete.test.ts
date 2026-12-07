// ============ #1143 — an account deletion keeps its purchase order ============
//
// Tax and gateway dispute rules need the order row after the buyer leaves. So
// `purchase_orders.user_id` becomes nullable with ON DELETE SET NULL. The money
// facts stay: amount, currency, status, publication, gateway ids and dates.
// `entitlements.user_id` already did this.
//
// The claim RPC must refuse a retained order with no buyer. A plain
// `v_order.user_id <> auth.uid()` is NULL for that row, not TRUE, so the old
// branch would fall through and grant. The buyer-private RLS policy must also
// keep the unlinked row away from every authenticated caller.
//
// The chain below is the real one a fresh install follows: schema.sql, the
// payments rail and its security migration, the refund column, the two admin
// readers, then 20261206d twice. A database that already has the migration
// must accept a re-run.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const CHAIN = [
  'supabase/schema.sql',
  'supabase/migrations/20260916_admin_delete_user.sql',
  'supabase/migrations/20260918_payments_rail.sql',
  'supabase/migrations/20260918_payments_security.sql',
  'supabase/migrations/20260921_admin_revenue.sql',
  'supabase/migrations/20261003_partial_refund_record.sql',
]
const RETAIN = 'supabase/migrations/20261206d_retain_purchase_orders_on_delete.sql'

const ADMIN = '11430000-0000-4000-8000-000000000001'
const CREATOR = '11430000-0000-4000-8000-000000000002'
const BUYER = '11430000-0000-4000-8000-000000000003'
const LIVE_BUYER = '11430000-0000-4000-8000-000000000004'
const TRIP = '11430000-0000-4000-8000-000000000010'
const PUB_RETAINED = 'pub_retained_1143'
const PUB_LIVE = 'pub_live_1143'
const ORDER_RETAINED = '11430000-0000-4000-8000-000000000020'
const ORDER_LIVE = '11430000-0000-4000-8000-000000000021'
const RAZORPAY_RETAINED = 'order_retained_1143'
const RAZORPAY_LIVE = 'order_live_1143'
const PAYMENT_RETAINED = 'pay_retained_1143'

let db: PGlite

/** Set the JWT claims that auth.uid() and is_admin() read in this harness. */
async function setAuthUser(uid: string | null, appRole?: string) {
  const claims = appRole ? JSON.stringify({ app_metadata: { role: appRole } }) : '{}'
  const role = uid ? 'authenticated' : 'anon'
  await db.exec(`
    select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);
    select set_config('request.jwt.claim.role', '${role}', false);
    select set_config('request.jwt.claims', '${claims}', false);
  `)
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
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
    create publication supabase_realtime;
  `)
  for (const file of CHAIN) {
    await db.exec(readFileSync(resolve(process.cwd(), file), 'utf8'))
  }
  await db.exec(readFileSync(resolve(process.cwd(), RETAIN), 'utf8'))
  // A second run proves the migration is idempotent.
  await db.exec(readFileSync(resolve(process.cwd(), RETAIN), 'utf8'))

  await db.exec(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'admin-1143@example.com'),
      ('${CREATOR}', 'creator-1143@example.com'),
      ('${BUYER}', 'buyer-1143@example.com'),
      ('${LIVE_BUYER}', 'live-buyer-1143@example.com');
    -- Fixture seed. The #1149 guard allows only admin or claim grants, so
    -- the seed turns the guard off for this one row.
    alter table public.profiles disable trigger profiles_is_creator_guard;
    update public.profiles set is_creator = true where id = '${CREATOR}';
    alter table public.profiles enable trigger profiles_is_creator_guard;
    insert into public.trips (id, owner_id, name)
    values ('${TRIP}', '${CREATOR}', 'Retained order route');
    insert into public.published_itineraries
      (id, trip_id, creator_id, title, tagline, duration_days,
       estimated_budget_per_person_inr, premium_price_inr, free_day_indexes)
    values
      ('${PUB_RETAINED}', '${TRIP}', '${CREATOR}', 'Retained route', 'One sale', 3, 12000, 499, '[0]'::jsonb),
      ('${PUB_LIVE}', '${TRIP}', '${CREATOR}', 'Live route', 'Another sale', 3, 12000, 599, '[0]'::jsonb);
    insert into public.purchase_orders
      (id, user_id, pub_id, razorpay_order_id, amount_inr, currency, status,
       razorpay_payment_id, paid_at, price_snapshot_inr)
    values
      ('${ORDER_RETAINED}', '${BUYER}', '${PUB_RETAINED}', '${RAZORPAY_RETAINED}',
       499, 'INR', 'paid', '${PAYMENT_RETAINED}', now(), 499),
      ('${ORDER_LIVE}', '${LIVE_BUYER}', '${PUB_LIVE}', '${RAZORPAY_LIVE}',
       599, 'INR', 'paid', 'pay_live_1143', now(), 599);
    insert into public.entitlements (user_id, pub_id, order_id, amount_paid_inr)
    values ('${BUYER}', '${PUB_RETAINED}', '${ORDER_RETAINED}', 499);
  `)
})

afterAll(async () => {
  await db?.close()
})

describe('#1143 — a deleted buyer keeps the order row but loses the link', () => {
  it('runs 20261206d twice and leaves the buyer link nullable with SET NULL', async () => {
    const fk = await db.query<{ confdeltype: string; attnotnull: boolean }>(`
      select c.confdeltype, a.attnotnull
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'user_id'
      where c.conrelid = 'public.purchase_orders'::regclass
        and c.conname = 'purchase_orders_user_id_fkey'
    `)
    expect(fk.rows).toEqual([{ confdeltype: 'n', attnotnull: false }])
  })

  it('deletes the buyer account and keeps the order facts, unlinked', async () => {
    await setAuthUser(ADMIN, 'masteradmin')
    await db.query(`select public.admin_delete_user('${BUYER}', false)`)

    const buyer = await db.query<{ profiles: number; auth_users: number }>(`
      select
        (select count(*)::int from public.profiles where id = '${BUYER}') as profiles,
        (select count(*)::int from auth.users where id = '${BUYER}') as auth_users
    `)
    expect(buyer.rows[0]).toEqual({ profiles: 0, auth_users: 0 })

    const order = await db.query<{
      user_id: string | null
      amount_inr: number
      currency: string
      status: string
      pub_id: string
      razorpay_order_id: string
      razorpay_payment_id: string | null
      price_snapshot_inr: number
      paid_at_kept: boolean
    }>(`
      select user_id, amount_inr, currency, status, pub_id,
        razorpay_order_id, razorpay_payment_id, price_snapshot_inr,
        paid_at is not null as paid_at_kept
      from public.purchase_orders
      where id = '${ORDER_RETAINED}'
    `)
    expect(order.rows).toEqual([{
      user_id: null,
      amount_inr: 499,
      currency: 'INR',
      status: 'paid',
      pub_id: PUB_RETAINED,
      razorpay_order_id: RAZORPAY_RETAINED,
      razorpay_payment_id: PAYMENT_RETAINED,
      price_snapshot_inr: 499,
      paid_at_kept: true,
    }])

    const entitlement = await db.query<{
      user_id: string | null
      order_id: string
      amount_paid_inr: number
    }>(`
      select user_id, order_id, amount_paid_inr
      from public.entitlements
      where pub_id = '${PUB_RETAINED}'
    `)
    expect(entitlement.rows).toEqual([{
      user_id: null,
      order_id: ORDER_RETAINED,
      amount_paid_inr: 499,
    }])
  })

  it('refuses a claim on the retained order and still grants a live buyer', async () => {
    await setAuthUser(LIVE_BUYER)
    await expect(
      db.query(`select public.claim_paid_order('${RAZORPAY_RETAINED}')`),
    ).rejects.toThrow('claim refused')

    const granted = await db.query<{ id: string | null }>(
      `select public.claim_paid_order('${RAZORPAY_LIVE}') as id`,
    )
    expect(granted.rows[0]?.id).toEqual(expect.any(String))

    const entitlement = await db.query<{
      user_id: string
      pub_id: string
      amount_paid_inr: number
    }>(`
      select user_id, pub_id, amount_paid_inr
      from public.entitlements
      where user_id = '${LIVE_BUYER}' and pub_id = '${PUB_LIVE}'
    `)
    expect(entitlement.rows).toEqual([{
      user_id: LIVE_BUYER,
      pub_id: PUB_LIVE,
      amount_paid_inr: 599,
    }])
  })

  it('keeps the retained sale in admin revenue and the creator ledger', async () => {
    await setAuthUser(ADMIN, 'masteradmin')
    const revenue = await db.query<{
      amount_paid_inr: number
      pub_id: string
      creator_id: string
    }>(`
      select amount_paid_inr, pub_id, creator_id
      from public.admin_revenue(1000, null)
    `)
    expect(revenue.rows).toContainEqual({
      amount_paid_inr: 499,
      pub_id: PUB_RETAINED,
      creator_id: CREATOR,
    })

    await setAuthUser(CREATOR)
    const sales = await db.query<{
      user_id: string | null
      pub_id: string
      amount_paid_inr: number
    }>(`
      select user_id, pub_id, amount_paid_inr
      from public.get_creator_sales()
    `)
    expect(sales.rows).toContainEqual({
      user_id: null,
      pub_id: PUB_RETAINED,
      amount_paid_inr: 499,
    })
  })

  it('does not expose the unlinked order through the buyer-private RLS policy', async () => {
    await db.exec('grant select on public.purchase_orders to authenticated')
    await setAuthUser(LIVE_BUYER)
    await db.exec('set role authenticated')
    try {
      const visible = await db.query<{
        user_id: string | null
        razorpay_order_id: string
      }>(`
        select user_id, razorpay_order_id
        from public.purchase_orders
        order by razorpay_order_id
      `)
      expect(visible.rows).toEqual([{
        user_id: LIVE_BUYER,
        razorpay_order_id: RAZORPAY_LIVE,
      }])
    } finally {
      await db.exec('reset role')
    }

    const retained = await db.query<{ count: number }>(`
      select count(*)::int as count
      from public.purchase_orders
      where user_id is null
    `)
    expect(retained.rows[0]?.count).toBe(1)
  })
})
