// PKCE client for the Android Google sign-in only. The main client keeps the
// default implicit flow, so an email confirmation link works in any browser.
// PKCE stops another app that claims the same URL scheme from using an
// intercepted code. After the exchange, the session moves to the main client.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isRealSupabaseUrl, PLACEHOLDER_SUPABASE_URL } from './authErrors'

export const NATIVE_OAUTH_STORAGE_KEY = 'yf-native-oauth'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

let client: SupabaseClient | null = null

/** The PKCE client, created on first use so web pages never build it. */
export function nativeOAuthClient(): SupabaseClient {
  if (client) return client
  client = createClient(
    isRealSupabaseUrl(url) ? (url as string) : PLACEHOLDER_SUPABASE_URL,
    anonKey ?? 'public-anon-key-placeholder',
    {
      auth: {
        flowType: 'pkce',
        storageKey: NATIVE_OAUTH_STORAGE_KEY,
        persistSession: true, // keeps the code verifier while the browser sheet is open
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  )
  return client
}

/** Remove the PKCE client's local copy after the main client owns the session. */
export function clearNativeOAuthStorage(): void {
  try {
    window.localStorage.removeItem(NATIVE_OAUTH_STORAGE_KEY)
    window.localStorage.removeItem(`${NATIVE_OAUTH_STORAGE_KEY}-code-verifier`)
  } catch { /* Storage may be unavailable. */ }
}
