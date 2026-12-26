// CI workflow contract: the verification gate must run on the branches that
// feature work actually integrates through. Static source check — no browser.
//
// Why this exists: `ci.yml`'s `pull_request` trigger listed only `main`, which
// made `test` — the branch every feature reaches through a PR — the one
// destination where a green check list proved nothing. A PR into `test` ran
// Codacy and Vercel and no "Verify" job at all, and the gate only fired once the
// merge pushed to `test`, after the point where a red tree could still be
// refused. It was found on 2026-09-14 (PR #105) and documented in AGENTS.md
// §3.1, but prose is not a gate: nothing failed while the trigger was wrong, so
// the gap outlived the entry that described it. This test is that missing
// failure — an edit that drops a shared branch from the trigger, or that stops
// running the gate, now fails the build instead of silently weakening every
// future merge.
import { describe, it, expect } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
const packageJson = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { scripts?: Record<string, string> }

const GATE_JOBS = ['types', 'lint', 'tests', 'build']

/** The body of one trigger under `on:`. Triggers are indented two spaces and
 *  their own keys four, so the block ends at the next line indented two spaces
 *  or fewer — the next trigger, or a new top-level key. Without that stop the
 *  `pull_request` block would run on into `push:` and could report `push`'s
 *  branch list as its own. */
function triggerBlock(name: string): string {
  const lines = workflow.split(/\r?\n/)
  // Matched by trimmed equality rather than by a RegExp assembled from the
  // name. The name is one of this file's own literals either way, but a pattern
  // built from a variable is a static-analysis finding for no benefit here — and
  // the exact match is stricter than the pattern was, since it cannot drift into
  // a longer key that merely starts with the trigger's name.
  const start = lines.findIndex((line) => line.trim() === name + ':')
  if (start === -1) return ''
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => /^(?: {0,2}\S)/.test(line) && !/^\s*#/.test(line))
  return (end === -1 ? rest : rest.slice(0, end)).join('\n')
}

/** Branch globs declared under a trigger. Quotes stripped so `'redesign/**'`
 *  and `redesign/**` compare equal. */
function branchesOf(name: string): string[] {
  const match = triggerBlock(name).match(/^\s*branches:\s*\[([^\]]*)\]/m)
  if (!match) return []
  return match[1]
    .split(',')
    .map((branch) => branch.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
}

describe('ci.yml — the gate reaches the branches work integrates through', () => {
  it('runs on pull requests into test, not just main', () => {
    // The regression this file exists for: `test` was absent, so a PR there was
    // unverified while looking checked.
    expect(branchesOf('pull_request')).toContain('test')
  })

  it('keeps running on pull requests into main', () => {
    expect(branchesOf('pull_request')).toContain('main')
  })

  it('keeps the push coverage for main, test and redesign/**', () => {
    const push = branchesOf('push')
    expect(push).toContain('main')
    expect(push).toContain('test')
    expect(push).toContain('redesign/**')
  })

  it('declares both a PR trigger and a push trigger', () => {
    // A trigger renamed to an event the workflow no longer receives would leave
    // `triggerBlock` empty and `branchesOf` returning [], making the assertions
    // above pass vacuously.
    expect(triggerBlock('pull_request')).not.toBe('')
    expect(triggerBlock('push')).not.toBe('')
  })

  it('reads each trigger\'s own branch list, not a neighbour\'s', () => {
    // Pins the block boundary itself: `pull_request` is followed immediately by
    // `push`, so a parser that overruns reports `push`'s list as the PR one —
    // and would keep passing even after `test` was removed from the PR trigger.
    expect(branchesOf('pull_request')).not.toContain('redesign/**')
  })

  it('runs the real gate, and package.json still defines it', () => {
    // The local gate stays one command. CI runs its steps as parallel jobs.
    expect(packageJson.scripts?.verify).toBeTruthy()
    for (const job of GATE_JOBS) {
      expect(jobBlock(job)).not.toBe('')
    }
  })

  it('the gate itself runs the lint ratchet', () => {
    // The ratchet is the check that caught a rules-of-hooks crash hiding behind
    // 148 unlinted errors (AGENTS.md §2 rule 14). A ratchet nobody runs is the
    // same defect as an unrun check, so this pins the script name inside
    // `verify` itself.
    expect(verifySteps()).toContain('npm run lint:ratchet -- --check-baseline')
    expect(runCommandsInJob('lint')).toContain('npm run lint:ratchet -- --check-baseline')
  })

  it('gives each gate job its timeout budget', () => {
    expect(timeoutMinutes('types')).toBe(10)
    expect(timeoutMinutes('lint')).toBe(10)
    expect(timeoutMinutes('tests')).toBe(20)
    expect(timeoutMinutes('build')).toBe(30)
    expect(stepBlock('build', 'Detect UI changes')).toContain('timeout-minutes: 5')
    expect(stepBlock('build', 'Build and prerender')).toContain('timeout-minutes: 10')
    expect(stepBlock('build', 'Sample page motion in Chrome')).toContain('timeout-minutes: 15')
    expect(workflow).toMatch(/Lint ratchet/)
  })
})

