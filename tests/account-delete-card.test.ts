import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ACCOUNT_ROUTE_CODES, PRIVACY_CONTACT as ROUTE_CONTACT } from '../api/_accountDelete.js'
import {
  ACCOUNT_DELETE_CODES, ACCOUNT_DELETE_RESULTS, ACCOUNT_DELETED_NOTICE, ACCOUNT_DELETED_ROUTE,
  PRIVACY_CONTACT, SELLER_KEEP_LINE, deleteCardReducer, deleteCardView, emailConfirms,
  readAccountDeleteAnswer, type AccountDeleteResult, type DeleteCardState,
} from '../src/lib/accountDeletion'

const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
const email = 'asha@example.com'

describe('J6 slice 4: every route answer has a message', () => {
  it('the card knows exactly the codes the route can send', () => {
    expect([...ACCOUNT_DELETE_CODES].sort()).toEqual([...ACCOUNT_ROUTE_CODES].sort())
    expect(PRIVACY_CONTACT).toBe(ROUTE_CONTACT)
  })

  it.each([...ACCOUNT_ROUTE_CODES])('%s has a non-empty message that starts with a capital', code => {
    const entry = ACCOUNT_DELETE_RESULTS[code as keyof typeof ACCOUNT_DELETE_RESULTS]
    expect(entry, code).toBeDefined()
    expect(entry.message.trim().length).toBeGreaterThan(5)
    expect(entry.message[0]).toBe(entry.message[0].toUpperCase())
  })

  it('only the three deletion codes count as done', () => {
    const done = ACCOUNT_DELETE_CODES.filter(code => ACCOUNT_DELETE_RESULTS[code].kind === 'done')
    expect(done.sort()).toEqual(['already_deleted', 'deleted', 'scrubbed'])
  })
})

describe('reading an answer', () => {
  it.each([
    [200, 'deleted', 'done'], [200, 'scrubbed', 'done'], [200, 'already_deleted', 'done'],
    [403, 'refused_admin', 'refused'], [403, 'refused_approved_seller', 'refused'], [404, 'not_found', 'refused'],
    [400, 'email_mismatch', 'failed'], [401, 'signed_out', 'failed'], [409, 'try_again', 'failed'],
    [429, 'rate_limited', 'failed'], [503, 'unavailable', 'failed'],
  ] as const)('%i %s is %s', (status, code, kind) => {
    const result = readAccountDeleteAnswer(status, { code })
    expect(result.kind).toBe(kind)
    expect(result.message).toBe(ACCOUNT_DELETE_RESULTS[code].message)
  })

  it('a refusal carries the privacy contact', () => {
    expect(readAccountDeleteAnswer(403, { code: 'refused_admin' }).contact).toBe('privacy@yatraflow.in')
  })

  it('a failed call never reads as success', () => {
    expect(readAccountDeleteAnswer(500, { code: 'deleted' }).kind).toBe('failed')
    expect(readAccountDeleteAnswer(200, { code: 'try_again' }).kind).toBe('failed')
    expect(readAccountDeleteAnswer(200, null).kind).toBe('failed')
    expect(readAccountDeleteAnswer(200, { code: 'ok' }).kind).toBe('failed')
    expect(readAccountDeleteAnswer(502, 'gateway').message).toBe(ACCOUNT_DELETE_RESULTS.unavailable.message)
  })
})

