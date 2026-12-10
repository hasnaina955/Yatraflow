// ============ J6 (#1142, #1143) — account deletion, database part ============
//
// Option A. A user with no sales is deleted outright. A user with sales is
// scrubbed: every other owned row goes, and only the sold trips, their sold
// publications and the order rows stay. No money foreign key changes.
//
// The chain below is the order a live database followed: schema.sql, the
// payments rail, the creator tables, the RESTRICT migration (20261126b), the
// retained-order migration (20261206d), then this migration twice.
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
  'supabase/migrations/20261003_partial_refund_record.sql',
  'supabase/migrations/20261020_trip_owner_and_delete_guards.sql',
  'supabase/migrations/20261115_creator_page_views.sql',
  'supabase/migrations/20261116_creator_publication_facts.sql',
  'supabase/migrations/20261116_creator_yatraflow_follows.sql',
  'supabase/migrations/20261117_creator_post_links.sql',
  'supabase/migrations/20261126b_paywall_visibility_authorship.sql',
  'supabase/migrations/20261201_yatraflow_only_seller.sql',
  'supabase/migrations/20261206d_retain_purchase_orders_on_delete.sql',
  'supabase/migrations/20261207_google_maps_free_tier.sql',
]
const MIGRATION = 'supabase/migrations/20261210_account_deletion.sql'

