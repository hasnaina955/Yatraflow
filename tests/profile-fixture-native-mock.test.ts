// ============ The native mock keeps every function of the real module ============
// Node env. The Profile fixture aliases `lib/native` to `dev/mocks/native.ts`.
// When the real module grew `openAuthBrowser`, the mock did not. The fixture
// then stopped at a module error, and no Profile check could run. The scan
// folds CRLF to LF.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const functions = (source: string) => [...source.matchAll(/^export (?:async )?function (\w+)/gm)].map(m => m[1]).sort()

const real = functions(read('../src/lib/native.ts'))
const mock = functions(read('../dev/mocks/native.ts'))

describe('the native mock of the Profile fixture', () => {
  it('reads the functions of both files', () => {
    expect(real.length).toBeGreaterThan(5)
    expect(mock.length).toBeGreaterThan(5)
  })

  it('exports each function of the real module', () => {
    expect(mock.filter(name => !real.includes(name))).toEqual([])
    expect(real.filter(name => !mock.includes(name))).toEqual([])
  })

  it('names the two auth browser functions', () => {
    for (const name of ['openAuthBrowser', 'closeAuthBrowser']) {
      expect(real).toContain(name)
      expect(mock).toContain(name)
    }
  })
})
