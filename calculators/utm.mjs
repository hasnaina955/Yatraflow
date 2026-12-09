// Records a UTM-tagged visit to a calculator page through record_utm_touch, or queues it for the app to retry.
// Loaded by every destination calculator (imported from client.mjs) and by the /trip-cost-calculators/ hub.
// Send tagged visits, or save them for the app to retry.
const arrivalUrl = location.href
const arrivalReferrer = document.referrer
setTimeout(async () => {
  try {
    const url = new URL(arrivalUrl)
    const hasControl = (text) => [...text].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
    if (['source', 'medium', 'campaign', 'content', 'term'].some(name => hasControl(url.searchParams.get(`utm_${name}`) || ''))) return
    const read = (name) => url.searchParams.get(`utm_${name}`)?.trim() || null
    const tags = { source: read('source'), medium: read('medium'), campaign: read('campaign'), content: read('content'), term: read('term') }
    if (!Object.values(tags).some(Boolean) || Object.values(tags).some(value => value && value.length > 100)) return
    let anonId = localStorage.getItem('yf_anon_id')
    if (!anonId) { anonId = crypto.randomUUID(); localStorage.setItem('yf_anon_id', anonId) }
    const first = !localStorage.getItem('yf_first_touch')
    let host = null
    try { const ref = new URL(arrivalReferrer); if (ref.host !== url.host) host = ref.host } catch { /* No referrer. */ }
    const allowed = /^\/((goa|ladakh|meghalaya|rajasthan)-trip-cost-calculator|trip-cost-calculators)\/$/.test(url.pathname)
    const segment = url.pathname.split('/')[1] || ''
    const landing = allowed ? url.pathname : /^[A-Za-z0-9_-]+$/.test(segment) ? `/${segment}` : '/'
    const payload = { p_anon_id: anonId, p_landing_path: landing, p_referrer_host: host, p_source: tags.source, p_medium: tags.medium, p_campaign: tags.campaign, p_content: tags.content, p_term: tags.term, p_first: first }
    const readQueue = () => {
      try { const saved = JSON.parse(localStorage.getItem('yf_pending_touch') || '[]'); return (Array.isArray(saved) ? saved : [saved]).slice(-5) } catch { return [] }
    }
    const valid = (p) => {
      if (!p || typeof p !== 'object' || Array.isArray(p)) return false
      const keys = ['p_anon_id', 'p_landing_path', 'p_referrer_host', 'p_source', 'p_medium', 'p_campaign', 'p_content', 'p_term', 'p_first']
      const values = [p.p_source, p.p_medium, p.p_campaign, p.p_content, p.p_term]
      return Object.keys(p).length === keys.length && keys.every(key => key in p)
        && Object.values(p).every(item => typeof item !== 'string' || !hasControl(item))
        && typeof p.p_anon_id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(p.p_anon_id)
        && typeof p.p_landing_path === 'string' && p.p_landing_path.startsWith('/') && p.p_landing_path.length <= 300
        && (p.p_referrer_host === null || typeof p.p_referrer_host === 'string' && p.p_referrer_host.length <= 100)
        && values.every(value => value === null || typeof value === 'string' && value.length <= 100) && values.some(value => typeof value === 'string' && value.trim().length > 0)
        && typeof p.p_first === 'boolean'
    }
    const queue = readQueue()
    if (valid(payload)) {
      if (first) localStorage.setItem('yf_first_touch', JSON.stringify({ ...tags, at: new Date().toISOString() }))
      queue.push(payload)
    }
    localStorage.setItem('yf_pending_touch', JSON.stringify(queue.slice(-5)))
    const config = window.__YF_SUPABASE__
    for (const pending of readQueue()) {
      if (valid(pending)) {
        if (!config?.url || !config?.anonKey) return
        try {
          const response = await fetch(`${config.url.replace(/\/$/, '')}/rest/v1/rpc/record_utm_touch`, { method: 'POST', headers: { apikey: config.anonKey, Authorization: `Bearer ${config.anonKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(pending) })
          if (!response.ok) return
          const status = await response.json()
          if (status !== 'recorded' && status !== 'rejected') return
        } catch { return }
      }
      const entries = readQueue()
      const index = entries.findIndex(item => JSON.stringify(item) === JSON.stringify(pending))
      if (index >= 0) entries.splice(index, 1)
      if (entries.length) localStorage.setItem('yf_pending_touch', JSON.stringify(entries))
      else localStorage.removeItem('yf_pending_touch')
    }
  } catch { /* Storage is optional. */ }
}, 0)
