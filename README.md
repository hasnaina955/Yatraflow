<div align="center">

# YatraFlow 🇮🇳

**Plan Indian trips together — not in a chaotic group chat.**

A collaborative travel-planning web app, built India-first. Real multi-day itineraries, transparent cost & time estimates in ₹, group voting on stops, decisions that settle debates, and interactive maps of your whole route.

**Plan trips with your group.** Planning is free. Some published itineraries need a paid unlock. Supabase powers accounts and shared trip data. Optional map provider keys enable Google Places and Routes or Mappls autocomplete.

<br />

<a href="https://www.yatraflow.in"><img src="https://img.shields.io/badge/Live--demo-try-0F9E90?style=for-the-badge" alt="Live demo" /></a>
&nbsp;
<a href="https://github.com/hasnaina955/Yatraflow/releases"><img src="https://img.shields.io/github/v/release/hasnaina955/yatraflow?style=for-the-badge&color=F8B14E" alt="Latest release" /></a>
&nbsp;
<a href="https://github.com/hasnaina955/Yatraflow"><img src="https://img.shields.io/github/stars/hasnaina955/yatraflow?style=for-the-badge&color=0B2545" alt="Stars" /></a>
&nbsp;
<a href="https://github.com/hasnaina955/Yatraflow/network/members"><img src="https://img.shields.io/github/forks/hasnaina955/yatraflow?style=for-the-badge&color=0B2545" alt="Forks" /></a>

<br />

<a href="https://github.com/hasnaina955/Yatraflow"><img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square" alt="React" /></a>
<a href="https://vitejs.dev"><img src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square" alt="Vite" /></a>
<a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square" alt="TypeScript" /></a>
<a href="https://supabase.com"><img src="https://img.shields.io/badge/Supabase-Postgres%2BAuth-3ECF8E?style=flat-square" alt="Supabase" /></a>
<a href="https://maplibre.org"><img src="https://img.shields.io/badge/MapLibre-OpenFreeMap-64C6A3?style=flat-square" alt="MapLibre" /></a>

</div>

<br />

<img src="docs/screenshots/landing-hero.png" alt="YatraFlow landing page - plan trips that actually flow together" width="100%" />

<img src="docs/screenshots/plan-bench.png" alt="The Plan Bench - price a road trip and see every rupee explained" width="100%" />

---

## What you get
<table width="100%">
<tr>
<td width="50%" valign="top">

#### 📍 Plan

- **Create trips** — start + ordered destinations (real place autocomplete), dates, crew size, transport mode (eight everyday modes incl. car rental and local trains), budget and travel style. The "Trip Ticket" starter prices your rough bill on demand and seeds the timeline with a starting outline
- **Day-by-day timeline** — reorder / move stops between days, opening hours, priorities, route sparklines, collapsible headers
- **One journey per day, however far you drive** — a real arrival clock, travelling strips for pure-travel legs, halts on any driving day, suggested real stop spots along the route
- **Leg-aware insertion** — picking a place auto-fills an estimated distance, travel time and fuel cost

</td>
<td width="50%" valign="top">

#### 💰 Budget & time (transparently)

