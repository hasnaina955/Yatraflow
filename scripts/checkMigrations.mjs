#!/usr/bin/env node
// ============================================================================
// YatraFlow migration status — is every migration in this repo actually live?
// ============================================================================
// Usage:   npm run check:migrations
//          npm run check:migrations -- --json
//          npm run check:migrations -- --list          (no network: what would be probed)
//          npm run check:migrations -- --only covers   (just the matching files)
//
// What this is:
//   One read-only pass over `supabase/migrations/*.sql`. For each file it
//   derives the artifacts that migration is responsible for — a table, a
//   column, a Storage bucket — asks the live project whether each one is
//   really there, and prints applied / MISSING per file, with the artifacts
//   it could not check named rather than silently passed over.
//
// Why it exists:
//   The database half of a release is the one part no local gate can see.
//   `npm run verify` typechecks, tests and builds; it says nothing about SQL
//   that has never run, so a release can merge, deploy, pass CI and Vercel
//   while its migration was never applied. That is not hypothetical: v0.63.0's
//   covers work made a *saved* cover mandatory to publish, so an unapplied
//   `trips.cover_image_url` would have blocked every creator the moment the
//   code went live — and silently, because the client's own degradation probe
//   (`probeOptionalColumn`) is designed to hide exactly that failure. Run this
//   before promoting a release; the change fragment for a new migration is the
//   reminder to run it.
//
// Safety by construction:
//   - **GET only.** Nothing here writes, calls an RPC, or touches a row. That
//     is also why RPC existence is NOT probed: PostgREST answers 404 PGRST202
//     for a function called without its parameters *whether or not it exists*
//     (checked live 2026-09-21 — `admin_delete_user` and a nonsense name
//     returned the same body), so the only way to probe a function is to
//     execute it. `tests/migration-status.test.ts` pins the absence of any
//     mutating verb so that stays a decision rather than an accident.
//   - The anon key is enough — the same key the app already ships with.
//   - `.env.local` is read like the app does (process.env overrides it), and
//     only the project host is ever printed.
//
// Exit codes: 0 every probed artifact is present · 1 something is missing,
//   undeclared, or could not be checked · 2 no credentials
// ============================================================================

import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const GREEN = '\x1b[32m', RED = '\x1b[31m', YELLOW = '\x1b[33m', DIM = '\x1b[2m', OFF = '\x1b[0m'
const useColour = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR
const paint = (text, code) => (useColour ? code + text + OFF : text)

/** Migrations sit beside this script rather than beside the caller's cwd, so
 *  the same question gets the same answer from a shell, a test, or a scheduled
 *  task — a path relative to cwd would silently find zero migrations. */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../supabase/migrations/', import.meta.url))

// ------------------------------------------------------------------ env loading
function loadEnv() {
  // One Map, no dynamic property access anywhere: .env.local is parsed in
  // first, then defined process.env entries override it (the `env[name]`
  // read/write form is also what Codacy's object-injection rule flags).
  const env = new Map()
  try {
    for (const line of readFileSync(resolve('.env.local'), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (!m) continue
      let v = m[2].trim()
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
      env.set(m[1], v)
    }
  } catch { /* no .env.local — process.env only */ }
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env.set(k, v)
  }
  return env
}

// ------------------------------------------------------- artifact derivation
//
// Each migration declares its own artifacts, and a checker that has to be told
// about them one by one rots the first time someone forgets. So the probes are
// read back out of the SQL instead: the statements below are the forms this
// repo actually writes (checked against all 19 migrations, 2026-09-21):
//
//   create table if not exists public.admin_audit (
//   alter table public.published_itineraries
//     add column if not exists refreshed_at bigint;      -- wraps onto its own line
//   insert into storage.buckets (id, name, public, ...)
//   values ('covers', ...);
//
// A migration that creates none of these — a function, a policy, a trigger —
// must be declared in NO_PROBE_SURFACE with its reason, or this check fails
// with "undeclared" instead of quietly reporting nothing. That is the ratchet
// that keeps a new migration from shipping unexamined.

/** SQL with comments blanked out. A commented-out statement must not read as a
 *  claim about the database — `20260906_published_refreshed_at.sql` mentions
 *  `add column` in prose, and `-- alter table … add column x` is how a
 *  migration is staged. Line comments are matched anywhere on the line, which
 *  would also eat a `--` inside a string literal; no migration here has one,
 *  and the failure mode is a missed probe rather than a false one. */
function stripSqlComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ')
}

const TABLE_RE = /create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z_][a-z0-9_]*)/gi
// The keyword guard is load-bearing, not decoration: with a column name this
// checker cannot probe (`add column if not exists "quoted-col" text`), the
// optional `if not exists` group backtracks away and the capture otherwise
// grabs the word `if`, inventing a probe for `trips.if` and reporting it MISSING
// against the database. Caught by the fixture suite on the first run.
const COLUMN_RE = /alter\s+table\s+(?:only\s+)?(?:if\s+exists\s+)?public\.([a-z_][a-z0-9_]*)\s+add\s+column\s+(?:if\s+not\s+exists\s+)?(?!(?:if|not|exists)\b)([a-z_][a-z0-9_]*)/gi
const BUCKET_STMT_RE = /insert\s+into\s+storage\.buckets[^;]*/gi

/** Artifacts a single migration file is responsible for, in source order. */
export function deriveProbes(sql) {
  const body = stripSqlComments(sql)
  const probes = []
  const seen = new Set()
  const add = (probe) => {
    if (seen.has(probe.label)) return
    seen.add(probe.label)
    probes.push(probe)
  }

  for (const m of body.matchAll(TABLE_RE)) {
    add({ kind: 'table', target: m[1].toLowerCase(), label: `table public.${m[1].toLowerCase()}` })
  }
  for (const m of body.matchAll(COLUMN_RE)) {
    const table = m[1].toLowerCase(), column = m[2].toLowerCase()
    add({ kind: 'column', table, target: column, label: `public.${table}.${column}` })
  }
  for (const stmt of body.matchAll(BUCKET_STMT_RE)) {
    // The bucket id is the first literal of the VALUES tuple; `on conflict (id)
    // do update` keeps the statement idempotent, so one bucket per statement.
    const values = stmt[0].match(/values\s*\(\s*'([^']+)'/i)
    if (values) add({ kind: 'bucket', target: values[1], label: `Storage bucket '${values[1]}'` })
  }
  return probes
}