/** The body of one job under `jobs:`. A job key sits two spaces in. */
function jobBlock(name: string): string {
  const lines = workflow.split(/\r?\n/)
  const start = lines.findIndex((line) => line === `  ${name}:`)
  if (start === -1) return ''
  const rest = lines.slice(start + 1)
  // The block ends at the next key that is two spaces in or less.
  const end = rest.findIndex((line) => /^(?: {0,2}\S)/.test(line) && !/^\s*#/.test(line))
  return (end === -1 ? rest : rest.slice(0, end)).join('\n')
}

function timeoutMinutes(job: string): number {
  const match = /timeout-minutes:\s*(\d+)/.exec(jobBlock(job))
  return match ? Number(match[1]) : Number.NaN
}

function normalizeCommand(command: string): string {
  let value = command.trim().replace(/^npx\s+/, '')
  if (value === 'npm test') {
    value = (packageJson.scripts?.test ?? '').trim().replace(/^npx\s+/, '')
  }
  return value
}

function runCommandsInJob(job: string): string[] {
  // The filter and browser run have their own contracts below.
  const block = job === 'build'
    ? jobBlock(job)
      .replace(stepBlock(job, 'Detect UI changes'), '')
      .replace(stepBlock(job, 'Sample page motion in Chrome'), '')
    : jobBlock(job)
  const lines = block.split(/\r?\n/)
  const commands: string[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^\s+run:\s*(.*)$/.exec(lines[i])
    if (!match) continue
    const value = match[1].trim()
    if (value && !/^[|>][+-]?$/.test(value)) {
      for (const part of value.split(' && ')) {
        if (part.trim()) commands.push(part.trim())
      }
      continue
    }
    const indent = /^\s*/.exec(lines[i])?.[0].length ?? 0
    let j = i + 1
    while (j < lines.length) {
      const line = lines[j]
      if (line.trim() === '') {
        j += 1
        continue
      }
      if ((/^\s*/.exec(line)?.[0].length ?? 0) <= indent) break
      for (const part of line.trim().split(' && ')) {
        if (part.trim()) commands.push(part.trim())
      }
      j += 1
    }
    i = j - 1
  }
  return commands
}

function verifySteps(): string[] {
  return (packageJson.scripts?.verify ?? '')
    .split(' && ')
    .map((step) => normalizeCommand(step))
    .filter(Boolean)
}

function gateCommands(): string[] {
  return GATE_JOBS.flatMap((job) => runCommandsInJob(job))
    .map((command) => normalizeCommand(command))
    .filter((command) => command !== 'npm ci')
}

function uiPaths(): string[] {
  const changes = stepBlock('build', 'Detect UI changes')
  const start = changes.indexOf('UI_PATHS=(')
  if (start === -1) return []
  const end = changes.indexOf(')', start)
  if (end === -1) return []
  const body = changes.slice(start + 'UI_PATHS=('.length, end)
  return [...body.matchAll(/['"]([^'"]+)['"]/g)].map((match) => match[1])
}

function stepBlock(job: string, stepName: string): string {
  const lines = jobBlock(job).split(/\r?\n/)
  const start = lines.findIndex((line) => line.trim() === `- name: ${stepName}`)
  if (start === -1) return ''
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => /^(?: {0,6}- | {0,4}\S)/.test(line) && !/^\s*#/.test(line))
  return (end === -1 ? rest : rest.slice(0, end)).join('\n')
}

function shellScript(job: string, stepName?: string): string {
  const source = stepName ? stepBlock(job, stepName) : jobBlock(job)
  const lines = source.split(/\r?\n/)
  const start = lines.findIndex((line) => /^\s+run:\s*\|/.test(line))
  if (start === -1) return ''
  const indent = /^\s*/.exec(lines[start])?.[0].length ?? 0
  const body: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '') {
      body.push('')
      continue
    }
    if ((/^\s*/.exec(line)?.[0].length ?? 0) <= indent) break
    body.push(line)
  }
  return body.join('\n')
}

