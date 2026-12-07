import { isSupabaseConfigured, supabase } from '../supabase'
import { Capacitor } from '@capacitor/core'

export function fixtureGoogleKey(): string {
  return import.meta.env.MODE === 'test' ? (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim() : ''
}

export function googleMapsProxyEnabled(): boolean {
  return import.meta.env.VITE_GOOGLE_MAPS_PROXY === 'on' && isSupabaseConfigured &&
    typeof location !== 'undefined' && /^https?:$/.test(location.protocol) && !Capacitor.isNativePlatform()
}

export async function requestGoogleMaps(op: string, request: unknown, signal?: AbortSignal): Promise<Response> {
  signal?.throwIfAborted()
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return new Response(null, { status: 401 })
  signal?.throwIfAborted()
  const timeout = AbortSignal.timeout(14000)
  const combined = signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal ?? timeout
  return fetch('/api/google-maps', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ op, request }),
    signal: combined,
  })
}
