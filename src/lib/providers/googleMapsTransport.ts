import { isSupabaseConfigured, supabase } from '../supabase'
import { Capacitor } from '@capacitor/core'

export function fixtureGoogleKey(): string {
  return import.meta.env.MODE === 'test' ? (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim() : ''
}

export function googleMapsProxyEnabled(): boolean {
  return import.meta.env.VITE_GOOGLE_MAPS_PROXY === 'on' && isSupabaseConfigured &&
    typeof location !== 'undefined' && /^https?:$/.test(location.protocol) && !Capacitor.isNativePlatform()
}

// A refused account stays paused across Map remounts without consuming more
// proxy requests. Keep only the last account, never the token.
let dailyRefusal: { accountId: string; resetAt: number } | null = null

export function nextMapsDailyReset(now = Date.now()): number {
  const date = new Date(now)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)
}

export async function requestGoogleMaps(op: string, request: unknown, signal?: AbortSignal): Promise<Response> {
  signal?.throwIfAborted()
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  const accountId = data.session?.user?.id
  if (!token) return new Response(null, { status: 401 })
  signal?.throwIfAborted()
  if (accountId && dailyRefusal?.accountId === accountId && dailyRefusal.resetAt > Date.now()) {
    return Response.json({ code: 'MAPS_USER_DAILY_LIMIT', resetAt: dailyRefusal.resetAt }, { status: 429 })
  }
  const timeout = AbortSignal.timeout(14000)
  const combined = signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal ?? timeout
  const response = await fetch('/api/google-maps', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ op, request }),
    signal: combined,
  })
  if (accountId && response.status === 429) {
    const payload = await response.clone().json().catch(() => null)
    if (payload?.code === 'MAPS_USER_DAILY_LIMIT') {
      dailyRefusal = { accountId, resetAt: typeof payload.resetAt === 'number' ? payload.resetAt : nextMapsDailyReset() }
    }
  }
  return response
}
