# AGENTS.md — YatraFlow

Operating manual for AI coding agents. Each rule in §2 points to its full text in `docs/agents/AGENTS-FULL.md`.

## 0. The learning rule (this file must grow)

Record each crucial learning in the same session, as a short rule. Before you commit, ask: did this session teach something a fresh session needs? If yes, add it in the same commit. Prune rules that stop being true.

| What you learned | Where it goes |
| --- | --- |
| A class of work, or a pitfall | `CODING_STANDARDS.md` |
| What the gate runs, CI, or migrations | `docs/AGENTS-VERIFICATION.md` |
| A workflow rule the user mandated | This file, §2 |

## 1. What this project is

YatraFlow is a collaborative India trip-planning app, built with React 19, Vite 8, TypeScript, Supabase and MapLibre GL. It deploys on Vercel from `main`. No bookings — planning plus paid itinerary unlocks.

Key locations:

- `src/App.tsx` — app shell: routes, nav, theme, notifications; links must use `appLink(path)` (`src/lib/appLink.ts`)
- `src/store/store.ts` — data layer over Supabase (`useSyncExternalStore`)
- `src/lib/engine.ts` — pure planning engine: schedule, budget, breaks, warnings
- `src/lib/geocode.ts` — provider facade: Google proxy with free provider fallback (see §5)
- `src/lib/providers/` — `google.ts`, `free.ts` (OSM/Wikipedia/Mappls)
- `src/lib/timefmt.ts` — 12h/24h clock formatters
- `src/lib/uiPrefs.ts` — per-day collapse state in localStorage
- `src/components/TripMap.tsx` — MapLibre map (lazy chunk); `src/components/mapcn/` wrapper
- `src/pages/TripWorkspace.tsx` — workspace tabs: timeline, map, budget, share
- `src/pages/trip/` — the workspace tab pages
- `api/` — Vercel serverless functions: checkout and payment verification
- `tests/` — vitest in node env (no DOM): pure logic only
- `CHANGELOG.md` — Keep-a-Changelog style

## 1.1 Current project status

Do not read project status from this file. Derive it with these commands:

```bash
git status -sb
git log --oneline -5
git rev-list --left-right --count origin/test...HEAD
git describe --tags --abbrev=0
gh issue list --state open --limit 500
gh pr list --state open --limit 500
```

Pass `--limit 500` on every `gh` list, or a bare list silently returns 30 rows. The open-issue count and the branch-level claim this section used to carry **do not exist** here on purpose. Re-derive both from `gh` and git.

Before any push to `test`, run:

```bash
git merge-base --is-ancestor origin/test origin/main && echo "test is BEHIND main - resync first"
git rev-list --count origin/main..origin/test
```

## 2. Workflow rules (non-negotiable, user-mandated)

1. Never push to `main` without explicit user confirmation. Commit locally first. Full text: docs/agents/AGENTS-FULL.md §2.1
2. Every pushed change ships a final-state fragment in `changelog.d/pending/` in the same commit. A release commits the checked assembly patch and receipt. Full text: docs/agents/AGENTS-FULL.md §2.2
3. Give each fix and feature a fragment readable six months later. Edit the pending fragment when later work replaces its claim. Full text: docs/agents/AGENTS-FULL.md §2.3
4. Claim an issue in the same breath as your analysis, or another lane may repeat the fix. Full text: docs/agents/AGENTS-FULL.md §2.4
5. Tick a UI-audit finding in `ROADMAP.md` in the same commit that fixes it. Full text: docs/agents/AGENTS-FULL.md §2.5
6. Check each "done" claim against git first. The 6-series rules (6a onward) live in `CODING_STANDARDS.md`. Full text: docs/agents/AGENTS-FULL.md §2.6
7. Prove a localhost URL serves this tree with its backend. A server without its backend looks broken. Full text: docs/agents/AGENTS-FULL.md §2.7
8. Run `npm run verify` before any push. Wait for the user to confirm the branch. Every PR to `hasnaina955/Yatraflow` targets `test`, security fixes included. Full text: docs/agents/AGENTS-FULL.md §2.8
9. Edit `CHANGELOG.md` with editor primitives only. At release time, apply the checked fragment assembly patch. Preserve the preamble and released history. Full text: docs/agents/AGENTS-FULL.md §2.9
10. Every interactive surface ships motion from `docs/MOTION-TOKENS.md`. A raw `ms` value is a review flag. Full text: docs/agents/AGENTS-FULL.md §2.10
11. Keep work local until the batch is complete and the localhost check passes. Full text: docs/agents/AGENTS-FULL.md §2.11
12. A PR merged into `test` closes the issues its body names with a closing keyword. A PR merged into `main` closes them through GitHub's own keywords. Close an issue by hand only when the workflow does not close it. Full text: docs/agents/AGENTS-FULL.md §2.12
13. Write new prose in Simplified Technical English. Run `npm run lint:ste` before you commit. Full text: docs/agents/AGENTS-FULL.md §2.13
14. Never add lint errors. `npm run lint:ratchet` fails when any count rises, so never raise `eslint-baseline.json`. Full text: docs/agents/AGENTS-FULL.md §2.14
15. Clear `NODE_ENV` before any install, or npm skips devDependencies silently. You must hand each migration the user runs over as complete SQL in the chat, with its absolute path. Full text: docs/agents/AGENTS-FULL.md §2.15
16. Work only in your own clone, and give every command an explicit root. Full text: docs/agents/AGENTS-FULL.md §2.16
17. Promote `test` to `main` once per finished batch: a minor release for a feature, a patch release for a fix. Tag the promotion merge commit `vX.Y.Z` in the same pass; `sync-test.yml` returns that commit to `test`. Full text: docs/agents/AGENTS-FULL.md §2.17
18. Search for prior art before you build: compare up to three maintained GitHub projects. Adapt code only from MIT, Apache-2.0, BSD or ISC sources. Full text: docs/agents/AGENTS-FULL.md §2.18
19. Claim an issue before you start it, and check for an existing claim. A claim holds even when its branch is not pushed. Full text: docs/agents/AGENTS-FULL.md §2.19
20. Map V2 controls carry a 44px target floor by product decision. `tests/map-deck-targets.test.ts` fails the gate on a px size below 44 on a Map floor selector. `npm run check:ui` rule U4 is the same predicate, run by hand. Full text: docs/agents/AGENTS-FULL.md §2.20
21. A focused test run derives its list with `npm run test:changed` (git-derived union: branch, staged, unstaged, untracked, plus explicit `--extra`). A source change with no selected test fails the run. Full text: docs/agents/AGENTS-FULL.md §2.21
22. Run every Claude model through the Claude Code harness (`claudeAgent` driver). The user mandated it: CommandCode and other harnesses host non-Claude models only. When a Claude task starts on another harness, cancel it and relaunch it on Claude Code, keeping its partial work.

