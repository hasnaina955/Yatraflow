# Agent-facing text audit

**Date:** 2026-12-07. **Baseline:** `3e00af08`. **Status:** findings applied in this
branch except where §7 says otherwise.

## 0. Question

Which agent-facing text in this repo earns its context window, and which text can
become an executable check instead?

## 1. Inventory

The repo tracks 194 markdown files, 3.44 MB in total. Most of that is product
record, not instruction. This audit covers the surfaces an agent is told to read.

| Surface | Bytes | In context when? | Reached by |
| --- | --- | --- | --- |
| `AGENTS.md` | 13,222 → **9,953** | Always, first read | Loaded by the client |
| `CLAUDE.md` | 3,222 → **3,098** | Always, Claude sessions | `@AGENTS.md` import |
| `docs/agents/AGENTS-FULL.md` | 57,286 → 57,853 | On a §N pointer | 5 referrers |
| `docs/AGENTS-VERIFICATION.md` | 74,981 | On a §3 pointer | AGENTS.md §3 |
| `CODING_STANDARDS.md` | 138,528 | On a §4 pointer | AGENTS.md §4 |
| `docs/agents/*.md` (6 files) | 72,616 | On a task | AGENTS.md, docs/README.md |
| `docs/standards/*.md` (3 files) | 95,138 | On an area | CODING_STANDARDS.md |
| `.agents/skills/impeccable/**` | 448,403 | On skill invoke | Vendored, hash-locked |
| `.agents/skills/triage/**` | 19,167 | On `/triage` | Vendored |
| `.agents/skills/verify-yatraflow/**` | 20,388 | On a UI proof | AGENTS.md |

The always-loaded pair went from 16,444 bytes to 13,051. That is the budget this
audit actually moves.

## 2. Classification

Every claim was placed in one of three buckets.

**A. Restates code, types or another doc.** Delete. Found 5:
`CLAUDE.md` rules 4, 6, 8 and 9 repeated `AGENTS.md` §2.1/§2.8/§2.11, §6, §2.9 and
§2.13. `CONTRIBUTING.md` repeated the CSS rule with the wrong answer (§4).

**B. Mechanically enforceable.** Convert, then delete the prose. Found 4: the
`vite` include pitfall, the §2 rule table, the §2.20 gate claim, and doc
reachability. All four are now checks (§3).

**C. Irreducible judgment.** Keep, if short. 16 of the 22 §2 rules. Push is a user
decision. Prior-art search is a judgement. Claiming work is a social act. No check
can make these true, so the point is to keep them *short* and *honest*.

## 3. What became executable

`tests/agent-text.test.ts` (16 tests) now fails the build on each of these.

| Was prose | Is now |
| --- | --- |
| "A rule with no row here is a judgment call" | Every §2 rule must have a row, and every row must name a real rule |
| Rows naming a gate | Each row must name a gate reachable from `verify`, CI, a workflow or `tests/`, or say `Judgment`/`Manual`/`Review` |
| Commands in the docs | Every `npm run X` in 7 instruction docs is a `package.json` key |
| Paths in the rows | Every `tests/`, `.github/` or `.sql` path in a row exists |
| "Every new doc gets a row in `docs/README.md`" | Every `docs/agents/*.md` must be linked from AGENTS.md or the index, in both directions |
| "It is short on purpose" | Byte ceiling on `AGENTS.md` (9,953) and `CLAUDE.md` (3,098). Lower only |
| The 27-row table and the 17 pitfall one-liners | Both live in `AGENTS-FULL.md`; AGENTS.md keeps the pointer, and two tests fail if either block grows back |
| §6 pitfall, "pin `test.include`" | The pinned literal is asserted in `vite.config.ts` |

The test reads the enforcement table out of `docs/agents/AGENTS-FULL.md`, which is
where it now lives. The budget is measured after CRLF normalisation, because a
Windows clone checks the same file out with CRLF.

The cuts are guarded, not only made. The two pointer tests fail when the table or
the pitfall list returns to `AGENTS.md`, and the ceiling sits on the new byte
count, so a re-added paragraph fails the build instead of quietly costing every
future session.

## 4. What was deleted

| File | Change | Bytes |
| --- | --- | --- |
| `AGENTS.md` | The enforcement table and 17 pitfall one-liners moved behind the `AGENTS-FULL` pointer; the `vite` include pitfall deleted; §2.20 and 2 rows corrected | −3,228 |
| `CLAUDE.md` | 4 rules deleted, all duplicates of `AGENTS.md` §2 | −124 |
| `CONTRIBUTING.md` | The wrong CSS instruction replaced with the enforced one | +255 |
| `docs/MODULE-MAP.md` | Dated `wc -l` snapshot deleted. It rotted and decided nothing | −84 |