/** Migrations whose artifacts no read-only probe can answer for, with the
 *  reason. Only these may have zero derived probes; anything else is
 *  "undeclared" and fails the check until someone adds it here.
 *
 *  The bar for landing here: the migration's absence must be LOUD (the app
 *  errors at call time) or covered by another live suite. A silent failure to
 *  apply is the one thing this check refuses to wave through. */
export const NO_PROBE_SURFACE = {
  '20261226b_public_stop_drive.sql': {
    reason: 'Redefines `get_public_trip` to pass the recorded drive into an open stop. The function exists before and after, so a GET probe cannot inspect the body. tests/paid-access-matrix-db.test.ts checks it on PGlite. Verify the function body in the database before release.',
  },
  '20261225_create_funnel_abandon_steps.sql': {
    reason: 'The GET probe cannot read the trigger function body. The PGlite suite in tests/funnel-guard-trigger.test.ts checks each stage. Check the live function definition before release.',
  },
  '20261224_null_validation_guards.sql': {
    reason: 'Replaces `decide_trip_join`, `admin_set_trip_visibility`, and `admin_delete_user` with explicit NULL guards. All three functions exist before and after, so a read-only GET probe cannot inspect their bodies. Covered by tests/null-validation-guards-db.test.ts on PGlite. Verify the function bodies in the database before release.',
  },
  '20261223_collab_gate_null_type.sql': {
    reason: 'Replaces `submit_collab_command` and revokes access from the service role. A GET probe cannot check the function body or grants. tests/collab-commenter-gate-db.test.ts checks both on PGlite.',
  },
  '20261231_privacy_policy_ola.sql': {
    reason: 'Replaces accept_privacy_policy. A read-only GET cannot check the function body. Compare the deployed definition with the migration before release. Tests in tests/privacy-consent.test.ts check the version and grants.',
  },
  '20261226c_privacy_policy_email.sql': {
    reason: 'Replaces `accept_privacy_policy` to take the 26 December version. The function exists before and after, and an RPC cannot be probed read-only. tests/privacy-acceptance-db.test.ts checks it on PGlite. Verify the function body in the database before release.',
  },
  '20261222_privacy_policy_acceptance.sql': {
    reason: 'Function and grants only (`accept_privacy_policy`). A missing RPC fails at call time with PGRST202. Covered by tests/privacy-consent.test.ts, which pins the function body and grants.',
  },
  '20261221_creator_claim_admin_resilience.sql': {
    reason: 'Redefines `admin_create_creator_claim` with a 20-trip limit. The function exists before and after, and an RPC cannot be probed read-only. tests/creator-claim-db.test.ts checks the limit on PGlite. Verify the function body in the database before release.',
  },
  '20261231_ola_routes_cap.sql': {
    reason: 'Inserts the `ola_routes` monthly quota cap row into `public.provider_quota_caps` (table already probed and withheld via RLS). Missing row denies `/api/ola-routes` calls. Covered by tests/ola-routes-cap-migration.test.ts on PGlite.',
  },
  '20261220_route_summary_array_check.sql': {
    reason: 'Adds a CHECK constraint on `published_itineraries.route_summary` and an internal quarantine table with no API grants. A read-only GET probe cannot check the constraint or read the locked table. Covered by tests/public-route-summary-guard-db.test.ts on PGlite.',
  },
  '20261219_private_trip_snapshot_boundary.sql': {
    reason: 'The legacy trip reader already exists. A table GET cannot verify its new access rule or execute grant. The paid access matrix checks both on PGlite. Verify the function body and grants in the database before release.',
  },
  '20261215_profile_card_candidates.sql': {
    reason: 'The catalogue reader changes its query and adds a partial index. A table GET cannot check either change. Check the function and index in PostgreSQL. The profile-cards-visibility tests compare access rules on PGlite.',
  },
  '20261214_google_maps_atomic_quota.sql': {
    reason: 'Adds `reserve_google_maps_quota` and `release_google_maps_quota` RPCs for atomic daily and shared quota checks. Both tables are already probed by earlier migrations and withheld via RLS, and the proxy falls back on 404 PGRST202 until applied. Covered by tests/google-maps-quota-db.test.ts on PGlite.',
  },
  '20261213_reset_maps_daily_quota.sql': {
    reason: 'One-time row cleanup on `public.google_maps_user_daily_usage` for 2026-12-13 UTC (#1238). The table is already probed by 20261207_google_maps_free_tier.sql and withholds rows from anon callers via RLS, so a GET-only probe cannot read row counts. Covered by tests/google-maps-budget-migration.test.ts on PGlite.',
  },
  '20261211_pin_search_path_handle_slug.sql': {
    reason: 'ALTER only: pins `search_path = \'\'` on `is_reserved_creator_handle` and `slugify_itinerary_title`. Both exist before and after, and a function setting cannot be probed read-only. Covered by tests/search-path-pin-handle-slug.test.ts and Supabase\'s security advisor, which drops both from lint 0011 once applied.',
  },
  '20261209d_funnel_guard_modes.sql': {
    reason: 'Redefines the `guard_create_funnel_event` trigger function. It exists before and after, so presence answers nothing. Covered by tests/funnel-guard-trigger.test.ts, which runs the function on PGlite for every TRANSPORT_MODES and CALC_PREFILL_SLUGS value.',
  },
  '20261209_schedule_prune_create_funnel_events.sql': {
    reason: 'Schedules the daily 90-day prune of `create_funnel_events` with pg_cron (job `yatraflow-prune-create-funnel-events`, 04:45 UTC). It creates no table, column or bucket, and a cron job sits in the `cron` schema, which the GET-only probe never reads. It does nothing where pg_cron is not enabled. The job calls `prune_create_funnel_events`, which tests/createEvents.test.ts pins for its grant and clamp; no test pins the schedule itself.',
  },
  '20261209c_profile_cards_visibility.sql': {
    reason: 'Policies, the `shares_trip_with` helper, the `get_public_profile_cards` body and an index. None has a read-only probe: the table exists before and after. Applied live on 9 Dec 2026 with an md5 check and recorded on #781. Covered by tests/profile-cards-visibility.test.ts, which runs the migration twice on PGlite.',
  },
  '20261207_google_maps_free_tier.sql': {
    reason: 'Changes quota rows, function and grants with no read-only API probe. Missing cap rows deny Maps calls. Covered by tests/google-maps-budget-migration.test.ts.',
  },
  '20261206d_retain_purchase_orders_on_delete.sql': {
    reason: 'redefines `claim_paid_order` with the retained-order null-buyer refusal; it also changes the purchase_orders foreign key action and user_id nullability, which no read-only probe can see; the body is pinned by tests/claim-opaque.test.ts',
  },
  '20261206c_grant_only_creator_mode.sql': {
    reason: 'Trigger and function changes cannot be checked by the read-only probe. tests/grant-only-creator-mode.test.ts runs the guard and admin RPC on PGlite. Check the trigger on the hosted database after applying the migration.',
  },
  '20261206_admin_campaign_attribution.sql': {
    reason: 'function only (`admin_campaign_attribution`) — a missing RPC fails at call time with PGRST202, not silently; covered by tests/admin-campaign-attribution-db.test.ts',
  },
  '20261201_trigger_fn_grant_lockdown.sql': {
    reason: 'Grants only: takes EXECUTE on `handle_new_user` and `rls_auto_enable` away from every API role. A grant cannot be probed read-only. The cover is tests/trigger-fn-grant-lockdown.test.ts and Supabase\'s security advisor, which drops both from lint 0028 once applied.',
  },
  '20261201a_public_trip_seller_flag.sql': {
    reason: 'function only (`get_public_seller_approved`). The check is GET only and has no RPC probe kind. Absence would be silent: the store reads an RPC error as no answer and keeps the old buy button. So the founder-approved live apply on 2 Dec 2026 was probed by hand as anon (missing guide gives null, the listed priced guide gives false) and recorded on #1103. Source cover: tests/seller-approval.test.ts.',
  },
  '20261202_public_route_summary_guard.sql': {
    reason: 'Adds a trigger function and a BEFORE INSERT OR UPDATE trigger on `published_itineraries`. A trigger cannot be probed read-only, and its absence is silent: a raw start would be stored in slot 0 again. The cover is tests/public-route-summary-guard.test.ts, which pins the trigger shape, and supabase/tests/public_trip_privacy.test.sql on PGlite.',
  },
  '20261201b_public_place_last_segment.sql': {
    reason: 'Adds `coarsen_public_place`, redefines `get_public_trip`, and backfills `published_itineraries.route_summary`. Covered by tests/paid-access-matrix-db.test.ts and supabase/tests/public_trip_privacy.test.sql.',
  },
  '20261128a_public_trip_privacy.sql': {
    reason: 'Redefines `get_public_trip` only to coarsen start_location, drop start_location_coords, omit day-0 start anchors, allow-list open days/stops and strip free-content stop notes. Covered by tests/paid-access-matrix-db.test.ts and supabase/tests/public_trip_privacy.test.sql.',
  },
  '20261127c_gate_091_paid_access_fixes.sql': {
    reason: 'Functions, triggers and policy only (`guard_pending_purchase_order`, `purchase_orders_pending_guard`, `create_pending_purchase_order`, `publication_unpublished_at_guard`, `can_read_publication`, `"published read"`, `get_trip_by_invite_code`). Covered by tests/paid-access-matrix-db.test.ts, tests/payments-functions.test.ts and supabase/tests/rls_contract.test.sql.',
  },
  '20261126c_invite_preview_projection.sql': {
    reason: 'Updates the invite preview type and reader. tests/invite-preview-projection-db.test.ts covers the projection and payment checks.',
  },
  '20261127a_paid_access_boundary.sql': {
    reason: 'redefines `claim_paid_order` with the refunded-order refusal in the opaque class, and also the paid readers, refund functions, publication link guard and approve-request flow. Covered by tests/claim-opaque.test.ts for the claim and tests/paid-access-matrix-db.test.ts, which runs the chain on PGlite and calls each reader as each kind of caller.',
  },
  '20261126d_public_trip_trash_order.sql': {
    reason: 'Redefines get_public_trip only. A missing file is silent: a viewer or commenter can read a trashed trip. The cover is tests/paywall-visibility-authorship-db.test.ts, which runs the file on PGlite and calls the function as each kind of viewer.',
  },
  '20261126b_paywall_visibility_authorship.sql': {
    reason: 'Updates publication policies, a trigger, and trip readers. The RLS contract and tests/paywall-visibility-authorship-db.test.ts cover access.',
  },
  '20261125_calculator_share_source.sql': {
    reason: 'CHECK constraints only — the two share-attribution lists grow from seven values to eight. A constraint cannot be probed, and a missing file is not silent: the trip create fails on an unknown ref. The cover is the three-way vocabulary pin in tests/share-attribution.test.ts, which reads the newest definer.',
  },
  '20261124c_invite_preview_write_version.sql': {
    reason: 'one function body change only (`get_trip_by_invite_code` returns `write_version`). A missing file is not silent: every invite preview shows the failed state. The cover is the contract row in supabase/tests/rls_contract.test.sql and tests/invite-preview-write-version-db.test.ts, which runs the file on PGlite.',
  },
  '20261124a_member_consent_boundary.sql': {
    reason: 'policy, function, trigger, grant and foreign key changes only. A missing file is silent, so the cover is the contract: supabase/tests/rls_contract.test.sql fails on a hosted project that lacks it, and tests/member-consent-936.test.ts runs the file on PGlite.',
  },
  '20261120_collab_commenter_commands.sql': {
    reason: 'functions and grants only (`can_comment`, `submit_collab_command`). A missing helper fails a commenter command at call time, not silently.',
  },
  '20261116_trip_settings_boundary.sql': {
    reason: 'Trigger and policies only. Actual SQL is tested in tests/trip-settings-boundary.test.ts; check the RLS contract too.',
  },
  '20260906_bump_published_stats_text.sql': {
    reason: 'function only — a missing RPC fails at call time with PGRST202, not silently',
  },
  '20260907_shared_trip_reads.sql': {
    reason: 'function only — a missing RPC fails at call time with PGRST202, not silently',
  },
  '20260921_admin_revenue.sql': {
    reason: 'function only (`admin_revenue`) — a missing RPC fails at call time with PGRST202, not silently',
  },
  '20260921_purchase_share_card.sql': {
    reason: 'functions only (`owns_publication` and kin) — a missing RPC fails at call time with PGRST202, not silently',
  },
  '20260922_pub_events_retention.sql': {
    reason: 'function only (`prune_pub_events`) — a missing RPC fails at call time with PGRST202, not silently',
  },
  '20260910_schedule_purge.sql': {
    optional: true,
    reason: 'schedules pg_cron, which is opt-in and needs the extension enabled by hand — optional by design, never expect it',
  },
  '20260910_trip_trash_rpc.sql': {
    reason: 'functions only — `trips.deleted_at`, the column they act on, is probed by 20260910_trip_trash.sql',
  },
  '20260916_admin_delete_user.sql': {
    reason: 'function only — a missing RPC fails at call time with PGRST202, not silently',
  },
  '20260917_pin_trashed_read.sql': {
    reason: 'policy only — the policy the RLS contract suite exercises (`npm run test:integration`)',
  },
  '20260918_payments_security.sql': {
    reason: 'functions + a policy — a missing paywall RPC fails loudly; the policy is covered by the RLS contract suite',
  },
  '20260919_trip_touch_updated_at.sql': {
    reason: 'trigger only — needs a write to observe, and its table is probed by the migration that created it',
  },
  '20260929_published_itineraries_publish_rules.sql': {
    // A CHECK CONSTRAINT is the one migration shape whose absence is neither
    // loud nor silent — it is simply absent, and every row written afterwards
    // skips it. This check probes tables, columns and buckets, so it cannot see
    // a constraint at all; the honest thing is to declare it rather than let the
    // ratchet read "no probe surface" as an oversight.
    //
    // What makes it covered instead of unverified: the constraint is a BACKSTOP
    // for a rule the client already enforces in two places
    // (`lib/publishRules.publishValidation` is called by BOTH `publishItinerary`
    // and the publish form), so the row shape is checked on every write from the
    // app regardless. The database copy is defence in depth against a caller
    // that bypasses the app entirely, which by definition is not a browser.
    // Its text is pinned against `schema.sql` — the other way to build this
    // database — by tests/publish-rules.test.ts.
    reason: 'CHECK constraints only — the check probes tables/columns/buckets and cannot see a constraint, and the table is probed by the migration that created it; the RULE is enforced client-side by lib/publishRules.publishValidation (called by both publishItinerary and the publish form) and both copies are pinned against schema.sql by tests/publish-rules.test.ts',
  },
  '20260925_decision_resolved_option_text.sql': {
    // A type change is the one shape presence cannot answer for: the derived
    // probe (`public.decisions.resolved_option_id`) reads PRESENT before the
    // migration too, so a green run would be a lie in the worst direction.
    // What makes this loud instead of silent is the call itself — an
    // unapplied column answers 22P02/400 on every resolveDecision — plus
    // tests/decision-resolve.test.ts pinning schema, migration and payload.
    reason: 'alter column TYPE only — presence proves nothing here (the column exists before and after), so it is pinned by tests/decision-resolve.test.ts; unapplied, it fails loudly at call time with 22P02 on every resolveDecision',
  },
  '20260926_paywall_invite_code_leak.sql': {
    // Same shape of problem as the entry above: it REDEFINES two functions and
    // creates nothing, so both exist before and after and no presence probe can
    // tell the fixed body from the leaking one. What an unapplied copy costs is
    // a live paywall bypass, so the fix is pinned at the source instead —
    // tests/paywall-invite-code-leak.test.ts asserts the column list with
    // `invite_code` nulled, the premium clause on the code path and the
    // migration ordering that keeps both — and the behaviour itself belongs to
    // the opt-in RLS contract suite.
    reason: 'functions only — both are redefined rather than created, so presence answers nothing; pinned by tests/paywall-invite-code-leak.test.ts, with the paywall behaviour covered by the RLS contract suite (`npm run test:integration`)',
  },
  '20260927_prune_pub_events_lockdown.sql': {
    // Grants only: the pruner is re-granted, not created, so it exists before
    // and after and no read-only probe can tell the two states apart. The live
    // grant is asserted by the RLS contract suite (aclexplode against the real
    // role list — the only place a grant can actually be observed) and the
    // schema.sql mirror by tests/prune-pub-events-lockdown.test.ts.
    reason: 'grants only — `prune_pub_events` is re-granted rather than created, so presence answers nothing; the live role list is asserted by the RLS contract suite and the mirror by tests/prune-pub-events-lockdown.test.ts',
  },
  '20260928_public_trip_fail_closed.sql': {
    // Redefines a function that already exists: presence answers nothing about
    // whether the guards are in the body a fresh apply leaves behind. That is
    // pinned by tests/public-trip-fail-closed.test.ts, which reads the newest
    // definition and asserts #350/#351 survive alongside #352/#353.
    reason: 'redefines `get_public_trip` — the function exists before and after, so presence answers nothing; the body is pinned by tests/public-trip-fail-closed.test.ts and its behaviour by the RLS contract suite',
  },
  '20260929_trash_purge_audit.sql': {
    // Redefines `purge_trashed_trip` to log the user-triggered purge (#387):
    // the function exists before and after, so presence answers nothing about
    // whether the audit INSERT is in the body a fresh apply leaves behind.
    // Pinned by tests/trips-trash-honest-failure.test.ts (audit INSERT, owner
    // + tombstone predicates, unchanged grants, scheduled sweep untouched).
    reason: 'redefines `purge_trashed_trip` — the function exists before and after, so presence answers nothing; the audit body is pinned by tests/trips-trash-honest-failure.test.ts',
  },
  '20260929_admin_rpc_grant_lockdown.sql': {
    // Grants only (#366): the admin RPCs are re-granted, not created, so
    // presence answers nothing about who can REACH them. The live role list is
    // asserted by the RLS contract suite (aclexplode against all eight admin
    // RPCs) and the migration's own shape by tests/admin-rpc-grants.test.ts.
    reason: 'grants only — the admin RPCs are re-granted rather than created, so presence answers nothing; the live role list is asserted by the RLS contract suite and the migration shape by tests/admin-rpc-grants.test.ts',
  },
  '20260929_claim_paid_order_opaque.sql': {
    // Redefines `claim_paid_order` (#355): the function exists before and after,
    // so no presence probe can tell the leaking body from the opaque one — and
    // the difference is exactly what a probe cannot see, because the whole point
    // is that the refusal carries NO distinguishing information. What an
    // unapplied copy would cost is the three-way oracle coming back, so the fix
    // is pinned at the source instead: tests/claim-opaque.test.ts reads the
    // NEWEST definition and asserts one shared `raise exception` sentence, the
    // three distinct reasons present ONLY as `raise log`, and no legible reason
    // in the exception text — plus that the grant/revoke lines still name
    // authenticated-only. The behaviour of the OLD body is what the RLS contract
    // suite exercises end to end.
    reason: 'redefines `claim_paid_order` — the function exists before and after, so presence answers nothing; tests/claim-opaque.test.ts pins the newest body (one opaque exception, reasons only in `raise log`, grants unchanged) and the claim path is exercised by the RLS contract suite',
  },
  '20260930_pub_events_share_source_allowlist.sql': {
    // CHECK constraints only (widens pub_events.source / trips.ref from five
    // values to seven for F7 · #228): the same shape as the publish-rules
    // entry above — the check probes tables/columns/buckets and cannot see a
    // constraint, and the columns are probed by the 20260929 migration that
    // created them. What makes the widening covered instead of unverified is
    // the three-way vocabulary pin in tests/share-attribution.test.ts, which
    // reads the NEWEST constraint definition and asserts shareUrl.ts, api/_i.js
    // and schema.sql all agree with it.
    reason: 'CHECK constraints only — widens the share-attribution vocabulary; the check cannot see a constraint and the columns are probed by the 20260929 migration; the new values are pinned against shareUrl.ts, api/_i.js and schema.sql by tests/share-attribution.test.ts',
  },
  '20261002_claim_paid_order_marker_guard.sql': {
    // Redefines `claim_paid_order` again (#560): the soft-unpublish gate joins
    // the opaque refusal — a withdrawn publication refuses orders created
    // after its stamp, with the in-flight carve-out for buyers already paying.
    // Presence answers nothing (the function exists before and after) and the
    // whole point is again that the refusal carries NO distinguishing
    // information, so the body is pinned at the source: tests/claim-opaque.test.ts
    // reads the NEWEST definition and asserts the single shared `raise
    // exception` sentence survives the new gate (§6k — the newest body must
    // carry #355's opacity forward verbatim).
    reason: 'redefines `claim_paid_order` with the soft-unpublish gate — the function exists before and after, so presence answers nothing; the body is pinned by tests/claim-opaque.test.ts',
  },
  '20261002_trash_purge_publication_guard.sql': {
    // Redefines `get_public_trip`, `purge_trashed_trip` and `purge_trashed_trips()`
    // (#566): trash becomes a withdraw (a trashed trip keeps serving its
    // creator and buyers) and both purge paths refuse a trip whose publication
    // row exists (entitlements, orders and the creator's sales ledger cascade
    // off it). Presence answers nothing for any of the three. The bodies are
    // pinned at the source: tests/public-trip-fail-closed.test.ts (the newest
    // get_public_trip body, carrying #350/#351/#352/#353 forward),
    // tests/purge-publication-guard.test.ts (both purge guards + grants) and
    // tests/trips-trash-honest-failure.test.ts (the client half).
    reason: 'redefines `get_public_trip`, `purge_trashed_trip` and `purge_trashed_trips()` — the functions exist before and after, so presence answers nothing; the bodies are pinned by tests/public-trip-fail-closed.test.ts and tests/purge-publication-guard.test.ts',
  },
  '20261004_single_live_order.sql': {
    // #594: a partial UNIQUE INDEX on purchase_orders (user_id, pub_id) where
    // status = 'pending' — one payable gateway order per (buyer, publication).
    // The checker probes columns and buckets, not indexes, so an index cannot
    // be probed by a REST read; and a partial index has no PostgREST surface at
    // all. Its absence IS loud in a different way: the index's whole purpose is
    // to make a second pending row impossible, and a database without it mints
    // that second row silently — which is exactly the bug this migration closes,
    // so "presence answers nothing" would be the wrong reason. The observable
    // is the FILE'S OWN guard: applying it to a database holding duplicate live
    // rows raises an exception naming every affected (buyer, pub) pair before
    // the build is tried. The code half is pinned by the #594 describe in
    // tests/payments-functions.test.ts (every live row read, oldest capture
    // first, the ambiguity refusal and the mint-race 409).
    reason: 'adds a partial unique INDEX (not probeable by a REST column/bucket read, and a partial index has no PostgREST surface) — its absence is caught by the migration\'s own duplicate-pair guard, which names every affected (buyer, pub) before the build; the code half is pinned by the #594 describe in tests/payments-functions.test.ts',
  },
  '20261012a_join_trip_function.sql': {
    // Function only. join_trip() is the join path the app calls, so a database
    // without it fails every join at call time with PGRST202, which is loud.
    reason: 'defines `join_trip` — a missing join_trip fails the join at call time (PGRST202, loud); there is no column or bucket to probe',
  },
  '20261012b_member_insert_owner_only.sql': {
    // Policy, function and code re-issue. get_invite_trip answers with the same
    // columns as before. None of the three adds a column or a bucket, so no
    // probe can see them. The policy is pinned by supabase/tests/rls_contract.test.sql,
    // and the statements by tests/member-join-guard.test.ts.
    reason: 'replaces the `members insert` policy, redefines `get_invite_trip` and re-issues invite codes — none adds a column or bucket to probe; the policy is pinned by supabase/tests/rls_contract.test.sql, the statements by tests/member-join-guard.test.ts',
  },
  '20261015b_create_event_guards.sql': {
    reason: 'adds an INSERT trigger and its function; REST column reads cannot prove their behavior. Run scripts/integration/growth-db.mjs locally and inspect production policies separately.',
  },
  '20261019b_atomic_entitlement_grant.sql': {
    reason: 'defines service-only `grant_paid_order`; a missing function refuses the webhook grant with PGRST202. No column or bucket changes. Tests: tests/atomic-entitlement-grant.test.ts and tests/payments-functions.test.ts. Local SQL evidence: .agent-evidence/site-logic/payment-repair-01-probe.mjs and payment-repair-01-probe.json.',
  },
  '20261020_trip_owner_and_delete_guards.sql': {
    // A trigger, two policies and a revoke (#799 / #807). None of the three is
    // visible to a table/column/bucket probe: a trigger is not a column, and the
    // policies change who may write, not what exists. Its absence is silent by
    // nature — a database without this file simply keeps accepting the exploit —
    // so the source is pinned instead. tests/trip-owner-delete-guards.test.ts
    // asserts the trigger shape, the null-safe comparison, the RESTRICTIVE kind
    // and the drop-before-create order; supabase/tests/rls_contract.test.sql
    // asserts the same shape against the real catalog.
    reason: 'trigger + policies + revoke only — none adds a column or bucket, so no presence probe can see it, and its absence is silent (the exploit simply stays open); pinned by tests/trip-owner-delete-guards.test.ts and by supabase/tests/rls_contract.test.sql',
  },
  '20261025b_collab_transition_cutover.sql': {
    // Freezes the transition columns behind the guard trigger (838) and
    // refuses to apply without the Stage A guards present. Nothing it creates
    // is visible to a column/table probe, and its absence is silent (direct
    // status writes simply stay open), so the shape is pinned instead:
    // tests/collab-command-parity.test.ts pins the guard body against the
    // schema mirror and tests/stage-c executes the trigger on PGlite.
    reason: 'guard trigger rewrite + precondition only — no column or bucket to probe; absence is silent (direct transition writes stay open); pinned by tests/collab-command-parity.test.ts and tests/stage-c/838-collab-transitions-db.test.ts',
  },
  '20261026a_resolved_vote_order.sql': {
    reason: 'submit_collab_command rewrite only — function bodies have no probe surface and the previous definition keeps working without it; pinned by tests/collab-command-parity.test.ts and tests/stage-c/841-resolved-vote-order-db.test.ts',
  },
  '20261025c_place_exposure.sql': {
    // Rewrites submit_collab_command to carry exposure through (843). A
    // function body is invisible to every read-only probe and a missing file
    // leaves the older RPC working — silent by nature — so the definition is
    // parity-pinned and its behavior executed on PGlite.
    reason: 'submit_collab_command rewrite only — function bodies have no probe surface and the previous definition keeps working without it; pinned by tests/collab-command-parity.test.ts and tests/stage-c/843-exposure-persistence.test.ts',
  },
  '20261115_creator_share_sources.sql': {
    reason: 'function only; G1 role and ownership checks run locally with scripts/integration/creator-g1-g2-db.mjs',
  },
  '20261110_paywall_locked_day_boundary.sql': {
    // Redefines `get_public_trip` and `get_invite_trip` (#774, #917). Both
    // exist before and after, so presence answers nothing, and a missing file
    // is silent: the older function keeps sending locked stop titles and
    // coordinates. The behaviour is executed, not scanned:
    // tests/public-trip-paywall-db.test.ts runs this file on PGlite and then
    // runs supabase/tests/public_trip_paywall.test.sql as each kind of viewer.
    // The file also adds `published_itineraries_price_not_zero`. A read-only
    // probe cannot see a CHECK constraint either; the harness proves it.
    reason: 'redefines `get_public_trip` and `get_invite_trip` — the functions exist before and after, so presence answers nothing; absence is silent (locked place data stays in the response); executed on PGlite by tests/public-trip-paywall-db.test.ts through supabase/tests/public_trip_paywall.test.sql',
  },
  '20261209e_schedule_prune_pub_events.sql': {
    reason: 'Schedules the daily 730-day prune of `pub_events` with pg_cron (job `yatraflow-prune-pub-events`, 04:30 UTC). It creates no table, column or bucket, and a cron job sits in the `cron` schema, which the GET-only probe never reads. It does nothing where pg_cron is not enabled. The job calls `prune_pub_events`, which tests/prune-pub-events-lockdown.test.ts pins for its grant; the schedule is pinned by tests/prune-pub-events-schedule.test.ts.',
  },
}