### What enforces each rule

A rule with no row in the full table is a judgment call. The table pairs each
rule with the gate that fails when you break it: `docs/agents/AGENTS-FULL.md`
§2, which `tests/agent-text.test.ts` reads.

## 3. Verification, CI and the migration check

Moved to `docs/AGENTS-VERIFICATION.md` (gate, CI, migration check). Full text: docs/agents/AGENTS-FULL.md §3.

## 4. Code conventions & pitfalls

Moved to `CODING_STANDARDS.md`. Read the rule for your area. Full text: docs/agents/AGENTS-FULL.md §4.

## 5. External services

Supabase (auth and data), Vercel (deploys from `main`), Google Places (opt-in key), OSRM, Open-Meteo, Mappls, and OpenFreeMap (basemap tiles).

The Google Maps proxy uses free providers when Google is unavailable or its quota is reached. Without the proxy, the app uses the free providers.

Supabase DDL can fail read-only, so manage realtime publications in the Dashboard. Probe before you prune data. Full text: docs/agents/AGENTS-FULL.md §5.

## 6. Documentation protocol

Keep ROADMAP.md, the change fragment, and the doc index current in the same commit as the work. Assemble CHANGELOG.md at release time. Full text: docs/agents/AGENTS-FULL.md §6.

- ROADMAP.md is the only plan of record. Its Idea bank lists every unbuilt idea, tiered by readiness.
- Update progress lines in the same edit as the tick. Put each deferral in the Idea bank in the same commit.
- A roadmap row can be wrong. A Sep-6 row was still listed as unbuilt, though the engine had shipped it. Check `src/` first.
- Fragment bullets open with a bold outcome sentence. Releases retain Added, Changed, Fixed, and Removed sections. Version headings use a hyphen: `## [X.Y.Z] - YYYY-MM-DD`.
- New changes need fragments from the adoption PR. Existing Unreleased notes stay in place and ship with the next release.
- PRs #911 and #914 can keep direct Unreleased edits. The coverage check accepts those edits until the next release.
- The promotion agent owns assembly. The user reviews the CHANGELOG.md diff before any push to `main`.
- README highlights run newest first. Re-derive evergreen claims from the code.
- Every new doc gets a row in `docs/README.md`.
- iOS Safari does not vibrate. A browser that supports `navigator.vibrate` does. The Capacitor shell uses the native plugin.
- Every open issue carries exactly one `priority: P0` to `P3` label. Set it from the label definitions.

Pitfalls, one line each. Full text: docs/agents/AGENTS-FULL.md §6.

## Agent skills

### Browser verification

`.agents/skills/verify-yatraflow/` starts the dev server and drives a headless browser to a route. Read its `SKILL.md` first.

### Code search

Use the Graphify MCP tools for code structure: definitions, callers, change impact, file dependencies and linked tests. Use `grep` for literal strings, config values and docs. Graphify reads the indexed commit, so read the file when it changed after that commit.

### Issue tracker

Issues: GitHub, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical roles, used alongside `priority: P0`–`P3`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.