- **Schedule engine** — simulates each day leg-by-leg with per-mode speeds and ₹/km costs; flags tight days, missed check-ins, late arrivals
- **Budget engine** — totals split per-person vs group, essential vs optional, category breakdown, hotel nights
- **Every rupee attributed** — per-day cost bars show what each day really costs (expenses + that day's drive) against a daily-average line; hot days light up amber with a trim suggestion
- **Split expenses fairly** — tag who paid on any expense and a balances card shows who owes whom, with the simplest set of settlements spelled out
- **Impact Preview** — before you accept a suggestion, see ±time, ±distance, ±cost, new or cleared warnings
- Every estimate states its assumptions on-screen. **No fake live traffic or prices — ever.**

</td>
</tr>
<tr>
<td width="50%" valign="top">

#### 🗺 Maps & routing

- **Interactive MapLibre maps** — numbered stop pins per day, colour-coded routes, day filters, light and dark basemaps
- **Road legs are estimates.** Each leg shows a labelled straight-line estimate, and the map draws it dashed. Open a day in Google Maps to navigate
- **Nearby POIs** along your route (verified coordinates) plus fatigue-aware stop suggestions for long drives
- **Weather along the route** — per-day forecast from Open-Meteo with icon, minimum and maximum temperature, and rain chance
- **Expandable map** — filter pills, marker-key chip, full-screen Expand mode

</td>
<td width="50%" valign="top">

#### 👥 Collaborate & share

- **Invite by link or short code** — friends join as owner / editor / commenter / viewer (enforced by Postgres RLS). The invite link is `/join/<code>`, where the code is short and trip-shaped (`GOABEACHWE-K7QFH3WT`). A code box on the home screen takes the code alone.
- **One group-input stream** — stop ideas and group decisions share one tab; whatever needs *your* vote floats to the top with a sidebar digest, and decision cards show exactly who voted for what and where the tally leans
- **Decisions** — structured polls with per-option cost/time impact and context, votes, resolve
- **Publish itineraries** to the public Explore gallery; readers copy any trip in one click
- **Creators get a public page** — a creator's bio, links, track record and published itineraries live at `/creator/<id>`. The share link `/c/<id>` opens a preview card and redirects the reader to the page.
- **Export / import** JSON, or a self-contained snapshot link (`/share/<payload>`, zero server storage)

</td>
</tr>
</table>

<p align="center"><img src="public/brand/mascot/chakra-expressions.svg" alt="Chakra the koel in twelve expressions" width="480" /></p>

Chakra the koel is the mascot, shown here in twelve expressions. The Y logo stays the brand mark.

---

_Recent release highlights, newest first. See [CHANGELOG.md](CHANGELOG.md) for the full release record._

Pending notes live in [change fragments](changelog.d/README.md). The release owner assembles them into the public record.

## The v0.107.0 release

- **See where your route climbs.** The Overview shows the elevation along your route. On a Timeline day with a hill, tap the hill to see contour lines.
- **See rain and train journeys in the Timeline.** The cover shows rain when the forecast says it is likely. A saved train departure adds a moving view from the train window.
- **Follow the selected day on the map.** The map shows flights even on days without saved stops and clears old routes when you remove stops.

## The v0.106.0 release

- **Saves hold up on a weak connection.** The app retries a short failure and keeps your pending edit through a reconnect.
- **The map is clear about roads.** It draws route estimates as dashed lines, and Google Maps handles navigation.

## The v0.105.3 release

The repository is at v0.105.3. See the [release record](CHANGELOG.md) for the full list of changes.

- **Large accounts do less work.** My Trips prices each trip once, and a long measured trip builds its journey with less work.
- **Focus and labels are easier to see.** Create Trip shows one clear focus ring, and map day numbers and badges have stronger contrast.

## The v0.105.2 release

The repository is at v0.105.2. See the [release record](CHANGELOG.md) for the full list of changes.

- **The 2026 recap page finds more places.** Type a village or a sight on `/2026recap` and choose it from the list.

## The v0.105.1 release

The repository is at v0.105.1. See the [release record](CHANGELOG.md) for the full list of changes.

- **The 2026 recap page looks like YatraFlow.** `/2026recap`, its video credit and its link preview use the YatraFlow logo and colours.

## The v0.105.0 release

The repository is at v0.105.0. See the [release record](CHANGELOG.md) for the full list of changes.

- **Make a video of your 2026 trips.** Open `/2026recap`, enter your places and save a vertical video. No sign-in.
- **Ask friends to guess your distance.** Save a quiz image and a cover to post with the video.

## The v0.104.0 release

The repository is at v0.104.0. See the [release record](CHANGELOG.md) for the full list of changes.

- **Map days glide, then draw.** Switch between days with one camera move, then watch the day's route draw once per visit. Reduced motion skips the animation.
- **Timeline stays shorter and clearer.** Each fact appears once, each stop uses one menu, and cards show visit and buffer times. Blocks share their edges and spacing.
- **One accent font, one dark palette and purchase-only marigold.** DM Serif Display italic replaces Playfair Display. Dark pages, the browser bar and calculators share graphite, and filled marigold marks purchase buttons only.
- **Ladakh calculator adds the trip from your city.** Choose a city under Starting from to add fuel, rooms and meals or a fare.

## The v0.103.1 release

The repository is at v0.103.1. See the [release record](CHANGELOG.md) for the full list of changes.

- **Type on a phone without the page zooming.** Text fields on touch screens now use a 16px font. The Budget tab no longer shows a chart preview button.

## The v0.103.0 release

The repository is at v0.103.0. See the [release record](CHANGELOG.md) for the full list of changes.

- **Plan days and budgets more clearly.** Map tools fit the selected day and show meal fits. Budget charts replay, and optional lines support checks or removal with Undo.
- **Preview creator plans and review privacy notices.** `/for-creators` previews illustrated trips to Ladakh, Goa and Meghalaya. Existing accounts see a one-time privacy-policy notice.
- **Manage admin tasks and trips more smoothly.** All eight admin tabs share one dashboard with account-deletion checks. Drawers animate out on close, and My Trips updates at local midnight.

## The v0.102.4 release

The repository is at v0.102.4. See the [release record](CHANGELOG.md) for the full list of changes.

- **Keep creator invitations reliable and clear.** Invitations stay valid up to 180 days, show social links, let creators switch accounts, and check requests before submit.

## The v0.102.3 release

The repository is at v0.102.3. See the [release record](CHANGELOG.md) for the full list of changes.

- **Find routes and trip tools faster.** Signed-in web readers open straight to My trips. How it works and creator pages link to destination trip cost calculators.
- **Plan drives with clearer results.** Google Routes is the only road source. Map suggestions cover the middle of long drives, and trip totals count each drive once.
- **Keep links, rankings and creator tools steady.** Old trip links need crew access. Creator pages show guide prices beside trip estimates, and the hub tracks daily route views.

## The v0.102.2 release

The repository is at v0.102.2. See the [release record](CHANGELOG.md) for the full list of changes.

- **Open the map with your day plan.** The Map tab shows a meal gap and the next fixed time together. Landing page text keeps its contrast in dark mode.

## The v0.102.1 release

The repository is at v0.102.1. See the [release record](CHANGELOG.md) for the full list of changes.

- **Switch tabs without an error screen.** A trip map with route arrows now cleans up safely when you leave it.
- **See the 18+ consent line once.** The sign-up and log-in page shows one line for Google and email.

## The v0.102.0 release

The repository is at v0.102.0. See the [release record](CHANGELOG.md) for the full list of changes.

- **Review a shared trip before you import it.** Open a snapshot link, expand a day to see its stops, then import a separate copy into My trips.
- **Control access and invites from Share.** Owners review a member’s access before they save it. An invite can include a poll question.
- **Join and vote without friction.** Invite links open pending votes after you join. The vote button stays in view on small screens.
- **Load the first page faster.** The app loads guide, admin, trip and map styles only when you open those pages.
- **Keep trip data safe.** Reconnects read fewer trip records. Guest catalogue reads wait for sign-out, and interrupted trip reads keep open polls.

## The v0.101.0 release

The repository is at v0.101.0. See the [release record](CHANGELOG.md) for the full list of changes.

- **Plan a day around booked departures.** In Timeline, select **Plan my day** to compare nearby sights and meals. Review the travel times and group cost before you save.
- **Start a trip in six steps.** Choose a route from the illustrated list or add your own stops. Create Trip keeps your edits if you need to retry a save.
- **Find the right stop on a phone.** Open a day in Overview and tap a stop to see it in Timeline. Move stops on the Board and review your share of expenses in Budget.
- **Use fewer Google searches.** Plan my day reuses recent Map results. Each search can make one Google request for sights and one for meals. The app stops automatic retries when it reaches a rate limit.
- **Install YatraFlow.** Use the home page or phone menu when your browser offers installation. On iPhone and iPad, the app shows the steps for Safari.
- **Sign in without an extra checkbox.** Google and email sign-up explain how YatraFlow uses your data. Email login shows a shorter reminder. Both notices link to the Terms and Privacy Policy. Email sign-up still checks your age on your device.

## The v0.100.0 release

- **The web home page is now an illustrated trip planner.** Visitors explore four days in Kerala, vote in a sample group, move a stop and pull a cost receipt. The page ends with five illustrated postcards. The installed app keeps the current home page.
- **A Ladakh bike rent page compares rent per day in Manali, Leh and Delhi.** The Ladakh calculator reads its rent default from the same rates file.
- **The calculators, the hub and the guides carry BreadcrumbList schema.**
- **More crawler-readable pages link to the FAQ and the creator pages.**

## The v0.99.1 release


- **A signed-in user can delete their own account from Profile, Account.** They type their account email to confirm. A seller's sold plans stay for the buyers who paid.
- **A public `/delete-account` page gives the steps, the email route and what we keep.** Google Play links to it.
- **The privacy policy names the Delete account button.**
- **The twelve ready-made guides have short search addresses, such as `/trip/goa-itinerary-4-days`.** Old addresses redirect.

## The v0.98.0 release


- **Each trip cost calculator now gives its default estimate in the search title.** Ladakh names 2 riders, Goa and Meghalaya name 4 friends, and Rajasthan names 4 people.
- **Pages that a crawler can read now link to the ready-made guides.** The calculators, the hub and Explore list them, and each guide links back.
- **The Ladakh calculator answers bike rent and long rides from the east.** Hinglish FAQs give the same answers.
- **The site has an `/llms.txt` file, and more AI answer engines get the readable guide pages.**
- **A Shipping and Delivery Policy page is live.** My purchases no longer shows a refund for an order that never paid.

## The v0.97.0 release

- **The Golden Triangle by road is a new golden itinerary, free to read in full.** The Delhi, Agra and Jaipur loop spends a night in Bharatpur for Keoladeo and the Abhaneri stepwell.
- **Goa is now a free four-day route from Mopa to Dabolim.** It keeps two nights in North Goa and one in Palolem.
- **Trip owners can choose any cover artwork scene on the Share tab.** The Choose artwork button opens an inline grid with suggested fits first.
- **The legal pages Razorpay needs are live.** Terms, refund and contact sit in the footer, and signup records the accepted privacy policy.
- **Only creator profile cards are public.** Other users' names and photos show only to people on their trips.

## The v0.96.0 release

The repository is at v0.96.0. See the [release record](CHANGELOG.md) for its full scope.

- **Six new golden itineraries cover Ladakh, Spiti, Kutch, Hampi and Badami, Ooty and Kodaikanal, and the Andamans.** Each uses verified late-2026 fees, timings and closures.
- **Drive times on the Delhi–Agra–Jaipur expressways are more accurate.** The engine uses a faster speed on listed fast corridors. Every other road keeps its speed.
- **Public itineraries fit phones and desktops.** Phones keep two-row navigation and bounded hero chips. Desktops balance day grids and pre-trip cards.
- **Creator Hub keeps publications compact and opens traffic details at full row width.** The route planner aligns its controls in balanced rows.
- **Returning users see the phone top bar and bottom navigation at once.** The route height chart marks paid days in yellow.

## The v0.95.0 release

The repository is at v0.95.0. See the [release record](CHANGELOG.md) for its full scope.

- **Creator pages use unique handles under `/creators/<handle>`, with permanent redirects from legacy links.** Published itineraries keep an immutable slug when titles change.
- **Creators can create, rename and copy tracked referral links.** Creator Hub shows visits, unique browsers and first-touch signups for 7, 30 or 90 days.
- **Admin Analytics shows campaign attribution by campaign group.** Admins can choose a window of 7, 30 or 90 days.
- **Trip Check runs five free checks on the traveller's device.** It can check risks, rain, costs, the heaviest day or a travel buffer. No trip data reaches a provider.
- **Public creator profiles load an Instagram post inline only on request.**
- **Trip Overview and public itineraries share one animated elevation chart.** It shows a sun in light mode and a moon in dark mode.

## The v0.94.0 release

The repository is at v0.94.0. See the [release record](CHANGELOG.md) for its full scope.

- **A short quiz suggests a trip cost calculator.** It names a runner-up and keeps answers in the open page.
- **Save a route postcard from Share.** The PNG includes trip artwork and places. It does not publish the trip.
- **Save a read-only trip copy for offline use.** Day plans, stop times and the budget estimate stay available without a connection.
- **Plan without dates and keep drafts for each destination.** Rented motorcycles, calculator hand-offs and previews keep the selected travel costs.
- **Google sign-in and a public privacy page are available on the website.** Calculator links can also attribute a campaign visit to a new account.
- **Trip totals stay consistent with recorded charges.** Hotel charges replace matching estimates, and crew balances agree to the paise.

## The v0.91.0 release

The repository is at v0.91.0. See the [release record](CHANGELOG.md) for its full scope.

- **The home page and the copy pages ship as full HTML.** Crawlers read the FAQ, How it works, About and creator pages with their own preview cards.
- **Every paid reader checks one access rule.** Priced trip invites ask the trip owner for approval first, and refunded orders lose access.
- **Board columns fit their stops and show route load.** Day headers show dates, route titles and a warnings popover.
- **Phone trips add a stop sheet, day cards and early-arrival hints.** The tab strip stays below the app bar, and native home shows live trips.
- **Toasts show status icons and smooth motion.** The Budget tab adds an animated Chakra tile, and the Meals and Sights switch glides.
- **Invite links return one generic private card to bots.** Goa, Rajasthan and Meghalaya calculators use only sourced rates, and demo trips add once per account.

## The v0.90.0 release

The previous release. Its highlights stay here until the next release.

- **The sign-in page has a new cover and new form styles.** On a desktop, an animated lake scene sits beside the form. The sign-up password hint counts down the characters you still need.
- **An invite link explains the trip before it asks you to join.** The page names the inviter and the trip. It lists the dates, the stops and the per-person estimate. An expired link offers the trip code box and the FAQ.
- **The Share tab sets the invite link role.** The link can admit editors or viewers. Reset link replaces the code at once, and the old link stops working.
- **Every trip cost calculator hands its estimate to a trip plan.** Four seasonal calculators join the Ladakh calculator. Create Trip opens with the estimate filled in.
- **New pages answer common questions.** The FAQ, How it works, About and creator pages are in the footer. The FAQ, How it works and creator pages are in the sitemap.
- **Only a current member can take over a trip.** The owner cannot remove a member who has already left, or restore that member.
- **A round trip no longer draws a straight line home.** Map day chips stay on one scrolling row on long trips.
- **The WhatsApp and email invites name the trip's own numbers.** A viewer link promises no vote.

## The v0.89.0 release

Its highlights stay here until the next release.

- **Chakra now marks the Plan Bench win, the night halt, the day's warnings, the budget cap and the offline banner.** The companion button and its drawer also show Chakra. Five new heads join the curious one.
- **My trips has a new look.** A greeting counts trips, drafts and memories. The Up next card counts down with flip tiles and shows a trip health ring. Ended trips become Memories postcards with a "Plan it again" action.
- **The default share image is a new navy card that names the whole product.** It shows the Y mark, the headline and the Plan, Map, Budget and Share route stops. A square crop stays readable at thumbnail size.
- **The app runs on React 19.** The upgrade changes types only, so the app behaves the same.
- **A changed price no longer hides an earlier payment.** Checkout checks every open order, so you are not charged twice (#996).
- **A downloaded trip file no longer holds the join code or the crew list.** The share link already left them out (#784).
- **Commenters can comment and vote.** Viewers can read Group input (#935).

## The v0.88.1 release

Its highlights stay here until the next release.

- **Removed trip members stay out.** A removed member cannot rejoin with a new invite link. A member who leaves keeps their assigned role when they rejoin. Existing invite links expire once.

## The v0.88.0 release

Its highlights stay here until the next release.

- **Group input is one Decide together page.** Decisions, stop ideas and activity share one layout. A decision can close at a set time, and each member can answer a short interest quiz.
- **Creators can copy a route as a weekend trip.** Pick a start date and a party size, and the copy keeps both. Storefronts also show the Indian states their routes cover.
- **Map Expand has its own control.** A tablet or desktop keeps it beside the view switch, not in the More menu.
- **Google route requests share one monthly limit across all users.** Past the limit, each leg shows a labelled straight-line estimate. The compiler moves to TypeScript 6 and the test runner to Vitest 5.

## The v0.87.1 release

The previous release. Its highlights stay here until the next release.

- **Map route lines follow the roads again.** Each leg of a trip follows its own section of the road route.

## The v0.87.0 release

The previous release. Its highlights stay here until the next release.

- **Creators get a storefront, an owner hub and a rankings page.** The pages show route facts, saved picks, follows and private owner activity. A failed read never shows as zero.
- **Creators can link public posts to their routes.** The hub counts the visits that each post brings. The app stores links only and keeps no visitor identity.
- **The trip cover keeps one height on every content tab.** Map and Board show a slim bar, so the tab pill stays in one place. The Plan lens now lives in the Gap panel.
- **Board drags and Google routing are steadier.** A dragged stop stays on the pointer, and one trip load sends one Google Routes request.

## The v0.86.0 release

The previous release. Its highlights stay here until the next release.

- <img src="public/brand/mascot/chakra-hero.svg" alt="" width="96" align="right" /> **Chakra the koel meets you at the quiet moments.** The loading, failed, empty and not-found screens carry the mascot, which takes the night art in the dark theme. The trip-created column and the unlock reveal celebrate with it. The AI companion wears its face and shows it thinking. The Y logo stays the brand mark.
- **The Board tab shows each stop's place, time and cost in full.** Each fact has one home, and the stop cards wrap instead of cutting their details.
- **Explore and the published itinerary move in one calm sequence.** Explore has one search field and one shared publication card. The Look inside day cards and the road height charts match the reference design.
- **Phone map fits keep the trip large and the pins apart.** Side insets use measured covers, and a user pan is never undone.

## 🚀 Getting started

```bash
git clone https://github.com/hasnaina955/Yatraflow.git
cd Yatraflow
unset NODE_ENV
npm install

cp .env.example .env.local
# Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.
# Apply supabase/schema.sql in the Supabase SQL editor, then apply new migrations.

npm run dev        # → http://localhost:5173
```

**Windows:** Run `./scripts/start.ps1` to start the development server. Use `-Test` to run the test suite or `-Build` to build the app.

You need a [Supabase](https://supabase.com) project for accounts and shared data. See [Deployment & Operations](docs/DEPLOYMENT.md) for setup details and provider configuration.

## 👤 Accounts & demo content

- **Sign up** with any email + password (min 8 chars) — new accounts get a seeded Kerala demo trip on first login
- Already have trips? Use the **🚀 Load demo trips** button on My Trips anytime
- Your data lives in Supabase and follows you across devices; invited collaborators act per their role, enforced by Postgres RLS

---
## 🛠 Tech stack

| Layer | Choice | Why |
|---|---|---|
| Build | [Vite 8](https://vitejs.dev) | Instant dev server, zero-config builds |
| UI | React 19 + TypeScript (strict) | No router lib or UI kit — real paths on the web, hash in the native shell, hand-rolled components |
| State | `useSyncExternalStore` over a module store | Tiny reactive cache hydrated from Supabase; every mutation writes through |
| Maps | [mapcn](https://github.com/AnmolSaini16/mapcn) (MapLibre GL) | OpenFreeMap basemaps |
| Backend | [Supabase](https://supabase.com) (Postgres + Auth + RLS) | Accounts and shared trip data |
| Routing / geo | Straight-line estimates, Open-Meteo, Wikipedia, Overpass | Optional Google and Mappls keys enable provider-specific features |

The web app routes on real paths (`/trip/<id>`, `/pub/<slug>`, `/creator/<id>`, `/join/<code>`). The creator share link `/c/<id>` redirects to `/creator/<id>`. The native shell and the file build keep the hash form. Hosts must serve `index.html` for app paths and provide equivalent serverless functions.

## 📁 Project structure

```
src/
├── main.tsx           # Entry — mounts <App/> inside <ErrorBoundary/>
├── App.tsx            # Path router, nav shell, footer, notifications
├── styles.css         # Entry: the ordered imports of the section modules
├── styles/legacy/     # The pre-split sections, one contiguous range per file
├── data/              # types.ts domain model · seed.ts demo content
├── store/store.ts     # Supabase-backed reactive cache + all mutations
├── lib/               # engine.ts · impact.ts · ai.ts · ridePlan.ts · geocode.ts
│                      # routing.ts · snapshot.ts · weather.ts
├── components/        # ui.tsx · StopEditor.tsx · TripMap.tsx · ImpactPreview.tsx · PubCard.tsx · mapcn/
│                      # page/ — the shared page parts (PageHero, PageHeader, Surface, StateBlock, SegmentedTabs)
└── pages/             # Landing · Auth · TripsList · CreateTrip · TripCreated · TripWorkspace · Explore
                       # PublicItinerary · Purchases · CreatorPage · CreatorHubPage · Profile · AdminPage
                       # NativeHome + trip/ (one file per workspace tab)
```

Deep dives: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (data model, engine math, store), [DESIGN_TOKENS.md](DESIGN_TOKENS.md) (design tokens), [docs/README.md](docs/README.md) (full index).

---

## 🗺 Data sources, basemaps & attribution

Open-Meteo, Wikipedia, and Overpass run without app keys. The app does not request road routes; it estimates each leg. Provider terms and availability apply.

| Concern | Provider | Licensing / terms |
|---|---|---|
| **Basemap tiles** | [OpenFreeMap](https://openfreemap.org) (OpenMapTiles schema) | Map data © [OSM](https://www.openstreetmap.org/copyright) contributors (ODbL) |
| Road legs | Straight-line estimate | Each leg is labelled as an estimate |
| Weather | [Open-Meteo](https://open-meteo.com) | Attribution: CC BY 4.0 |
| Geocoding and POIs | Open-Meteo, Wikipedia geosearch, [Overpass (OSM)](https://overpass-api.de) | Provider terms apply |
| Place autocomplete | [Mappls](https://about.mappls.com/api/) when `VITE_MAPPLS_KEY` is set | Key required |
| Places and Routes | Google Maps Platform through the optional web proxy | Fixed search fields and shared monthly caps. Other providers serve fallback requests. |

MapLibre renders the required OSM/OpenMapTiles credit in every map corner.

---

## ☁️ Deployment

The app deploys to **Vercel** with `npm run build` and output `dist/`. Vercel also runs serverless functions for itinerary previews, creator links, Android updates, checkout, payment verification, and webhooks. A static host needs equivalent function routes and a fallback to `index.html` for app paths.

**Preview builds need the Supabase vars too.** Vite inlines `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` at build time and Vercel scopes them per environment — tick **Production, Preview and Development**, then **Redeploy**; the build guard in `vite.config.ts` fails a Vercel deploy if either is missing. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#if-login-fails-on-a-preview-but-works-on-production).

---

## 📌 MVP constraints (intentional)

- ❌ Hotel/flight **booking** — out of scope. Stops can be flagged *needs booking*, and you add your own confirmations as timed events, but the app never books or links to a booking flow
- 💳 **Paid itinerary unlocks** — Razorpay checkout and payment webhooks process purchases. Creator payouts remain manual.
- ❌ **Live traffic/prices** — all estimates are transparent formulas with stated assumptions
- ❌ INR is the default and only currency

See [Architecture](docs/ARCHITECTURE.md) for extension points.

## Testing the crew shape (opt-in integration gate)

The node suite runs offline. To assert crew behavior against the real database,
create two throwaway accounts and run the integration harness -- opt-in only, so
it never gates offline verify:

```powershell
# in .env.local (or environment):
#   TEST_USER1_EMAIL=crew-a@example.com   TEST_USER1_PASS=<password>
#   TEST_USER2_EMAIL=crew-b@example.com   TEST_USER2_PASS=<password>
$env:VITE_RUN_INTEGRATION = '1'
npm run test:integration
```

The harness asserts the cross-user row-level behavior two crews actually rely on
(private-trip privacy, self-serve join, the editor gate, recipient-only
notifications, public gallery reads, realtime round-trips) with a unique run-id
prefix per run and a printed teardown ledger -- only rows the run created are
ever touched. The catalog-level shape is additionally locked by
`supabase/tests/rls_contract.test.sql` (run in the dashboard SQL editor).

## Rendering the money surfaces (local creator fixture)

The earnings ledger, the payout-runs ledger and the publish editor need a creator
with real sales behind them, and a node test cannot supply one -- the suite has no
DOM and no session. The fixture builds that account:

```bash
node scripts/seedCreatorFixture.mjs            # dry run: prints the plan
node scripts/seedCreatorFixture.mjs --apply    # create the accounts + rows
node scripts/seedCreatorFixture.mjs --clean    # remove the fixture's rows
```

It works on the project `VITE_SUPABASE_URL` points at, creating a creator, an
admin, three buyers, three priced publications, seven backdated sales and 100
days of backdated visits and forks — the last so the hub's funnel renders a trend
rather than an empty one — then prints the credentials, the deep links
(`#/creator-hub`, the publish editor, the creator page, `#/admin` → Analytics)
and any SQL it could not run. The sales are
the same ones `tests/earnings.test.ts` (per creator) and `tests/admin.test.ts`
(platform-wide) pin, so the numbers on screen have an answer key — including the
console's, where two payees are what make "charged once per creator" a different
figure from one ladder over the platform total. The traffic plan lives in
`scripts/fixtureFunnelPlan.mjs`, a pure module rather than the CLI script itself
(that runs its whole seed on import, so a test cannot import it to check its
numbers), and `tests/pub-funnel.test.ts` runs the shipped derivation over the very
events the fixture writes — so the windows the script prints before writing
anything are checked against the arithmetic the app uses. Two things need
elevation, and
the script says so rather than half-seeding: the sales rows, because
`entitlements` is SELECT-only for authenticated clients by design, and the
admin's role, because it lives in the JWT's `app_metadata` and there is
deliberately no `is_admin` column to flip. Set `SUPABASE_SERVICE_ROLE_KEY` (or
`PGCONN`) to have both applied, and without either the script prints the SQL to
paste into the dashboard instead. It only ever touches the rows it names.

The write plumbing is `scripts/fixtureKit.mjs` -- sessions, ownership inserts,
the elevated writer, chunked bulk inserts, the admin promotion -- so the next
session-gated surface (an analytics screen, a money path) seeds its own browser
check from the same harness instead of copying this script's internals. A new
fixture is a pure plan module (see `fixtureFunnelPlan.mjs`) plus a thin CLI over
the kit; `tests/fixture-kit.test.ts` keeps the kit the only write path.
## Migration status (is the database actually updated?)

The database half of a release is the one part the offline gate cannot see:
`npm run verify` typechecks, tests and builds, and says nothing about SQL that
has never run. This asks the live project directly -- read-only, with the app's
own anon key:

```bash
npm run check:migrations              # applied / MISSING per migration
npm run check:migrations -- --list    # what it would probe, with no network
```

For every file in `supabase/migrations/` it derives the artifacts that migration
creates -- a table, a column, a Storage bucket -- from its own SQL, and reports
which are live. Exit **0** means everything it can probe is present; **1** means
something is missing, or could not be checked (which is not the same as present);
**2** means no credentials. Function-, policy- and trigger-only migrations are
listed as having no probe surface, with the reason.

The check found its first real one the day it was written: `trips.stay_style`
was absent from the live database, so the stay-budget tier reverted on every
reload without a word from the app. Applying that migration's own one-line
`alter table` closed it the same day, and the sweep went from 1 missing to 0.

## 🤝 Contributing

Keep TypeScript strict clean. Follow the CSS ownership rules in `docs/css-ownership.json`. Discuss new UI, router, or state libraries before you add them. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

<div align="center">

*Built India-first. Yatra (यात्रा) means journey.* 🧭

</div>
