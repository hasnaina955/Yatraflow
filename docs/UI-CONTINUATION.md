# YatraFlow UI continuation

*Local checkpoint on 14 December 2026. The pre-production fixes are on `fix/preprod-qa` from `origin/test` at `8e940cd1`. This includes PRs #1241, #1250 and #1251. Review the final checks on the pull request before promotion.*

## Start the next session here

Copy this brief into the new session. Attach this file and the visual pack if you have it.

> Continue YatraFlow from the latest verified checkpoint. Read AGENTS.md and this handover, then compare the live branch with the ledger below. Preserve my edits. Show me which journey you picked and why. Inspect the actual app before editing. Use the V4 homepage as the quality reference and my travel artwork as the visual source. Give the interaction a clear purpose, visible response, and a graceful way back. Make it work on a 320 px phone and with a mouse and keyboard. Compare the same real components before and after in light and dark. Test reduced motion and the awkward states. Fix what the evidence reveals. Keep the changes small enough to review together. Update this ledger, show the result, and tell me what remains unverified. Keep the existing PR as a checkpoint until I request another push. Start with the first unfinished journey below unless I give you a new direction.

This is an implementation thread. The earlier local audit asked for discussion first. The owner then asked for implementation, reviewed several rounds and requested safe checkpoints. Follow the latest request in the new session. A review request alone does not authorize a push.

## Where the work lives

