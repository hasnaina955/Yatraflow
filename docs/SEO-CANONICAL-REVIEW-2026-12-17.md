# Canonical alert review — 17 December 2026

Status: local patch for review. Nothing was pushed, deployed, or sent for indexing.

## Scope and source revisions

The review covers issue [#699](https://github.com/hasnaina955/Yatraflow/issues/699), public routes, sitemap output, and canonical URL builders.
It also checks issue [#793](https://github.com/hasnaina955/Yatraflow/issues/793) for earlier work and claims.
The existing handle and stored-slug work is present in both branches.
This patch repairs current behaviour. It does not change that URL contract.

| Ref | Inspected commit |
| --- | --- |
| main | `ea82b09a81fe6b07da0a44a09174628cfec47656` |
| test | `49e89415a69ccc3f92f1467864b38d8f937cf6d1` |
| Shared tree | `f7fc00abd7a3c89b268d62cffee4442fc804823b` |
| Local branch | `codex/canonical-alert-fix`, based on test |

The commits differ, but their file trees are identical.
Public responses were compared with these sources. The live deployment's commit was not independently identified.

## What the alerts prove

Both messages name this reason: **Duplicate, Google chose different canonical than user**.

| Notification | Received in India |
| --- | --- |
| General indexing alert | 17 December 2026, 08:17:07 IST |
| Sitemap indexing alert | 17 December 2026, 08:20:19 IST |

Neither message lists affected URLs, page counts, canonical pairs, sitemap names, or crawl dates.
The messages establish the report category. They do not establish which URL Google selected.
The code defects below do not prove the cause of these alerts.

## Verified Search Console records

The existing signed-in browser session allowed read-only access to the property's indexed records.
The [duplicate report](https://search.google.com/search-console/index/drilldown?resource_id=sc-domain%3Ayatraflow.in&item_key=CAMYECAC) shows two affected pages under `All known pages`.
Both appear in the current submitted sitemap.

All paths below use `https://www.yatraflow.in`.

| Affected path and declared canonical | Google-selected canonical path | Last crawl shown |
| --- | --- | --- |
| `/trip/ladakh-itinerary-7-days` | `/trip/ladakh-leh-nubra-and-pangong-pub_aed09cb9e3c5` | Dec 14, 2026, 11:00:12 AM |
| `/trip/golden-triangle-itinerary-6-days` | `/trip/golden-triangle-by-road-delhi-agra-and-jaipur-pub_b7d129c4fa94` | Dec 13, 2026, 3:56:32 PM |

These are indexed URL Inspection results. No live test was run.
Both keyword pages report the duplicate reason and `URL is not on Google`.
Both report successful fetches, allowed crawling and indexing, and Googlebot smartphone.
Both name `https://www.yatraflow.in/sitemap.xml` in the Sitemaps field.

The two selected legacy URLs were inspected too.
Both report `URL is on Google`, a self-declared canonical, and Google-selected canonical `Inspected URL`.
The old Ladakh record shows a last crawl of Dec 8, 2026, 8:14:20 PM.
The old Golden Triangle record shows Dec 11, 2026, 7:49:20 PM.
Their Sitemaps fields say `No referring sitemaps detected`.
Ladakh separately lists the apex sitemap as a referring page.
Golden Triangle separately lists `/trip-cost-calculators/` as a referring page.

The UI does not label these timestamps' timezone. They are copied without conversion.
The report displays `Last update: 12/14/26` and `First detected: 12/15/26`.
Those labels are recorded as shown. Their differing dates are not reconciled by assumption.
The indexed inspection records and exact source links are included in the evidence kit.

The stored HTML viewer is disabled for both keyword examples.
The selected legacy pages' HTML viewer was available but was not opened.
These records prove the selected URLs. They do not prove why Google chose them.

### Submitted sitemap records

The [Sitemaps page](https://search.google.com/search-console/sitemaps?resource_id=sc-domain%3Ayatraflow.in) lists two successful submissions.

| Submitted sitemap | Submitted | Last read | Status | Discovered pages |
| --- | --- | --- | --- | --- |
| `https://www.yatraflow.in/sitemap.xml` | Dec 13, 2026 | Dec 13, 2026 | Success | 35 |
| `https://yatraflow.in/sitemap.xml` | Nov 28, 2026 | Dec 15, 2026 | Success | 36 |

Both records show type `Sitemap` and zero discovered videos.
The [All submitted pages report](https://search.google.com/search-console/index/drilldown?resource_id=sc-domain%3Ayatraflow.in&item_key=CAIYECAC) confirms the same two affected keyword URLs.
Its last-update, first-detected, and example crawl dates match the all-known-pages report.
Dates are copied as shown. The UI gives no timezone.

The two discovery counts come from different last-read dates.
They do not prove a current missing page. The current www sitemap contains 36 URLs.
No sitemap was submitted or resubmitted during this review.

A final untagged GET checked the submitted apex sitemap at 11:57:33 IST.
It returned 308 to the www sitemap, which returned 200.
The final XML contains the same 36 URLs and matches the saved www XML byte for byte.
Both bodies are 3,458 bytes. This one request case produced two response records.

## Public response evidence

The completed audit contains 105 request cases and 120 HTTP responses, including redirect hops.
Requests ran on 17 December 2026, from 11:25:21 to 11:27:05 IST.
Server Date headers range from 05:55:26 to 05:57:07 GMT that day.

The audit used GET and HEAD with TLS checks enabled.
It used a neutral audit user agent and a synthetic Googlebot user agent.
It did not sign in or run public page scripts.
The synthetic user agent tests routing. It is not evidence of a Google crawl.

| Surface | Observed result |
| --- | --- |
| Sitemap | 200; 36 URLs: 20 static pages, 14 guides, two creators |
| Static entries | All 20 return 200 with one matching canonical |
| Guide and creator entries, neutral agent | All 16 return the app shell, with no initial canonical |
| Guide and creator entries, synthetic crawler | All 16 return 200 with readable headings and matching canonical and Open Graph URLs |
| Spiti guide with a trailing slash, synthetic crawler | 200 app shell; no heading or canonical; no redirect |
| Hasnain creator with a trailing slash, synthetic crawler | 200 app shell; no heading or canonical; no redirect |
| Unknown top-level path; unknown guide and creator with synthetic crawler | 404; no canonical |
| HTTP and apex home variants | Redirect to HTTPS www |
| Repeated canonical Spiti and creator reads | Cache HIT observed |

The sitemap entries show no canonical mismatch through their intended static or crawler routes.
The two slash variants return the same 3,625-byte app shell.
Its SHA-256 is `9dc3703de8d23bdc5f6a5edaddaaa1b89b176c6189a4b97c0907ae17eb25bd3d`.

The evidence kit contains both request matrices and all sanitized headers and response bodies.
The matrix labels include `googlebot-guide-trailing-slash` and `googlebot-creator-trailing-slash`.

### Current responses for Google's selected URLs

Eight further request cases checked the two selected legacy URLs with both user agents and both methods.
Those checks ran from 11:40:22 to 11:40:32 IST and produced 16 responses, including redirect targets.
The original HTTP archive covers 114 cases and 138 responses, with the submitted apex sitemap check.

| Selected legacy path | Current response under both agents and methods |
| --- | --- |
| `/trip/ladakh-leh-nubra-and-pangong-pub_aed09cb9e3c5` | 308 to `/trip/ladakh-itinerary-7-days`, then 200 |
| `/trip/golden-triangle-by-road-delhi-agra-and-jaipur-pub_b7d129c4fa94` | 308 to `/trip/golden-triangle-itinerary-6-days`, then 200 |

Both redirects have one hop and stay on the HTTPS www origin.
Both crawler GET targets declare one matching keyword canonical and Open Graph URL.
The Ladakh crawler GET was marked STALE but still contained the correct keyword canonical.
The separate matrix records the full headers and bodies.

Google's stored legacy records differ from these current public responses.
The old URLs no longer return 200 pages in these checks.
This proves a stored-state difference, not why Google retained the older canonical choices.

## Reproduced defects and local fixes

### Public slash variants bypass readable pages

`vercel.json` matches crawler routes without a trailing slash.
The later app fallback also accepts a trailing slash.
That sends the two observed slash variants to the generic shell.

The patch redirects single-segment `/trip/<address>/` and `/creators/<handle>/` paths to their slashless forms.
These permanent redirects apply before crawler rewrites.
Calculator paths keep their existing slash policy.
Route tests use the existing strict path matcher and check that redirect destinations cannot loop.

### Failed creator reads change sitemap addresses

Before this patch, a failed creator-card lookup returns an empty handle map.
The sitemap then lists `/c/<uuid>`, even when the current canonical is `/creators/<handle>`.
It caches that substitute sitemap for an hour, with a stale window.
Missing and unavailable cards also produce UUID URLs, although the public handler rejects them.

The patch lists only named, available creator cards.
A confirmed available card without a valid handle keeps its existing UUID path.
Failed or malformed reads return 503 with `Cache-Control: no-store`.
Creator reads use batches of at most 1,000 IDs to avoid the standard response-row limit.
Only valid public guide rows supply creator IDs.

This failure path was reproduced with controlled local responses.
The audit did not observe a live creator-card outage.

### Tagged creator pages can reload themselves

The creator handler inserts a script handoff when a share or post tag is present.
On a crawler rewrite, that script points back to the current creator URL.
The guide handler already guards this case.

The patch suppresses the creator script when the rewrite already serves the target route.
It preserves the legacy handoff, attribution links, and clean canonical.
The handler also sends `Vary: User-Agent` for its two crawler routes.
The missing header was observed live. Cache contamination was not demonstrated.

Local tests reproduce the script loop without contacting production.
The live audit has no usable response evidence for valid share tags.

### Client guide pages omit their canonical

The client metadata helper returns no canonical for guide routes in the inspected baseline.
App removes the link, and the public guide page only changes the address bar.

The patch gives the canonical link one owner outside the keyed route page.
It reads the existing publication slice without subscribing the whole app shell to that slice.
The helper uses the matching active record and the shared guide address builder.
It excludes queries, private paths, missing records, wrong records, and withdrawn publications.
The title, description, and robots effects keep their existing ownership.

This is a client metadata consistency repair. Correct crawler responses already existed for the listed guide addresses.

### Browser responses for both reported guides

The browser HTML for Ladakh and Golden Triangle advertised the home page in `og:url`.
The crawler responses named the guides. The original browser responses also lacked `Vary: User-Agent`.
The initial audit records these differences in `listed-26` and `listed-29` and their crawler equivalents.
A second check used a smartphone crawler string and an ordinary audit client on both URL pairs.
Both old links still redirected to the correct guides. The metadata differences were still present.

The shared app shell now omits both URL tags. The prerendered home page still declares its own URL.
The client sets the Open Graph URL and the canonical from the same address and clears both together.
The route configuration adds `Vary: User-Agent` to guide and creator responses, including the browser shell.
This can reduce cache reuse between browser versions. The header excludes static listings, assets and workspaces.
These repairs do not establish a cause for Google's choices.

## Inspected code that keeps its existing behaviour

`api/_origin.js` chooses `PUBLIC_ORIGIN`, then Vercel's production alias, then `https://www.yatraflow.in`.
It strips trailing slashes. The live sitemap and crawler canonicals use the expected www origin.
Static prerendering uses the production default directly.
An environment override could make those sources differ, but the audit found no live origin mismatch.
The patch does not change origin precedence or deployment settings.

`src/lib/guideAddress.js` keeps fixed keyword addresses and immutable stored slugs.
Both the sitemap and itinerary handler use those rules.
Cross-surface tests cover a renamed title with a stored slug and a keyword guide with changed metadata.
The patch keeps the address table unchanged.

`api/_i.js` already redirects valid legacy and stale guide addresses.
It keeps query tags outside canonical URLs and distinguishes missing pages from failed reads.
The patch keeps this handler unchanged.

Commit `3983993991a525775d7de0bf9490c9e8127e0aea` introduced the keyword addresses on 11 December 2026 at 12:04:51 UTC.
Both selected legacy paths already have explicit permanent redirects in the inspected `vercel.json`.
The commit date establishes source history. It does not establish the production deployment time.

The static `/index.html` variants return 200 with preferred canonicals.
Those duplicates alone do not establish a canonical conflict, so this patch does not change them.

## Issue 699 acceptance is stale

| Old acceptance URL | Current response |
| --- | --- |
| `/i/pub_usoazm90lrp` | 301 to `/trip/spiti-valley-itinerary-7-days` |
| `/i/pub_qtdyxuidh2u` | 404; absent from the current sitemap |
| `/i/pub_1cp2i9jq872` | 404; absent from the current sitemap |

The audit does not establish why the two publications are absent.
It does not restore them or request indexing for them.
Issue #699 remains open for its other owner checks and follow-up after an approved deployment.

## Verification and review scope

The first four test files were copied into a detached worktree at the unchanged `test` source.
That run produced 52 failures and 130 passes.
The patched tree passed all 182 tests in those four files.
The 52 failures cover parameterized cases, not 52 separate defects.
One failure checks source wiring; 51 check behaviour.
The review kit includes the clean baseline log and the final verification log.

Six further checks failed before the Open Graph and cache fixes.
The revised patch passed 448 focused tests across nine files.
The revised full `npm run verify` run passed 13,166 tests across 861 test files.
Two tests and one file were skipped.
Type checks, the lint ratchet, prose checks, changelog checks, CSS checks, build, and static prerender all passed.
The prerender wrote 14 static pages.
The process handle expired during the session change. The saved log contains all successful stages.
A fresh build, including prerendering, returned exit code 0.
The lint counts remain at the existing baseline: 123 errors and 22 warnings.
The run used `NODE_OPTIONS=--max-old-space-size=3072` and `VITEST_MAX_WORKERS=4`.
Historical blobs were fetched locally so fixture repositories could read the extraction commit.
The build had no production Supabase credentials. Its warnings do not verify deployed backend settings.
It also reported bundle-size and dynamic-import warnings in the saved log.

The revised App passed 16 browser states with a local HTTP fixture.
These include both reported keyword URLs and both legacy paths.
Each guide had matching canonical and Open Graph URLs after its record arrived.
The check held the first publication response until after App mounted.
It then checked stored slugs, keyword paths, stale addresses, `/pub` links, query removal, and canonical cleanup.
Private, missing, and withdrawn routes had no canonical.
Active guide states had exactly one canonical.
All route changes happened in one document.
The final run had no console errors, page errors, fixture errors, or unexpected requests.
The harness blocked external traffic and replaced the debug analytics script with a local no-op.
It verified the served App source against this working tree and closed its browser and servers.
This check covers client metadata. It does not test Vercel's deployed route engine or a production database.

The source patch changes no database schema and adds no dependency.
It changes no publication content, creator handle, or established keyword address.

## Remaining review and deployment checks

The indexed canonical pairs and last crawl dates are now verified.
The remaining causal gap is Google's decision process and the keyword pages' stored HTML.
Current response checks cannot reconstruct those past crawls.

After an approved deployment:

1. Repeat public response checks for both canonical pairs and the slash variants.
2. Check response headers on the browser and crawler paths. Test sitemap failures in a controlled environment.
3. Recheck indexed URL Inspection when Google's crawl dates advance.

Google's live URL test does not resolve duplicate or canonical selection status.
Any indexing or validation request needs separate approval.
No test here guarantees a future Google canonical choice.

## Primary guidance

- [Google: canonical signals and consistent sitemap URLs](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls).
- [Google: Page indexing report and canonical inspection](https://support.google.com/webmasters/answer/7440203?hl=en).
- [Vercel: configuration redirects](https://vercel.com/docs/routing/redirects).

Google treats redirects and canonical annotations as stronger signals than sitemap inclusion.
The guidance supports consistent signals. It does not identify the affected URLs in this property's alerts.