describe('the card states', () => {
  const step = (state: DeleteCardState, ...events: Parameters<typeof deleteCardReducer>[1][]) =>
    events.reduce(deleteCardReducer, state)
  const failed: AccountDeleteResult = { kind: 'failed', code: 'try_again', message: 'Nothing changed. Try again in a moment.' }
  const done: AccountDeleteResult = { kind: 'done', code: 'deleted', message: 'Account deleted.' }

  it('enables the button only when the typed email is the account email', () => {
    expect(emailConfirms('  ASHA@example.com ', email)).toBe(true)
    expect(emailConfirms('asha@example.co', email)).toBe(false)
    expect(emailConfirms('', '')).toBe(false)
    const typing = step({ step: 'idle' }, { type: 'open' }, { type: 'type', typed: 'asha@' })
    expect(deleteCardView(typing, email)).toMatchObject({ open: true, canSubmit: false, mismatch: false })
    const wrong = step(typing, { type: 'type', typed: 'ravi@example.com' })
    expect(deleteCardView(wrong, email)).toMatchObject({ canSubmit: false, mismatch: true })
    const right = step(typing, { type: 'type', typed: email })
    expect(deleteCardView(right, email)).toMatchObject({ canSubmit: true, mismatch: false })
  })

  it('locks the form while loading, and a failure keeps the card open with its message', () => {
    const loading = step({ step: 'idle' }, { type: 'open' }, { type: 'type', typed: email }, { type: 'submit' })
    expect(deleteCardView(loading, email)).toMatchObject({ loading: true, canSubmit: false })
    expect(step(loading, { type: 'type', typed: 'x' })).toBe(loading)
    expect(step(loading, { type: 'cancel' })).toBe(loading)
    const after = step(loading, { type: 'answer', result: failed })
    expect(deleteCardView(after, email)).toMatchObject({ open: true, error: failed.message, done: null, canSubmit: true })
  })

  it('keeps failed, refused and done apart', () => {
    const loading = step({ step: 'idle' }, { type: 'open' }, { type: 'type', typed: email }, { type: 'submit' })
    const refused = step(loading, { type: 'answer', result: readAccountDeleteAnswer(403, { code: 'refused_approved_seller' }) })
    const views = [
      deleteCardView(step(loading, { type: 'answer', result: failed }), email),
      deleteCardView(refused, email),
      deleteCardView(step(loading, { type: 'answer', result: done }), email),
    ]
    expect(views.map(v => [Boolean(v.error), Boolean(v.refusal), Boolean(v.done)])).toEqual([
      [true, false, false], [false, true, false], [false, false, true],
    ])
    expect(deleteCardView(refused, email).canSubmit).toBe(false)
  })

  it('an answer that arrives outside loading changes nothing', () => {
    expect(step({ step: 'idle' }, { type: 'answer', result: done })).toEqual({ step: 'idle' })
  })
})

describe('the card in the page', () => {
  const card = read('src/components/profile/DeleteAccountCard.tsx')
  const profile = read('src/pages/Profile.tsx')
  const store = read('src/store/store.ts')
  const css = read('src/styles/legacy/12-pages.css')

  it('sits in the Account section, below Log out', () => {
    const account = profile.slice(profile.indexOf('<Section id="account"'))
    expect(account.indexOf('<DeleteAccountCard')).toBeGreaterThan(account.indexOf('Log out'))
    expect(account.indexOf('<DeleteAccountCard')).toBeLessThan(account.indexOf('</Section>'))
  })

  it('checks the typed email against the Auth session email, as the server does', () => {
    expect(card).toContain('readSessionEmail()')
    expect(card).toContain('const accountEmail = sessionEmail ?? profileEmail')
    expect(store).toMatch(/export async function readSessionEmail[\s\S]*?data\.session\?\.user\?\.email/)
  })

  it('shows the seller line and the contact link, and leaves on success', () => {
    expect(card).toContain('SELLER_KEEP_LINE')
    expect(SELLER_KEEP_LINE).toBe('Plans you sold stay for the buyers who paid. Your name and profile are removed.')
    expect(card).toMatch(/href=\{`mailto:\$\{view\.refusal\.contact\}`\}/)
    expect(card).toContain('onNavigate(ACCOUNT_DELETED_ROUTE)')
    expect(ACCOUNT_DELETED_ROUTE).toBe('/auth?deleted=1')
    expect(read('src/pages/Auth.tsx')).toMatch(/get\('deleted'\) === '1' \? ACCOUNT_DELETED_NOTICE/)
    expect(ACCOUNT_DELETED_NOTICE).toBe('Account deleted.')
  })

  it('sends only the typed email, and clears the session and storage only after success', () => {
    const fn = store.slice(store.indexOf('export async function deleteMyAccount'))
    const body = fn.slice(0, fn.indexOf('\n}\n'))
    expect(body).toContain("JSON.stringify({ email: typedEmail })")
    expect(body).not.toMatch(/userId|user_id|sessionUserId/)
    const success = body.slice(body.indexOf("if (result.kind === 'done')"))
    expect(success).toContain('logout({ localOnly: true })')
    expect(success).toContain('localStorage.clear()')
    expect(success).toContain('sessionStorage.clear()')
  })

  it('moves on motion tokens, with a reduced-motion rule', () => {
    const block = css.slice(css.indexOf('Profile: delete account'))
    expect(block).not.toMatch(/\d+ms/)
    expect(block).toMatch(/var\(--motion-med\) var\(--ease-paper\)/)
    expect(block).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation: none/)
  })
})
