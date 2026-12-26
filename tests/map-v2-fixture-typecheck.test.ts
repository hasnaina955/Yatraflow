// Check the real fixture and a copy without the crewSeeds prop in one program.
// Keep the copy in memory so other work in this checkout never sees it.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ts from 'typescript'
import { beforeAll, describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const CONFIG = path.join(ROOT, 'tsconfig.map-fixture.json')
const FIXTURE = path.join(ROOT, 'dev', 'map-workspace-fixture.tsx')
const PROBE = path.join(ROOT, 'dev', 'map-workspace-fixture.typecheck-broken.tsx')
const SLOW = 120000

function typecheck() {
  const config = ts.getParsedCommandLineOfConfigFile(CONFIG, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(error) {
      throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'))
    },
  })
  if (!config) throw new Error('Cannot read the map fixture config')

  const source = readFileSync(FIXTURE, 'utf8').replace(/\r\n/g, '\n')
  const broken = source.replace(' crewSeeds={crewSeeds}', '')
  expect(broken).not.toBe(source)
  const host = ts.createCompilerHost(config.options)
  const canonical = (file: string) => host.getCanonicalFileName(path.resolve(file))
  const probePath = canonical(PROBE)
  expect(config.fileNames.map(canonical)).toContain(canonical(FIXTURE))
  expect(ts.sys.fileExists(PROBE)).toBe(false)
  const readSource = host.getSourceFile
  host.getSourceFile = (name, language, ...args) => canonical(name) === probePath
    ? ts.createSourceFile(name, broken, language, true, ts.ScriptKind.TSX)
    : readSource(name, language, ...args)

  const program = ts.createProgram({
    rootNames: [...config.fileNames, PROBE],
    options: config.options,
    projectReferences: config.projectReferences,
    configFileParsingDiagnostics: config.errors,
    host,
  })
  const diagnostics = ts.getPreEmitDiagnostics(program)
  const probe = program.getSourceFile(PROBE)
  expect(probe).toBeDefined()
  const format = (errors: readonly ts.Diagnostic[]) => ts.formatDiagnostics(errors, host)
  return {
    actual: format(diagnostics.filter(error => error.file !== probe)),
    missingProp: format(diagnostics.filter(error => error.file === probe)),
  }
}

describe('map workspace fixture typecheck', () => {
  let result: ReturnType<typeof typecheck>
  beforeAll(() => {
    result = typecheck()
  }, SLOW)

  it('passes for the committed host', () => {
    expect(result.actual).toBe('')
  })

  it('fails when a required MapTab prop is missing', () => {
    expect(result.missingProp).toMatch(/Property 'crewSeeds' is missing/)
  })
})