const id = (n: number) => `12420000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ADMIN = id(1)
const APPROVED = id(2)
const BUYER = id(3)
const SELLER = id(4)
const OTHER = id(5)
const NEVER_THERE = id(99)
const HANDED = id(6)
const JOINER = id(7)
const ACTIVE_BUYER = id(8)
const T_BUYER = id(10)
const T_SOLD = id(11)
const T_UNSOLD = id(12)
const T_OTHER = id(13)
const T_HANDED = id(14)
const P_SOLD = 'pub_sold_1242'
const P_UNSOLD = 'pub_unsold_1242'
const P_OTHER = 'pub_other_1242'
const P_HANDED = 'pub_handed_1242'
const O_BUYER = id(20)
const O_SELLER_AS_BUYER = id(21)
const O_ACTIVE_BUYER = id(23)

let db: PGlite

interface Edge { t: string; col: string; ref: string; del: string }

/** Every foreign key that points at profiles or auth.users, read from the catalog. */
async function userEdges(): Promise<Edge[]> {
  const r = await db.query<{ t: string; col: string; ref: string; del: string }>(`
    select c.conrelid::regclass::text as t, a.attname as col,
           c.confrelid::regclass::text as ref, c.confdeltype as del
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f'
      and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
    order by 1, 2, 3
  `)
  // regclass prints a bare name for a table on the search path.
  return r.rows.map((e) => ({ ...e, t: e.t.includes('.') ? e.t : `public.${e.t}` }))
}

/** Rows that still point at one user, per foreign key edge. Empty edges are left out. */
async function leftovers(userId: string): Promise<Record<string, number>> {
  const found: Record<string, number> = {}
  for (const e of await userEdges()) {
    const n = await db.query<{ n: number }>(`select count(*)::int as n from ${e.t} where "${e.col}" = '${userId}'`)
    if (n.rows[0].n > 0) found[`${e.t}.${e.col}`] = n.rows[0].n
  }
  return found
}

/** Call the RPC as the service role, the only role that may. */
async function deleteAccount(userId: string | null): Promise<string> {
  await db.exec('set role service_role')
  try {
    const r = await db.query<{ outcome: string }>(
      `select public.delete_my_account(${userId ? `'${userId}'` : 'null'}) as outcome`,
    )
    return r.rows[0].outcome
  } finally {
    await db.exec('reset role')
  }
}

async function count(sql: string): Promise<number> {
  return (await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0].n
}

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
  `)
  for (const file of CHAIN) await db.exec(read(file))
  await db.exec(read(MIGRATION))
  // A second run proves the migration is idempotent.
  await db.exec(read(MIGRATION))

  await db.exec(`
    insert into auth.users (id, email, raw_app_meta_data) values
      ('${ADMIN}', 'admin-1242@example.com', '{"role":"masteradmin"}'),
      ('${APPROVED}', 'approved-1242@example.com', '{}'),
      ('${BUYER}', 'buyer-1242@example.com', '{}'),
      ('${SELLER}', 'seller-1242@example.com', '{}'),
      ('${OTHER}', 'other-1242@example.com', '{}'),
      ('${HANDED}', 'handed-1242@example.com', '{}'),
      ('${JOINER}', 'joiner-1242@example.com', '{}'),
      ('${ACTIVE_BUYER}', 'active-buyer-1242@example.com', '{}');
    insert into public.approved_sellers (user_id, note) values ('${APPROVED}', 'fixture');

    -- Fixture seed. Two guards would refuse a priced plan or a creator flag
    -- from a plain account, so they are off for the seed only.
    alter table public.profiles disable trigger profiles_is_creator_guard;
    alter table public.published_itineraries disable trigger publication_price_seller_guard;
    alter table public.published_itineraries disable trigger publication_link_guard;
    update public.profiles set is_creator = true, creator_handle = 'seller-1242',
      creator_bio = 'Seller bio', avatar_url = 'https://example.com/a.png', home_city = 'Delhi',
      social_links = '{"instagram":"https://instagram.com/seller1242"}'::jsonb
      where id = '${SELLER}';
    update public.profiles set is_creator = true where id in ('${OTHER}', '${HANDED}');
    alter table public.profiles enable trigger profiles_is_creator_guard;

    insert into public.trips (id, owner_id, name) values
      ('${T_BUYER}', '${BUYER}', 'Buyer own trip'),
      ('${T_SOLD}', '${SELLER}', 'Sold trip'),
      ('${T_UNSOLD}', '${SELLER}', 'Unsold trip'),
      ('${T_OTHER}', '${OTHER}', 'Other trip'),
      ('${T_HANDED}', '${HANDED}', 'Handed over trip');
    insert into public.published_itineraries
      (id, trip_id, creator_id, title, tagline, duration_days,
       estimated_budget_per_person_inr, premium_price_inr, free_day_indexes)
    values
      ('${P_SOLD}', '${T_SOLD}', '${SELLER}', 'Sold route', 'Sold', 3, 12000, 499, '[0]'::jsonb),
      ('${P_UNSOLD}', '${T_UNSOLD}', '${SELLER}', 'Unsold route', 'Free', 3, 12000, null, '[]'::jsonb),
      ('${P_OTHER}', '${T_OTHER}', '${OTHER}', 'Other route', 'Other', 3, 12000, 399, '[0]'::jsonb),
      -- A trip handed over before it sold: the owner did not make the sold plan.
      ('${P_HANDED}', '${T_HANDED}', '${OTHER}', 'Handed route', 'Handed', 3, 12000, 299, '[0]'::jsonb);
    alter table public.published_itineraries enable trigger publication_price_seller_guard;
    alter table public.published_itineraries enable trigger publication_link_guard;

    insert into public.purchase_orders
      (id, user_id, pub_id, razorpay_order_id, amount_inr, currency, status,
       razorpay_payment_id, paid_at, price_snapshot_inr)
    values
      ('${O_BUYER}', '${BUYER}', '${P_SOLD}', 'order_buyer_1242', 499, 'INR', 'paid', 'pay_buyer_1242', now(), 499),
      ('${O_SELLER_AS_BUYER}', '${SELLER}', '${P_OTHER}', 'order_seller_1242', 399, 'INR', 'paid', 'pay_seller_1242', now(), 399),
      ('${O_ACTIVE_BUYER}', '${ACTIVE_BUYER}', '${P_SOLD}', 'order_active_buyer_1242', 499, 'INR', 'paid', 'pay_active_buyer_1242', now(), 499),
      ('${id(22)}', '${JOINER}', '${P_HANDED}', 'order_handed_1242', 299, 'INR', 'paid', 'pay_handed_1242', now(), 299);
    insert into public.entitlements (user_id, pub_id, order_id, amount_paid_inr) values
      ('${BUYER}', '${P_SOLD}', '${O_BUYER}', 499),
      ('${ACTIVE_BUYER}', '${P_SOLD}', '${O_ACTIVE_BUYER}', 499),
      ('${SELLER}', '${P_OTHER}', '${O_SELLER_AS_BUYER}', 399);

    -- Rows the buyer owns or wrote.
    insert into public.notifications (user_id) values ('${BUYER}');
    insert into public.user_dna (user_id) values ('${BUYER}');
    insert into public.trip_members (trip_id, user_id) values ('${T_OTHER}', '${BUYER}');
    insert into public.suggestions (trip_id, proposed_by) values ('${T_OTHER}', '${BUYER}');
    insert into public.profile_attribution (user_id, anon_id) values ('${BUYER}', '${id(50)}');

    -- Rows the seller owns or wrote, on kept trips, on deleted trips and on other trips.
    insert into public.notifications (user_id) values ('${SELLER}');
    insert into public.user_dna (user_id) values ('${SELLER}');
    insert into public.suggestions (trip_id, proposed_by) values
      ('${T_SOLD}', '${SELLER}'), ('${T_UNSOLD}', '${SELLER}'), ('${T_OTHER}', '${SELLER}'),
      ('${T_SOLD}', '${OTHER}');
    insert into public.decisions (trip_id, raised_by) values ('${T_SOLD}', '${SELLER}'), ('${T_UNSOLD}', '${SELLER}');
    insert into public.activity (trip_id, actor_id) values ('${T_SOLD}', '${SELLER}'), ('${T_UNSOLD}', '${SELLER}');
    insert into public.trip_members (trip_id, user_id) values ('${T_OTHER}', '${SELLER}')
      on conflict do nothing;
    insert into public.trip_member_access (trip_id, user_id, owner_id, state, role, joined_at)
      values ('${T_OTHER}', '${SELLER}', '${OTHER}', 'active', 'viewer', 1)
      on conflict do nothing;
    insert into public.crew_preferences (trip_id, user_id) values ('${T_SOLD}', '${SELLER}');
    insert into public.creator_follows (follower, creator) values ('${SELLER}', '${OTHER}'), ('${OTHER}', '${SELLER}');
    insert into public.creator_page_events (creator_id) values ('${SELLER}');
    insert into public.creator_posts (creator, url, kind, pub_id)
      values ('${SELLER}', 'https://www.instagram.com/p/seller1242/', 'instagram', '${P_SOLD}');
    insert into public.creator_referral_links (creator_id, label, destination, utm_source, utm_content)
      values ('${SELLER}', 'Bio link', 'home', 'instagram', 'bio');
    insert into public.create_funnel_events (session_id, event, user_id)
      values ('${id(51)}', 'started', '${SELLER}');
    insert into public.creator_profile_claims (token_hash, trip_ids, target_name, expires_at, claimed_by)
      values (repeat('a', 64), array['${T_OTHER}']::uuid[], 'Claimed', now() + interval '1 day', '${SELLER}');
    insert into public.trip_join_requests (trip_id, user_id, role) values ('${T_OTHER}', '${SELLER}', 'viewer');
    insert into public.profile_attribution (user_id, anon_id) values ('${SELLER}', '${id(52)}');
    -- The kept trip has a link and other people on it.
    update public.trips set invite_code = 'INVITE1242' where id = '${T_SOLD}';
    insert into public.trip_members (trip_id, user_id) values ('${T_SOLD}', '${OTHER}') on conflict do nothing;
    insert into public.trip_member_access (trip_id, user_id, owner_id, state, role, joined_at)
      values ('${T_SOLD}', '${OTHER}', '${SELLER}', 'active', 'editor', 1) on conflict do nothing;
    insert into public.trip_join_requests (trip_id, user_id, role) values ('${T_SOLD}', '${JOINER}', 'viewer');
    -- Claim rows: one the seller claimed, one that stands in for them, one they only made.
    insert into public.creator_profile_claims
      (token_hash, shadow_profile_id, trip_ids, target_name, target_bio, status, claimed_by, expires_at)
      values (repeat('b', 64), '${SELLER}', array['${T_OTHER}']::uuid[], 'Shadow Name', 'Shadow bio', 'claimed', '${SELLER}', now() + interval '1 day');
    insert into public.creator_profile_claims (token_hash, trip_ids, target_name, target_bio, created_by, expires_at)
      values (repeat('c', 64), array['${T_OTHER}']::uuid[], 'Someone Else', 'Their bio', '${SELLER}', now() + interval '1 day');
    insert into public.creator_profile_claims (token_hash, trip_ids, target_name, target_bio, claimed_by, expires_at)
      values (repeat('d', 64), array['${T_OTHER}']::uuid[], 'Buyer Claim PII', 'Private bio', '${BUYER}', now() + interval '1 day');
    insert into public.creator_profile_claims (token_hash, trip_ids, target_name, target_bio, shadow_profile_id, expires_at)
      values (repeat('e', 64), array['${T_OTHER}']::uuid[], 'Buyer Shadow PII', 'Private bio', '${BUYER}', now() + interval '1 day');
    insert into public.creator_profile_claims (token_hash, trip_ids, target_name, target_bio, created_by, expires_at)
      values (repeat('f', 64), array['${T_OTHER}']::uuid[], 'Buyer Created Only', 'Other profile', '${BUYER}', now() + interval '1 day');
    -- Command receipts have no foreign key to anyone.
    insert into public.collab_commands (command_id, trip_id, actor_id, command_hash)
      values ('${id(70)}', '${T_SOLD}', '${SELLER}', 'h1'), ('${id(71)}', '${T_OTHER}', '${BUYER}', 'h2'), ('${id(72)}', '${T_OTHER}', '${OTHER}', 'h3');
    insert into public.google_maps_user_daily_usage (user_id, day, used) values ('${SELLER}', current_date, 3);
    insert into public.released_creator_handles (handle, user_id) values ('old-handle-1242', '${SELLER}');
    insert into public.trip_contribution_restore_events (trip_id, owner_id, suggestions, decisions, activity, notifications)
      values ('${id(60)}', '${SELLER}', '[]', '[]', '[]', '[]');
  `)
})

