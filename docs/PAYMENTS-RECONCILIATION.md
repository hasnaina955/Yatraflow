# Reconciling the payment rail

Reference + how-to for anyone matching our records against Razorpay's, reading a
payment log, or looking at a `pending` order and wondering whether money moved.

Read this before concluding anything from a row in `purchase_orders`. The rail
has states that look alike and mean different things, and a class of row that
exists on purpose. The last section tells you what to do when a payment goes
wrong.

## The two tables, and which question each answers

| Table | Answers | Survives a refund? |
|---|---|---|
| `purchase_orders` | **the money** — what was charged, and whether it came back | yes — this is the surviving record |
| `entitlements` | **the grant** — what the buyer may open | **no** — the refund deletes the row |

`apply_order_refund` sets the order `failed`, from `pending` or from `paid`, and
**deletes** the entitlement. So a refund is visible in exactly one place: the order. Anything
built by reading entitlements alone loses refunded purchases entirely — that was
issue #407, and it is why the buyer's shelf reads both.

## Who can write what

| Role | `purchase_orders` | `entitlements` |
|---|---|---|
| `anon` | reads nothing, writes nothing | reads nothing, writes nothing |
| `authenticated` | reads own rows, writes nothing | reads own rows, writes nothing |
| `service_role` | reads all, writes all | reads all, writes all |

A signed-in buyer has one write path: the RPC `claim_paid_order`.
It grants only for the buyer's own `paid` order.
Only the server can call `grant_paid_order`, `apply_order_refund`,
`create_pending_purchase_order` and `revoke_refunded_entitlement`.
`tests/payments-rail-db.test.ts` runs each of these rules on a real engine.

## The status vocabulary, and the one reading that is load-bearing

`status` is `pending` · `paid` · `failed`.

**`failed` means the order ended. It does not mean "declined", and it does not mean "abandoned".**

Three writers set `failed`, so the status alone does not say whether money moved.
Read `paid_at` and `refunded_paise` with it:

| `paid_at` | `refunded_paise` | What the row means |
|---|---|---|
| set | the full amount | the money was captured and then fully refunded |
| null | more than 0 | a refund landed while the row was still `pending`; ask the gateway about the capture |
| null | 0 | no money was recorded here: the gateway has no such order (#1214), or an operator ended the row |

The writers of `failed`:

- `apply_order_refund` ends a fully refunded order, from `pending` or from `paid` (migration 20261127a).
- Checkout ends an order the gateway has never seen, when the row is 15 minutes old or older (#1214).
- An operator, by hand. See "Manual exceptions".

Two facts about the other states stay as they were:

- Every mark-paid path writes `paid` **with** `paid_at`.
- A declined card leaves the order `pending` — the verify call that would mark it
  never runs, so nothing downgrades it.

`failed` is final. The trigger `purchase_orders_transition` refuses a move out of it.
The buyer's shelf reads the same two columns before it prints a "Refunded" chip.
A `failed` row with no `paid_at` and no refund figure prints no chip (#407).

`pending` means what it says and nothing more: **no money has moved as far as the
gateway told us.** It is not evidence of a sale, and it is not evidence of a
failure either.

## The payment id

`purchase_orders.razorpay_payment_id` holds Razorpay's own `pay_…` id on every path.
No path writes a placeholder.

- The browser verify and the capture webhook write the id from their signed payload.
- Checkout's recovery reads the id from the gateway's payments list for the order (#595).
- The column is NULL in one case. The gateway says the order is paid, and its payments list holds no captured entry.

A NULL does not stop the grant: the money moved. The column stays empty instead of holding an invented value.

**What this means when reconciling:**

- Match every row on **`razorpay_order_id`**, which is always the gateway's own order id.
- Match on `razorpay_payment_id` only when it is set.
- A row the gateway confirmed late is a real capture. Checkout asked the gateway before the row was marked.

The buyer-facing ledger is a different read and never sees this column: the
finance view and the creator's sales list both go through `get_creator_sales`
(entitlements, `amount_paid_inr`).

## The orphan policy

An **orphan** is a `pending` order that never became anything: the buyer opened
the Razorpay modal and walked away, so no payment was ever attempted or captured.

**They are expected, and they are not errors.** Since #355 they are also no
longer allowed to accumulate — a buyer who presses Buy again with an orphan
sitting there gets **the same order re-served**, not a second one:

| Gateway says | What checkout does | Why |
|---|---|---|
| `paid` | finishes the grant (self-heal) | the money moved; the buyer must get the unlock |
| `created` | re-serves the **existing** order | still payable — a second order would be a second thing to pay |
| `attempted` | re-serves the **existing** order | an attempt started and did not complete; Razorpay keeps the order payable, which is why `attempted` is not terminal |
| no such order | **ends the row** (`failed`) and goes on | no payment can sit on an order the gateway has never seen (#1214) |
| `unknown` | **refuses**, 503 | the probe failed, so we cannot know whether money moved — minting here is the double-charge window |
| anything else | **refuses**, 503 | we do not know that order is payable, and we will not guess |

The rule underneath the table: **mint a new order only when the gateway confirms
the old one cannot be paid, and never when we are unsure.** Re-serving cannot
double-charge (one order, one payment, however many attempts); minting a second
order can, and a buyer who pays twice for one unlock is paid once by the claim
(`on conflict do nothing`), so the second payment buys them nothing.

**What an orphan means if you find one from before #355:** it is a retry that
minted a fresh order, and money did **not** move on it. Safe to ignore for
revenue; the pile is bounded now because the retry path reuses rather than adds.

Four facts stand behind the "no such order" row (#1214):

- The answer must be Razorpay's not-found error: HTTP 400 or 404, with the description `The id provided does not exist`. Nothing else counts.
- Every other error stays `unknown`. That covers a bad key, an order older than 180 days, a 429 and a 5xx. It also covers a timeout and an unreadable body.
- A dead row must be 15 minutes old or older. A younger row stays `unknown`.
- Checkout ends the row before it goes on. The index `purchase_orders_one_pending_per_buyer_pub` permits one `pending` row per buyer and publication. A dead row that stayed `pending` would refuse the row of the next order.

## Reading the logs

Two things were made legible in #355, because both used to say something
confident regardless of what happened:

**A refund delivery answers with the RPC's own verdict:**

```json
{ "ok": true, "outcome": "revoked" }
{ "ok": true, "outcome": "recorded" }
{ "ok": true, "outcome": "unknown-order" }
{ "ok": true, "outcome": "unreadable" }
```

All four are a **200**. An unknown order is a foreign or test event, and a retry storm over it helps nobody.
`outcome` is the only thing that separates a real revoke from noise, so **read `outcome`, not the status code**.

- `refund.created` answers `{ "ok": true, "outcome": "refund-pending" }`. No money has moved yet, so nothing is revoked.
- Every other event answers `{ "ok": true, "ignored": "<event>" }`.
- A failed refund write answers 500, so Razorpay sends the event again.

**A capture answers `{ "ok": true }` when it granted the order.**
It answers `{ "ok": true, "note": "..." }` when there was nothing to grant.
The note covers a row that is not paid, a withdrawn guide, a deleted buyer. It also covers an order with no row.
It answers 500 when the write failed, so Razorpay sends the event again.

**A write that moved no row is never reported as success.** Every write asks
PostgREST for `return=representation`. An empty array means the write moved
nothing, and the row is then read back.

- The mark-paid answers `marked`, `already-paid`, `refunded`, `still-pending` or `missing`. `refunded` means the row is `failed`, so no caller grants after it.
- The end write (#1214) answers `retired`, `already-failed`, `already-paid`, `still-pending` or `missing`. Only the first two let checkout go on.

**Checkout logs each dead order it ends.** Read the Vercel function log for these lines:

```
[yatraflow] checkout: order <id> is unknown to the gateway — its row is now failed
[yatraflow] checkout: order <id> is unknown to the gateway, but its row reads <state>
[yatraflow] checkout: could not end order <id> that the gateway does not know
```

The first line is a warning. The other two are errors, and the buyer saw the 503.

**A claim refusal is deliberately uninformative.** `claim_paid_order` answers
"no such order", "not yours" and "not paid" with ONE identical error. The reason
is logged server-side (`raise log`, visible in the Supabase Postgres log) and
never returned — an authenticated caller must not be able to probe order ids for
whether they exist, whose they are, or whether they were paid. If you are
debugging a buyer's failed claim, **read the database, not the API response**; the
response has nothing to tell you by design.

## Manual exceptions

Start every case the same way.
Read the order row by `razorpay_order_id`, then open that order on the Razorpay dashboard.
A hosted write is an SQL statement that you run by hand. It needs a Gate pass first.

### The buyer paid, and the plan is still locked

1. Find the order by the buyer's Razorpay Order ID or Payment ID.
2. The row is `paid` and has no entitlement row. Ask the buyer to select Unlock once more. Checkout grants again and calls no gateway.
3. The row is `pending` and the gateway says `paid`. The same click finishes the grant. Checkout also stores the real payment id.
4. The click fails. Read the Postgres log for `claim_paid_order refused`. The line names the reason.
5. Last resort, after a Gate pass: run `select public.grant_paid_order('<razorpay_order_id>');`. This is the webhook's own grant, and it is safe to repeat.

Never set a row to `paid` by hand. A `paid` row must come from a signature-checked path or from the gateway's own answer.

### The buyer was charged twice for one plan

1. Find both payments on the gateway. Confirm that both are captured.
2. One entitlement exists at most, on the first order. The second capture has no grant.
3. Refund the second payment by hand from the Razorpay dashboard (Refund Policy, section 8).
4. Leave the first order and its grant alone.

### A refund was started, and access is still there

1. A refund that is only created has moved no money. Wait for it to be processed.
2. It is processed, and the row is still `paid` after a few minutes. The webhook did not land. Open the webhook page of the Razorpay dashboard and send the event again.
3. Do not set the row to `failed` by hand. The webhook also records the cumulative figure, and the shelf reads it.

### Checkout says it could not verify an earlier attempt

1. The buyer sees `could not verify your earlier attempt`. Checkout stopped under the double-charge guard.
2. Most cases clear by themselves. Ask the buyer to try again in a moment.
3. The message stays. Read the order on the gateway with the current keys, then follow one line:
   - The gateway has no such order and the row is under 15 minutes old. Wait. Checkout ends the row on the next try after that.
   - The gateway has no such order and the row is older. Read the Vercel function log for the checkout error line. The row did not end.
   - The gateway says the order is older than 180 days. It cannot be read this way. Check the Razorpay report for a capture.
   - The report shows no capture. End the row after a Gate pass: `update public.purchase_orders set status = 'failed' where razorpay_order_id = '<id>' and status = 'pending';`
   - The gateway shows a capture. Follow "The buyer paid, and the plan is still locked".

### A capture arrived for an order with no row

The webhook answers `unknown-order` and nothing changes. The event is a test, or it belongs to another account. There is nothing to do.

### The buyer deleted the account

The order rows stay with `user_id` set to NULL. The buyer's own entitlement rows stay the same way (#1143). There is nothing to do.
