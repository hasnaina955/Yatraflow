// #1145: the privacy policy version recorded at signup, and the consent write.
// The version has one source (src/lib/privacyContent.ts), so the page's date and
// the recorded value cannot drift. The migration is pinned as text for the parts
// a unit test cannot see: grants, search_path, and the server-side clock.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { PRIVACY_UPDATED } from '../src/lib/privacyContent'
import {
  PRIVACY_POLICY_VERSION, PENDING_GOOGLE_PRIVACY_KEY, needsPrivacyConsent, needsPrivacyAcceptance,
  privacyPromptDismissKey, isPrivacyPromptDismissed, dismissPrivacyPrompt,
  rememberPendingPrivacyConsent, takePendingPrivacyConsent, clearPendingPrivacyConsent,
} from '../src/lib/privacyConsent'
import { sourceFiles } from './uiSourceScan'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const codeOf = (source: string) => source.replace(/--[^\n]*/g, ' ')

describe('the privacy policy version', () => {
  it('is an ISO date', () => {
    expect(PRIVACY_POLICY_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('is the date the privacy page prints', () => {
    expect(PRIVACY_POLICY_VERSION).toBe('2026-12-26')
    expect(PRIVACY_UPDATED).toBe('Last updated: 26 December 2026')
  })
})

describe('needsPrivacyConsent', () => {
  it('is true when nothing was recorded', () => {
    expect(needsPrivacyConsent(null)).toBe(true)
    expect(needsPrivacyConsent(undefined)).toBe(true)
  })

  it('is false for an older recorded version', () => {
    expect(needsPrivacyConsent('2026-12-13')).toBe(false)
    expect(needsPrivacyConsent('2026-12-09')).toBe(false)
    expect(needsPrivacyConsent('2026-11-01')).toBe(false)
  })

  it('is false for the current version', () => {
    expect(needsPrivacyConsent(PRIVACY_POLICY_VERSION)).toBe(false)
  })
})

describe('the privacy consent migration', () => {
  const sql = codeOf(read('../supabase/migrations/20261209b_profile_privacy_consent.sql'))

  it('adds the two nullable profile columns', () => {
    expect(sql).toMatch(/alter table public\.profiles add column if not exists privacy_policy_version text;/)
    expect(sql).toMatch(/alter table public\.profiles add column if not exists privacy_consented_at timestamptz;/)
  })

  it('the signup trigger copies only a valid metadata version and the server time', () => {
    expect(sql).toMatch(/declare v text := new\.raw_user_meta_data ->> 'privacy_policy_version';/)
    expect(sql).toMatch(/case when v ~ '\^\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$' then v end/)
    expect(sql).toMatch(/case when v ~ '\^\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$' then now\(\) end/)
  })

  it('the RPC is definer, pins search_path and stamps the time itself', () => {
    const rpc = sql.slice(sql.indexOf('create or replace function public.record_privacy_consent'))
    expect(rpc).toMatch(/security definer/)
    expect(rpc).toMatch(/set search_path = public/)
    expect(rpc).toMatch(/privacy_consented_at = now\(\)/)
    expect(rpc).not.toMatch(/privacy_consented_at\s*=\s*p_/)
  })

  it('grants the RPC to authenticated only', () => {
    expect(sql).toMatch(/revoke all on function public\.record_privacy_consent\(text\) from public, anon;/)
    expect(sql).toMatch(/grant execute on function public\.record_privacy_consent\(text\) to authenticated;/)
    expect(sql).not.toMatch(/grant execute on function public\.record_privacy_consent\(text\) to (?:anon|public)/)
  })

  it('records a new account once, and only within 15 minutes of signup', () => {
    const trigger = sql.slice(
      sql.indexOf('create or replace function public.handle_new_user'),
      sql.indexOf('create or replace function public.guard_profile_privacy_consent'),
    )
    expect(sql).toContain('auth.users')
    expect(sql).toContain("interval '15 minutes'")
    expect(sql).not.toContain('<> p_version')
    expect(trigger).toContain("'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'")
  })

  it('guards a direct write of the two columns', () => {
    expect(sql).toMatch(/before update of privacy_policy_version, privacy_consented_at on public\.profiles/)
    expect(sql).toMatch(/raise exception 'privacy consent is recorded by record_privacy_consent'/)
  })

  it('is mirrored into schema.sql', () => {
    const schema = codeOf(read('../supabase/schema.sql'))
    expect(schema).toContain(sql.trim())
  })

  it('is the newest mirror block in schema.sql before J6', () => {
    // 20261210_account_deletion.sql (J6) is the one migration newer than this,
    // so its mirror block is the only one allowed after this block.
    const raw = read('../supabase/migrations/20261209b_profile_privacy_consent.sql').trimEnd()
    const schema = read('../supabase/schema.sql')
    const at = schema.indexOf(raw)
    expect(at).toBeGreaterThan(-1)
    const after = schema.slice(at + raw.length)
    expect(after.match(/^-- \d{8}[a-z]?_[a-z0-9_]+\.sql$/gm)).toEqual(['-- 20261210_account_deletion.sql'])
  })
})

describe('needsPrivacyAcceptance', () => {
  it('is true when the recorded version is missing or empty', () => {
    expect(needsPrivacyAcceptance(null, PRIVACY_POLICY_VERSION)).toBe(true)
    expect(needsPrivacyAcceptance(undefined, PRIVACY_POLICY_VERSION)).toBe(true)
    expect(needsPrivacyAcceptance('', PRIVACY_POLICY_VERSION)).toBe(true)
  })

  it('is true for an older date and false for the current or a newer date', () => {
    expect(needsPrivacyAcceptance('2026-12-13', PRIVACY_POLICY_VERSION)).toBe(true)
    expect(needsPrivacyAcceptance('2026-11-01', PRIVACY_POLICY_VERSION)).toBe(true)
    expect(needsPrivacyAcceptance('2026-12-14', PRIVACY_POLICY_VERSION)).toBe(true)
    expect(needsPrivacyAcceptance('2026-12-26', PRIVACY_POLICY_VERSION)).toBe(false)
    expect(needsPrivacyAcceptance('2026-12-27', PRIVACY_POLICY_VERSION)).toBe(false)
  })
})

describe('the session dismissal helpers', () => {
  function memoryStorage() {
    const values = new Map<string, string>()
    return {
      values,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value) },
    }
  }

  it('keys the dismissal by the policy version, the account and the session', () => {
    expect(privacyPromptDismissKey('2026-12-14', 'user-a', 'session-1')).toBe('yf.privacyPromptDismissed:2026-12-14:user-a:session-1')
    expect(privacyPromptDismissKey('2026-12-14', 'user-a', 'session-2')).not.toBe(privacyPromptDismissKey('2026-12-14', 'user-a', 'session-1'))
    expect(privacyPromptDismissKey('2026-12-14', 'user-b', 'session-1')).not.toBe(privacyPromptDismissKey('2026-12-14', 'user-a', 'session-1'))
  })

  it('stores and reads a dismissal for one account, session and version only', () => {
    const storage = memoryStorage()
    expect(isPrivacyPromptDismissed(storage, '2026-12-14', 'user-a', 'session-1')).toBe(false)
    dismissPrivacyPrompt(storage, '2026-12-14', 'user-a', 'session-1')
    expect(storage.values.get('yf.privacyPromptDismissed:2026-12-14:user-a:session-1')).toBe('1')
    expect(isPrivacyPromptDismissed(storage, '2026-12-14', 'user-a', 'session-1')).toBe(true)
    expect(isPrivacyPromptDismissed(storage, '2026-12-14', 'user-a', 'session-2')).toBe(false)
    expect(isPrivacyPromptDismissed(storage, '2026-12-14', 'user-b', 'session-1')).toBe(false)
    expect(isPrivacyPromptDismissed(storage, '2026-12-15', 'user-a', 'session-1')).toBe(false)
  })

  it('treats missing storage and storage errors as not dismissed, and never throws on write', () => {
    expect(isPrivacyPromptDismissed(null, '2026-12-14', 'user-a', 'session-1')).toBe(false)
    expect(isPrivacyPromptDismissed(undefined, '2026-12-14', 'user-a', 'session-1')).toBe(false)
    expect(() => dismissPrivacyPrompt(null, '2026-12-14', 'user-a', 'session-1')).not.toThrow()
    expect(() => dismissPrivacyPrompt(undefined, '2026-12-14', 'user-a', 'session-1')).not.toThrow()
    const throwing = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
    }
    expect(isPrivacyPromptDismissed(throwing, '2026-12-14', 'user-a', 'session-1')).toBe(false)
    expect(() => dismissPrivacyPrompt(throwing, '2026-12-14', 'user-a', 'session-1')).not.toThrow()
  })
})

