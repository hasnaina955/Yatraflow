// ============ Google OAuth (web + Android Capacitor) ============
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { PRIVACY_POLICY_VERSION } from '../src/lib/privacyConsent'
import {
  NATIVE_OAUTH_REDIRECT_URL,
  OAUTH_NEXT_STORAGE_KEY,
  consumeOAuthNext,
  parseOAuthCallbackUrl,
  readWebOAuthError,
  stashOAuthNext,
  webOAuthRedirectUrl,
  type OAuthStorage,
} from '../src/lib/oauthCallback'

const source = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function memoryStorage(): OAuthStorage {
  const map = new Map<string, string>()
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, val) => { map.set(key, val) },
    removeItem: key => { map.delete(key) },
  }
}

describe('oauthCallback helpers', () => {
  it('builds web redirect URLs with validated next paths', () => {
    expect(webOAuthRedirectUrl('https://www.yatraflow.in', '/trips')).toBe('https://www.yatraflow.in/auth')
    expect(webOAuthRedirectUrl('https://www.yatraflow.in', '/join/ABC123')).toBe(
      'https://www.yatraflow.in/auth?next=%2Fjoin%2FABC123',
    )
    expect(webOAuthRedirectUrl('https://www.yatraflow.in', 'https://evil.example')).toBe(
      'https://www.yatraflow.in/auth',
    )
  })

  it('stashes and consumes the post-login route safely', () => {
    const store = memoryStorage()
    stashOAuthNext(store, '/new')
    expect(store.getItem(OAUTH_NEXT_STORAGE_KEY)).toBe('/new')
    expect(consumeOAuthNext(store)).toBe('/new')
    expect(store.getItem(OAUTH_NEXT_STORAGE_KEY)).toBeNull()
    expect(consumeOAuthNext(store)).toBe('/trips')
  })

  it('parses native PKCE deep links and ignores unrelated URLs', () => {
    expect(parseOAuthCallbackUrl('https://www.yatraflow.in/auth?code=123')).toEqual({ matched: false })
    expect(parseOAuthCallbackUrl('app.yatraflow.mobile://trip/abc')).toEqual({ matched: false })
    expect(parseOAuthCallbackUrl(`${NATIVE_OAUTH_REDIRECT_URL}?code=pkce-code-1`)).toEqual({
      matched: true,
      code: 'pkce-code-1',
    })
    expect(parseOAuthCallbackUrl(`${NATIVE_OAUTH_REDIRECT_URL}?error=access_denied&error_description=User+denied`)).toEqual({
      matched: true,
      error: 'User denied',
    })
  })

  it('reads web OAuth errors cleanly', () => {
    expect(readWebOAuthError('?code=abc', '')).toBeNull()
    expect(readWebOAuthError('?error=access_denied', '')).toBe('Google sign-in was cancelled.')
    expect(readWebOAuthError('', '#error_description=Bad+request')).toBe('Bad request')
  })
})

describe('store Google OAuth actions', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('starting Google sign-in remembers the current version on web and clears on error', async () => {
    const session = memoryStorage()
    vi.stubGlobal('sessionStorage', session)
    vi.stubGlobal('window', { location: { origin: 'https://www.yatraflow.in' } })
    let fail = false
    const signInWithOAuth = vi.fn().mockImplementation(async () => ({
      data: fail ? null : { url: 'https://accounts.google.com/o/oauth2/v2/auth' },
      error: fail ? { message: 'boom' } : null,
    }))
    vi.doMock('../src/lib/supabase', () => ({
      isSupabaseConfigured: true,
      supabaseSessionKey: 'sb-test-auth-token',
      supabase: {
        auth: {
          signInWithOAuth,
          getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
          onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        },
      },
    }))
    vi.doMock('../src/lib/native', () => ({
      isNative: false,
      isAndroid: false,
      openAuthBrowser: vi.fn(),
      closeAuthBrowser: vi.fn(),
    }))

    const store = await import('../src/store/store')
    const ok = await store.loginWithGoogle('/trips')
    expect(ok).toEqual({ ok: true, redirected: true })
    expect(session.getItem('yf.pendingGooglePrivacyVersion')).toBe(PRIVACY_POLICY_VERSION)

    fail = true
    const bad = await store.loginWithGoogle('/trips')
    expect(bad.ok).toBe(false)
    expect(session.getItem('yf.pendingGooglePrivacyVersion')).toBeNull()
  })

  it('uses browser redirect on web and Chrome Custom Tabs on native', async () => {
    const session = memoryStorage()
    vi.stubGlobal('sessionStorage', session)
    const signInWithOAuth = vi.fn().mockResolvedValue({
      data: { url: 'https://accounts.google.com/o/oauth2/v2/auth' },
      error: null,
    })
    const exchangeCodeForSession = vi.fn().mockResolvedValue({
      data: { session: { access_token: 'native-access', refresh_token: 'native-refresh' } },
      error: null,
    })
    const openAuthBrowser = vi.fn().mockResolvedValue(true)
    const closeAuthBrowser = vi.fn().mockResolvedValue(undefined)

    vi.doMock('../src/lib/supabase', () => ({
      isSupabaseConfigured: true,
      supabaseSessionKey: 'sb-test-auth-token',
      supabase: {
        auth: {
          signInWithOAuth,
          exchangeCodeForSession,
          setSession: vi.fn().mockResolvedValue({ error: null }),
          getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
          onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        },
      },
    }))

    // The native sign-in uses the PKCE client, so the same auth calls are mocked there.
    vi.doMock('../src/lib/nativeOAuthClient', () => ({
      nativeOAuthClient: () => ({ auth: { signInWithOAuth, exchangeCodeForSession } }),
      clearNativeOAuthStorage: vi.fn(),
      pendingNativeOAuthFlow: () => ({ flowId: 'flow-1' }),
      stashNativeOAuthFlow: vi.fn(),
    }))

    vi.doMock('../src/lib/native', () => ({
      isNative: true,
      isAndroid: true,
      openAuthBrowser,
      closeAuthBrowser,
    }))

    const store = await import('../src/store/store')
    const start = await store.loginWithGoogle('/join/TRIP1')
    expect(start).toEqual({ ok: true, redirected: true })
    expect(session.getItem('yf.pendingGooglePrivacyVersion')).toBe(PRIVACY_POLICY_VERSION)
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: NATIVE_OAUTH_REDIRECT_URL,
        skipBrowserRedirect: true,
      },
    })
    expect(openAuthBrowser).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth')

    const callbackUrl = `${NATIVE_OAUTH_REDIRECT_URL}?code=native-code-42`
    const first = await store.completeNativeOAuthCallback(callbackUrl)
    expect(first).toEqual({ handled: true, ok: true, next: '/trips' })
    expect(session.getItem('yf.pendingGooglePrivacyVersion')).toBe(PRIVACY_POLICY_VERSION)
    expect(closeAuthBrowser).toHaveBeenCalledTimes(1)
    expect(exchangeCodeForSession).toHaveBeenCalledWith('native-code-42', { flowId: 'flow-1' })

    const duplicate = await store.completeNativeOAuthCallback(callbackUrl)
    expect(duplicate).toEqual({ handled: false })
    expect(exchangeCodeForSession).toHaveBeenCalledTimes(1)
  })
})