/** The plan: one entry per migration file, with its probes and the reason none
 *  can answer for it (when that is the case). Pure and offline — `--list` and
 *  the coverage test both read this without a network. */
export function planMigrations({ dir = MIGRATIONS_DIR, only = '' } = {}) {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .filter((f) => !only || f.includes(only))
    .sort()
  return files.map((file) => {
    const sql = readFileSync(resolve(dir, file), 'utf8')
    const probes = deriveProbes(sql)
    // A declared optional migration is never expected live, so it is listed
    // apart from the ones that must be applied.
    const declared = NO_PROBE_SURFACE[file] ?? null
    return {
      file,
      probes,
      noProbeSurface: declared ? declared.reason : null,
      optional: Boolean(declared?.optional),
    }
  })
}

// ------------------------------------------------------------- classification
//
// Every verdict comes from a response this checker has actually seen against
// the live project — the codes below are recorded, not guessed:
//
//   table present    GET /rest/v1/trips?select=id&limit=1        200  []
//   table absent     GET /rest/v1/nope?select=*&limit=1          404  PGRST205
//   column present   GET /rest/v1/trips?select=cover_image_url   200  []
//   column absent    GET /rest/v1/trips?select=not_a_col         400  42703
//   bucket present   GET /storage/v1/object/public/covers/x      400  NoSuchKey
//   bucket absent    GET /storage/v1/object/public/nope/x        400  NoSuchBucket
//
// Three readings are deliberate and worth stating:
//   * `200 []` means the artifact EXISTS and RLS withholds the rows — `user_dna`
//     answers exactly this from an anon caller. Emptiness is not absence.
//   * 401/403 means it exists and this key may not see it. A missing table
//     always answers 404 PGRST205, so authorization cannot masquerade as
//     absence.
//   * Anything else is `unknown`, which FAILS the check rather than passing: a
//     probe that could not answer has proved nothing about the database.
export function classify(kind, status, body) {
  const code = typeof body?.code === 'string' ? body.code : ''
  const message = String(body?.message ?? body?.error ?? '')
  if (status === 0) return 'unknown'

  if (kind === 'bucket') {
    if (code === 'NoSuchBucket' || /bucket not found/i.test(message)) return 'missing'
    if (code === 'NoSuchKey' || status === 200) return 'present'
    // A private bucket answers the /public/ path with its own error rather than
    // NoSuchBucket. It exists; `covers` is public by design, so this only ever
    // saves a future non-public bucket from a false MISSING.
    if (/not public/i.test(message)) return 'present'
    return 'unknown'
  }

  if (status === 401 || status === 403) return 'present'
  if (status === 200 || status === 204) return 'present'

  if (kind === 'table') {
    if (status === 404 && (code === 'PGRST205' || /could not find the table/i.test(message))) return 'missing'
    return 'unknown'
  }

  // column
  if (status === 400 && (code === '42703' || /column .* does not exist/i.test(message))) return 'missing'
  // The parent table is absent too, so the column cannot exist — reporting the
  // column's own absence is what the file-by-file answer needs.
  if (status === 404 && (code === 'PGRST205' || /could not find the table/i.test(message))) return 'missing'
  return 'unknown'
}

