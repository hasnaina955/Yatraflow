// The lint ratchet (AGENTS.md §2 rule 14) is a guardrail, so it gets pinned.
// A ratchet that stops catching a regression is worse than no ratchet: it
// reports green while the count climbs.
//
// These tests run the real script. They do not re-implement its comparison,
// because a copy of that logic here could pass while the script fails.
//
// The full gate checks the real tree and the exact baseline in one pass.
// Exercise the CLI on a small source tree here. The other cases replay reports.
import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = path.join(ROOT, 'scripts', 'lint-ratchet.mjs')
const BASELINE = path.join(ROOT, 'eslint-baseline.json')
// A replayed case is one node process, far under this budget.
const CASE_MS = 20_000

type Seam = 'LINT_RATCHET_REPORT' | 'LINT_RATCHET_SAVE_REPORT' | 'LINT_RATCHET_BASELINE'

function ratchet(args: string[] = [], seams: Partial<Record<Seam, string>> = {}, script = SCRIPT): SpawnSyncReturns<string> {
  const env: NodeJS.ProcessEnv = { ...process.env }
  // An inherited seam would replace the real ESLint run, so drop them all first.
  for (const key of Object.keys(env)) {
    if (key.startsWith('LINT_RATCHET_')) delete env[key]
  }
  return spawnSync(process.execPath, [script, ...args], {
    cwd: path.dirname(path.dirname(script)),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...env, ...seams },
  })
}

// Scratch files for the replayed cases. The directory is removed after the file.
const workDir = mkdtempSync(path.join(tmpdir(), 'lint-ratchet-'))
afterAll(() => {
  rmSync(workDir, { recursive: true, force: true })
})

let scratchCount = 0
function scratch(text: string, name = `scratch-${++scratchCount}.json`): string {
  const file = path.join(workDir, name)
  writeFileSync(file, text, 'utf8')
  return file
}

// One eslint result entry, in the shape `eslint -f json` writes. Every message
// is an error, and `ruleIds` holds one rule id per message.
function lintFile(rel: string, ruleIds: string[]) {
  return {
    filePath: path.join(ROOT, rel),
    messages: ruleIds.map(ruleId => ({ ruleId, severity: 2 })),
    errorCount: ruleIds.length,
    warningCount: 0,
  }
}

// A baseline file in the committed format. `files` maps a path to rule counts.
function baselineFile(files: Record<string, Record<string, number>>): string {
  let errors = 0
  for (const rules of Object.values(files)) {
    for (const n of Object.values(rules)) errors += n
  }
  const text = JSON.stringify({ generatedBy: 'npm run lint:ratchet -- --update', errors, warnings: 0, files }, null, 2) + '\n'
  return scratch(text)
}

// Runs the check against a replayed report and a fixture baseline.
function check(report: unknown[], baselinePath: string, args: string[] = []): SpawnSyncReturns<string> {
  return ratchet(args, {
    LINT_RATCHET_REPORT: scratch(JSON.stringify(report)),
    LINT_RATCHET_BASELINE: baselinePath,
  })
}

const output = (r: SpawnSyncReturns<string>) => r.stdout + r.stderr

describe('lint ratchet with real ESLint on a small tree', () => {
  const script = path.join(workDir, 'scripts', 'lint-ratchet.mjs')
  const baseline = path.join(workDir, 'eslint-baseline.json')
  const file = path.join(workDir, 'src', 'probe.js')
  const exact = () => ratchet(['--check-baseline'], {}, script)
  const expected = readFileSync(baselineFile({ 'src/probe.js': { 'no-unused-vars': 1 } }), 'utf8')

  beforeAll(() => {
    mkdirSync(path.dirname(script))
    copyFileSync(SCRIPT, script)
    const bin = path.join(workDir, 'node_modules', 'eslint', 'bin')
    mkdirSync(bin, { recursive: true })
    const eslint = path.join(ROOT, 'node_modules', 'eslint', 'bin', 'eslint.js')
    writeFileSync(path.join(bin, 'eslint.js'), 'require(' + JSON.stringify(eslint) + ')\n')
    writeFileSync(path.join(workDir, 'eslint.config.mjs'), "export default [{ rules: { 'no-unused-vars': 'error' } }]\n")
    mkdirSync(path.dirname(file))
    writeFileSync(baseline, expected)
  })

  it('accepts the exact baseline and never rewrites it', () => {
    writeFileSync(file, 'const unused = 1\n')
    const result = exact()
    expect(result.status, output(result)).toBe(0)
    expect(result.stdout).toContain('eslint: 1 errors')
    expect(readFileSync(baseline, 'utf8')).toBe(expected)
  }, CASE_MS)

  it('still reports the file and rule when a count grows', () => {
    writeFileSync(file, 'const one = 1, two = 2\n')
    const result = exact()
    expect(result.status, output(result)).toBe(1)
    expect(result.stderr).toContain('src/probe.js  no-unused-vars  1 -> 2')
  }, CASE_MS)

  it('rejects a stale baseline even when counts fall', () => {
    writeFileSync(file, 'export const one = 1\n')
    const result = exact()
    expect(result.status, output(result)).toBe(1)
    expect(result.stderr).toContain('baseline differs')
  }, CASE_MS)

  it('checks formatting as well as counts and shares the update format', () => {
    writeFileSync(file, 'const unused = 1\n')
    writeFileSync(baseline, expected.trimEnd())
    try {
      expect(exact().status).toBe(1)
      const result = ratchet(['--update'], {}, script)
      expect(result.status, output(result)).toBe(0)
      expect(readFileSync(baseline, 'utf8')).toBe(expected)
    } finally {
      writeFileSync(baseline, expected)
    }
  }, CASE_MS)

  it('refuses a replay, substitute baseline or update during the full gate', () => {
    const args = ['--check-baseline']
    expect(ratchet(args, { LINT_RATCHET_REPORT: scratch('[]') }, script).status).toBe(2)
    expect(ratchet(args, { LINT_RATCHET_BASELINE: baseline }, script).status).toBe(2)
    expect(ratchet(args, { LINT_RATCHET_SAVE_REPORT: baseline }, script).status).toBe(2)
    expect(ratchet([...args, '--update'], {}, script).status).toBe(2)
    expect(readFileSync(baseline, 'utf8')).toBe(expected)
  }, CASE_MS)
})

