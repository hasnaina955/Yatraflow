#!/usr/bin/env node
// The ESLint ratchet (AGENTS.md §2 rule 14).
//
// `npm run lint` is the repo's real check, but it reports 148 errors today,
// so wiring it into `verify` would block every push until they are all fixed.
// This script makes the count a CEILING instead of a gate: lint runs, its
// output is compared to a committed baseline, and the build fails only when
// the numbers got WORSE. Fixing errors lowers the ceiling in the same commit,
// so the debt can only shrink.
//
// Usage:
//   npm run lint:ratchet          check (fails if the count rose)
//   npm run lint:ratchet -- --check-baseline   check for an exact match in verify and CI
//   npm run lint:ratchet -- --update   rewrite the baseline to current counts
//
// Test seams, read by tests/lint-ratchet.test.ts. A normal run sets none of them.
//   LINT_RATCHET_REPORT=<file>       replay a saved `eslint -f json` report, no eslint run
//   LINT_RATCHET_SAVE_REPORT=<file>  save the raw report that this run produced
//   LINT_RATCHET_BASELINE=<file>     read or write this baseline, not eslint-baseline.json
//
// The baseline is per-rule AND per-file, so a new file with one error is still
// caught even when the total falls elsewhere.

import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE = process.env.LINT_RATCHET_BASELINE || path.join(ROOT, 'eslint-baseline.json')

const update = process.argv.includes('--update')
const exact = process.argv.includes('--check-baseline')

// The parsed eslint report. main() sets it; tally and totals read it.
let report

/** { "<relative path>": { "<ruleId>": count } } */
//
// Codacy flags the bracket assignments below as "Generic Object Injection Sink"
// (PR #577: lines 64, 66, 106, 108). They are false positives and this is the
// reasoning, so the next session does not re-open it: `id` is an ESLint rule
// id from our own `eslint src` report, `rel` is a path on disk, and both keys
// are written into a plain object that is never used as a lookup on
// untrusted input. There is no attacker-controlled key here — the tool reads
// its own linter's output.
function tally() {
  const out = {}
  for (const file of report) {
    if (!file.errorCount && !file.warningCount) continue
    const rel = path.relative(ROOT, file.filePath).replace(/\\/g, '/')
    const rules = {}
    for (const m of file.messages) {
      const id = m.ruleId ?? '(parse)'
      rules[id] = (rules[id] ?? 0) + 1
    }
    if (Object.keys(rules).length) out[rel] = rules
  }
  return out
}

function totals(counts) {
  let errors = 0
  let warnings = 0
  for (const m of report) {
    errors += m.errorCount
    warnings += m.warningCount
  }
  return { errors, warnings, files: Object.keys(counts).length }
}

function main() {
  // The full gate must compare a live scan with the committed baseline.
  if (exact && (update || process.env.LINT_RATCHET_REPORT || process.env.LINT_RATCHET_BASELINE || process.env.LINT_RATCHET_SAVE_REPORT)) {
    console.error('--check-baseline requires a live scan and the repository baseline. It cannot update files.')
    return 2
  }
  let raw = ''
  let stderr = ''
  if (process.env.LINT_RATCHET_REPORT) {
    try {
      raw = readFileSync(process.env.LINT_RATCHET_REPORT, 'utf8')
    } catch (err) {
      console.error(`cannot read LINT_RATCHET_REPORT: ${err.message}`)
      return 2
    }
  } else {
    // eslint exits 1 when it finds problems, and its JSON report is on stdout.
    // `execFileSync` throws on that exit and (on Windows) hands back an empty
    // stdout, so spawnSync is the reliable way to get the report either way.
    // Resolve eslint's bin directly: going through `npx` with `shell: true` makes
    // Node warn about unescaped args.
    const run = spawnSync(process.execPath, [path.join(ROOT, 'node_modules', 'eslint', 'bin', 'eslint.js'), 'src', '-f', 'json'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
    if (run.status !== 0 && run.status !== 1) {
      console.error('ESLint did not complete.', run.error?.message ?? run.stderr ?? run.signal)
      return 2
    }
    raw = run.stdout ?? ''
    stderr = run.stderr ?? ''
    if (process.env.LINT_RATCHET_SAVE_REPORT) writeFileSync(process.env.LINT_RATCHET_SAVE_REPORT, raw, 'utf8')
  }

  if (!raw.trim()) {
    console.error('eslint produced no report.')
    if (stderr.trim()) console.error(stderr.trim())
    return 2
  }

  try {
    report = JSON.parse(raw)
  } catch {
    console.error('eslint report was not JSON. First 400 characters:')
    console.error(raw.slice(0, 400))
    return 2
  }

  const current = tally()
  const t = totals(current)

  const baselineText = () => JSON.stringify({
    generatedBy: 'npm run lint:ratchet -- --update', errors: t.errors, warnings: t.warnings, files: current,
  }, null, 2) + '\n'

  if (update) {
    writeFileSync(BASELINE, baselineText(), 'utf8')
    console.log(`baseline updated: ${t.errors} errors, ${t.warnings} warnings, ${t.files} files`)
    return 0
  }

  let base
  let committed
  try {
    committed = readFileSync(BASELINE, 'utf8')
    base = JSON.parse(committed)
  } catch {
    console.error('No eslint-baseline.json. Create one with:')
    console.error('  npm run lint:ratchet -- --update')
    return 2
  }

  // Compare per rule, per file. A rule that grew in any file is a regression.
  const regressions = []
  for (const [file, rules] of Object.entries(current)) {
    const was = base.files?.[file] ?? {}
    for (const [rule, n] of Object.entries(rules)) {
      const before = was[rule] ?? 0
      if (n > before) regressions.push({ file, rule, before, now: n })
    }
  }

  const dErrors = t.errors - (base.errors ?? 0)
  const dWarnings = t.warnings - (base.warnings ?? 0)

  console.log(`eslint: ${t.errors} errors, ${t.warnings} warnings, ${t.files} files`)
  console.log(`baseline: ${base.errors} errors, ${base.warnings} warnings`)

  if (regressions.length) {
    console.error(`\n${regressions.length} regression(s):\n`)
    for (const r of regressions) {
      console.error(`  ${r.file}  ${r.rule}  ${r.before} -> ${r.now}`)
    }
    console.error('\nFix these, or add an eslint-disable with a reason.')
    console.error('Do not raise the baseline to make a gate green.')
    return 1
  }

  if (exact && committed !== baselineText()) {
    console.error('The ESLint baseline differs from the current report. Review the changes before you update it.')
    return 1
  }

  if (dErrors < 0 || dWarnings < 0) {
    console.log(`\nratchet: ${-dErrors} errors and ${-dWarnings} warnings fixed.`)
    console.log('Run: npm run lint:ratchet -- --update')
  }
  return 0
}

// exitCode, not process.exit: the report above must reach the terminal, and a
// direct exit can drop queued output on Windows (#656).
process.exitCode = main()
