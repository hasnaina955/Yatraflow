// PKCE client for the Android Google sign-in only. The main client keeps the
// default implicit flow, so an email confirmation link works in any browser.
// PKCE stops another app that claims the same URL scheme from using an
// intercepted code. After the exchange, the session moves to the main client.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isRealSupabaseUrl, PLACEHOLDER_SUPABASE_URL } from './authErrors'

export const NATIVE_OAUTH_STORAGE_KEY = 'yatraflow_native_oauth'
/** Marks one Android sign-in in progress; holds the SDK flow id. */
export const NATIVE_OAUTH_FLOW_KEY = 'yatraflow_oauth_flow'
const NO_FLOW_ID = 'none'

/** Record the sign-in that is now in progress. */
export function stashNativeOAuthFlow(flowId: string | null | undefined): void {
  try { window.localStorage.setItem(NATIVE_OAUTH_FLOW_KEY, flowId || NO_FLOW_ID) } catch { /* Storage may be unavailable. */ }
}

/** The pending sign-in, or null when none is in progress. */
export function pendingNativeOAuthFlow(): { flowId: string | null } | null {
  try {
    const raw = window.localStorage.getItem(NATIVE_OAUTH_FLOW_KEY)
    if (!raw) return null
    return { flowId: raw === NO_FLOW_ID ? null : raw }
  } catch { return null }
}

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

/** Remove every key the PKCE client or a sign-in wrote. Never signs out. */
export function clearNativeOAuthStorage(): void {
  try {
    const ls = window.localStorage
    const doomed: string[] = []
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i)
      if (k && (k === NATIVE_OAUTH_FLOW_KEY || k.startsWith(NATIVE_OAUTH_STORAGE_KEY))) doomed.push(k)
    }
    doomed.forEach(k => ls.removeItem(k))
  } catch { /* Storage may be unavailable. */ }
}