// ------------------------------------------------------------------- probing
/** Identifiers that reach a URL come from this repo's own migrations, but they
 *  are validated before being interpolated anyway: the file could be edited to
 *  contain anything, and a checker must not be a request-sending primitive. */
function assertSafeIdentifier(value) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error(`refusing to probe unsafe identifier: ${JSON.stringify(value)}`)
  }
  return value
}

function probeUrl(base, probe) {
  const target = assertSafeIdentifier(probe.target)
  if (probe.kind === 'table') return `${base}/rest/v1/${target}?select=*&limit=1`
  if (probe.kind === 'column') return `${base}/rest/v1/${assertSafeIdentifier(probe.table)}?select=${target}&limit=1`
  return `${base}/storage/v1/object/public/${target}/__probe_absent__`
}

async function httpGet(url, key, timeoutMs) {
  try {
    const res = await fetch(url, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    let body = null
    try { body = await res.json() } catch { body = null }
    return { status: res.status, body, error: null }
  } catch (err) {
    return { status: 0, body: null, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Bounded concurrency: the live project rate-limits, and a 19-file sweep does
 *  not need to open 40 sockets to answer in a second. */
async function mapConcurrent(items, limit, worker) {
  const out = new Array(items.length)
  let next = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      out[index] = await worker(items[index])
    }
  })
  await Promise.all(runners)
  return out
}

async function checkMigration(base, key, migration, timeoutMs) {
  const probes = await mapConcurrent(migration.probes, 4, async (probe) => {
    const res = await httpGet(probeUrl(base, probe), key, timeoutMs)
    return {
      label: probe.label,
      verdict: classify(probe.kind, res.status, res.body),
      status: res.status,
      detail: res.error ?? (typeof res.body?.code === 'string' ? res.body.code : ''),
    }
  })
  let verdict
  if (probes.some((p) => p.verdict === 'missing')) verdict = 'missing'
  else if (probes.some((p) => p.verdict === 'unknown')) verdict = 'unknown'
  else if (probes.length > 0) verdict = 'applied'
  else if (migration.noProbeSurface) verdict = 'no-probe-surface'
  else verdict = 'undeclared'
  return { ...migration, probes, verdict }
}

// -------------------------------------------------------------------- output
const pad = (text, width) => (text.length >= width ? text : text + ' '.repeat(width - text.length))

function render(report, { quiet, only }) {
  const lines = []
  lines.push(`${DIM}YatraFlow — live migration status${OFF}`)
  lines.push(`${DIM}project${OFF}  ${report.project}  ${DIM}(anon key · read-only GET probes)${OFF}`)
  if (only) lines.push(`${DIM}filter${OFF}   --only ${only}`)
  lines.push('')

  for (const m of report.migrations) {
    const shown = m.verdict !== 'applied' && !(quiet && m.verdict === 'no-probe-surface')
    if (quiet && !shown) continue
    if (m.verdict === 'applied') {
      const n = m.probes.length === 1 ? '1 artifact' : `${m.probes.length} artifacts`
      lines.push(`  ${paint('ok  ', GREEN)} ${pad(m.file, 44)} ${DIM}${n} present${OFF}`)
    } else if (m.verdict === 'missing') {
      const gone = m.probes.filter((p) => p.verdict === 'missing').map((p) => p.label).join(', ')
      lines.push(`  ${paint('MISS', RED)} ${pad(m.file, 44)} ${paint(gone, RED)}`)
    } else if (m.verdict === 'unknown') {
      const bad = m.probes.filter((p) => p.verdict === 'unknown')
        .map((p) => `${p.label} (${p.status === 0 ? p.detail : `HTTP ${p.status}${p.detail ? ` ${p.detail}` : ''}`})`)
        .join(', ')
      lines.push(`  ${paint('??  ', YELLOW)} ${pad(m.file, 44)} ${paint(`could not check: ${bad}`, YELLOW)}`)
    } else if (m.verdict === 'undeclared') {
      lines.push(`  ${paint('!!  ', YELLOW)} ${pad(m.file, 44)} ${paint('no probe surface and no reason declared', YELLOW)}`)
    } else {
      const tag = m.optional ? 'n/a ' : '--  '
      lines.push(`  ${paint(tag, DIM)} ${pad(m.file, 44)} ${DIM}no probe surface — ${m.noProbeSurface}${OFF}`)
    }
  }

  const s = report.summary
  // The optional entry is counted once, inside `noProbeSurface` — the first
  // draft added the two and reported 20 migrations out of 19.
  const optional = s.optional > 0 ? ` (${s.optional} optional)` : ''
  lines.push('')
  lines.push(
    `${s.migrations} migrations · ${paint(`${s.applied} applied`, GREEN)} · ` +
    `${s.missing ? paint(`${s.missing} missing`, RED) : '0 missing'} · ` +
    `${s.noProbeSurface} no probe surface${optional} · ${s.unknown ? paint(`${s.unknown} unchecked`, YELLOW) : '0 unchecked'}` +
    (s.undeclared ? ` · ${paint(`${s.undeclared} undeclared`, YELLOW)}` : ''),
  )

  if (s.missing > 0) {
    lines.push('')
    lines.push(paint('Apply these before promoting, in the Supabase SQL editor:', RED))
    for (const m of report.migrations.filter((x) => x.verdict === 'missing')) {
      const gone = m.probes.filter((p) => p.verdict === 'missing').map((p) => p.label).join(', ')
      lines.push(`  supabase/migrations/${m.file} — ${gone}`)
    }
  }
  if (s.undeclared > 0) {
    lines.push('')
    lines.push(paint('Declare these in NO_PROBE_SURFACE with the reason no probe can answer for them:', YELLOW))
    for (const m of report.migrations.filter((x) => x.verdict === 'undeclared')) {
      lines.push(`  supabase/migrations/${m.file}`)
    }
  }
  if (s.missing === 0 && s.unknown === 0 && s.undeclared === 0) {
    lines.push('')
    lines.push(`${GREEN}Every migration this check can probe is live.${OFF}`)
  }
  const noSurface = report.migrations.filter((m) => m.verdict === 'no-probe-surface')
  if (noSurface.length > 0) {
    lines.push('')
    lines.push(`${DIM}No probe surface = function/policy/trigger-only migrations. Their absence is loud`)
    lines.push(`(a missing RPC fails with PGRST202 at call time) or covered by the RLS contract`)
    lines.push(`suite (\`npm run test:integration\`); neither is silent, which is the failure this`)
    lines.push(`check exists to catch.${OFF}`)
  }
  return lines.join('\n')
}

function help() {
  return `YatraFlow migration status — probes the live project for every migration's artifacts.

  node scripts/checkMigrations.mjs [options]

  --list           print the plan (derived artifacts + no-probe-surface reasons), no network
  --json           machine-readable report on stdout
  --quiet          only the migrations that are not applied
  --only <text>    restrict to files whose name contains <text>
  --allow-missing  exit 0 even when something is missing (report only, no gate)
  --timeout <ms>   per-request timeout (default 15000)
  --help

Credentials come from .env.local (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY),
overridden by SUPABASE_URL / SUPABASE_ANON_KEY or any process.env entry.`
}

// ---------------------------------------------------------------------- main
async function main(argv) {
  const opts = { json: false, list: false, quiet: false, allowMissing: false, only: '', timeoutMs: 15000, help: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--json') opts.json = true
    else if (arg === '--list') opts.list = true
    else if (arg === '--quiet') opts.quiet = true
    else if (arg === '--allow-missing') opts.allowMissing = true
    else if (arg === '--help' || arg === '-h') opts.help = true
    else if (arg === '--only') opts.only = argv[++i] ?? ''
    else if (arg.startsWith('--only=')) opts.only = arg.slice('--only='.length)
    else if (arg === '--timeout') opts.timeoutMs = Number(argv[++i]) || 15000
    else if (arg.startsWith('--timeout=')) opts.timeoutMs = Number(arg.slice('--timeout='.length)) || 15000
    else if (!arg.startsWith('--')) opts.only = arg
    else {
      console.error(`${RED}unknown option: ${arg}${OFF}\n\n${help()}`)
      return 2
    }
  }
  if (opts.help) {
    console.log(help())
    return 0
  }

  const migrations = planMigrations({ only: opts.only })

  if (opts.list) {
    const plan = migrations.map((m) => ({
      file: m.file,
      probes: m.probes.map((p) => p.label),
      noProbeSurface: m.noProbeSurface,
      optional: m.optional,
    }))
    console.log(opts.json ? JSON.stringify({ migrations: plan }, null, 2)
      : plan.map((m) => `  ${pad(m.file, 44)} ${m.probes.length > 0 ? m.probes.join(', ') : `no probe surface — ${m.noProbeSurface ?? 'UNDECLARED'}`}`).join('\n'))
    return 0
  }

  const env = loadEnv()
  const get = (a, b) => env.get(a) || env.get(b) || ''
  const base = (get('SUPABASE_URL', 'VITE_SUPABASE_URL')).replace(/\/+$/, '')
  const key = get('SUPABASE_ANON_KEY', 'VITE_SUPABASE_ANON_KEY')
  if (!base || !key) {
    console.error(`${RED}missing credentials${OFF} — set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local,`)
    console.error('or export SUPABASE_URL and SUPABASE_ANON_KEY. The anon key is enough; this check only reads.')
    return 2
  }

  const checked = await mapConcurrent(migrations, 4, (m) => checkMigration(base, key, m, opts.timeoutMs))
  const tally = (v) => checked.filter((m) => m.verdict === v).length
  const report = {
    project: base,
    checkedAt: new Date().toISOString(),
    summary: {
      migrations: checked.length,
      applied: tally('applied'),
      missing: tally('missing'),
      unknown: tally('unknown'),
      noProbeSurface: tally('no-probe-surface'),
      optional: checked.filter((m) => m.verdict === 'no-probe-surface' && m.optional).length,
      undeclared: tally('undeclared'),
    },
    migrations: checked,
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log(render(report, opts))
  }

  const blocking = report.summary.missing + report.summary.unknown + report.summary.undeclared
  if (blocking > 0 && !opts.allowMissing) return 1
  return 0
}

// Importable for its pure parts (the coverage test reads `--list` through the
// CLI, so this guard exists for anything that wants the derivation directly).
// pathToFileURL, not a hand-built `file://` string: on Windows `process.argv[1]`
// is `C:\…`, and `file://C:\…` never equals `file:///C:/…` — the script would
// import cleanly and then do nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2))
}
