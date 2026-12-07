// ============ Agent instructions: the text must earn its context window ============
//
// AGENTS.md is loaded into every session before the agent reads a line of code,
// so every byte in it is spent on every task. Nothing in the gate read it, so it
// could only rot: a rule with no enforcement row, a renamed script, a doc nothing
// links to, a budget outgrown one paragraph at a time. Read
// docs/agents/TEXT-AUDIT.md for the reasoning and the measurements.
//
// The checks, all mechanical:
//   1. Every §2 rule has a row in the enforcement table, which lives in
//      docs/agents/AGENTS-FULL.md behind a pointer from AGENTS.md.
//   2. Every row names a gate that can fail, or admits that a human decides.
//   3. Every `npm run <script>` the docs name is a package.json key.
//   4. Every path a row names exists.
//   5. Every docs/agents/*.md file is linked from AGENTS.md or the docs index.
//   6. AGENTS.md and CLAUDE.md stay under a byte ceiling that only goes down.
//   7. The pruned table and pitfall blocks stay behind the pointer.
//   8. `vite.config.ts` pins `test.include`.
//
// When a rule stops being true, delete the rule. When you add one, add its row
// and its gate in the same commit. Do not raise a cap to fit a paragraph.
import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'

const read = (rel: string) =>
  readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const exists = (rel: string) => existsSync(new URL(`../${rel}`, import.meta.url))

const agents = read('AGENTS.md')
const claude = read('CLAUDE.md')
const full = read('docs/agents/AGENTS-FULL.md')
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
const ci = read('.github/workflows/ci.yml')
const verify = pkg.scripts.verify ?? ''

/** Docs an agent may be pointed at. Listed, not globbed: a new doc that is not
 *  here does not get its commands checked, and the reachability test below
 *  still needs a link from somewhere. */
const INSTRUCTION_DOCS = [
  'AGENTS.md',
  'CLAUDE.md',
  'CONTRIBUTING.md',
  'CODING_STANDARDS.md',
  'docs/README.md',
  'docs/agents/AGENTS-FULL.md',
  'docs/AGENTS-VERIFICATION.md',
]

// ---- 1 & 2 & 4: the §2 rules and their enforcement table ------------------

/** The §2 rule numbers, in sequence, read from the always-loaded file. */
function ruleNumbers(): number[] {
  const start = agents.indexOf('## 2. Workflow rules')
  const end = agents.indexOf('### What enforces each rule')
  expect(start, 'AGENTS.md must keep its §2 section').toBeGreaterThan(-1)
  expect(end, 'AGENTS.md must keep the enforcement pointer').toBeGreaterThan(start)
  return [...agents.slice(start, end).matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))
}

interface Row {
  line: string
  /** Every rule number the row claims to cover. */
  covers: number[]
  /** Backticked artifacts, in source order. */
  artifacts: string[]
}

/** Every row of the table, whether or not it names a §2 rule. The table also
 *  covers the gate, the conventions and the roadmap, and those rows rot the
 *  same way — a first version of this file read only `| §2.` rows and missed a
 *  dead `tests/` path in the §6 row. */