`CONTRIBUTING.md` was the only *harmful* text found. It told a contributor to put
CSS rules in `src/styles.css`, which `npm run check:css` refuses. An agent that
trusted it would write a failing change and then read the failure as a puzzle.

## 5. What survived, and why

Kept because no artifact can decide them and each is one line: push needs the
user (§2.1), stay local until the batch is done (§2.11), claim work before you
start it (§2.4, §2.19), compare prior art and respect licences (§2.18), promote
once per batch with a tag (§2.17), work in your own clone (§2.16).

The `CLAUDE.md` role table stays. It is a routing decision, not a fact about code.

The 17 one-line pitfalls moved to `docs/agents/AGENTS-FULL.md` §6, which already
held a longer entry for each one. The root copy was a second copy of text no test
read, paid for by every session. The pointer stays; the list does not.

## 6. Ablation eval

**Pre-registered prune rule, written before any measurement:** drop the larger
text set unless its median rubric score beats the smaller set by at least 2
points, with no stress test regressed.

**What ran.** The mechanical half: rule-to-artifact coverage, doc reachability,
and a mutation test of every new check. Ten deliberate regressions were
introduced one at a time. All ten fail the build. Three failed to the first draft
of the gate and widened it: the parser read only `| §2.` rows, so it missed a dead
path in the §6 row; the reachability scan read absolute paths only, so it missed a
relative link in `docs/README.md`; and an early probe of the LF check removed one
of two duplicate pin lines, which passed. That probe found the duplicate.

**What did not run, and why.** The 3 × 3 blinded ablation needs nine isolated
sessions whose only difference is the text under test, plus a separate judge
model. This session has one agent and no second model. It cannot swap its own
instructions between replicates, and it cannot grade its own diffs blind. So the
rubric half of the request is **not** done. A score here would be invented
data.

**How to run it.** One harness, then the numbers are real:

1. Three clean commits off the same base. They differ only in `AGENTS.md`,
   `CLAUDE.md`, `docs/agents/` and `.agents/skills/`. Commit A is current text.
   Commit B keeps only the domain docs. Commit C keeps a 20-line root file and
   zero skills.
2. Two tasks with objective rubrics: fix a seeded `engine.ts` rounding bug
   (rubric: the failing test passes, no other test changes), and add a table to a
   page (rubric: `verify` passes, `check:css` passes, no new `eslint-baseline`
   rows).
3. Three fresh sessions per condition, on a clean checkout, with tool-call
   logging on.
4. Strip `branch`, `SHA` and any status note from the diffs. Grade with a second
   model against the rubric. Compare medians per condition.
5. Apply the rule above to the median table.

Until then the only empirical claim this audit makes is §3 and §4: ten
regressions are caught by code.

**What the numbers say.** An earlier pass of this audit moved 15 bytes and called
that the result. The text it cut was short, not redundant. The blocks that were
long are the ones worth moving: the 27-row enforcement table and the pitfall
list. With both behind the pointer, the always-loaded pair is 13,051 bytes,
3,393 fewer than the 16,444 measured at the start. `AGENTS-FULL.md` grew by 567
bytes, and an agent reads it only when a rule needs its full text.

## 7. Never opened

Measured by reference search across every tracked text file.

| File | Bytes | Referrers | Verdict |
| --- | --- | --- | --- |
| `docs/SUGGESTION-ENGINE-DEEP-DIVE.md` | 42,001 | 0 | Orphan spec. Nothing links it. **Left in place** — deleting product research is the user's call, not a lint's |
| `.agents/skills/impeccable/reference/degraded/asset-producer.md` | 7,458 | 0 | Vendored. Hash-locked to upstream. Do not prune |
| `.agents/skills/impeccable/reference/degraded/manual-edit-applier.md` | 7,196 | 0 | Same |
| `docs/agents/orchestration-templates.md` | 3,961 | index only | Was reachable from `docs/README.md` alone, so no worker ever saw the report format it defines. **Fixed:** `CLAUDE.md` now points at it, and the test enforces reachability |

### Rejected: the whole-tree LF pin

A `* text=auto eol=lf` line in `.gitattributes` was drafted to retire the CRLF
rule. It was withdrawn: the line changes the checkout of every file in every
clone, so it needs its own review. `CLAUDE.md` rule 7 stays until that review
lands.

## 8. Standing recommendations

1. Do not raise a byte ceiling to fit a paragraph. Cut a rule that a test now
   enforces. That is the whole mechanism.
2. Do not write a rule for a failure that recurs. Write the check. The next
   recurrence after this audit must land in `tests/`, not in `AGENTS.md`.
3. Before adding to `.agents/skills/`, read the 448 KB of vendored `impeccable`
   reference. It is loaded only on invoke, so it costs nothing at rest. It costs
   a lot when invoked. Prefer a 40-line project skill for a project task.