- Repository [hasnaina955/Yatraflow](https://github.com/hasnaina955/Yatraflow). Base branch `test`. [Draft PR #1241](https://github.com/hasnaina955/Yatraflow/pull/1241) uses `codex/itinerary-interactions`. It started at `9ed88c2c` for this pass.
- Latest synchronized checkpoint **`305aa556`**. Verify it against the live PR. The local and remote branch names differ.
- The local continuation branch **`codex/desktop-stop-actions`** includes the phone changes below. The older portable kit starts at `29f4a35f`.
- The V4 homepage entered the repository through [#1229](https://github.com/hasnaina955/Yatraflow/pull/1229). The mobile work starts after `bfddc107`. Avoid restarting from the old local handoff, the landing branch or an earlier mobile experiment.

### Recover without losing work

Run these from the clone. They inspect the current state and fetch refs without changing working files.

```sh
git status -sb
git remote -v
git log -12 --oneline --decorate
gh pr view 1241 --repo hasnaina955/Yatraflow --json state,isDraft,baseRefName,headRefName,headRefOid,mergedAt
git fetch origin test codex/itinerary-interactions
git log --left-right --oneline origin/codex/itinerary-interactions...HEAD
git diff --stat origin/test...HEAD
```

If the PR has merged, inspect its merge commit on the current target first. A squash can change every hash. Compare the files before applying a patch. If local work differs, preserve it in place. Use a fresh worktree for a separate session. Never force-push to recover this state.

If you have the portable kit and want the exact local follow-up, extract it outside the clone. Check whether your branch already has the desktop work. From a clone that contains the checkpoint, use a new worktree and a new local branch. Replace the sample patch path with the extracted file path.

```sh
git worktree add -b continue-yatra-ui ../yatra-ui-next 29f4a35f
cd ../yatra-ui-next
git apply --check /path/to/YatraFlow-After-1241.patch
git apply --index /path/to/YatraFlow-After-1241.patch
git diff --cached --check
git diff --cached --stat
```

This leaves the patch staged for review. Alternatively, use `git am` with this patch in a fresh worktree to keep the author and message. Use one method only. The patch depends on the checkpoint. It does not contain the full repository.

## What the owner is asking for

Can a traveler see where their previous tap took them? The homepage gave the trip a sense of place. The planner must keep that sense of place while making the next decision obvious.

| Preference | Make it concrete | A sign to revise |
| --- | --- | --- |
| The V4 landing experience | Study the illustrated drive, receipt calculator, paper edge and landscape footer. Identify one memorable response to an action in the current journey. | Replaying a page entrance every time a tab opens, constant floating, or a scroll effect that delays a task. |
| Use the existing art | Match the destination across My Trips, Overview and the day cover. Keep the landmark or vehicle in the crop. Use the existing fallback for a missing destination. | A stock placeholder, a generic icon stretched into a hero, a mismatched city, text on a busy illustration. |
| Choices with character | Give a choice an appropriate image or symbol, a short label, and the consequence when it matters. Mark the active item with a check and a programmatic state. | A grid of identical outlines, color as the only signal, or six checked boxes that still leave the fare unclear. |
| Phones deserve the whole experience | Put the first useful action within reach. Preserve a visible grip, thumb access, reading order and safe areas. Let a sheet scroll as one surface. | A sticky bar hides the focused field, the last action is clipped, or dragging captures ordinary scrolling. |
| Desktop deserves its own layout | Use the width for context such as the route and day brief together. Keep arrow keys, focus and pointer actions predictable. | A stretched phone sheet, dead space, or an action that can only be found on hover. |
| Calm light and dark | Keep the existing neutral paper. Reserve teal for purpose and warm accents for route markers, attention and artwork. Separate dark layers with lightness. | A yellow veil, a cyan wash, muddy charcoal panels, unreadable metadata or several nested borders. |
| Show the work | Compare the same stop, scroll position, data, viewport and theme. A short recording must show a real choice, consequence and return. | A polished still with a broken back action, a concept image presented as shipped code, or an unsupported claim about a real device. |

### A concrete bar for craft

Use Fort Aguada on Day 2 of the Goa example. The opening day and artwork must agree. Tap the stop. Its name and time remain the subject of the next view. Choose a visit duration. The number and pressed state agree in the same frame. A custom value clears the preset. Return to the same stop. Hold the grip and move down. The preview changes from position 2 to 3, stays clear of the bottom dock and disappears on cancel. The arrows provide the same ordering choice. Test again with motion disabled. If someone loses their place, fix the transition before adding another effect.

The trip creation equivalent is a traveler choosing a rental car. Carry the illustrated choice, driver context and cost through the ticket. Let them change their mind and go back without losing dates. Use the real calculation and explain an unknown cost. Avoid invented fares, distances, opening hours or availability.

## Visual and interaction rules

- Read `DESIGN_TOKENS.md`, `docs/MOTION-TOKENS.md`, `docs/ART-PIPELINE.md` and `docs/UI-REVIEW-CHECKLIST.md`. The code in `src/styles/tokens.css` and computed styles for the active theme establish the current values. Earlier design boards and audit proposals can differ.
- The paper token is `#F8F5F0`. The dark paper, card and raised steps are `#13181C`, `#1E262B` and `#2B353B`. Ink is `#F4F2EC`, secondary ink `#B5C1C4` and accent mint `#66CDBC`. Use semantic variables in code. Check foreground on selected mint, overlays on art, disabled states, route lines and focus rings. Inspect the final composited color. Aim for WCAG AA contrast.
- Use Sora for display, important numbers and titles. Use Plus Jakarta Sans for body and controls. Current roles include 22 px small display, 18 px title and 15 px body. Use 14 px UI, 13 px metadata and 12 px caption. Keep the 11 px kicker rare. Give long Indian place names room. Check ₹ amounts, lakh grouping, 12/24 hour times, mixed case and multiline labels. Keep phone inputs legible at 16 px. Check browser zoom.
- Align the title, time, metadata and action edges. Use the existing space tokens. Make related items feel closer than the next group. Start with 44 px frequent touch targets. At the narrowest width, move information onto a second line before reducing type. Check actual hit areas and overlaps.
- In the active token layer, instant, fast, medium, slow and slower are 90, 160, 240, 360 and 560 ms. Use the variables. Prefer `--ease-paper` for arrival and `--ease-exit` for departure. Use `--ease-settle` sparingly. Press first, selection second, then the movement of rows or a sheet. Keep the initiating object visible. Do not stack three animations on one tap.
- Use `src/lib/motion.ts` for timing and scroll behavior. Respect reduced motion in CSS and JavaScript. Set the final state immediately, keep focus and selection feedback, and cancel stale work when the user reverses direction. Test rapid taps. Animate transform and opacity when possible. Reserve scroll choreography for storytelling surfaces.
- Use `src/landingV4/TravelLanding.tsx`, `Hero.tsx`, `Calculator.tsx`, `Tear.tsx` and the CSS in that folder as the creative reference. The strongest detail to borrow is how an interaction changes a meaningful object. Keep planning screens fast and quiet between actions.

## Progress ledger

### Checks before release · 14 December 2026

- **Revision.** Local work on `fix/preprod-qa` starts at `8e940cd1` on `origin/test`. The release check covers the whole batch.
- **Experience.** A jump to Day 30 lost the selected day as the page settled. Keep the target until the reader takes over. Load nearby stops first. Keep the days the reader has seen. Use Load all day details to search the whole trip.
- **Evidence.** The Chrome fixture kept Day 30 selected at 390 px with normal speed and with a fourfold CPU slowdown. Board and Map returned focus to a visible control. At 320 px and 150% text size, the Create step count fits. Nearby pins keep their coordinates. Hide extra time labels when space runs out.
- **Verification.** All 12 requested browser scripts passed. The Overview fixture passed 55 checks in light and dark themes. The focused tests passed 896 cases. The UI check found no violations. The motion check skipped three samples. Separate fixtures checked the list switch and the exit motion. These checks used synthetic data.
- **Next.** On a test backend, open one trip with two accounts. Change the group size in one window. Rename the trip in the other. Check that both edits survive a reload. Check anonymous access after a failed publish and an unpublish. Verify the quota functions before release.

“Implemented” means code exists at the listed checkpoint. It does not imply a merge, deployment, live write or physical device pass. The public landing work is separate from the draft. Use `git show --stat <hash>` to inspect one decision at a time.

| Checkpoint | What changed | Where to resume or verify |
| --- | --- | --- |
| #1229, V4 | Illustrated web home, interactive calculator, paper tear and landscape ending. This is the reference the owner liked. | `src/landingV4/`. Preserve the existing artwork and phone performance. Avoid reopening this surface by default. |
| `2702bc1e` | Stable phone trip header and tabs across Overview, Board and Timeline. Board to Timeline stop focus and return context. Graphite dark tokens. | `TripWorkspace.tsx`, `BoardView.tsx`, `PillNav.tsx`, `tokens.css`. Retest the dock and back path with real app chrome. |
| `f99ef49e` | My Trips leads with the useful next trip or a memory. Secondary tools move under More. Search still serves larger collections. | `TripsList.tsx`, `MyTripsGreeting.tsx`, `MemoriesSection.tsx`, `tripsPage.ts`. Compare empty, one past trip and many trips. |
| `ec87dc4a` | Explore leads with matching trips. Profile has clearer navigation and tracks unsaved changes. Artwork returns to phone layouts. | `Explore.tsx`, `ExploreHero.tsx`, `Profile.tsx`, `profileDetails.ts`. Verify failed saves and long labels. |
| `ccb25d2c` | Guided Create Trip, first stops, ticket, progress, date range and length. | `CreateTrip.tsx`, `CreateFlowShell.tsx`, `CreateFlowCalendar.tsx`, `tripStarter.ts`. Check short viewports and keyboard overlap. |
| `3e42dfca` | Transport, driver, accommodation and style options gain identity and cost or meaning. | `TripChoiceArt.tsx`, `CreateTrip.tsx`. The request covers selection boxes throughout the app. Audit remaining controls separately. |
| `36c4a310` and `9ed88c2c` | Overview day cards preview stops. Jump to a stop, clear sticky tabs, move between days and announce the day first. | `OverviewDayCard.tsx`, `OverviewTab.tsx`, `TimelineTab.tsx`, `dayLanding.ts`. Test Day 2 to Day 4 during a fold. |
| `df91ee60` | Phone time range above the stop, numbered rail, travel mode in the compact leg and a title that opens actions in edit mode. Quick insert shows its neighbors and 15, 30, 60 and 90 minute presets. | `timeline/DaySection.tsx`, `timeline/QuickAddStop.tsx`, `workspace-timeline.css`. Verify empty submission, Escape and focus back on Insert. |
| `29f4a35f` | Shared stop editor with current plan, 30, 60 and 90 minute shortcuts and checked choices. Phone sheet fits short screens. The grip shows the day and position during a drag. | `StopEditor.tsx`, `StopActionsSheet.tsx`, `DaySection.tsx`, `touchDnd.ts`. The phone sheet and grip were phone specific at this commit. |
| Local map return | A ring marks the Timeline stop. Back returns to the stop or its original day. | Check the route with live tiles and a signed-in account. |
| Local desktop continuation | Full-width menu rows, Escape and keyboard navigation, a map shortcut, larger reorder arrows and live drag feedback. | `DaySection.tsx`, `02-select-and-print.css`, `workspace-timeline.css`, `timeline-review.test.ts`. Confirm map return and touch laptop behavior. |

### Subtle details worth preserving

1. On the original 320 px layout the time column left about 186 px for the card. The time now sits above the card, with more room for the name and metadata. Keep the numbered line continuous through travel legs and day anchors. Test names much longer than Fort Aguada.
2. A phone action list once clipped the map command because its flex child shrank within an overflow boundary. Let the entire sheet scroll. Check the very last row, the close affordance, Escape and where focus returns.
3. The shared Modal captures the opener and focuses the first field. An extra input autofocus ran too early and lost the opener. Use the shared initial focus behavior. Test repeated openings and the path from one dialog to another.
4. A pointer drag uses a slot that includes the carried row. An arrow command already has a destination. `dropIndexForSlot` resolves only the former. Keep the preview and the actual drop on the same calculation. Do not reorder the DOM during a drag. Measure stable row geometry and preserve the existing settle behavior.
5. On a phone, limit `touch-action: none` to the grip. Otherwise the browser can cancel the drag on the first move or the page can lose ordinary scrolling. The bottom dock obscured a label attached to the moving row. Use a noninteractive layer above the route. Test dragging up and down, cancellation and holding near the viewport edge.
6. Preserve the shared remove preview and undo path. The phone status change can open an impact preview. Desktop has its own group status behavior. Check owner, collaborator and viewer separately. Do not add a second write path to achieve an animation.
7. `TripWorkspace.openMap` records the source stop when launched from Timeline. A missing pin falls back to its day with a message. `backFromMap` resolves the previous stop for the same trip. Reuse these functions. Test with a valid pin, a missing pin and a stop removed while away.
8. `afterDayLayout` waits for stable position and height. A manual wheel, touch or key cancels a pending jump. Keep the latest request in charge. Test rapid changes, late artwork and the last day when there is too little content to place the heading at the top.

### Day navigation and Trip Settings · 14 December 2026

- Check the Kerala trip in Chromium with motion on and off. Select Day 4 and then Day 2 during the jump. Repeat on ten days. The selected card, focus and Add stop must agree. On long jumps the header gives a short cue. A full day takes its final height in one update. Small disclosures keep the shared fold.
- Check the break sheet on Day 1. Add a 20 minute meal at 35 km. The simple sum of visit and buffer once gave 1:22 PM. The two new legs add another ten minutes to the estimate. Verify 1:32 PM in the sheet and 13:32 for the final arrival in the impact preview. Check Escape and focus on the opener.
- In Trip Settings on a phone, edit the trip name. Return to the list, change the group size and save once. Repeat with a refused write and a version conflict. A viewer must see the permission note and no trash action. Check the URL fragment, browser history and keyboard focus on a narrow screen and a desktop.

#### What the halt planner still does

Commit `ddd2931b` replaced a list of suggested breaks with a distance and duration editor. It can place a generic stop even when no shop or restaurant is available. With road geometry it follows the road. With estimates it uses the line through the stops. A nearby search can replace the generic stop with a real place. The plan stays in the local cache until a change makes it stale. The trip changes only when the traveller accepts the impact preview.

### Smart day planning · 14 December 2026

In Timeline, turn editing on and select **Plan my day**. The place search runs for the selected day when the sheet opens. It uses the route or a known location. It can read recent Map results without a new Map search. If the road measurement fails, nearby names can still appear without times. A preview needs a measured route. **Add a break** still handles a precise pause or a road with no nearby venues.

- `smartDayPlan.ts` compares up to 27 combinations. It suggests up to three stops, or two for a relaxed trip. It considers preferences, variety, meal times, review counts and detours. It can leave time free. It can miss a better combination outside the search limit.
- `smartDayFit.ts` checks the proposed stop order with the itinerary engine. It counts visit time, buffers, changed drives and the return home. It protects reported opening hours, fixed bookings, the driving limit, the next rest period and the group budget. Unknown hours need a check. Unpriced meals and fees can increase the total.
- Select **Other ideas** to compare a different set. Remove one stop and check the arrival times again. A lunch stop can become too early. **How this fits** shows the time calculation and the group estimate.
- **Preview changes** uses the existing batch writer. **Keep change** accepts the proposal. Check that **Remove change** returns to the same day without a new search. Check split shifts and overnight closing times against the saved stop.
- Map still uses its own **Fill the day** selection. The spare-time prompt in the break editor still uses the manual search. Check live provider coverage and saved trips before retiring that search.

#### Google request limits for Plan my day

- The Timeline tab keeps up to eight searches in memory. A match lasts five minutes for places or 20 seconds for an empty response. **Try again** can repeat an empty search sooner. The planner shares a search in progress and clears the session when you leave Timeline or change accounts. No new place data goes to disk.
- The planner can use a live Map scan less than 15 minutes old. The traveller, trip revision, scope and route must match. It calculates detours and arrival times again for the selected day. The whole trip Map waits for a successful empty result before it runs its fallback.
- With the Google proxy on, the planner first checks whether the available places fit the day. If it needs more, it sends up to six search points in one OpenStreetMap request. It may ask Wikipedia once for sights. The time limits are three seconds and 1.5 seconds respectively. These requests can add latency.
- A missing sight or meal can trigger one Google Text Search Pro request each. The planner uses one road or one base. It never repeats a paid query at each pin. It makes no Place Details calls. The Google field mask excludes hours and ratings. Check unknown hours before travel. A duplicate without hours cannot replace a known closure.
- The Goa test kept the same stops and times. Google requests fell from 11 to two when free sources had no results. A full free set took zero. The empty loop took two instead of 55. An unmeasured six-point drive took zero instead of 66 requests before quota checks. These are simulated request counts for the planner. Road calculations and other searches have their own costs.
- Run `tests/smart-day-budget-integration.test.ts` with the session, Map reuse and provider tests. Compare live venue coverage, latency and billed usage separately before you forecast savings.

### Timeline, Board and Map on phones · 14 December 2026

- Reproduce the four-day Kerala trip at 436 px. The old cards showed the date and distance above 430 px. These details no longer fit four cards. The phone row now shows the day number, status and progress. Each button still names the date, route and counts.
- Tap the distance for the full road status. Compare a measured route with a partial estimate and a failed measurement.
- Select Day 4, then tap Day 2 during the scroll. Check the active day, focus and Add stop together. Repeat on a ten-day trip with the last day off screen. Try a manual scroll before the jump ends.
- Open the halt planner near the phone dock. Clear each field and enter an invalid value. Check the arrival time with a break and buffer. Plan a second halt, remove one and check the change preview. Escape returns focus to the button.
- Day 3 on Board keeps its warning count clear of the picture. Open the warnings and return to the card. On Map, open the credits above Add. The local checks used sample data with external tiles and place search off.
- Compare the incoming changes to the day row on `test` before you update the draft. Keep the narrow layout and the long trip checks.

### Search and navigation on phones · 13 December 2026

- At `df5ea281`, a smooth scroll could stop at the footer when a guide opened. Reset the position immediately on a page change. Keep the existing behavior for the same route and for replacements.
- In Explore, select Free plans and load more. Open the Goa guide. Check its top with motion on and off. The Explore link and browser Back both restored the card, focus and position.
- In My Trips, the first search term removes Up next. Keep the field in view when that section moves. Check the first letter, another letter, spaces and clear. The tests reduced the viewport height to simulate a keyboard.
- At 375 px with text at 130%, the sign-up button extended 45 px past the header. Check the shorter label at 19 widths with text at 100%, 130% and 150%.
- Chromium covered 14 screens in six configurations. These included a touch laptop, landscape, larger text, safe areas, slower processing, both themes and reduced motion. All data came from local samples. The WebKit download failed. A physical device check remains open.

### Creator Hub and public pages · 13 December 2026

- At `26ff81e4`, a featured budget broke across two lines at 390 px. The first library filter scrolled out of sight. Returning from a guide opened Explore.
- The Hub and public page use the same live cover and share address. Check a chosen route, a retired pick and an empty list. A blocked copy offers the address for manual selection.
- Save the bio and social links above the separate picks and posts. A failed save keeps the draft. Clear the bio and both links, retry and open the public page.
- At 390 px, choose Kochi and the current month. Open a matching guide. Use the creator button, then repeat with browser Back. Both tests restored the card, its focus and both filters.
- Compare the Hub, public page, rankings, publishing guide and route library. Check 320 px in dark mode, 390 px in light mode, tablet and desktop. Use the same sample data for both sides of the slider.
- The browser checks use local data. Check persistence, follows and sign-in with real accounts before release. Compare the owner view with a separate signed-out session.

### Profile edits and sections · 13 December 2026

- **Starting point.** At `397cb38d`, a long name was cut off in the 390 px form. A jump to Travel styles left the picker above the screen. A tap outside did not close it. The form sent every field on save. An empty city became an omitted field in the request.
- **Navigation.** A phone keeps the picker within reach. Close it with Escape or a tap outside. Arrow Down focuses the current link. The same link can take you back to its section. A native route keeps its fragment. Tablets show the links in rows.
- **Edit.** Your details shows Unsaved in the menu while edits need a save. Press Enter or Save profile. A failed write keeps the draft and offers Try again. The form confirms success after the reply. Only changed fields go into the request. A cleared city sends an empty string. Later edits survive a slow reply. Each account gets its own form.
- **Verification.** Chromium checked a long name, a failed save, a section change and a retry. The widths were 320, 390, 800 and 1280 px. All 18 save checks passed. At 320 px opening and closing the picker left Travel styles at 78 px. A separate check captured the request for a cleared city. The tests used a local account and simulated replies. They did not check a live account or a device keyboard.
- **Reproduce.** Serve the Profile fixture with `vite.profile-fixture.config.ts`. Set `PROFILE_FIXTURE_BASE` and `VERIFY_BROWSER`, then run `node dev/profile-save-contract.mjs`. To check the menu, use the long name and the retry option below.

### Explore and the public guide · 13 December 2026

- **Starting point.** At `7042976a`, the three-day Goa card showed Mumbai. The guide showed Goa and added a return to Mumbai. Its Explore button cleared the search and sent the traveller to the top of the list.
- **One guide.** Use the name and stops from the publication. Keep a return leg only if the author included it. Use the same cover on the card, guide and small preview. Show the selected photo or artwork first. For automatic art, try the destinations before the start.
- **Return.** Search, style, budget, duration and order stay in the address. Saved, Free plans, the number of loaded cards and the position of the selected guide stay in memory. Back and the guide's Explore button restore focus to that guide. A different session or guide clears the return.
- **Cards.** On a narrow card the four facts use two rows. A long title or creator name can wrap. The heart has a 44 px touch target.
- **Verification.** The focused run passed 603 tests in 27 files. In Chromium at 390 px, open Free plans, load more and choose the three-day Goa guide. The Explore button returned to the same link at 5832 px. The phone check also covered an empty catalog, a slow read and a failed read.
- **Reproduce.** Set `OVERVIEW_FIXTURE_URL` and `VERIFY_BROWSER`, then run `node dev/explore-guide-check.mjs`. Use `EXPLORE_SHELL=1` on the review build that mounts App to test the real router. The sample catalog uses local public reads. No live account or purchase was used.

### My Trips · 13 December 2026

- **Starting point.** At `ae7db3de`, search for Goa and open the last upcoming trip. Back cleared the search. The same scroll position showed a different card. All trips could also open the wrong address from a workspace tab. At 320 px the date covered the title. At 800 px the next task broke across many lines.
- **Find a trip.** The phone shortcut focuses the existing field. Search combines words from the title, places and stops. The match count includes past trips. Clear search and Clear filters return focus to the field. The empty library, no matches and a failed read have separate actions.
- **Return.** The app remembers one list in memory for the current session and trip. Both Back and All trips restore the query, travel style, order, layout and focused link. A new session, another trip or a different page clears the return state. The usual layout preference still applies.
- **Cards.** A long title has room below the date. Narrow covers show the date below the artwork in list view. A tablet gives the next task a separate column.
- **Verification.** All 530 tests in 20 files passed with a longer local timeout. Chromium checked both return paths at 320, 800 and 1280 px. The phone check also covered an empty list, a failed read and a single past trip.
- **Reproduce.** Run `node dev/my-trips-check.mjs` with `OVERVIEW_FIXTURE_URL` and `VERIFY_BROWSER`. The default fixture tests the list alone. The local review build mounts the full app with sample data. Set `MY_TRIPS_SHELL=1` for that build to test both returns. No live account or physical phone was used.

### Trip Settings recovery · 13 December 2026

- **Starting point.** At `1f9b0bc8`, rename the Goa trip and open Budget. Settings lost the new name on return. After a failed save, the card said “No unsaved changes”. The error covered the controls on a 320 px phone.
- **Trip tabs.** An unfinished form stays in memory for the current trip, account and edit access. The form keeps the draft and its original version. Discard restores the current trip. A reload or tab close asks about unsaved changes. The draft ends when you leave the workspace.
- **Save and retry.** Settings checks this editor’s queued copy of the trip. Retry sync sends that copy. Review edits moves focus to Saved edits for a conflict. A successful retry replaces the earlier error for this trip. It keeps any new text in the form.
- **Checks.** The focused run passed 545 tests in 34 files with no skips. Run `node dev/settings-recovery-check.mjs` and `node dev/settings-choices-check.mjs` with `OVERVIEW_FIXTURE_URL` and `VERIFY_BROWSER`. The local fixture uses the app queue and a sample server response. A reload starts a new sample session. Compare the failure and retry at 320 × 568, 390 × 768 and 1280 × 720. Check both themes, touch, keyboard, reduced motion and viewer access.
- **Limits.** The live database, another account and a real phone keyboard still need a separate check. The preview uses sample data.

### Create Trip selections and Budget balances · 13 December 2026

- **Create Trip.** The owner asked to remove the corner checks. Both forms use an outline and tint for the selected answer. Keep the pressed state and keyboard focus. The check on a completed step still marks progress.
- **Budget.** At `fbb051de`, the last payment hid the history and its Reopen button. At 320 px, the Mark settled label extended past its button. The summary now names your balance, group split and share. It uses the exact share that the account owes after rounding.
- **Example.** Fuel costs ₹4,800 across three accounts. Each share is ₹1,600. The owner gets back ₹3,200. The cruise has no payer and stays outside the split. Settle Fuel to open the history. Settle the cruise, then reopen Fuel. Focus follows each expense. A viewer can read the history.
- **Checks.** The focused run passed 808 tests across 50 files. Both Create Trip forms passed at seven widths. The Budget check passed ten cases, including loading, a failed read, an empty list, viewer access and the last settlement. Run `node dev/budget-settlement-check.mjs` with `OVERVIEW_FIXTURE_URL` and `VERIFY_BROWSER`.
- **Preview.** The local review server uses the app shell with sample data. The same shell showed the balance change and its reversal on phone and desktop. No account, payment, live write or production build was tested.
- **Final video.** The 24 second edit compares the Goa cover, Back, train fares and Creator Hub. The separate recording follows a creator through the library and back at normal speed. The viewer has 127 screenshot pairs. Keep the media and edit files outside this repository.

### Create Trip and train fares · 13 December 2026

- **Starting point.** At `6870c855`, the Local switch in the full form was 21 px high. At 320 px, the print button extended past the screen. The bill total could differ from the sum of its items.
- **Choices.** Both forms use the same nine illustrated buttons and a separate train fare switch. The Goa template has 74 km between mapped stops. Local changes the estimate from ₹118 to ₹33. The rates stay the same. A blank route shows the rate and explains which points the estimate needs.
- **Ticket and bill.** The ticket and Review name the fare. The bill shows ₹33 for travel, ₹12,800 for the stay and ₹7,200 for meals. The total stays at ₹20,033 when the estimate per person rounds to ₹5,008. The summary after creation uses the original total when available.
- **Evidence.** Compare the two forms at 320 and 1024 px in dark mode with reduced motion. Repeat at 390 and 1280 px in light mode. The phone recording shows both fares and the ticket. Check the printed bill above the phone controls.
- **Verification.** The focused run passed 787 tests across 46 files with no skips. Chromium checked both forms from 320 to 1440 px. The checks cover Review edits, print and hide, keyboard focus, Mixed travel and a blank route.
- **Limits.** The checks used local builds with external requests blocked. No trip was submitted. The production build, account data and physical phones remain unverified.

### Group decisions and Share permissions · 13 December 2026

- **Starting point.** At `3f13fb67`, the recommendation covered part of Palolem at 320 px. The radio moved to Colva before the vote changed. The invite code extended past its tile.
- **Group.** The recommendation sits below the beach name. The radio marks the selection. A separate line shows the current vote. Cancel returns focus to Palolem. Change vote keeps the count at 100% for Palolem until the reply arrives. After success, each beach has 50%. A failed vote keeps the choice for a retry.
- **Share.** A check marks the confirmed role. The owner sees what the next change does. A switch to Editor replaces the code after confirmation. A switch to Viewer keeps the code. An uncertain result hides the old link and code until a new read confirms access.
- **Evidence.** Run `node dev/group-share-check.mjs` with the browser variables below. The Goa fixture uses local replies for votes and links. Compare the two revisions at 320 and 1024 px in dark mode with reduced motion. Repeat at 390 and 1280 px in light mode. The phone recording shows Cancel and a second choice that changes the vote.
- **Verification.** The focused run passed 824 tests across 33 files with no skips. Chromium covered keyboard focus, a vote retry, a closed poll, a viewer, link reset and a lost reply. The shared rail test caught a redundant duration rule in Explore. The Explore and Budget checks passed at 320, 390, 721 and 1280 px.
- **Limits.** The checks used Chromium with external requests blocked. They did not verify a live join, a second account, a physical phone or a production build.

### Explore filters and Budget expenses · 13 December 2026

- **Starting point.** At `d6a194c8`, the last duration and the selected Packed style ran off the edge at 320 px. The expense editor was 649 px wide in a 229 px area. The expense options were 28 px tall. The closed form hid both choices.
- **Explore.** Select 3 days or less and Packed. The checks mark the two answers. The sample catalog shows one match in five. Saved shows zero matches in a new browser. Turn off Saved keeps the filters and returns focus to Saved. Clear filters returns focus to All styles. The keyboard test caught a lost focus target when reduced motion skipped the exit.
- **Budget.** Enter ₹450 for a ferry in a trip with three travellers. Per person changes the group total to ₹1,350. Optional keeps that amount in the estimate. Close Options and check both the calculation and the optional label. The phone ledger keeps the payer, amount and actions on the screen. Edit Sunset cruise and cancel. Focus returns to that expense.
- **Evidence.** Use `node dev/filters-expenses-check.mjs` with the browser variables below. The checks use a new browser context for each width. The comparison uses the same sample data on both revisions. The recording shows the phone form and the amount before and after a change.
- **Verification.** The focused suite passed 430 tests in 22 files. The browser check covers 320, 390, 721 and 1280 px. The 320 and 721 px checks use dark mode with reduced motion. The viewer cannot add or edit a line. An isolated 390 px run added the optional ferry at ₹1,350. The amount returned to ₹450 after an edit. Optional stayed on.
- **Limits.** The sample catalog and the Goa trip are separate examples. These checks do not cover a signed-in save, a live catalog, a physical phone or a payment.

### Trip Settings · 13 December 2026

- **Starting point.** On `d13a63e1` the Rented motorcycle label needed 145 px in a 109 px button at 320 px. The driving hint used fixed hours. The original trip total stayed on screen after a change of stay.
- **Choices.** Settings uses the same artwork and travel style descriptions as Create trip. A check follows the pressed button. On a small phone transport modes use a single column. Driver choices and travel styles keep two columns.
- **Estimates.** The plan summary and travel card use the same validated draft and road measurements as the preview. In the Goa rental example, change Balanced to Shoestring. The stay estimate drops from ₹12,800 to ₹4,800. The trip estimate drops from ₹30,416 to ₹22,416. On Relaxed, choose Take turns and then 3 drivers. The daily limit moves from 8 h 30 min to 10 h 30 min and then 11 h 30 min.
- **Return.** Train hides the driver questions. Mixed asks whether you drive. You can discard the draft before answering. On a phone, Discard sits beside Save settings. Both the rate and the total return to their original values.
- **Evidence.** Use `dev/overview-fixture.html?tab=settings&mode=rental` and `dev/trip-settings-fixture.html?role=viewer&theme=dark`. Run `node dev/settings-choices-check.mjs` with the browser variables below. The 320 and 1024 px checks used dark mode with reduced motion. The 390 and 1280 px checks used light mode. It checks keyboard focus, tap targets, visible checks, cost changes, passenger modes, Discard and read-only choices. The lowest measured contrast for selected text in the four initial groups was 6.59 to 1.
- **Verification.** The focused runs passed 476 tests across 29 files with no skips. The SQL setup exceeded 10 seconds. The rerun allowed 60 seconds for setup. The repository timeout stayed the same. TypeScript, both fixture builds, CSS, UI, prose and changelog checks passed. The changed source files stayed within the lint baseline.
- **Board.** The design system check found two rules for `.board-stop.stop-card`. The original rule now includes wrapping. The Board return check passed at 320, 721, 1100 and 1440 px. The last run also covered a move across days and Remove change.
- **Limits.** Chromium used sample data. Check saved edits, real permissions, the full phone shell and physical devices separately.

### Route and day brief · 13 December 2026

- **Starting point.** On `fa191a30`, a long title pushed the heart into the badges. At 960 × 640 the day brief started at 817 px. The fixed times started at 1073 px. At 320 px the departure time ran past the panel edge.
- **Route.** The heart stays with the title on desktop. Badges have their own line. An address appears only if it differs from the name. The departure clock wraps on a small screen.
- **Day brief.** At 1100 px and above, the group estimate sits above the breakdown beside the route. Below 1100 px, use the shortcut above the route. Back to route returns focus to that shortcut.
- **Fixed times.** Choose the fixed time on the hotel stop. Press Tab and Enter to return from the details to the hotel. Show stop uses the active stop from the same schedule as the fixed time.
- **Evidence.** Open `dev/overview-fixture.html?tab=timeline&route=long` and expand Day 2. The group estimate stayed at ₹7,530 and hotel check-in stayed at 3 PM. Run `node dev/route-brief-check.mjs` with the browser settings below. The keyboard journey passed at 320, 721, 960, 1100 and 1440 px. The first three used dark mode and reduced motion. The 1440 px view used short names. The focused suite passed 179 tests in 13 files.
- **Limits.** Chromium used sample data with external requests blocked. The zoom check used 960 × 640 CSS pixels at 1.5× pixel density. Real browser zoom, live trip data and physical devices still need checks.

### Board stop actions · 13 December 2026

- **Starting point.** On `240575a3`, hover covered Fort Aguada with six icons at 1024 and 1440 px. The 721 px touch view cut off the name. Only phones had Show in Timeline. At 390 px the last commands opened below the screen.
- **Change.** See the day artwork and the full stop name. Use the three dots to open the actions below the name. Escape closes the actions and restores focus. Viewers can go straight to Timeline. Back to Board appears on the source stop and restores its column and control.
- **Evidence.** Compared Day 2 before and after at 390, 721, 1024 and 1440 px. The two middle widths used dark mode and reduced motion. At 1440 px the controls grew from 22 × 24 to 77 × 52 px. At 390 px the last row cleared the lower edge. Each return focused the Fort Aguada button.
- **Move a stop.** Up and a mouse drag put Fort Aguada before Candolim beach. Move day and a drag to Day 3 both put it before Colva beach. The cross-day drag twice blocked the first click on Remove change. The source card can disappear before the browser sends a click. A new press now clears the drag handler. One click restored the original order in all four cases.
- **Checks.** The focused run passed 197 tests in 11 files. TypeScript and the Vite fixture build passed. Run `node dev/board-return-check.mjs` with the same settings as the map check below. The Day 4 check ran at 320, 721, 1100 and 1440 px. It opened the editor, closed it with Escape and returned from Timeline to Palolem beach. A fresh visit to Timeline cleared Back to Board.
- **Limits.** The Chromium runs used the sample Goa trip with external requests blocked. Live map tiles, the signed-in shell, saved changes and physical devices still need checks.

### Map return · 13 December 2026

- **Starting point.** Draft #1241 was open. The portable patch matched the checkpoint. The local branch now includes the patch. Do not apply it twice.
- **Problem.** At 320 × 568 the Open in Board button hid the pin. At 390 × 844 the menu covered the retry button. On desktop the menu held the only direct return to the stop. Focus fell to the page body.
- **Change.** Show the source stop in the desktop itinerary and on the map. Keep pin actions available on click. Focus the return button. Follow a moved stop by ID. If the stop disappears, use the original day ID. Browser Back still leaves the trip.
- **Evidence.** Use the Goa Overview fixture. Open Day 2 and select Show on the map for Fort Aguada. Chromium ran with external requests blocked. The 320 and 1024 px runs used dark mode and reduced motion. The 390 and 1440 px runs used light mode and motion. On both phones the pin stayed clear of the sheet at peek and half height. Back restored focus to the stop at all four widths. Enter activated the desktop return. A separate 390 px dark run from Board restored the same Board action after the round trip.
- **Missing pin.** In a separate fixture run at 390 px, Fort Aguada had zero coordinates. Other pins stayed visible. The map omitted Fort Aguada and Back restored focus to its Timeline row.
- **Checks.** The focused run from `29f4a35f` passed 157 tests in 11 files with no skips. The Vite fixture build passed. Run `node dev/map-return-check.mjs` against the Overview fixture for the 320 and 1440 px checks. Set `VERIFY_BROWSER` to the Chromium path and `OVERVIEW_FIXTURE_URL` to the fixture URL. The script blocks external HTTPS requests. The UI, CSS, prose and changelog checks passed. The changed source files matched the lint baseline. The full release check remains open.
- **Next.** Repeat with live tiles. Pan before raising the sheet. Switch days rapidly and test browser Back from the signed-in shell. Check landscape, a physical phone and a touch laptop. The fixture cannot prove these paths.

### Earlier desktop session

- **13 December 2026** — Pushed the two Timeline checkpoints to the existing draft. The next local commit starts at `29f4a35f`. Use `git log -1 -- docs/UI-CONTINUATION.md` to identify the local revision or read the first line of the portable patch.
- **Problem** — At 1100 and 1440 px, a 156 px menu label sat in a 28 px button. Escape left the menu open. The wide layout applied arrow sizes to every button in the group.
- **Change** — Scope the size to the arrows. Give the menu full rows, a keyboard path and a map command. Let it open above the trigger near the lower edge. Keep the position preview visible during mouse reordering.
- **Evidence** — At 1024, 1100 and 1440 px, all five rows measured 190 × 36 px. At 721 px with touch input, each measured 190 × 44 px. Chromium checks covered clicking the far edge of Edit, focus return, Arrow keys, Home, End, Escape and outside clicks. At each size, drag feedback changed from stop 2 to stop 3.
- **Map** — The sample at 1440 px reached the Map tab from the new command. At 320 and 390 px, Back to trip restored focus to Fort Aguada. The fixture had no live map tiles. Check real pin placement, desktop return and browser history next.
- **Original follow-up** — Open Day 2 on a laptop. Choose Show on the map for Fort Aguada. Inspect where the marker lands and how to return to the same stop. Then repeat on a phone with a partial sheet. Record the result before changing the navigation.

## Next work in order

Next, check physical phones and live accounts in section 4. The local review includes both videos and the comparison slider. Check the keyboard on Safari and confirm writes with a second account before release.

The order below is a recommendation. Finish a coherent journey and collect evidence before widening scope. The owner may redirect the next slice.

### 1. Day navigation and the map return

**Scenario** — Open a day preview, choose Fort Aguada, inspect the route on Map and go back. Repeat from Board. The chosen place and day must stay obvious throughout.

- Trace `TripWorkspace.tsx` through `TimelineTab.tsx`, `DaySection.tsx`, `MapTab.tsx` and `src/pages/trip/map/`. Check `docs/redesign/map-v2/IMPLEMENTATION.md` for the map's constraints. Reuse stop IDs and existing focus resolvers. Distinguish the app Back control from browser history.
- Record the initial day, selected stop, scroll, focus, sheet height and pin location. Compare the return with the starting view. Inspect sticky tab overlap and a pin under a partially expanded sheet. A missing coordinate must never produce a fake pin.
- Try one continuous highlight from the day preview to the destination row. Match the selected marker to the stop's visual identity. Use instant framing with reduced motion. Do not move the map on every rerender or fight user pan.
- Switch from Day 2 to 4 and back quickly. Scroll during the fold. Try empty days, deleted stops, a long title, stale routing, failed terrain and a late map load. Check narrow landscape and a keyboard-only return. Pass when there is one clear destination, no unexpected second jump and a predictable way back.

### 2. Desktop route and Board

The fixture covers the stop menu, return journey, long stop names and the fixed check-in. Next, verify Undo after Keep in a disposable signed-in trip. Check the cost panel with browser zoom and multiple commitments. Continue with the selection audit below when the live trip is unavailable.

Inspect the 721 px transition, a small laptop, 1100 px split layout, 1440 px and a large screen at zoom. Keep the day's plan near the fixed-time and cost context. Compare arrow and drag outcomes. Check a menu at the lower edge and a long place name beside several badges. Open Edit with the keyboard and return. Retain the useful information while reducing duplicate labels. On Board test horizontally scrolling days, first and last cards, moving across days, undo and focus restoration. Repeat on a phone with the bottom dock present.

### 3. Remaining selections, typography and color

Inventory selectable rows in creation, filters, trip settings, expense splits, group decisions and share permissions. Record the choice type, selected mark, disabled reason and keyboard semantics. Check contrast in both themes and the effect of each choice. Use native controls or existing accessible primitives. Give high-value travel options appropriate art. Keep repeated utility choices compact. Audit title wrapping, card baselines, amounts, metadata and focus rings. Review computed dark colors on older CSS surfaces before changing shared tokens.

#### Selection inventory · 13 December 2026

The six surfaces have browser evidence above. Live checks remain open.

| Surface | Choice and current mark | Keys and restrictions | Next check |
| --- | --- | --- | --- |
| Create trip | A teal outline and tint mark the selected mode in both forms. Train has a separate switch and a fare estimate. | Enter or Space selects a mode. Space changes the fare. Mixed requires an answer about driving. | Save a trip and check the fare in the workspace. |
| Explore | Checks mark quick picks, duration and style. A filled heart marks Saved. | Enter or Space toggles a filter. The shared chip has no disabled state. | Check a long catalog and a signed-in search. |
| Trip Settings | One pressed button per answered question. A check and outline mark the answer. | Tab reaches the buttons. Enter and Space select. Viewers see disabled controls and an explanation. | Save and reopen a disposable trip. Verify a second member sees the changes. |
| Budget | Per person and Optional have separate checks. The form shows their effect on the total. | Enter or Space toggles each one. Editing depends on trip access. | Save and reopen an expense with a second editor on a disposable trip. |
| Group decisions | A native radio marks the choice. A check marks the current vote. | Arrow keys change the choice. Space selects. Locked decisions and members without comment access cannot vote. | Check a vote from a second account during a change. |
| Share | The Joins as control marks the confirmed role with a check. | Enter or Space selects a role. The buttons wait for the reply. | Verify the new and old codes in a disposable trip with a second account. |

### 4. Utility journeys

| Area | First task and result to prove |
| --- | --- |
| Budget | The fixture covers balances, the final settlement and Reopen. Check that another account sees the updated balance after a live save. |
| Group and Share | The fixture covers vote changes, read-only access and link replacement. Check two sessions on a disposable trip before any live invitation. |
| Trip Settings | The fixture covers drafts, failed saves and retries. Check the changes from another account and test the phone keyboard on a real device. |
| My Trips | The fixture covers filters, empty states, long cards and both returns. Check a real account and a phone keyboard. |
| Explore | The sample catalog covers both returns, long names, a visitor and a failed read. Check real guides after a refresh. |
| Profile | The fixture covers long names, section changes and failed saves. Check the saved values with a live account and a phone keyboard. |
| Creator and public pages | The samples cover identity, links, empty and long libraries, guide return and save recovery. Check sign-in, follows and saved changes with two accounts. |
| Final device pass | The Chromium checks and walkthrough use local data. Test the software keyboard on iOS Safari and a slower Android phone. Check safe areas and large text on both. |

Once the core path works, try a postcard becoming a trip cover. Let the ticket fill as choices change. Consider a small celebration after a successful creation. A failed save must never celebrate. The owner has not approved every idea in this list.

## How to work and prove a change

1. Read the current root `AGENTS.md` and local instructions. Check the PR, owners, branch, current issues and any claims. Preserve existing work. Use the current repo rules for claims, prior art, licensing, CSS ownership, verification and release. Keep the user’s art. Do not borrow protected assets.
2. Start with a concrete journey and name the baseline problem. Record viewport, theme, sample data, exact selection, scroll and focus. Measure a target's actual rectangle. Check the DOM for clipping and then inspect the pixels. A zero horizontal overflow result can still hide the last button.
3. Make the smallest coherent change across the component, its owner stylesheet and tests. Inspect the CSS cascade at the breakpoint. An ancestor rule targeting every button can resize a nested menu. Prefer direct children or dedicated classes. Preserve the data model, permissions, keyboard paths and undo.
4. Compare before and after in the same state. Repeat on a phone and desktop. Include the first awkward case in the proof. Test a fast reversal, focus return, offscreen actions and a failed or cancelled operation. Add deterministic regression tests for changed behavior. Use browser checks for geometry and input.
5. Update the ledger, `ROADMAP.md` and the pending change fragment in the same work. Link new docs in `docs/README.md`. Use one final-state entry per fragment. Follow the repo's Simplified Technical English rules. Keep galleries, generated builds, temporary scripts and environment files out of source commits.
6. Run focused checks for each change. Run the complete verification on the exact clean checkpoint before pushing. Record the revision, pass and skip counts, build result and any warnings. Recheck the PR head after the push. Report separate statuses for local, pushed, merged, deployed and tested with a real account.

### Reproduce the fixture

Use a clean clone and the repo's supported Node version. Node 24 is a good starting point. Install with `npm ci` if needed. Clear `NODE_ENV` before installing so dev tools are present. Start from the repo root with `npm run dev -- --host 127.0.0.1` and use the port Vite prints.

| Local route | What to check |
| --- | --- |
| `/dev/overview-fixture.html?tab=overview&theme=light` | Four-day Goa trip. Compare the day cards, stop preview and jump. |
| `/dev/overview-fixture.html?tab=timeline&theme=dark` | Open the second day and find Fort Aguada. Test the title, actions, editor, Insert, reorder and fallback. |
| `/dev/overview-fixture.html?tab=board&long=1&theme=dark` | Long heading, column scroll, keyboard navigation and return. |
| `/dev/overview-fixture.html?tab=group&ballot=voted` | Choose Colva. Try `ballot=retry` and `ballot=locked` separately. |
| `/dev/overview-fixture.html?tab=share&invite=viewer` | Choose Editor. Try `invite=unknown` to lose the reply. Choose Try again to recover the link. |
| `/dev/overview-fixture.html?surface=create&template=goa-weekend&step=how` | Choose Train and change the fare. Remove the template to check a blank route. |
| `/dev/overview-fixture.html?surface=trips` | Search for Goa or reunion. Try `list=empty`, `list=one` and `list=memory`. For a slow or failed read add `read=reading` or `read=failed` to `list=empty`. |
| `/dev/overview-fixture.html?surface=explore&catalog=long` | Choose Free plans and Load more. Try `guest=1`, `empty=1`, `read=reading` and `read=failed` separately. |
| `/dev/overview-fixture.html?surface=explore` | Select a short trip, Packed and Saved. Turn off Saved, then clear the filters. |
| `/dev/overview-fixture.html?tab=budget&budget=tagged&travellers=3` | Check the group total and Cancel. Try `role=viewer` and `empty=1` separately. |
| `/dev/overview-fixture.html?tab=budget&budget=tagged&categories=4` | Split amounts and overflow. Repeat with `empty=1`. |
| `/dev/overview-fixture.html?tab=settings&theme=light` | Scroll, edits and save controls on a short screen. |
| `/dev/overview-fixture.html?tab=settings&settingsSave=retry` | Rename the trip, switch to Budget and return. Save, then retry. Use `settingsSave=conflict` to review a newer version or `settingsSave=ok` to save on the first try. |
| `/dev/map-workspace-fixture.html?scenario=goa` | Inspect the sample map separately. Confirm its active data mode before claiming a network result. |
| `/dev/profile-fixture.html?view=full&identity=long&save=retry` | Change a field and save. Switch sections and try again. Use `save=slow` to edit during a write or `save=ok` for a normal reply. |

For Create Trip, start separate Vite instances with `VITE_CREATE_FUNNEL=templates,guided` and `VITE_CREATE_FUNNEL=templates`. Set `GUIDED_CREATE_URL` and `FULL_CREATE_URL` to their respective fixture URLs without query strings. Set `VERIFY_BROWSER` to the Chromium path. Run `node dev/create-transport-check.mjs`.

The default overview fixture mounts TripWorkspace directly. The phone gallery also used a temporary browser harness with PhoneTopHeader, BottomNav and UniversalAdd around the fixture. A fixture's no-op navigation callback cannot prove browser history, native back or authenticated redirects. Inspect the full app shell separately. Never put credentials, private itineraries or unredacted network captures in the pack.

### Minimum useful comparisons for this work

| View | Reason |
| --- | --- |
| 320 × 568, dark and reduced motion | Short sheets, wrapping, scrolling, safe area and instant state changes. |
| 390 × 844, light with motion | Normal phone path, artwork crop, press response, sticky layers and a long press. |
| 430 px and landscape | Larger touch targets, software keyboard and available height. |
| 720 and 721 px | Phone sheet switches to desktop actions. Check hybrid pointer devices. |
| 1024, 1100 and 1440 px | Narrow desktop, start of the wide split and normal laptop or desktop. Compare both themes and keyboard focus. |

These are recommended probes. A viewport in Chromium does not qualify as a physical phone. Repeat at larger text size and 200 percent zoom. Check that page scroll, sideways tab scroll and drag handles each have a clear purpose.

### Commands and limits

```sh
git diff --check
git diff --cached --check
npm run test:changed -- --base HEAD --extra tests/touchDnd.test.ts --extra tests/stop-actions-sheet.test.ts --extra tests/timeline-review.test.ts
npm run check:ui
npm run check:css
npm run lint:ste
npm run changelog:check
npm run verify
```

For a committed batch replace `HEAD` with the actual batch parent. Select tests for the current surfaces. Include `day-landing`, `workspace-header`, `stop-editor-redesign`, `design-system`, `page-consistency` and `ui-label-capitals` as relevant. Check the emitted test list. Reduce a ratchet when a violation disappears. Avoid relaxing a baseline to pass a new violation.

**Verification record**

- Previous PR head `9ed88c2c` passed the full check with 12,454 tests and two skips.
- `df91ee60` passed 735 focused tests. `29f4a35f` passed 786 focused tests. The phone checks used sample data at 320 and 390 px. The earlier stop layout pass also inspected 1440 px. Simulated touch covered movement, cancellation and normal scrolling. It did not verify a persisted cross-day write.
- Full `npm run verify` at `29f4a35f` passed with 12,456 tests and two skips. The build generated 14 static pages. The lint count matched the existing baseline. Vite reported large chunks.
- Local desktop checks cover full rows, keyboard selection, Escape, edit and focus return. The local run passed 787 tests across 53 files. TypeScript and the Vite build passed. Run the full check again before a new push.
- The Cloud fixture environment had no Supabase configuration. Verify login, synchronization, viewer permissions, persisted edits, undo after refresh and real navigation on an authorized test account. See `.agents/skills/verify-yatraflow/SKILL.md`. Local compilation can succeed without the credentials. Keep them out of the bundle.

### Visual references in the portable pack

Open `START.html` after extracting the archive. Watch the V4 phone clip for the creative direction. Then compare the trip workspace, creation, itinerary, stop cards and editor. The HTML comparisons are captured states. They are useful for composition and density. Use the running code to judge motion, latency, touch, focus and data. The videos show selected paths and do not establish complete coverage.

### Update after every session

Append a short record using these fields. Keep the top checkpoint and first unfinished journey current. Move completed plans into the ledger. Preserve the reason for a change when a test or screenshot exposed a problem.

| Field | What the next person needs |
| --- | --- |
| Revision | Date, starting commit, final commit, active branch, remote head and PR state. |
| Experience | Exact task, first friction, design decision and trade-off. |
| Evidence | Fixture or live account, viewport, theme, input, screenshots or clip and the result. |
| Verification | Commands, pass and skip counts, build, warnings and anything not checked. |
| Next | One reproducible starting action, outstanding risk and the next decision. |

End the session with a brief user-facing summary and links. Be specific about what improved on each device. Mention limitations and keep the next action small enough to verify.