describe('Google OAuth wiring pins', () => {
  it('needs no tick before Google sign-in: the consent line carries the 18+ declaration (#1237)', () => {
    const auth = source('../src/pages/Auth.tsx')
    expect(auth).not.toContain('adultConfirmed')
    expect(auth).not.toContain('type="checkbox"')
    expect(auth).toContain('By continuing, you confirm that you’re 18 or older')
    expect(auth).toContain('<ConsentLine canCreateAccount={!isNative || mode === \'signup\'} />')
    expect(auth.match(/<ConsentLine /g)).toHaveLength(1)
    expect(auth.indexOf('onClick={startGoogleAuth}')).toBeGreaterThan(-1)
    expect(auth.indexOf('await loginWithGoogle(')).toBeGreaterThan(-1)
  })

  it('registers Android deep-link intent filter and the native PKCE client', () => {
    const manifest = source('../android/app/src/main/AndroidManifest.xml')
    const supabaseSrc = source('../src/lib/supabase.ts')
    const nativeSrc = source('../src/lib/nativeOAuthClient.ts')
    const appSrc = source('../src/App.tsx')
    expect(manifest).toContain('android:scheme="app.yatraflow.mobile"')
    expect(manifest).toContain('android:host="auth"')
    expect(manifest).toContain('android:path="/callback"')
    expect(supabaseSrc).not.toContain('flowType')
    expect(nativeSrc).toContain("flowType: 'pkce'")
    expect(appSrc).toContain('registerOAuthDeepLink(')
  })
})

describe('PKCE stays on the native Google sign-in only', () => {
  const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
  it('keeps the main client on the default flow', () => {
    expect(read('src/lib/supabase.ts')).not.toMatch(/flowType/)
  })
  it('uses PKCE in the native client', () => {
    expect(read('src/lib/nativeOAuthClient.ts')).toMatch(/flowType: 'pkce'/)
  })
  it('never takes tokens straight from the deep link', () => {
    const store = read('src/store/store.ts')
    const start = store.indexOf('export async function completeNativeOAuthCallback')
    const body = store.slice(start, store.indexOf('\nexport ', start + 10))
    expect(start).toBeGreaterThan(-1)
    expect(body).not.toMatch(/parsed\.accessToken|parsed\.refreshToken/)
    expect(body).toMatch(/nativeOAuthClient\(\)\.auth\.exchangeCodeForSession/)
  })
})

describe('native callback guard', () => {
  const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
  it('ignores a callback when no sign-in is pending, before touching the browser', () => {
    const store = read('src/store/store.ts')
    const start = store.indexOf('export async function completeNativeOAuthCallback')
    const body = store.slice(start, store.indexOf('\nexport ', start + 10))
    expect(body.indexOf('pendingNativeOAuthFlow()')).toBeGreaterThan(-1)
    expect(body.indexOf('pendingNativeOAuthFlow()')).toBeLessThan(body.indexOf('closeAuthBrowser()'))
  })
  it('limits the Android link to the exact callback path', () => {
    const manifest = read('android/app/src/main/AndroidManifest.xml')
    expect(manifest).toMatch(/android:path="\/callback"/)
    expect(manifest).not.toMatch(/android:pathPrefix="\/callback"/)
  })
})
describe('Google sign-in is web-only for now', () => {
  const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
  it('hides the Google button in the Android shell', () => {
    const auth = read('src/pages/Auth.tsx')
    const guard = auth.indexOf('{!isNative && (')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(auth.indexOf('className="auth-oauth"'))
  })
})
