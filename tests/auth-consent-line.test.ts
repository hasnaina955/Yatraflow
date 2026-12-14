// ============ The auth form states 18+ in its consent line, not in a checkbox (#1237) ============
// Node env. A standalone checkbox asked for an 18+ confirmation before Google
// sign-in. It is gone. The consent line names the Terms, the Privacy Policy and
// the declaration. The email sign-up keeps its date of birth check. The scan
// folds CRLF to LF.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const auth = read('../src/pages/Auth.tsx')
const authCss = read('../src/styles/pages/auth.css')
const privacy = read('../src/lib/privacyContent.ts')
const terms = read('../src/lib/termsContent.ts')

describe('the standalone 18+ checkbox is gone', () => {
  it('Auth.tsx has no checkbox, no state and no message for it', () => {
    const gone = [
      'adultConfirmed', 'adultErr', 'adultRef', 'type="checkbox"',
      'I confirm I am 18 or older.', 'Confirm that you are 18 or older to continue.',
    ]
    for (const text of gone) expect(auth, text).not.toContain(text)
  })

  it('no rule of the auth styles names the checkbox', () => {
    expect(authCss).not.toContain('auth-adult')
  })

  it('Google sign-in starts at the button, with no gate before the store call', () => {
    const start = auth.indexOf('async function startGoogleAuth()')
    const call = auth.indexOf('await loginWithGoogle(')
    expect(start).toBeGreaterThan(-1)
    expect(call).toBeGreaterThan(start)
    const body = auth.slice(start, call)
    expect(body).not.toMatch(/if \(!\w+(\.\w+)?\) \{/)
    expect(body).not.toMatch(/\breturn\b/)
  })
})

describe('the consent line', () => {
  const line = auth.slice(auth.indexOf('function ConsentLine()'), auth.indexOf('export function AuthPage'))

  it('names the Terms, the Privacy Policy and the declaration of 18 or older', () => {
    expect(line).toContain('By continuing, you agree to YatraFlow’s')
    expect(line).toContain("{...appLink('/terms')}>Terms</a>")
    expect(line).toContain("{...appLink('/privacy')}>Privacy Policy</a>")
    expect(line).toContain('and confirm you’re 18 or older.')
  })

  it('stands under the Google button and under the button of the email form', () => {
    expect(auth.match(/<ConsentLine \/>/g)).toHaveLength(2)
    const google = auth.indexOf('className="btn btn-outline auth-google-btn"')
    const first = auth.indexOf('<ConsentLine />')
    const divider = auth.indexOf('className="auth-divider"')
    expect(google).toBeLessThan(first)
    expect(first).toBeLessThan(divider)
    const submit = auth.indexOf('className="btn btn-primary auth-submit"')
    const second = auth.indexOf('<ConsentLine />', first + 1)
    expect(submit).toBeLessThan(second)
  })

  it('reaches both pages through the shared link helper', () => {
    expect(line).not.toContain('href="/terms"')
    expect(line).not.toContain('href="/privacy"')
  })

  it('is a hint line under Google, centred in the block', () => {
    expect(authCss).toContain('.auth-oauth .auth-consent { margin: 0; text-align: center; }')
  })
})

describe('the email sign-up keeps its date of birth check', () => {
  it('still refuses a person under 18 before the store call', () => {
    const gate = auth.indexOf('isAdultSignup(dob')
    expect(gate).toBeGreaterThan(-1)
    expect(gate).toBeLessThan(auth.indexOf('await signup('))
  })
})

describe('the policy text matches the new flow', () => {
  it('the privacy policy names the consent line and the email sign-up check', () => {
    expect(privacy).toContain('When you continue to sign in or sign up, you confirm that you are 18 or older.')
    expect(privacy).toContain('When you sign up with your email, we also ask for your date of birth.')
    expect(privacy).toContain('We never store your date of birth.')
    expect(privacy).not.toContain('we ask you to confirm your age')
  })

  it('the terms keep the rule that a user is at least 18', () => {
    expect(terms).toContain('You must be at least 18 years old.')
  })
})