describe('lint ratchet comparison, on replayed reports (no eslint run)', () => {
  it('fails when a file gains an error, and names the file and the rule', () => {
    const r = check([lintFile('src/a.ts', ['no-unused-vars', 'no-unused-vars'])], baselineFile({ 'src/a.ts': { 'no-unused-vars': 1 } }))
    expect(r.status).toBe(1)
    expect(output(r)).toContain('src/a.ts  no-unused-vars  1 -> 2')
  }, CASE_MS)

  it('fails when a new file adds an error, even though the total falls elsewhere', () => {
    // The total drops from 2 to 1, but src/new.ts is a new error in a new file.
    const r = check([lintFile('src/new.ts', ['no-explicit-any'])], baselineFile({ 'src/a.ts': { 'no-unused-vars': 2 } }))
    expect(r.status).toBe(1)
    expect(output(r)).toContain('src/new.ts  no-explicit-any  0 -> 1')
  }, CASE_MS)

  it('fails when one rule grows while the total holds still', () => {
    const r = check([lintFile('src/a.ts', ['no-explicit-any'])], baselineFile({ 'src/a.ts': { 'no-unused-vars': 1 } }))
    expect(r.status).toBe(1)
    expect(output(r)).toContain('src/a.ts  no-explicit-any  0 -> 1')
  }, CASE_MS)

  it('passes when a count falls, and says how to lower the baseline', () => {
    const r = check([lintFile('src/a.ts', ['no-unused-vars'])], baselineFile({ 'src/a.ts': { 'no-unused-vars': 2 } }))
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('ratchet: 1 errors and 0 warnings fixed.')
    expect(r.stdout).toContain('Run: npm run lint:ratchet -- --update')
  }, CASE_MS)

  it('--update writes the baseline it is given, and leaves the committed one alone', () => {
    const committed = readFileSync(BASELINE, 'utf8')
    const target = path.join(workDir, 'update-target.json')
    const r = check([lintFile('src/a.ts', ['no-unused-vars'])], target, ['--update'])
    expect(r.status, output(r)).toBe(0)
    expect(r.stdout).toContain('baseline updated: 1 errors, 0 warnings, 1 files')
    const expected = JSON.stringify({ generatedBy: 'npm run lint:ratchet -- --update', errors: 1, warnings: 0, files: { 'src/a.ts': { 'no-unused-vars': 1 } } }, null, 2) + '\n'
    expect(readFileSync(target, 'utf8')).toBe(expected)
    expect(readFileSync(BASELINE, 'utf8')).toBe(committed)
  }, CASE_MS)

  it('fails closed when the report is not JSON', () => {
    const r = ratchet([], { LINT_RATCHET_REPORT: scratch('eslint crashed here') })
    expect(r.status).toBe(2)
    expect(output(r)).toContain('eslint report was not JSON')
  }, CASE_MS)

  it('fails closed when the report is empty', () => {
    const r = ratchet([], { LINT_RATCHET_REPORT: scratch('') })
    expect(r.status).toBe(2)
    expect(output(r)).toContain('eslint produced no report.')
  }, CASE_MS)

  it('fails closed when the baseline is missing', () => {
    const r = check([lintFile('src/a.ts', ['no-unused-vars'])], path.join(workDir, 'no-such-baseline.json'))
    expect(r.status).toBe(2)
    expect(output(r)).toContain('No eslint-baseline.json')
  }, CASE_MS)
})

describe('lint ratchet baseline file', () => {
  it('the baseline records its own totals', () => {
    const base = JSON.parse(readFileSync(BASELINE, 'utf8'))
    expect(typeof base.errors).toBe('number')
    expect(typeof base.warnings).toBe('number')
    expect(base.errors).toBeGreaterThan(0)
  })
})
