// This file must be the first import in each standalone admin entry. No
// request falls through to the real HTTP client, even when Vite has a backend.
if (!import.meta.env.DEV || !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  throw new Error('The sample console runs only on a local development server.')
}

const params = new URLSearchParams(location.search)
const now = Date.now()
const date = (days: number) => new Date(now + days * 86_400_000).toISOString()
const sampleNames = new Map([[0, 'Naina Rao'], [1, 'Aman Das'], [2, 'Anu Singh']])
const claims = Array.from({ length: params.has('capped') ? 100 : 3 }, (_, index) => ({
  id: 'sample-' + index,
  target_name: sampleNames.get(index) ?? 'Sample creator ' + index,
  status: index === 1 ? 'claimed' : index === 2 ? 'expired' : 'unclaimed',
  expires_at: date(index === 2 ? -1 : 12),
  created_at: date(-index - 1),
}))
const writes = new Set(['admin_delete_user', 'admin_remove_member', 'admin_delete_trip',
  'admin_set_trip_visibility', 'admin_set_disabled', 'admin_set_creator', 'admin_unpublish'])
const sales = [0, 1, 3, 32, 39].map((days, i) => ({
  creator_id: i === 1 ? 'fx-jyothi' : 'fx-ruchi',
  pub_id: i === 1 ? 'fx-pub-3' : 'fx-pub-1',
  amount_paid_inr: i === 1 ? 299 : 499,
  granted_at: date(-days),
}))

window.fetch = async (input, init) => {
  const request = new Request(input instanceof Request ? input : new URL(input, location.href), init)
  const url = new URL(request.url)
  const resource = url.pathname.split('/').pop() ?? ''
  const error = (message: string) => Response.json({ message, error: message }, { status: 400 })
  if (request.signal.aborted) throw request.signal.reason
  if (params.get('reject') === resource) return error('Simulated refusal. No data changed.')
  if (resource === 'admin-creator-claims') {
    if (request.method === 'DELETE') {
      const row = claims.find(item => item.id === url.searchParams.get('id'))
      if (!row) return error('Invitation not found.')
      row.status = 'revoked'
      return Response.json({ revoked: true })
    }
    if (request.method === 'POST') {
      const data = await request.json()
      claims.unshift({
        id: crypto.randomUUID(), target_name: data.name ?? data.targetName ?? 'Sample creator',
        status: 'unclaimed', expires_at: date(14), created_at: date(0),
      })
      return Response.json({ claimUrl: 'https://example.invalid/claim#' + 'a'.repeat(64) })
    }
    return Response.json(claims.slice(0, 100))
  }
  if (resource === 'published_itineraries' || resource === 'trip_members') {
    const { getSnapshot } = await import('../src/store/store')
    const db = getSnapshot()
    const ids = resource === 'published_itineraries'
      ? db.published.filter(p => 'eq.' + p.creatorId === url.searchParams.get('creator_id')).map(p => ({ id: p.id }))
      : db.trips.flatMap(t => (t.members ?? []).filter(m => m.role === 'owner' && 'eq.' + m.userId === url.searchParams.get('user_id'))
        .map(m => ({ user_id: m.userId, trip_id: t.id })))
    return Response.json(ids, { headers: { 'content-range': '*/' + ids.length } })
  }
  if (resource === 'admin_revenue') return Response.json(sales)
  if (resource === 'admin_share_attribution') {
    return Response.json([{ source: 'direct', views: 80, forks: 1, last_at: date(-1) }])
  }
  if (resource === 'create_funnel_events') return Response.json([], { headers: { 'content-range': '*/0' } })
  if (resource === 'admin_audit') {
    const { getSnapshot } = await import('../src/store/store')
    return Response.json(getSnapshot().adminAudit.map(row => ({
      id: row.id, actor_id: row.actorId, action: row.action, target_type: row.targetType,
      target_id: row.targetId, detail: row.detail, at: row.at,
    })))
  }
  if (resource === 'admin_campaign_attribution') return Response.json([])
  if (writes.has(resource)) {
    if (params.has('pending')) await new Promise(resolve => window.setTimeout(resolve, 1500))
    return Response.json(null)
  }
  return error('This operation is unavailable in the sample console.')
}

export {}