describe('ci.yml — only the type check can use a shallow checkout', () => {
  it.each(GATE_JOBS)('%s checks out the history its checks use', (job) => {
    const block = jobBlock(job)
    const from = block.indexOf('- uses: actions/checkout')
    expect(from).toBeGreaterThanOrEqual(0)
    const checkout = block.slice(from).split(/\n {6}- /)[0]
    // Lint and the UI filter read ranges. The STE fixtures need a pinned commit.
    expect(checkout).toMatch(job === 'types' ? /fetch-depth:\s*1\b/ : /fetch-depth:\s*0\b/)
  })

  it('installs once per gate job and builds the application once', () => {
    expect([...workflow.matchAll(/^\s+run: npm ci\s*$/gm)]).toHaveLength(4)
    for (const job of GATE_JOBS) {
      expect(runCommandsInJob(job).filter(cmd => cmd === 'npm ci')).toHaveLength(1)
    }
    expect(workflow.match(/\bvite build\b/g)).toHaveLength(1)
    expect(workflow.match(/\btsc -b(?! --clean)/g)).toHaveLength(1)
    expect(workflow).not.toMatch(/npm run (build|check:motion)\b/)
    expect(workflow).not.toMatch(/^  (changes|motion):/m)
  })
})

describe('ci.yml — the parallel jobs match the verify script', () => {
  it('runs every verify step in one of the gate jobs', () => {
    const expected = new Set(verifySteps())
    const actual = new Set(gateCommands())
    const missing = [...expected].filter((step) => !actual.has(step))
    expect(missing, `verify steps missing from ci.yml: ${missing.join(', ')}`).toEqual([])
  })

  it('runs no gate job step that verify lacks', () => {
    const expected = new Set(verifySteps())
    const actual = new Set(gateCommands())
    const extra = [...actual].filter((step) => !expected.has(step))
    expect(extra, `ci.yml steps missing from verify: ${extra.join(', ')}`).toEqual([])
  })
})

