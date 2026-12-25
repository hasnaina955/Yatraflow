import { supabase } from '../lib/supabase'
import { readPages, type ListResult as Result, type ReadScope } from './readPages'

export type CatalogueDemand = 'session' | 'all' | 'browse' | `guide:${string}`
const unrestricted: ReadScope = { live: () => true }

// The public guide and the creator's editor use the three long text fields.
// A guest list never feeds the editor. A guide page fetches its full row.
const summary = 'id,trip_id,creator_id,title,slug,tagline,cover_image_url,route_summary,duration_days,estimated_budget_per_person_inr,travel_style,best_season,free_day_indexes,premium_price_inr,published_at,refreshed_at,unpublished_at,views,copies,planned_km,best_months,reviewed_at,reviewed_scope,state_codes'
const detail = summary + ',travel_tips,warnings_and_assumptions,subscriber_cta'

async function pages(query: () => PromiseLike<Result>, scope: ReadScope, keyQuery?: () => PromiseLike<Result>): Promise<Result> {
  if (!scope.live()) return { data: null, error: new Error('Catalogue read retired') }
  const first = query()
  // Older catalogue adapters return a single response without a range method.
  if (!('range' in first)) {
    const result = await first
    return scope.live() ? result : { data: null, error: new Error('Catalogue read retired') }
  }
  let firstUsed = false
  return readPages(() => {
    if (!firstUsed) { firstUsed = true; return first }
    return query()
  }, scope, ['id'], keyQuery)
}

export async function readPublications(demand: CatalogueDemand = 'all', scope = unrestricted): Promise<Result> {
  const id = demand.startsWith('guide:') ? demand.slice(6) : null
  const columns = demand === 'browse' ? summary : detail
  const read = async (projection: string): Promise<Result> => {
    if (!scope.live()) return { data: null, error: new Error('Catalogue read retired') }
    if (id !== null) {
      const request = supabase.from('published_itineraries').select(projection).eq('id', id)
      if (scope.bearer && request.setHeader) request.setHeader('Authorization', `Bearer ${scope.bearer}`)
      const result = await request as unknown as Result
      return scope.live() ? result : { data: null, error: new Error('Catalogue read retired') }
    }
    return pages(
      () => supabase.from('published_itineraries').select(projection, { count: 'exact' }),
      scope,
      () => supabase.from('published_itineraries').select('id', { count: 'exact' }),
    )
  }
  const result = await read(columns)
  if (!scope.live()) return { data: null, error: new Error('Catalogue read retired') }
  // Some installations lack optional publication facts or slugs.
  if (result.error && typeof result.error === 'object' && 'code' in result.error
    && result.error.code === '42703') return read('*')
  return result
}

export function readProfileCards(ids?: string[], scope = unrestricted): Promise<Result> {
  if (!scope.live()) return Promise.resolve({ data: null, error: new Error('Catalogue read retired') })
  if (ids) {
    if (ids.length === 0) return Promise.resolve({ data: [], error: null })
    const request = supabase.rpc('get_public_profile_cards', { p_ids: ids })
    if (scope.bearer && request.setHeader) request.setHeader('Authorization', `Bearer ${scope.bearer}`)
    return Promise.resolve(request).then(result =>
      scope.live() ? result : { data: null, error: new Error('Catalogue read retired') })
  }
  return pages(() => supabase.rpc('get_public_profile_cards', {}, { count: 'exact' }), scope)
}