describe('the pending Google privacy consent helpers', () => {
  function memoryStorage() {
    const values = new Map<string, string>()
    return {
      values,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value) },
      removeItem: (key: string) => { values.delete(key) },
    }
  }

  it('saves, reads once, and clears a valid ISO date version', () => {
    const storage = memoryStorage()
    rememberPendingPrivacyConsent(storage, '2026-12-14')
    expect(storage.values.get(PENDING_GOOGLE_PRIVACY_KEY)).toBe('2026-12-14')
    expect(takePendingPrivacyConsent(storage)).toBe('2026-12-14')
    expect(storage.values.has(PENDING_GOOGLE_PRIVACY_KEY)).toBe(false)
    expect(takePendingPrivacyConsent(storage)).toBeNull()
  })

  it('ignores invalid versions and removes a corrupt stored value', () => {
    const storage = memoryStorage()
    rememberPendingPrivacyConsent(storage, 'not-a-date')
    expect(storage.values.size).toBe(0)
    storage.values.set(PENDING_GOOGLE_PRIVACY_KEY, 'bad')
    expect(takePendingPrivacyConsent(storage)).toBeNull()
    expect(storage.values.has(PENDING_GOOGLE_PRIVACY_KEY)).toBe(false)
  })

  it('clears the saved value when requested', () => {
    const storage = memoryStorage()
    rememberPendingPrivacyConsent(storage, '2026-12-26')
    clearPendingPrivacyConsent(storage)
    expect(storage.values.size).toBe(0)
  })

  it('handles missing or throwing storage without throwing', () => {
    expect(() => rememberPendingPrivacyConsent(null, '2026-12-26')).not.toThrow()
    expect(takePendingPrivacyConsent(undefined)).toBeNull()
    expect(() => clearPendingPrivacyConsent(null)).not.toThrow()
    const throwing = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
      removeItem: () => { throw new Error('blocked') },
    }
    expect(() => rememberPendingPrivacyConsent(throwing, '2026-12-26')).not.toThrow()
    expect(takePendingPrivacyConsent(throwing)).toBeNull()
    expect(() => clearPendingPrivacyConsent(throwing)).not.toThrow()
  })
})

