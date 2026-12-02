import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isSupabaseConfigured } from './supabase'

let reader: SupabaseClient | undefined

/** Do not send the owner's login or add these rows to the trip cache. */
export async function fetchRoutePostcardPreview(publicationId: string, signal: AbortSignal): Promise<unknown> {
  if (!isSupabaseConfigured) throw new Error('Public preview is unavailable')
  reader ??= createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
    accessToken: async () => null,
  })
  const result = await reader.rpc('get_public_trip', { p_pub_id: publicationId }).abortSignal(signal)
  if (result.error) throw result.error
  return result.data
}
