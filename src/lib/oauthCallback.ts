// ============ OAuth callback and redirect helpers ============
import { authNext } from './authNext'

export const NATIVE_OAUTH_REDIRECT_URL = 'app.yatraflow.mobile://auth/callback'
export const OAUTH_NEXT_STORAGE_KEY = 'yatraflow_oauth_next'

export interface OAuthStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** Return window.localStorage when available, or null when blocked. */
export function browserOAuthStorage(): OAuthStorage | null {
  try {
    if (typeof window === 'undefined') return null
    return window.localStorage ?? null
  } catch {
    return null
  }
}

export interface ParsedOAuthCallback {
  matched: boolean
  code?: string
  accessToken?: string
  refreshToken?: string
  error?: string
}

/** Build the web OAuth callback URL while keeping a safe in-app next path. */
export function webOAuthRedirectUrl(origin: string, nextPath?: string): string {
  const safeNext = authNext(nextPath ?? null)
  return safeNext === '/trips'
    ? `${origin}/auth`
    : `${origin}/auth?next=${encodeURIComponent(safeNext)}`
}

/** Save the post-login route before opening the system browser on Android. */
export function stashOAuthNext(storage: OAuthStorage | null | undefined, nextPath?: string): void {
  if (!storage) return
  try {
    storage.setItem(OAUTH_NEXT_STORAGE_KEY, authNext(nextPath ?? null))
  } catch { /* Storage may be unavailable. */ }
}

/** Read and clear the saved post-login route after the deep link returns. */
export function consumeOAuthNext(storage: OAuthStorage | null | undefined): string {
  if (!storage) return '/trips'
  try {
    const raw = storage.getItem(OAUTH_NEXT_STORAGE_KEY)
    storage.removeItem(OAUTH_NEXT_STORAGE_KEY)
    return authNext(raw)
  } catch {
    return '/trips'
  }
}

function oauthParam(search: URLSearchParams, hash: URLSearchParams, key: string): string | null {
  const value = search.get(key) ?? hash.get(key)
  if (!value) return null
  const trimmed = value.trim()
  return trimmed || null
}

/** Parse a native deep link returned from Supabase OAuth. */
export function parseOAuthCallbackUrl(rawUrl: string): ParsedOAuthCallback {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return { matched: false }
  }
  if (url.protocol !== 'app.yatraflow.mobile:' || url.hostname !== 'auth' || url.pathname !== '/callback') {
    return { matched: false }
  }
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''))
  const errorDesc = oauthParam(url.searchParams, hash, 'error_description')
  const errorCode = oauthParam(url.searchParams, hash, 'error')
  if (errorDesc || errorCode) {
    return { matched: true, error: errorDesc ?? errorCode ?? 'Google sign-in failed.' }
  }
  const code = oauthParam(url.searchParams, hash, 'code')
  if (code) return { matched: true, code }
  const accessToken = oauthParam(url.searchParams, hash, 'access_token')
  const refreshToken = oauthParam(url.searchParams, hash, 'refresh_token')
  if (accessToken && refreshToken) {
    return { matched: true, accessToken, refreshToken }
  }
  return { matched: true, error: 'Google sign-in did not return a session.' }
}

/** Read an OAuth error from the web callback URL, or null when absent. */
export function readWebOAuthError(search: string, hash: string): string | null {
  const searchParams = new URLSearchParams(search)
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''))
  const errorDesc = oauthParam(searchParams, hashParams, 'error_description')
  const errorCode = oauthParam(searchParams, hashParams, 'error')
  if (!errorDesc && !errorCode) return null
  if (errorCode === 'access_denied') return 'Google sign-in was cancelled.'
  return errorDesc ?? errorCode ?? 'Google sign-in failed.'
}