describe('ci.yml — the motion step runs only when UI files change', () => {
  it('selects motion-relevant paths with real git pathspecs', () => {
    const paths = uiPaths()
    expect(paths.length).toBeGreaterThan(0)
    const pathspecs = paths.map((path) => `:(glob)${path}`)
    const repo = mkdtempSync(join(tmpdir(), 'ci-ui-paths-'))
    try {
      const git = (...args: string[]) =>
        execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
      git('init', '--quiet')
      const selected = [
        'src/lib/motion.ts',
        'src/lib/useArrival.ts',
        'src/lib/usePresenceList.ts',
        'src/lib/router.ts',
        'src/lib/mutationLifecycle.ts',
        'src/styles.css',
        'src/pages/Explore.tsx',
        'src/components/Button.tsx',
        'docs/MOTION-TOKENS.md',
        'public/og-default.png',
        'tsconfig.json',
        'scripts/browser-motion-check.mjs',
        'tests/motion-timing.test.ts',
      ]
      const ignored = ['docs/commercial/STRATEGY.md']
      for (const file of [...selected, ...ignored]) {
        const full = join(repo, file)
        mkdirSync(dirname(full), { recursive: true })
        writeFileSync(full, 'base\n')
      }
      git('add', '.')
      git(
        '-c', 'user.email=ci@example.com',
        '-c', 'user.name=CI Test',
        '-c', 'commit.gpgsign=false',
        'commit', '--quiet', '-m', 'base',
      )
      const changed = () =>
        git('diff', '--name-only', '--', ...pathspecs)
          .split(/\r?\n/)
          .filter(Boolean)
      for (const file of selected) {
        writeFileSync(join(repo, file), 'changed\n')
      }
      const selectedChanged = changed()
      for (const file of selected) {
        expect(selectedChanged, `${file} must trigger Motion`).toContain(file)
      }
      for (const file of selected) {
        writeFileSync(join(repo, file), 'base\n')
      }
      for (const file of ignored) {
        writeFileSync(join(repo, file), 'changed\n')
      }
      const ignoredChanged = changed()
      for (const file of ignored) {
        expect(ignoredChanged, `${file} must not trigger Motion`).not.toContain(file)
      }
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  }, 30_000)

  it('samples the finished build and exports both step outcomes', () => {
    const build = jobBlock('build')
    const sample = stepBlock('build', 'Sample page motion in Chrome')
    expect(sample).toContain('id: motion')
    expect(sample).toContain("if: steps.filter.outputs.ui == 'true'")
    expect(sample).toContain('run: node scripts/browser-motion-check.mjs')
    expect(build).toContain('filter: ${{ steps.filter.outcome }}')
    expect(build).toContain('ui: ${{ steps.filter.outputs.ui }}')
    expect(build).toContain('motion: ${{ steps.motion.outcome }}')
    expect(build.indexOf('id: filter')).toBeGreaterThan(-1)
    expect(build.indexOf('id: filter')).toBeLessThan(build.indexOf('run: npm ci'))
    expect(build.indexOf('Build and prerender')).toBeLessThan(build.indexOf('id: motion'))
    expect(build.match(/^\s+if:/gm)).toHaveLength(1)
  })

  it('compares PR bases, push ranges and falls back to ui=true', () => {
    const script = shellScript('build', 'Detect UI changes')
    expect(script).toContain('origin/$BASE_REF...HEAD')
    expect(script).toContain('$BEFORE..$HEAD_SHA')
    expect(script).toContain('workflow_dispatch')
    expect(script).toContain('^0+$')
  })
})

describe('ci.yml — gate steps cannot be skipped or softened', () => {
  it.each(GATE_JOBS)('%s has no disabled or nonblocking steps', (job) => {
    const block = jobBlock(job)
    expect(block).not.toBe('')
    expect(block).not.toMatch(/continue-on-error\s*:/)
    expect(block).not.toMatch(/^\s*if:\s*(?:false|\$\{\{\s*false\s*\}\})\s*$/m)
    expect(block).not.toMatch(/\|\|\s*true\b/)
  })
})

describe('ci.yml — CI complete aggregates every needed job', () => {
  it('exists with the exact required check name', () => {
    const complete = jobBlock('complete')
    expect(complete).not.toBe('')
    expect(complete).toMatch(/^\s+name:\s*CI complete\s*$/m)
  })

  it('runs always and lists every needed job', () => {
    const complete = jobBlock('complete')
    expect(complete).toMatch(/^\s+if:\s*always\(\)\s*$/m)
    const needs = /needs:\s*\[([^\]]*)\]/.exec(complete)?.[1] ?? ''
    const list = needs.split(',').map((item) => item.trim())
    expect(list).toEqual(GATE_JOBS)
  })

  it('binds each needed result to the right job', () => {
    const complete = jobBlock('complete')
    const env = Object.fromEntries(
      [...complete.matchAll(/^\s{10}([A-Z]+):\s*(.+?)\s*$/gm)].map((match) => [match[1], match[2]]),
    )
    expect(env).toEqual({
      FILTER: '${{ needs.build.outputs.filter }}',
      UI: '${{ needs.build.outputs.ui }}',
      TYPES: '${{ needs.types.result }}',
      LINT: '${{ needs.lint.result }}',
      TESTS: '${{ needs.tests.result }}',
      BUILD: '${{ needs.build.result }}',
      MOTION: '${{ needs.build.outputs.motion }}',
    })
  })

  it('fails a cancelled run before checking results', () => {
    const complete = jobBlock('complete')
    expect(complete).toMatch(/^\s+if:\s*always\(\)\s*$/m)
    const cancelled = stepBlock('complete', 'Fail a cancelled run')
    expect(cancelled).not.toBe('')
    expect(cancelled).toMatch(/^\s+if:\s*cancelled\(\)\s*$/m)
    expect(cancelled).toContain('echo "::error::Workflow run was cancelled."')
    expect(cancelled).toContain('exit 1')
    expect(complete.indexOf('- name: Fail a cancelled run')).toBeLessThan(
      complete.indexOf('- name: Check every needed job result'),
    )
  })

  it('accepts a skipped motion step only when ui is false', () => {
    const script = shellScript('complete', 'Check every needed job result')
    expect(script).toContain(`if [ "$FILTER" != 'success' ]`)
    expect(script).toContain(`if [ "$TYPES" != 'success' ]; then`)
    expect(script).toContain(`if [ "$LINT" != 'success' ]; then`)
    expect(script).toContain(`if [ "$TESTS" != 'success' ]; then`)
    expect(script).toContain(`if [ "$BUILD" != 'success' ]; then`)
    expect(script).toContain(`if [ "$MOTION" != 'success' ]; then`)
    const skipped = script.split(/\r?\n/).filter((line) => line.includes("'skipped'"))
    expect(skipped).toHaveLength(1)
    expect(skipped[0]).toContain(`[ "$UI" = 'false' ]`)
    expect(skipped[0]).toContain(`[ "$FILTER" = 'success' ]`)
    expect(script).toMatch(
      /if \[ "\$MOTION" = 'skipped' \] && \[ "\$UI" = 'false' \] && \[ "\$FILTER" = 'success' \]; then[\s\S]*?else[\s\S]*?fail=1/,
    )
    expect(script).toContain('exit "$fail"')
  })

  it('runs the real shell on representative result combinations', (ctx) => {
    const bash = spawnSync('bash', ['--version'], { encoding: 'utf8' })
    if (bash.error || bash.status !== 0) {
      ctx.skip('bash is not available on this machine')
    }
    const script = shellScript('complete', 'Check every needed job result')
    expect(script).toContain('exit "$fail"')
    const run = (overrides: Record<string, string>) =>
      spawnSync('bash', ['-c', script], {
        encoding: 'utf8',
        env: {
          ...process.env,
          FILTER: 'success',
          UI: 'true',
          TYPES: 'success',
          LINT: 'success',
          TESTS: 'success',
          BUILD: 'success',
          MOTION: 'success',
          ...overrides,
        },
      })
    const cases: Array<[string, Record<string, string>, number]> = [
      ['all success', {}, 0],
      ['filter failure', { FILTER: 'failure', UI: 'false' }, 1],
      ['filter failure with skipped motion', { FILTER: 'failure', UI: 'false', MOTION: 'skipped' }, 1],
      ['types failure', { TYPES: 'failure' }, 1],
      ['lint failure', { LINT: 'failure' }, 1],
      ['tests failure', { TESTS: 'failure' }, 1],
      ['build failure', { BUILD: 'failure' }, 1],
      ['motion failure', { MOTION: 'failure' }, 1],
      ['cancelled job', { TESTS: 'cancelled' }, 1],
      ['missing result', { TYPES: '' }, 1],
      ['missing filter outcome', { FILTER: '' }, 1],
      ['missing motion outcome', { MOTION: '' }, 1],
      ['missing UI flag', { UI: '' }, 1],
      ['wrong UI flag', { UI: 'maybe', MOTION: 'skipped' }, 1],
      ['cancelled motion', { MOTION: 'cancelled', UI: 'false' }, 1],
      ['motion skipped with ui=false', { MOTION: 'skipped', UI: 'false' }, 0],
      ['motion skipped with ui=true', { MOTION: 'skipped', UI: 'true' }, 1],
    ]
    for (const [label, overrides, expected] of cases) {
      const result = run(overrides)
      expect(result.status, `${label}: ${result.stderr || result.stdout}`).toBe(expected)
    }
  })
})