describe('the privacy policy acceptance migration', () => {
  const raw = read('../supabase/migrations/20261222_privacy_policy_acceptance.sql')
  const sql = codeOf(raw)

  it('defines the RPC as definer with a pinned search_path', () => {
    expect(sql).toMatch(/create or replace function public\.accept_privacy_policy\(p_version text\)/)
    expect(sql).toMatch(/returns void/)
    expect(sql).toMatch(/security definer/)
    expect(sql).toMatch(/set search_path = public/)
  })

  it('checks the caller, the account flag and the version it shipped with', () => {
    expect(sql).toMatch(/if auth\.uid\(\) is null then\s+raise exception 'sign in first' using errcode = 'insufficient_privilege';/)
    expect(sql).toMatch(/if coalesce\(public\.is_disabled\(\), false\) then\s+raise exception 'account disabled' using errcode = 'insufficient_privilege';/)
    const literal = /if p_version is distinct from '([^']+)' then\s+raise exception 'invalid privacy policy version' using errcode = '22023';/.exec(sql)?.[1]
    expect(literal).toBe('2026-12-14')
    expect(sql).not.toMatch(/p_version !~/)
    expect(sql).not.toMatch(/Asia\/Kolkata/)
  })

  it('writes through the guard flag, requires an enabled row and stamps the time', () => {
    expect(sql).toMatch(/perform set_config\('yatraflow\.privacy_consent_write', 'on', true\);/)
    expect(sql).toMatch(/perform set_config\('yatraflow\.privacy_consent_write', 'off', true\);/)
    expect(sql).toMatch(/set privacy_policy_version = p_version,\s+privacy_consented_at = now\(\)/)
    expect(sql).toMatch(/where id = auth\.uid\(\)\s+and not is_disabled\s+and \(privacy_policy_version is null or privacy_policy_version < p_version\);/)
  })

  it('fails when the write did not leave the accepted version on the row', () => {
    expect(sql).toMatch(/if not exists \(select 1 from public\.profiles where id = auth\.uid\(\) and privacy_policy_version >= p_version\) then\s+raise exception 'privacy consent not recorded' using errcode = 'insufficient_privilege';/)
  })

  it('grants the RPC to authenticated only', () => {
    expect(sql).toMatch(/revoke all on function public\.accept_privacy_policy\(text\) from public, anon, authenticated, service_role;/)
    expect(sql).toMatch(/grant execute on function public\.accept_privacy_policy\(text\) to authenticated;/)
    expect(sql).not.toMatch(/grant execute on function public\.accept_privacy_policy\(text\) to (?:anon|public|service_role)/)
  })

  it('is mirrored byte for byte into schema.sql', () => {
    const schema = read('../supabase/schema.sql')
    expect(schema).toContain(raw)
    expect(codeOf(schema)).toContain(sql.trim())
  })
})