function enforcementRows(): Row[] {
  const start = full.indexOf('### What enforces each rule')
  const end = full.indexOf('\n## 3.', start)
  expect(start, 'AGENTS-FULL.md must keep the enforcement table').toBeGreaterThan(-1)
  expect(end, 'the enforcement table must end at §3').toBeGreaterThan(start)
  const body = full.slice(start, end)
  const rows: Row[] = []
  for (const line of body.split('\n')) {
    if (!line.startsWith('| ')) continue
    if (/^\|\s*(?:Rule|-+)\s*\|/.test(line)) continue // header and separator
    const m = line.match(/^\| §2\.(\d+)(?:[–-](\d+))?/)
    const covers: number[] = []
    if (m) {
      const from = Number(m[1])
      const to = m[2] ? Number(m[2]) : from
      for (let n = from; n <= to; n++) covers.push(n)
    }
    rows.push({ line, covers, artifacts: [...line.matchAll(/`([^`]+)`/g)].map((x) => x[1]) })
  }
  return rows
}

/** Can this backticked token actually fail a build? */
function isGateReachable(token: string): boolean {
  // A test file: `npm test` runs `tests/**/*.test.ts`.
  if (/^tests\/[^/]+\.test\.ts$/.test(token)) return exists(token)
  // A workflow file gates by existing and running.
  if (token.startsWith('.github/workflows/')) return exists(token)
  // `npm run <script>` — wired into verify or a CI job.
  const run = token.match(/^npm run ([\w:-]+)$/)
  if (run) return scriptInGate(run[1])
  // A bare script name, as some rows write it.
  if (/^[a-z][\w:-]*$/.test(token) && token in pkg.scripts) return scriptInGate(token)
  return false
}

function scriptInGate(name: string): boolean {
  if (!(name in pkg.scripts)) return false
  const wired = verify.includes(name) || ci.includes(`npm run ${name}`)
  return wired
}

describe('AGENTS-FULL.md §2 — every rule is covered by the enforcement table', () => {
  it('numbers its rules consecutively from 1', () => {
    const numbers = ruleNumbers()
    expect(numbers.length, 'AGENTS.md §2 has no numbered rules').toBeGreaterThan(15)
    // A gap or a repeat means a rule was renumbered in one place only, which
    // silently re-points every "Full text: §2.N" pointer in the file.
    expect(numbers).toEqual(numbers.map((_, i) => i + 1))
  })

  it('gives every rule a row, so no rule is silently a judgment call', () => {
    const covered = new Set(enforcementRows().flatMap((r) => r.covers))
    const missing = ruleNumbers().filter((n) => !covered.has(n))
    expect(
      missing,
      `AGENTS.md §2 rules with no enforcement row: ${missing.join(', ')}. ` +
        'Add a row — "Judgment (who)" is a valid answer. A rule with no row is ' +
        'one the table promises is a judgment call, without saying so.',
    ).toEqual([])
  })

  it('does not point a row at a rule that does not exist', () => {
    // Catches the reverse rot: a rule deleted, its row left behind claiming
    // coverage of a number nobody reads any more.
    const numbers = new Set(ruleNumbers())
    const extra = enforcementRows()
      .flatMap((r) => r.covers.map((n) => ({ n, line: r.line })))
      .filter((c) => !numbers.has(c.n))
    expect(extra, 'enforcement rows name rules that no longer exist').toEqual([])
  })

  it('reads the whole table, not just its §2 rows', () => {
    // A guard on the guard: reading only `| §2.` rows silently skips the gate,
    // conventions and roadmap rows. Assert the table was read whole.
    const rows = enforcementRows()
    expect(rows.length, 'the enforcement table parsed as nearly empty').toBeGreaterThan(20)
    expect(
      rows.some((r) => r.covers.length === 0),
      'no non-§2 row was read — the parser is back to §2 only',
    ).toBe(true)
  })

  it('names a gate that can actually fail, or says a human decides', () => {
    const DECIDED_BY_HUMAN = /Judgment|Manual|Review/i
    const offenders = enforcementRows()
      .filter((row) => !DECIDED_BY_HUMAN.test(row.line))
      .filter((row) => !row.artifacts.some(isGateReachable))
      .map((row) => row.line.trim())
    expect(
      offenders,
      'These rows claim enforcement but name nothing that can fail a build. ' +
        'Wire the artifact into verify/CI, or write "Judgment (who)":',
    ).toEqual([])
  })

  it('points only at paths that exist', () => {
    const missing: string[] = []
    for (const { artifacts } of enforcementRows()) {
      for (const token of artifacts) {
        // Only path-shaped tokens: a slash and a known file extension.
        if (!token.includes('/') || !/\.(?:ts|yml|json|sql|md|mjs)$/.test(token)) continue
        if (!exists(token)) missing.push(token)
      }
    }
    expect(missing, 'enforcement rows name files that are gone').toEqual([])
  })
})

// ---- the two blocks that moved behind the pointer ------------------------

describe('AGENTS.md — the pruned blocks stay behind the full manual', () => {
  it('points at the enforcement table instead of carrying it', () => {
    // The table is the gate for one rule at a time. Every session paid for all
    // of it, and no check read it. The pointer keeps it one lookup away.
    expect(agents, 'AGENTS.md lost its pointer to the enforcement table').toContain(
      'AGENTS-FULL.md §2',
    )
    expect(agents, 'AGENTS.md carries the enforcement table again').not.toContain(
      '| Gate, or who decides |',
    )
  })

  it('points at the pitfalls instead of repeating them one by one', () => {
    expect(agents, 'AGENTS.md lost its pointer to the pitfalls').toContain(
      'Pitfalls, one line each. Full text: docs/agents/AGENTS-FULL.md §6.',
    )
    expect(agents, 'the pitfall one-liners grew back').not.toContain('**Recovery paths.**')
  })
})

// ---- 3: every command the docs tell an agent to run exists ---------------

describe('instruction docs — every npm script they name exists', () => {
  it('names only real package.json scripts', () => {
    const bad: string[] = []
    for (const doc of INSTRUCTION_DOCS) {
      for (const m of read(doc).matchAll(/npm run ([\w:-]+)/g)) {
        if (!(m[1] in pkg.scripts)) bad.push(`${doc}: npm run ${m[1]}`)
      }
    }
    expect(bad, 'docs name scripts that package.json does not define').toEqual([])
  })

  it('keeps the gate composed of scripts that exist', () => {
    const bad: string[] = []
    for (const m of verify.matchAll(/npm run ([\w:-]+)/g)) {
      if (!(m[1] in pkg.scripts)) bad.push(m[1])
    }
    expect(bad, '`verify` calls scripts that package.json does not define').toEqual([])
  })
})

// ---- 5: reachability -----------------------------------------------------

/** The docs/agents/*.md files the instruction path links. AGENTS.md writes the
 *  path from the repo root; docs/README.md writes it relative to docs/. Both
 *  must resolve, or a rename leaves a link that reads as reachability while it
 *  opens nothing. */
function linkedAgentDocs(): Set<string> {
  const sources = [
    { file: 'AGENTS.md', base: '' },
    { file: 'docs/README.md', base: 'docs/' },
  ]
  const linked = new Set<string>()
  for (const { file, base } of sources) {
    for (const m of read(file).matchAll(/\]\(([^)#\s]+\.md)\)/g)) {
      const resolved = base + m[1]
      if (resolved.startsWith('docs/agents/')) linked.add(resolved)
    }
  }
  return linked
}

describe('docs/agents — nothing is written that no agent will open', () => {
  it('links every agent doc from AGENTS.md or the docs index', () => {
    const linked = linkedAgentDocs()
    // Proves the extraction found something, so a link-syntax change cannot
    // make this pass vacuously.
    expect(linked.size, 'no docs/agents/*.md links found by either entry point').toBeGreaterThan(3)
    const missing = [...linked].filter((t) => !exists(t))
    expect(missing, 'AGENTS.md or docs/README.md links a missing agent doc').toEqual([])
  })

  it('keeps one agent-discoverable doc per file under docs/agents', () => {
    // Inverse of the check above, for the doc that is written but never linked:
    // the docs that exist must not outgrow the docs the entry points reach. A
    // new doc adds its link in the same commit it lands.
    const linked = linkedAgentDocs()
    const present = readdirSync(new URL('../docs/agents/', import.meta.url))
      .filter((n) => n.endsWith('.md'))
      .map((n) => `docs/agents/${n}`)
    expect(
      present.filter((p) => !linked.has(p)),
      'docs/agents/*.md that nothing in the instruction path links',
    ).toEqual([])
  })
})

// ---- 6: budget ------------------------------------------------------------

/** Byte ceilings. Lower them when you cut. Never raise one to fit new prose:
 *  the point of the cap is that a new paragraph must displace an old one. */
const BUDGET = {
  'AGENTS.md': 9_925,
  'CLAUDE.md': 3_098,
}

describe('root instructions — the context window is a budget, not a dump', () => {
  it.each(Object.entries(BUDGET))('%s stays under its byte ceiling', (file, cap) => {
    // Measured after CRLF normalisation. A Windows clone checks these files out
    // with CRLF, so statSync would read one extra byte per line and fail a file
    // that is correct in the index. `read()` normalises before counting.
    const size = Buffer.byteLength(read(file), 'utf8')
    expect(
      size,
      `${file} is ${size} bytes, over its ${cap}-byte ceiling. Cut a rule that ` +
        'a test now enforces, or lower the ceiling with the cut.',
    ).toBeLessThanOrEqual(cap)
  })

  it('does not restate AGENTS.md §2 rules in CLAUDE.md', () => {
    // CLAUDE.md is a routing file. A workflow rule repeated there goes stale in
    // one copy only, and the reader cannot tell which one is current.
    expect(claude).toContain('AGENTS.md')
    const duplicated = [
      'Never push to `main`', // §2.1
      'editor primitives only', // §2.9
      'Simplified Technical English', // §2.13
    ].filter((phrase) => claude.includes(phrase))
    expect(duplicated, 'CLAUDE.md repeats rules that live in AGENTS.md §2').toEqual([])
  })
})

// ---- 8: the test suite is configuration, not prose -----------------------

describe('the test suite is configuration, not prose', () => {
  it('pins the vitest include list', () => {
    // The pitfall this replaces: vitest's default glob swept in tests from
    // directories the repo had already abandoned, so a run reported failures on
    // code nobody had touched. The list must stay explicit.
    const vite = read('vite.config.ts')
    expect(vite, 'vite.config.ts must pin test.include').toMatch(
      /include:\s*\[\s*'tests\/\*\*\/\*\.test\.ts'\s*,\s*'scripts\/\*\*\/\*\.test\.ts'\s*\]/,
    )
  })
})