afterAll(async () => {
  await db?.close()
})

describe('J6 account deletion, database part', () => {
  it('keeps the schema and migration aligned, and keeps the API roles out', async () => {
    expect(read('supabase/schema.sql')).toContain('-- Invite writes lock the caller profile before the trip.')
    expect(read('supabase/schema.sql')).toContain('create or replace function public.decide_trip_join(p_request uuid, p_approve boolean)')
    const priv = await db.query<{ role: string; can: boolean }>(`
      select r as role, has_function_privilege(r, 'public.delete_my_account(uuid)', 'execute') as can
      from unnest(array['anon', 'authenticated', 'service_role']) as r order by 1
    `)
    expect(priv.rows).toEqual([
      { role: 'anon', can: false },
      { role: 'authenticated', can: false },
      { role: 'service_role', can: true },
    ])
    const table = await db.query<{ rls: boolean; policies: number; fks: number }>(`
      select relrowsecurity as rls,
        (select count(*)::int from pg_policy where polrelid = c.oid) as policies,
        (select count(*)::int from pg_constraint where conrelid = c.oid and contype = 'f') as fks
      from pg_class c where c.oid = 'public.account_deletions'::regclass
    `)
    expect(table.rows).toEqual([{ rls: true, policies: 0, fks: 0 }])
    // The route can read a record. It cannot add, edit or delete one.
    const grants = await db.query<{ role: string; priv: string }>(`
      select r as role, p as priv
      from unnest(array['anon', 'authenticated', 'service_role']) as r,
           unnest(array['select', 'insert', 'update', 'delete']) as p
      where has_table_privilege(r, 'public.account_deletions', p)`)
    expect(grants.rows).toEqual([{ role: 'service_role', priv: 'select' }])
  })

  it('1. deletes a buyer outright and keeps the paid order with no buyer', async () => {
    expect(await deleteAccount(BUYER)).toBe('deleted')

    expect(await count(`auth.users where id = '${BUYER}'`)).toBe(0)
    expect(await count(`public.profiles where id = '${BUYER}'`)).toBe(0)
    expect(await leftovers(BUYER)).toEqual({})
    expect(await count(`public.trips where owner_id = '${BUYER}'`)).toBe(0)

    const order = await db.query(`
      select user_id, amount_inr, status, pub_id, razorpay_order_id, razorpay_payment_id
      from public.purchase_orders where id = '${O_BUYER}'`)
    expect(order.rows).toEqual([{
      user_id: null, amount_inr: 499, status: 'paid', pub_id: P_SOLD,
      razorpay_order_id: 'order_buyer_1242', razorpay_payment_id: 'pay_buyer_1242',
    }])
    // The grant stays too, so the seller ledger still adds up.
    expect(await count(`public.entitlements where pub_id = '${P_SOLD}' and user_id is null`)).toBe(1)
    expect(await count(`public.creator_profile_claims where claimed_by = '${BUYER}' or shadow_profile_id = '${BUYER}'`)).toBe(0)
    expect(await count(`public.creator_profile_claims where target_name in ('Buyer Claim PII', 'Buyer Shadow PII')`)).toBe(0)
    expect((await db.query(`select target_name, created_by from public.creator_profile_claims where target_name = 'Buyer Created Only'`)).rows)
      .toEqual([{ target_name: 'Buyer Created Only', created_by: null }])

    const record = await db.query(`
      select email, outcome, retained, trips_deleted, publications_deleted
      from public.account_deletions where user_id = '${BUYER}'`)
    expect(record.rows).toEqual([{
      email: 'buyer-1242@example.com', outcome: 'deleted', retained: false,
      trips_deleted: 1, publications_deleted: 0,
    }])
  })

  it('2. scrubs a seller, keeps only the sold plan and its orders, and deletes the rest', async () => {
    expect(await deleteAccount(SELLER)).toBe('scrubbed')

    // The profile is scrubbed, not removed, and the account is switched off.
    const profile = await db.query(`
      select email, name, avatar_url, home_city, is_creator, creator_bio, creator_handle,
             social_links, is_disabled, featured_pub_id, planning_notes
      from public.profiles where id = '${SELLER}'`)
    expect(profile.rows).toEqual([{
      email: `deleted-${SELLER}@deleted.invalid`, name: 'Deleted account', avatar_url: null,
      home_city: null, is_creator: false, creator_bio: null, creator_handle: null,
      social_links: null, is_disabled: true, featured_pub_id: null, planning_notes: null,
    }])
    const card = await db.query(`
      select name, avatar_url, creator_bio, creator_handle, creator_available
      from public.profile_cards where id = '${SELLER}'`)
    expect(card.rows).toEqual([{
      name: 'Deleted account', avatar_url: null, creator_bio: null, creator_handle: null,
      creator_available: false,
    }])
    // The handle is free again, not reserved to a deleted account.
    expect(await count(`public.released_creator_handles where user_id = '${SELLER}'`)).toBe(0)
    expect(await count(`public.profiles where creator_handle = 'seller-1242'`)).toBe(0)

    // Kept: the sold trip, its sold plan and the order rows.
    expect((await db.query(`select id from public.trips where owner_id = '${SELLER}' order by id`)).rows)
      .toEqual([{ id: T_SOLD }])
    expect((await db.query(`select id from public.published_itineraries where creator_id = '${SELLER}'`)).rows)
      .toEqual([{ id: P_SOLD }])
    expect(await count(`public.purchase_orders where pub_id = '${P_SOLD}'`)).toBe(2)
    expect(await count(`public.entitlements where pub_id = '${P_SOLD}'`)).toBe(2)
    expect(await count(`public.entitlements where pub_id = '${P_SOLD}' and user_id = '${ACTIVE_BUYER}'`)).toBe(1)
    expect(await count(`public.purchase_orders where id = '${O_ACTIVE_BUYER}' and user_id = '${ACTIVE_BUYER}' and status = 'paid'`)).toBe(1)
    await db.exec('set role service_role')
    try {
      expect(await db.query(`select public.grant_paid_order('order_active_buyer_1242') as result`))
        .toMatchObject({ rows: [{ result: 'already-granted' }] })
    } finally {
      await db.exec('reset role')
    }
    await db.exec(`update public.profiles set is_disabled = true where id = '${ACTIVE_BUYER}'`)
    await db.exec(`select set_config('request.jwt.claim.sub', '${ACTIVE_BUYER}', false); set role authenticated`)
    try {
      expect(await db.query(`select public.claim_paid_order('order_active_buyer_1242') as result`))
        .toMatchObject({ rows: [{ result: null }] })
    } finally {
      await db.exec('reset role; reset request.jwt.claim.sub; reset request.jwt.claims')
    }
    await db.exec('set role service_role')
    try {
      expect(await db.query(`select public.grant_paid_order('order_active_buyer_1242') as result`))
        .toMatchObject({ rows: [{ result: 'already-granted' }] })
    } finally {
      await db.exec('reset role')
    }
    await db.exec(`update public.profiles set is_disabled = false where id = '${ACTIVE_BUYER}'`)

    // Deleted: the unsold trip and plan, with their children.
    expect(await count(`public.trips where id = '${T_UNSOLD}'`)).toBe(0)
    expect(await count(`public.published_itineraries where id = '${P_UNSOLD}'`)).toBe(0)
    expect(await count(`public.suggestions where trip_id = '${T_UNSOLD}'`)).toBe(0)

    // The seller's own purchase keeps its money facts and loses the buyer link.
    expect((await db.query(`select user_id, amount_inr, status from public.purchase_orders where id = '${O_SELLER_AS_BUYER}'`)).rows)
      .toEqual([{ user_id: null, amount_inr: 399, status: 'paid' }])
    expect(await count(`public.entitlements where pub_id = '${P_OTHER}' and user_id is null`)).toBe(1)

    // Other people's rows stay.
    expect(await count(`public.suggestions where proposed_by = '${OTHER}'`)).toBe(1)
    expect(await count(`public.trips where id = '${T_OTHER}'`)).toBe(1)

    // Every foreign key edge: only the kept rows still point at the seller.
    // The card and the owner access row belong to the kept profile and trip.
    const left = await leftovers(SELLER)
    const allowed = new Set([
      'public.profiles.id', 'public.profile_cards.id', 'public.published_itineraries.creator_id',
      'public.trips.owner_id', 'public.trip_member_access.owner_id',
    ])
    expect(Object.keys(left).filter((k) => !allowed.has(k))).toEqual([])
    expect(left['public.profiles.id']).toBe(1)
    expect(left['public.trips.owner_id']).toBe(1)
    expect(left['public.published_itineraries.creator_id']).toBe(1)

    const record = await db.query(`
      select email, outcome, retained, trips_deleted, trips_kept,
             publications_deleted, publications_kept, orders_kept
      from public.account_deletions where user_id = '${SELLER}'`)
    expect(record.rows).toEqual([{
      email: 'seller-1242@example.com', outcome: 'scrubbed', retained: true,
      trips_deleted: 1, trips_kept: 1, publications_deleted: 1, publications_kept: 1, orders_kept: 2,
    }])
  })

  it('2b. a kept trip loses its invite link and every other person, and keeps the sale', async () => {
    // The kept trip has no owner now. Nobody else may edit the plan that buyers paid for.
    expect((await db.query(`select invite_code from public.trips where id = '${T_SOLD}'`)).rows)
      .toEqual([{ invite_code: null }])
    expect(await count(`public.trip_members where trip_id = '${T_SOLD}'`)).toBe(0)
    expect(await count(`public.trip_member_access where trip_id = '${T_SOLD}'`)).toBe(0)
    expect(await count(`public.trip_join_requests where trip_id = '${T_SOLD}'`)).toBe(0)
    // The sale itself is untouched, and the other person's own account stays.
    expect(await count(`public.published_itineraries where id = '${P_SOLD}'`)).toBe(1)
    expect(await count(`public.purchase_orders where id = '${O_BUYER}'`)).toBe(1)
    expect(await count(`public.profiles where id = '${OTHER}'`)).toBe(1)
    // The user's own memberships on other people's trips are gone too.
    expect(await count(`public.trip_members where user_id = '${SELLER}'`)).toBe(0)
  })

  it('2c. the claim rows with personal data are gone, and a row the user only made stays unlinked', async () => {
    expect(await count(`public.creator_profile_claims where claimed_by = '${SELLER}' or shadow_profile_id = '${SELLER}'`)).toBe(0)
    expect(await count(`public.creator_profile_claims where target_name in ('Claimed', 'Shadow Name')`)).toBe(0)
    expect((await db.query(`select target_name, created_by from public.creator_profile_claims where target_name = 'Someone Else'`)).rows)
      .toEqual([{ target_name: 'Someone Else', created_by: null }])
  })

  it('2d. command receipts have no foreign key, so the user rows go and other rows stay', async () => {
    expect(await count(`public.collab_commands where actor_id in ('${SELLER}', '${BUYER}')`)).toBe(0)
    expect(await count(`public.collab_commands where actor_id = '${OTHER}'`)).toBe(1)
  })

  it('2e. a trip handed over before it sold is kept, and its owner is scrubbed, not blocked', async () => {
    // The owner made no sold plan, but the plan on the trip holds an order.
    expect(await deleteAccount(HANDED)).toBe('scrubbed')
    expect(await count(`public.trips where id = '${T_HANDED}'`)).toBe(1)
    expect(await count(`public.published_itineraries where id = '${P_HANDED}'`)).toBe(1)
    expect(await count(`public.purchase_orders where pub_id = '${P_HANDED}'`)).toBe(1)
    expect(await count(`public.profiles where id = '${HANDED}' and name = 'Deleted account'`)).toBe(1)
  })

  it('2f. a deleted owner cannot add a join request with a removed invite', async () => {
    await db.exec(`select set_config('request.jwt.claim.sub', '${JOINER}', false); set role authenticated`)
    try {
      await expect(db.query(`select public.request_trip_join('INVITE1242')`))
        .rejects.toThrow('Invite is unavailable.')
    } finally {
      await db.exec('reset role; reset request.jwt.claim.sub')
    }
    expect(await count(`public.trip_join_requests where trip_id = '${T_SOLD}'`)).toBe(0)
  })

  it('2f1. invite requests and approvals keep profile locks ahead of trip locks', async () => {
    const migration = read(MIGRATION)
    const requestStart = migration.lastIndexOf('create or replace function public.request_trip_join')
    const decideStart = migration.indexOf('create or replace function public.decide_trip_join', requestStart)
    const joinStart = migration.indexOf('create or replace function public.join_trip', decideStart)
    const request = migration.slice(requestStart, migration.indexOf('revoke all on function public.request_trip_join', requestStart))
    const decide = migration.slice(decideStart, migration.indexOf('revoke all on function public.decide_trip_join', decideStart))
    const join = migration.slice(joinStart, migration.indexOf('revoke all on function public.join_trip', joinStart))

    expect(request.indexOf('from public.profiles')).toBeLessThan(request.indexOf('from public.trips'))
    expect(request).toContain('for key share')
    expect(decide.indexOf('from public.profiles')).toBeLessThan(decide.indexOf('from public.trips t where t.id = v_trip_id for update'))
    expect(decide).toContain('order by x.id')
    expect(decide.indexOf('from public.trip_join_requests r where r.id = p_request;'))
      .toBeLessThan(decide.indexOf('from public.trips t where t.id = v_trip_id for update'))
    expect(decide.indexOf('from public.trip_join_requests r\n    where r.id = p_request and r.trip_id = v_trip_id and r.user_id = v_requester for update'))
      .toBeGreaterThan(decide.indexOf('from public.trips t where t.id = v_trip_id for update'))
    expect(join.indexOf('from public.profiles')).toBeLessThan(join.indexOf('from public.trips t where t.id = v_trip_id for update'))
    expect(join).toContain('order by x.id')
  })

  it('2f2. an owner can approve a request and repeat the same decision', async () => {
    await db.exec(`update public.trips set invite_code = 'OTHER1242' where id = '${T_OTHER}'`)
    await db.exec(`select set_config('request.jwt.claim.sub', '${JOINER}', false); set role authenticated`)
    let requestId: string
    try {
      const request = await db.query<{ id: string }>(`select public.request_trip_join('OTHER1242') as id`)
      requestId = request.rows[0].id
    } finally {
      await db.exec('reset role; reset request.jwt.claim.sub')
    }
    await db.exec(`select set_config('request.jwt.claim.sub', '${OTHER}', false); set role authenticated`)
    try {
      expect(await db.query(`select public.decide_trip_join('${requestId}', true) as status`))
        .toMatchObject({ rows: [{ status: 'approved' }] })
      expect(await db.query(`select public.decide_trip_join('${requestId}', true) as status`))
        .toMatchObject({ rows: [{ status: 'approved' }] })
    } finally {
      await db.exec('reset role; reset request.jwt.claim.sub')
    }
    expect(await count(`public.trip_member_access where trip_id = '${T_OTHER}' and user_id = '${JOINER}' and state = 'active'`)).toBe(1)
  })

  it('2f3. access restoration stays stale after deletion, and admin reset cannot reopen its invite', async () => {
    const migration = read(MIGRATION)
    const deletionStart = migration.indexOf('create or replace function public.delete_my_account')
    const accessStart = migration.lastIndexOf('create or replace function public.change_trip_access')
    const wrapperStart = migration.lastIndexOf('create or replace function public.admin_remove_member')
    const deletion = migration.slice(deletionStart, migration.indexOf('revoke all on function public.delete_my_account', deletionStart))
    const access = migration.slice(accessStart, migration.indexOf('revoke all on function public.change_trip_access', accessStart))
    const wrapper = migration.slice(wrapperStart, migration.indexOf('revoke all on function public.admin_remove_member', wrapperStart))
    const schema = read('supabase/schema.sql')
    const schemaAccessStart = schema.lastIndexOf('create or replace function public.change_trip_access')
    const schemaWrapperStart = schema.lastIndexOf('create or replace function public.admin_remove_member')

    expect(schema.slice(schemaAccessStart, schema.indexOf('revoke all on function public.change_trip_access', schemaAccessStart))).toBe(access)
    expect(schema.slice(schemaWrapperStart, schema.indexOf('revoke all on function public.admin_remove_member', schemaWrapperStart))).toBe(wrapper)
    expect(deletion).toContain('where t.id = any (v_keep) order by t.id for update')
    expect(deletion.indexOf('order by t.id for update')).toBeLessThan(deletion.indexOf('set invite_code = null'))
    expect(access.indexOf('for v_profile_id')).toBeLessThan(access.indexOf('where id=p_trip_id for update'))
    expect(access).toContain('order by x.id')
    expect(access).toContain('v_rotate and exists (select 1 from public.account_deletions')
    expect(access).toContain("p_action='restore' and not v_restore_profile_locked")
    expect(wrapper.indexOf('for v_profile_id')).toBeLessThan(wrapper.indexOf('where t.id=p_trip_id for update'))
    expect(wrapper).toContain('order by x.id')

    await db.exec(`select set_config('request.jwt.claim.sub', '${ADMIN}', false);
      select set_config('request.jwt.claims', '{"sub":"${ADMIN}","app_metadata":{"role":"masteradmin"}}', false);
      set role authenticated`)
    try {
      await expect(db.query(`select public.change_trip_access('${T_SOLD}','invite_reset',null,null,null)`))
        .rejects.toThrow('Trip is unavailable.')
    } finally {
      await db.exec('reset role; reset request.jwt.claim.sub; reset request.jwt.claims')
    }
    expect((await db.query(`select invite_code from public.trips where id='${T_SOLD}'`)).rows)
      .toEqual([{ invite_code: null }])

    await db.exec(`select set_config('request.jwt.claim.sub', '${OTHER}', false); set role authenticated`)
    try {
      expect(await db.query(`select public.change_trip_access('${T_OTHER}','restore','${SELLER}',null,1) as result`))
        .toMatchObject({ rows: [{ result: { status: 'stale' } }] })
    } finally {
      await db.exec('reset role; reset request.jwt.claim.sub')
    }
  })

  it('2g. Maps usage requires an active profile and remains available to active buyers', async () => {
    await db.exec('set role service_role')
    try {
      const invalid = await db.query<{ allowed: boolean }>(`
        select public.consume_google_maps_user_quota('${ACTIVE_BUYER}', null::integer) as allowed`)
      expect(invalid.rows).toEqual([{ allowed: false }])
      const result = await db.query<{ allowed: boolean }>(`
        select public.consume_google_maps_user_quota('${ACTIVE_BUYER}', 10) as allowed`)
      expect(result.rows).toEqual([{ allowed: true }])
      const deleted = await db.query<{ allowed: boolean }>(`
        select public.consume_google_maps_user_quota('${SELLER}', 10) as allowed`)
      expect(deleted.rows).toEqual([{ allowed: false }])
    } finally {
      await db.exec('reset role')
    }
    expect(await count(`public.google_maps_user_daily_usage where user_id = '${SELLER}'`)).toBe(0)
  })

  it('2h. deletion and both entitlement grants use profile before order locks', async () => {
    const accountDeletion = read(MIGRATION)
    const claimStart = accountDeletion.indexOf('create or replace function public.claim_paid_order')
    const grantStart = accountDeletion.indexOf('create or replace function public.grant_paid_order')
    const deleteStart = accountDeletion.indexOf('create or replace function public.delete_my_account')
    const claim = accountDeletion.slice(claimStart, accountDeletion.indexOf('revoke all on function public.claim_paid_order', claimStart))
    const grant = accountDeletion.slice(grantStart, accountDeletion.indexOf('revoke all on function public.grant_paid_order', grantStart))
    const deletion = accountDeletion.slice(deleteStart, accountDeletion.indexOf('revoke all on function public.delete_my_account', deleteStart))

    expect(claim.indexOf('from public.profiles')).toBeLessThan(claim.indexOf('for update'))
    expect(claim).toContain('for key share')
    expect(grant.indexOf('from public.profiles')).toBeLessThan(grant.indexOf('select * into v_order'))
    expect(grant).toContain('for key share')
    expect(deletion.indexOf('from public.profiles p where p.id = p_user_id for update'))
      .toBeLessThan(deletion.indexOf("array['public.purchase_orders', 'user_id']"))
  })

  it('2i. delayed grants refuse a J6 account while moderation alone keeps its old result', async () => {
    await db.exec(`select set_config('request.jwt.claim.sub', '${SELLER}', false); set role authenticated`)
    try {
      await expect(db.query(`select public.claim_paid_order('order_seller_1242')`))
        .rejects.toThrow('claim refused')
    } finally {
      await db.exec('reset role; reset request.jwt.claim.sub')
    }
    await db.exec('set role service_role')
    try {
      expect(await db.query(`select public.grant_paid_order('order_seller_1242') as result`))
        .toMatchObject({ rows: [{ result: 'buyer-missing' }] })
    } finally {
      await db.exec('reset role')
    }
  })

  it('3. refuses an admin, and changes nothing', async () => {
    expect(await deleteAccount(ADMIN)).toBe('refused_admin')
    expect(await count(`auth.users where id = '${ADMIN}'`)).toBe(1)
    expect(await count(`public.profiles where id = '${ADMIN}' and is_disabled = false`)).toBe(1)
    expect(await count(`public.account_deletions where user_id = '${ADMIN}'`)).toBe(0)
  })

  it('4. refuses an approved seller, and changes nothing', async () => {
    expect(await deleteAccount(APPROVED)).toBe('refused_approved_seller')
    expect(await count(`auth.users where id = '${APPROVED}'`)).toBe(1)
    expect(await count(`public.profiles where id = '${APPROVED}' and name <> 'Deleted account'`)).toBe(1)
    expect(await count(`public.account_deletions where user_id = '${APPROVED}'`)).toBe(0)
  })

  it('5. a second call is a no-op with a clear outcome', async () => {
    const before = await count('public.account_deletions')
    expect(await deleteAccount(BUYER)).toBe('already_deleted')
    expect(await deleteAccount(SELLER)).toBe('already_deleted')
    expect(await deleteAccount(NEVER_THERE)).toBe('not_found')
    expect(await deleteAccount(null)).toBe('not_found')
    expect(await count('public.account_deletions')).toBe(before)
    expect(await count(`public.trips where owner_id = '${SELLER}'`)).toBe(1)
  })

  it('6. every foreign key to profiles or auth.users has a rule the function handles', async () => {
    const fn = (await db.query<{ def: string }>(
      `select pg_get_functiondef('public.delete_my_account(uuid)'::regprocedure) as def`,
    )).rows[0].def

    // The (table, column) pairs the function deletes or unlinks, read from its source.
    const handled = new Set<string>()
    for (const m of fn.matchAll(/array\['(public\.\w+)',\s*'(\w+)'\]/g)) handled.add(`${m[1]}.${m[2]}`)
    expect(handled.size).toBeGreaterThanOrEqual(19)

    // Edges the function handles another way, or keeps on purpose. Each names
    // the code that must be in the function source, so an entry cannot go stale.
    const BY_CODE: Record<string, string> = {
      'public.trips.owner_id': 'delete from public.trips t where t.owner_id',
      'public.published_itineraries.creator_id': 'delete from public.published_itineraries p',
      'public.trip_contribution_restore_events.owner_id': 'delete from public.trip_contribution_restore_events',
      'public.creator_profile_claims.claimed_by': 'c.claimed_by = p_user_id',
      'public.creator_profile_claims.shadow_profile_id': 'c.shadow_profile_id = p_user_id',
      'public.creator_profile_claims.created_by': 'update public.creator_profile_claims c set created_by = null',
      'public.approved_sellers.user_id': 'refused_approved_seller',
      'public.released_creator_handles.user_id': 'delete from public.released_creator_handles r where r.user_id',
      'public.profiles.id': 'update public.profiles p set',
      // Kept on purpose: rows of other people on a kept trip go, and the owner
      // column on a survivor points at the scrubbed profile.
      'public.trip_member_access.owner_id': 'delete from public.trip_member_access a where a.trip_id = any (v_keep)',
    }
    // The card follows its profile by trigger, so the scrub reaches it.
    const BY_TRIGGER: Record<string, string> = { 'public.profile_cards.id': 'profiles_sync_card' }

    async function unhandled(): Promise<string[]> {
      const triggers = new Set(
        (await db.query<{ tgname: string }>(`select tgname from pg_trigger where not tgisinternal`)).rows.map((r) => r.tgname),
      )
      const bad: string[] = []
      for (const e of await userEdges()) {
        const key = `${e.t}.${e.col}`
        const label = `${key} -> ${e.ref} (on delete ${e.del})`
        // No ACTION or RESTRICT edge may point at a user: it would block the delete.
        if (e.del !== 'c' && e.del !== 'n') { bad.push(label); continue }
        if (handled.has(key)) continue
        if (BY_CODE[key] && fn.includes(BY_CODE[key])) continue
        if (BY_TRIGGER[key] && triggers.has(BY_TRIGGER[key])) continue
        bad.push(label)
      }
      return bad
    }

    // The live list is 25 edges to profiles, plus the Auth edges.
    const edges = await userEdges()
    expect(edges.filter((e) => e.ref === 'profiles').length).toBeGreaterThanOrEqual(25)
    expect(await unhandled()).toEqual([])

    // The check must fail for a new edge nobody handled: a new table, a new
    // column on a table the function already names, an Auth edge, and a blocking rule.
    const cases: Array<[string, string, string]> = [
      ['create table public.zz_new_edge (user_id uuid references public.profiles (id) on delete cascade)',
        'public.zz_new_edge.user_id', 'profiles (on delete c)'],
      ['alter table public.suggestions add column zz_other_user uuid references public.profiles (id) on delete cascade',
        'public.suggestions.zz_other_user', 'profiles (on delete c)'],
      ['create table public.zz_auth_edge (user_id uuid references auth.users (id) on delete cascade)',
        'public.zz_auth_edge.user_id', 'auth.users (on delete c)'],
      ['create table public.zz_blocking_edge (user_id uuid references public.profiles (id))',
        'public.zz_blocking_edge.user_id', 'profiles (on delete a)'],
    ]
    for (const [ddl, key, rest] of cases) {
      await db.exec(`begin; ${ddl}`)
      try {
        expect(await unhandled()).toEqual([`${key} -> ${rest}`])
      } finally {
        await db.exec('rollback')
      }
    }
    expect(await unhandled()).toEqual([])
  })

  it('works on a schema-only build that has none of the payment or creator tables', async () => {
    const bare = new PGlite()
    try {
      await bare.exec(`
        create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
        create schema auth;
        create table auth.users (id uuid primary key, email text,
          raw_user_meta_data jsonb not null default '{}'::jsonb,
          raw_app_meta_data jsonb not null default '{}'::jsonb, created_at timestamptz not null default now());
        create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
        create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
        grant usage on schema auth, public to anon, authenticated, service_role;
        create publication supabase_realtime;
      `)
      await bare.exec(read('supabase/schema.sql'))
      expect(await bare.query(`select to_regclass('public.purchase_orders') as t`)).toMatchObject({ rows: [{ t: null }] })
      await bare.exec(`insert into auth.users (id, email) values ('${BUYER}', 'bare-1242@example.com')`)
      const r = await bare.query<{ o: string }>(`select public.delete_my_account('${BUYER}') as o`)
      expect(r.rows[0].o).toBe('deleted')
      expect((await bare.query<{ n: number }>(`select count(*)::int as n from public.profiles`)).rows[0].n).toBe(0)
    } finally {
      await bare.close()
    }
  }, 60_000)

  it('keeps the money links and the owner guard as they were', async () => {
    const rules = await db.query<{ conname: string; confdeltype: string }>(`
      select conname, confdeltype from pg_constraint
      where conname in ('purchase_orders_pub_id_fkey', 'entitlements_pub_id_fkey') order by 1`)
    expect(rules.rows).toEqual([
      { conname: 'entitlements_pub_id_fkey', confdeltype: 'r' },
      { conname: 'purchase_orders_pub_id_fkey', confdeltype: 'r' },
    ])
    expect(await count(`pg_trigger where tgname = 'trips_owner_id_immutable' and tgenabled = 'O'`)).toBe(1)
  })
})
