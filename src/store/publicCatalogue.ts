import { supabase } from '../lib/supabase'

export type CatalogueDemand = 'session' | 'all' | 'browse' | `guide:${string}`
type Row = Record<string, unknown>
interface Result { data: Row[] | null; error: unknown }
type Reply = Result & { count?: number | null }
type Page = PromiseLike<Reply> & {
  order(column: string): { range(first: number, last: number): PromiseLike<Reply> }
  range(first: number, last: number): PromiseLike<Reply>
}

// The public guide and the creator's editor use the three long text fields.
// A guest list never feeds the editor. A guide page fetches its full row.
const summary = 'id,trip_id,creator_id,title,slug,tagline,cover_image_url,route_summary,duration_days,estimated_budget_per_person_inr,travel_style,best_season,free_day_indexes,premium_price_inr,published_at,refreshed_at,unpublished_at,views,copies,planned_km,best_months,reviewed_at,reviewed_scope,state_codes'
const detail = summary + ',travel_tips,warnings_and_assumptions,subscriber_cta'

// A partial response cannot authorize deleting missing entries on reconnect.
// Use the actual page length because the server may cap requests below 1000.
async function pages(query: () => Page): Promise<Result> {
  const rows: Row[] = []
  const seen = new Set<unknown>()
  let total: number | undefined
  do {
    const request = query()
    // Older clients and local adapters can provide a single unpaged response.
    if (typeof request.range !== 'function') return await request
    const page = await request.order('id').range(rows.length, rows.length + 999)
    if (page.error) return { data: null, error: page.error }
    if (!Array.isArray(page.data) || page.count == null || (total !== undefined && page.count !== total)) {
      return { data: null, error: new Error('Catalogue changed during the read') }
    }
    total = page.count
    for (const row of page.data) {
      if (!row.id || seen.has(row.id)) return { data: null, error: new Error('Invalid catalogue page') }
      seen.add(row.id)
      rows.push(row)
    }
    if (rows.length > total || (!page.data.length && rows.length < total)) {
      return { data: null, error: new Error('Incomplete catalogue page') }
    }
  } while (rows.length < total)
  return { data: rows, error: null }
}

export async function readPublications(demand: CatalogueDemand = 'all'): Promise<Result> {
  const id = demand.startsWith('guide:') ? demand.slice(6) : null
  const columns = demand === 'browse' ? summary : detail
  const read = async (projection: string): Promise<Result> => {
    if (id !== null) return await supabase.from('published_itineraries').select(projection).eq('id', id) as unknown as Result
    return pages(() => supabase.from('published_itineraries').select(projection, { count: 'exact' }) as unknown as Page)
  }
  const result = await read(columns)
  // Some installations lack optional publication facts or slugs.
  if (result.error && typeof result.error === 'object' && 'code' in result.error
    && result.error.code === '42703') return read('*')
  return result
}

export function readProfileCards(ids?: string[]): Promise<Result> {
  if (ids) return ids.length === 0
    ? Promise.resolve({ data: [], error: null })
    : Promise.resolve(supabase.rpc('get_public_profile_cards', { p_ids: ids }))
  return pages(() => supabase.rpc('get_public_profile_cards', {}, { count: 'exact' }) as unknown as Page)
}