describe('the 26 December policy version migration', () => {
  const raw = read('../supabase/migrations/20261226c_privacy_policy_email.sql')
  const sql = codeOf(raw)
  const older = codeOf(read('../supabase/migrations/20261222_privacy_policy_acceptance.sql'))
  const body = (source: string) => source.slice(source.indexOf('create or replace function'))
    .replace(/if p_version is distinct from [^\n]+ then/, 'if VERSION then').replace(/\s+/g, ' ').trim()

  it('accepts the published version and the one installed apps send', () => {
    expect(sql).toContain(`if p_version is distinct from '${PRIVACY_POLICY_VERSION}' and p_version is distinct from '2026-12-14' then`)
  })

  it('changes nothing else in the function or its grants', () => {
    expect(body(sql)).toBe(body(older))
  })

  it('is mirrored into schema.sql, after the older definition', () => {
    const schema = read('../supabase/schema.sql')
    expect(schema).toContain(raw)
    expect(schema.indexOf(raw)).toBeGreaterThan(schema.indexOf(read('../supabase/migrations/20261222_privacy_policy_acceptance.sql')))
  })
})

// Each mutation test re-parses every source file with the TypeScript compiler.
// A busy CI runner passed the 5000 ms default once, on the v0.103.0 promotion.
describe('the privacy acceptance wiring', { timeout: 30_000 }, () => {
  const files = sourceFiles('src').map(file => ({
    file: file.replace(/\\/g, '/'),
    text: readFileSync(file, 'utf8').replace(/\r\n/g, '\n'),
  }))

  function codeTokens(file: string, text: string): string {
    const variant = file.endsWith('.tsx') ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, variant, text)
    const tokens: string[] = []
    for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
      tokens.push(scanner.getTokenText())
    }
    return tokens.join(' ')
  }

  function callSpans(source: string, name: string): string[] {
    const spans: string[] = []
    let from = 0
    for (;;) {
      const at = source.indexOf(`${name}(`, from)
      if (at === -1) return spans
      let depth = 0
      let end = at + name.length
      for (; end < source.length; end++) {
        if (source[end] === '(') depth += 1
        else if (source[end] === ')') {
          depth -= 1
          if (depth === 0) { end += 1; break }
        }
      }
      spans.push(source.slice(at, end))
      from = end
    }
  }

  function parseSource(file: string, text: string): ts.SourceFile {
    const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
  }

  function jsxLabel(element: ts.JsxElement, tree: ts.SourceFile): string {
    return element.children.map(child => {
      if (ts.isJsxText(child)) return child.text
      if (ts.isJsxExpression(child) && child.expression && ts.isStringLiteralLike(child.expression)) return child.expression.text
      return ''
    }).join('').replace(/\s+/g, ' ').trim()
  }

  function onClickAttribute(button: ts.JsxElement): ts.JsxAttribute | undefined {
    return button.openingElement.attributes.properties.find(
      (prop): prop is ts.JsxAttribute => ts.isJsxAttribute(prop) && prop.name.getText() === 'onClick',
    )
  }

  function calledNames(node: ts.Node): string[] {
    const names: string[] = []
    function visit(child: ts.Node) {
      if (ts.isCallExpression(child) && ts.isIdentifier(child.expression)) names.push(child.expression.text)
      ts.forEachChild(child, visit)
    }
    visit(node)
    return names
  }

  function enclosingFunction(node: ts.Node): ts.Node | undefined {
    for (let cur: ts.Node | undefined = node.parent; cur; cur = cur.parent) {
      if (ts.isFunctionDeclaration(cur) || ts.isArrowFunction(cur) || ts.isFunctionExpression(cur)) return cur
    }
    return undefined
  }

  // This scan checks source structure only. It cannot prove a human click.
  function privacyAcceptanceViolations(entries: readonly { file: string; text: string }[]): string[] {
    const violations: string[] = []
    const promptFile = 'src/components/PrivacyAcceptancePrompt.tsx'
    const storeFile = 'src/store/store.ts'
    const generatedFile = 'src/types/database.generated.ts'

    const named = entries
      .filter(entry => codeTokens(entry.file, entry.text).includes('accept_privacy_policy'))
      .map(entry => entry.file)
      .sort()
    const allowedNamed = [storeFile, generatedFile].sort()
    if (JSON.stringify(named) !== JSON.stringify(allowedNamed)) {
      violations.push(`accept_privacy_policy is named in ${named.join(', ') || 'no files'}`)
    }

    const parsed = entries.map(entry => ({ file: entry.file, tree: parseSource(entry.file, entry.text) }))
    const trees = new Map(parsed.map(item => [item.file, item.tree]))

    const rpcCalls: { file: string; node: ts.CallExpression }[] = []
    for (const item of parsed) {
      function visitRpc(node: ts.Node) {
        if (ts.isCallExpression(node)) {
          const callee = node.expression
          const isRpc = (ts.isPropertyAccessExpression(callee) && callee.name.text === 'rpc')
            || (ts.isElementAccessExpression(callee)
              && ts.isStringLiteralLike(callee.argumentExpression)
              && callee.argumentExpression.text === 'rpc')
          const first = node.arguments[0]
          if (isRpc && first && ts.isStringLiteralLike(first) && first.text === 'accept_privacy_policy') {
            rpcCalls.push({ file: item.file, node })
          }
        }
        ts.forEachChild(node, visitRpc)
      }
      visitRpc(item.tree)
    }
    const storeTree = trees.get(storeFile)
    let acceptFn: ts.FunctionDeclaration | undefined
    if (storeTree) {
      for (const statement of storeTree.statements) {
        if (ts.isFunctionDeclaration(statement) && statement.name?.text === 'acceptPrivacyPolicy') acceptFn = statement
      }
    }
    if (!acceptFn) violations.push('acceptPrivacyPolicy is missing')
    else if (!acceptFn.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
      violations.push('acceptPrivacyPolicy is not exported')
    }
    if (rpcCalls.length !== 1) violations.push(`accept_privacy_policy RPC calls: ${rpcCalls.length}`)
    const rpcCall = rpcCalls[0]
    if (rpcCall && (rpcCall.file !== storeFile || !acceptFn || rpcCall.node.pos < acceptFn.pos || rpcCall.node.end > acceptFn.end)) {
      violations.push('accept_privacy_policy RPC call is outside acceptPrivacyPolicy')
    }

    const storeModule = 'src/store/store'
    function resolvesToStore(fromFile: string, specifier: string): boolean {
      if (!specifier.startsWith('.')) return specifier === storeModule || specifier.endsWith('/store/store')
      const parts = fromFile.split('/').slice(0, -1)
      for (const part of specifier.split('/')) {
        if (part === '' || part === '.') continue
        if (part === '..') parts.pop()
        else parts.push(part)
      }
      return parts.join('/').replace(/\.(?:ts|tsx)$/, '') === storeModule
    }

    for (const { file, tree } of parsed) {
      const bindings = new Set<string>()
      let aliased = false
      for (const statement of tree.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteralLike(statement.moduleSpecifier)) continue
        if (!resolvesToStore(file, statement.moduleSpecifier.text)) continue
        const named = statement.importClause?.namedBindings
        if (!named || !ts.isNamedImports(named)) continue
        for (const spec of named.elements) {
          if ((spec.propertyName ?? spec.name).text !== 'acceptPrivacyPolicy') continue
          const local = spec.name.text
          if (local !== 'acceptPrivacyPolicy') aliased = true
          bindings.add(local)
        }
      }

      const references: ts.Node[] = []
      function visitReferences(node: ts.Node) {
        if (ts.isImportDeclaration(node)) return
        if (ts.isIdentifier(node)) {
          const parent = node.parent
          const isPropertyName = ts.isPropertyAccessExpression(parent) && parent.name === node
          const isDeclarationName = (ts.isFunctionDeclaration(parent) || ts.isVariableDeclaration(parent)
            || ts.isParameter(parent) || ts.isPropertyAssignment(parent)) && parent.name === node
          if (!isPropertyName && !isDeclarationName
            && (bindings.has(node.text) || node.text === 'acceptPrivacyPolicy')) {
            references.push(node)
          }
        }
        if (ts.isPropertyAccessExpression(node) && node.name.text === 'acceptPrivacyPolicy') {
          references.push(node)
        }
        if (ts.isElementAccessExpression(node) && node.argumentExpression
          && ts.isStringLiteralLike(node.argumentExpression)
          && node.argumentExpression.text === 'acceptPrivacyPolicy') {
          references.push(node)
        }
        ts.forEachChild(node, visitReferences)
      }
      visitReferences(tree)

      if (file === storeFile) {
        if (references.length) violations.push(`store references acceptPrivacyPolicy ${references.length} times`)
      } else if (file !== promptFile) {
        if (bindings.size) violations.push(`${file} imports acceptPrivacyPolicy`)
        if (references.length) violations.push(`${file} references acceptPrivacyPolicy`)
      } else {
        if (aliased || !bindings.has('acceptPrivacyPolicy')) violations.push('prompt does not import acceptPrivacyPolicy directly')
        const call = references[0]
        if (references.length !== 1) violations.push(`prompt references acceptPrivacyPolicy ${references.length} times`)
        if (call) {
          const callExpression = ts.isCallExpression(call.parent) && call.parent.expression === call ? call.parent : undefined
          const fn = callExpression ? enclosingFunction(callExpression) : undefined
          const onAgreeFn = fn && ts.isFunctionDeclaration(fn) && fn.name?.text === 'onAgree' ? fn : undefined
          const component = onAgreeFn ? onAgreeFn.parent.parent : undefined
          if (!component || !ts.isFunctionDeclaration(component) || component.name?.text !== 'PrivacyAcceptancePrompt') {
            violations.push('acceptPrivacyPolicy is not called from the prompt onAgree handler')
          }
        }
      }
    }

    const promptTree = trees.get(promptFile)
    if (!promptTree) {
      violations.push('prompt source is missing')
      return violations
    }
    let onAgreeCalls = 0
    function visitOnAgreeCalls(node: ts.Node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'onAgree') {
        onAgreeCalls += 1
      }
      ts.forEachChild(node, visitOnAgreeCalls)
    }
    visitOnAgreeCalls(promptTree)
    if (onAgreeCalls !== 1) violations.push(`prompt invokes onAgree ${onAgreeCalls} times`)
    const buttons: ts.JsxElement[] = []
    function visitButtons(node: ts.Node) {
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(promptTree) === 'button') buttons.push(node)
      ts.forEachChild(node, visitButtons)
    }
    visitButtons(promptTree)
    const agreeButton = buttons.find(button => jsxLabel(button, promptTree) === 'I agree')
    const laterButton = buttons.find(button => jsxLabel(button, promptTree) === 'Later')
    if (!agreeButton) violations.push('the I agree button is missing')
    if (!laterButton) violations.push('the Later button is missing')
    const agreeOnClick = agreeButton ? onClickAttribute(agreeButton) : undefined
    const laterOnClick = laterButton ? onClickAttribute(laterButton) : undefined
    if (!agreeOnClick) violations.push('the I agree button has no onClick')
    if (!laterOnClick) violations.push('the Later button has no onClick')
    if (agreeOnClick) {
      const calls = calledNames(agreeOnClick)
      if (!calls.includes('onAgree') || calls.includes('later')) {
        violations.push('the I agree button does not call onAgree')
      }
    }
    if (laterOnClick) {
      const calls = calledNames(laterOnClick)
      if (!calls.includes('later') || calls.includes('onAgree')) {
        violations.push('the Later button does not call later')
      }
    }
    if (agreeOnClick) {
      const agreeAttr = agreeOnClick
      const stray: number[] = []
      function visitAgreeRefs(node: ts.Node) {
        if (ts.isImportDeclaration(node)) return
        if (ts.isIdentifier(node) && node.text === 'onAgree'
          && !(ts.isFunctionDeclaration(node.parent) && node.parent.name === node)) {
          if (node.pos < agreeAttr.pos || node.end > agreeAttr.end) stray.push(node.pos)
        }
        ts.forEachChild(node, visitAgreeRefs)
      }
      visitAgreeRefs(promptTree)
      if (stray.length) violations.push('onAgree is referenced outside the I agree button')
    }
    return violations
  }

  it('passes the source scan for the real tree', () => {
    expect(privacyAcceptanceViolations(files)).toEqual([])
  })

  it('rejects swapped onClick handlers between the I agree and Later buttons', () => {
    const agree = 'onClick={() => { if (busy) return; void onAgree() }}'
    const later = 'onClick={() => { if (busy) return; later() }}'
    const mutated = files.map(entry => {
      if (entry.file !== 'src/components/PrivacyAcceptancePrompt.tsx') return entry
      expect(entry.text).toContain(agree)
      expect(entry.text).toContain(later)
      const text = entry.text.replace(agree, '__AGREE__').replace(later, agree).replace('__AGREE__', later)
      return { ...entry, text }
    })
    expect(privacyAcceptanceViolations(mutated)).toContain('the I agree button does not call onAgree')
  })

  it('rejects an aliased acceptPrivacyPolicy import used outside the prompt', () => {
    const mutated = files.map(entry => {
      if (entry.file !== 'src/App.tsx') return entry
      const text = entry.text + "\nimport { acceptPrivacyPolicy as agree } from './store/store'\nvoid agree()\n"
      return { ...entry, text }
    })
    expect(privacyAcceptanceViolations(mutated)).not.toEqual([])
  })

  it.each(['"', '`'])('rejects a second accept_privacy_policy RPC with %s quotes', quote => {
    const mutated = files.map(entry => {
      if (entry.file !== 'src/store/store.ts') return entry
      const text = entry.text + `\nexport async function extraAccept() { await supabase.rpc(${quote}accept_privacy_policy${quote}, { p_version: PRIVACY_POLICY_VERSION }) }\n`
      return { ...entry, text }
    })
    expect(privacyAcceptanceViolations(mutated)).not.toEqual([])
  })

  it('rejects two onAgree invocations in one click', () => {
    const mutated = files.map(entry => {
      if (entry.file !== 'src/components/PrivacyAcceptancePrompt.tsx') return entry
      expect(entry.text).toContain('void onAgree()')
      return { ...entry, text: entry.text.replace('void onAgree()', 'void onAgree(); void onAgree()') }
    })
    expect(privacyAcceptanceViolations(mutated)).toContain('prompt invokes onAgree 2 times')
  })

  it('rejects a dynamic-import caller of acceptPrivacyPolicy', () => {
    const mutated = files.map(entry => {
      if (entry.file !== 'src/App.tsx') return entry
      const text = entry.text + "\nvoid import('./store/store').then(module => module.acceptPrivacyPolicy())\n"
      return { ...entry, text }
    })
    expect(privacyAcceptanceViolations(mutated)).not.toEqual([])
  })

  it.each([
    { form: 'namespace access', addition: "import * as privacyStore from './store/store'\nvoid privacyStore.acceptPrivacyPolicy()\n" },
    { form: 'bracket access', addition: "import * as privacyStore from './store/store'\nvoid privacyStore['acceptPrivacyPolicy']()\n" },
  ])('rejects a namespace or bracket caller ($form)', ({ addition }) => {
    const mutated = files.map(entry => {
      if (entry.file !== 'src/App.tsx') return entry
      return { ...entry, text: entry.text + '\n' + addition }
    })
    expect(privacyAcceptanceViolations(mutated)).not.toEqual([])
  })

  it('reads the dismissal scope from the store in the prompt', () => {
    const prompt = files.find(entry => entry.file === 'src/components/PrivacyAcceptancePrompt.tsx')!.text
    expect(prompt).toContain('const scope = privacyDismissScope()')
    expect(prompt).toMatch(/if \(!scope\) return null/)
    for (const name of ['isPrivacyPromptDismissed', 'dismissPrivacyPrompt']) {
      const spans = callSpans(prompt, name)
      expect(spans).toHaveLength(1)
      expect(spans[0]).toContain('scope.userId')
      expect(spans[0]).toContain('scope.sessionId')
    }
  })

  it('accepts without a ledger, reconciliation or private refresh', () => {
    const store = files.find(entry => entry.file === 'src/store/store.ts')!.text
    const start = store.indexOf('export async function acceptPrivacyPolicy')
    expect(start).toBeGreaterThan(-1)
    const nextExport = store.indexOf('\nexport ', start + 1)
    const fn = store.slice(start, nextExport === -1 ? undefined : nextExport)
    expect(fn).not.toContain('settleOwnedFields')
    expect(fn).not.toContain('installCatalogEdit')
    expect(fn).not.toContain('coalescedPrivateRefresh')
    expect(fn).toContain('installCatalog(')
  })

  it('mounts the prompt per account and session and never on the privacy page', () => {
    const app = files.find(entry => entry.file === 'src/App.tsx')!.text
    expect(app).toMatch(/parts\[0\] !== 'privacy' && <PrivacyAcceptancePrompt key=\{`\$\{sessionUserId \?\? 'none'\}:\$\{privacyDismissScope\(\)\?\.sessionId \?\? ''\}`\} \/>/)
    expect(app).toMatch(/import \{[^}]*\bprivacyDismissScope\b[^}]*\} from '\.\/store\/store'/)
  })
})
