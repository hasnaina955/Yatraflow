// ============ #704 — the creator hub says a profile change happened only after the server accepts it ============
//
// The profile save waits for the verdict and reports a refusal. Creator status
// is granted separately. Save creator profile stays disabled while it is in
// flight. The order of the await and the toast is the whole fix, so this guard reads
// the source, with comments removed.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

// Comments name the copy and the calls under test. A source guard reads prose as
// readily as code, so strip them, and a comment can never satisfy or break an order check.
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

const hub = stripComments(read('../src/pages/CreatorHubPage.tsx'))

describe('#1149 — creator mode is grant-only', () => {
  it('shows invite status and has no self-service status write', () => {
    expect(hub).toContain('Creator mode is by invite')
    expect(hub).not.toMatch(/updateProfile\(\{\s*isCreator:/)
  })
})

describe('#704 — the creator profile save waits for its write and says so on the button', () => {
  it('Save creator profile is disabled while the save is in flight', () => {
    expect(hub).toMatch(/const \[savingCreator, setSavingCreator\] = useState\(false\)/)
    expect(hub).toMatch(/<button className="btn btn-primary btn-sm" disabled=\{savingCreator\} onClick=\{async \(\) => \{/)
    expect(hub).toMatch(/\}\}>Save creator profile<\/button>/)
  })

  it('the save updates the links and reports success only after the server accepts the write', () => {
    expect(hub).toMatch(
      /setSavingCreator\(true\)\s*const r = await updateProfile\(\{[\s\S]*?\}\)\s*setSavingCreator\(false\)\s*if \(r\.ok\) \{\s*setYoutube\(yt \?\? ''\)\s*setInstagram\(ig \?\? ''\)\s*toast\('Creator profile saved'\)\s*\} else toast\(r\.error \?\? PROFILE_NOT_SAVED, 'err'\)/,
    )
  })
})

describe('#704 — the hub never toasts over an unawaited profile write', () => {
  it('every updateProfile call in the hub is awaited', () => {
    expect(hub).toMatch(/updateProfile\(/)
    expect(hub).not.toMatch(/(?<!await )updateProfile\(/)
  })

  it('the refusal falls back to the shared copy the store exports', () => {
    expect(hub).toMatch(/import \{[^}]*\bPROFILE_NOT_SAVED\b[^}]*\} from '\.\.\/store\/store'/)
    expect(read('../src/store/store.ts')).toMatch(/export const PROFILE_NOT_SAVED = /)
  })
})