describe('ci.yml — concurrency cancels only superseded pull request runs', () => {
  it('uses run_id for non-PR groups and cancels only on pull_request', () => {
    const block = /concurrency:\r?\n(?:[ \t]+.*\r?\n)+/.exec(workflow)?.[0] ?? ''
    expect(block).toContain('group: ci-${{ github.workflow }}-${{ github.event.pull_request.number || github.run_id }}')
    expect(block).toContain('github.run_id')
    expect(block).not.toContain('github.ref')
    expect(block).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}")
  })
})

describe('workflows — every action is pinned to a commit SHA (#1317)', () => {
  const dir = new URL('../.github/workflows/', import.meta.url)
  const files = readdirSync(dir).filter(name => /\.ya?ml$/.test(name))

  it('finds the workflow files', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  for (const name of files) {
    it(`${name} pins each uses: line to 40 hex characters and names the version`, () => {
      const text = readFileSync(new URL(name, dir), 'utf8').replace(/\r\n/g, '\n')
      const lines = text.split('\n').filter(line => /^\s*(?:-\s+)?uses:/.test(line))
      for (const line of lines) {
        expect(line, `unpinned action in ${name}`).toMatch(
          /uses:\s+[\w.-]+\/[\w./-]+@[0-9a-f]{40}\s+#\s+v\d+\.\d+\.\d+\s*$/,
        )
      }
    })
  }
})

describe('issue-autoclose.yml — the script comes from the PR base commit (#1317)', () => {
  const autoclose = readFileSync(
    new URL('../.github/workflows/issue-autoclose.yml', import.meta.url),
    'utf8',
  ).replace(/\r\n/g, '\n')
  const code = autoclose
    .split('\n')
    .filter(line => !/^\s*#/.test(line))
    .join('\n')

  it('checks out base.sha, never the merge commit', () => {
    expect(code).toContain('ref: ${{ github.event.pull_request.base.sha }}')
    expect(code).not.toContain('merge_commit_sha')
  })

  it('takes only the one script and keeps no token in the git config', () => {
    expect(code).toContain('sparse-checkout: scripts/pr-auto-close.mjs')
    expect(code).toContain('persist-credentials: false')
  })
})

describe('sync-test.yml — the release sync starts after the APK run', () => {
  const read = (name: string) =>
    readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const sync = read('sync-test.yml')
  const code = sync
    .split('\n')
    .filter(line => !/^\s*#/.test(line))
    .join('\n')

  it('listens for the finished APK workflow on main', () => {
    expect(code).toContain('workflow_run:')
    expect(code).toContain("workflows: ['Android APK']")
    expect(code).toContain('types: [completed]')
    expect(code).toContain('branches: [main]')
  })

  it('names the APK workflow by its real name', () => {
    expect(read('yatraflow-apk.yml')).toMatch(/^name: Android APK$/m)
  })

  it('syncs only after a successful APK run, and keeps the other triggers', () => {
    // The first half keeps schedule and manual runs alive: for them the
    // workflow_run data is empty, so the success check alone would skip them.
    expect(code).toContain(
      "if: github.event_name != 'workflow_run' || github.event.workflow_run.conclusion == 'success'",
    )
    expect(code).toContain("tags: ['v*']")
    expect(code).toContain('workflow_dispatch:')
    expect(code).toContain('schedule:')
  })

  it('never puts event data into a shell step', () => {
    expect(code).not.toMatch(/\$\{\{\s*github\.event/)
  })

  it('keeps the write permissions the merge and the CI dispatch need', () => {
    expect(code).toContain('contents: write')
    expect(code).toContain('actions: write')
  })
})
