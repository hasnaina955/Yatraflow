// ============ The auth form states 18+ in its consent line, not in a checkbox (#1237) ============
// Node env. A standalone checkbox asked for an 18+ confirmation before Google
// sign-in. It is gone. The consent line names the Terms, the Privacy Policy and
// the declaration. The email sign-up keeps its date of birth check. The scan
// folds CRLF to LF.
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Capacitor } from '@capacitor/core'
import { AuthPage } from '../src/pages/Auth'
import { readFileSync } from 'node:fs'

// Render the signed-out page without a session, network requests or video.
vi.mock('../src/store/store', () => ({ useDb: () => ({}), currentUser: () => null }))
vi.mock('../src/lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../src/components/AuthCover', () => ({ AuthCoverArt: () => null }))
vi.mock('../src/lib/native', () => ({ get isNative() { return Capacitor.isNativePlatform() } }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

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
  const signup = 'By continuing, you confirm that you’re 18 or older and agree to our Terms. You consent to the use of your personal data to create and manage your account, provide YatraFlow’s services and send you product updates by email, as explained in our Privacy Policy.'
  const login = 'By logging in, you confirm you’re 18 or older. See our Terms and Privacy Policy.'

  for (const native of [false, true]) {
    for (const mode of ['login', 'signup']) {
      it(`shows one consent line on ${native ? 'native' : 'web'} ${mode}`, () => {
        vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(native)
        const prefix = native ? '#' : ''
        vi.stubGlobal('location', new URL(`https://www.yatraflow.in${prefix}/auth?mode=${mode}`))
        const html = renderToStaticMarkup(createElement(AuthPage, { onNavigate: () => {} }))
        expect(html).toContain(`data-mode="${mode}"`)
        expect(html).not.toContain('type="checkbox"')
        expect(html.includes('Continue with Google')).toBe(!native)
        // The 18+ declaration shows once on the page, never twice.
        expect(html.match(/18 or older/g)).toHaveLength(1)
        const notices = [...html.matchAll(/<p id="(auth-consent)" class="hint-text auth-consent">(.+?)<\/p>/g)]
        expect(notices).toHaveLength(1)
        const [, , body] = notices[0]
        // Each way in (Google on the web, and the submit button) names the line.
        const described = html.match(/aria-describedby="auth-consent"/g) ?? []
        expect(described).toHaveLength(native ? 1 : 2)
        expect(body).toContain(`href="${prefix}/terms">Terms</a>`)
        expect(body).toContain(`href="${prefix}/privacy">Privacy Policy</a>`)
        // Google can create an account from either tab, so where Google shows
        // the line carries the full sign-up declaration.
        const emailOnlyLogin = native && mode === 'login'
        expect(body.replace(/<[^>]*>/g, '')).toBe(emailOnlyLogin ? login : signup)
      })
    }
  }

  it('uses the shared link helper for both pages', () => {
    expect(auth).toContain("{...appLink('/terms')}>Terms</a>")
    expect(auth).toContain("{...appLink('/privacy')}>Privacy Policy</a>")
  })

  it('is one centred hint line, and the Google block has none', () => {
    expect(authCss).toContain('.hint-text.auth-consent { margin: 0; text-align: center; }')
    expect(authCss).not.toContain('.auth-oauth .auth-consent')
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
  it('distinguishes the local date check from the Google declaration', () => {
    expect(privacy).toContain('When you create or use a YatraFlow account, you confirm that you are 18 or older.')
    expect(privacy).toContain('For email sign-up, we also ask for your date of birth.')
    expect(privacy).toContain('Your browser or app checks it on your device.')
    expect(privacy).toContain('We do not retain your date of birth.')
    expect(privacy).toContain('For Google sign-in on the web, we rely on your age declaration.')
    expect(privacy).toContain('We do not use Google sign-in to verify your age.')
  })

  it('the Terms keep both age and contractual capacity as account conditions', () => {
    expect(terms).toContain('To create or use a YatraFlow account, you must be at least 18 years old.')
    expect(terms).toContain('legally able to enter into a binding contract under the Indian Contract Act, 1872')
  })
})
