import { redactSnapshotUrl } from './snapshot'
import { redactClaimUrl } from './claimPrivacy'
import { supabase } from './supabase'

type Tags = { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null }
type FirstTouch = Tags & { at: string }

export function parseUtm(href: string): Tags | null {
  try {
    if (redactSnapshotUrl(href) !== href || redactClaimUrl(href) !== href) return null
    const params = new URL(href).searchParams
    const read = (name: string) => params.get(`utm_${name}`)?.trim() || null
    const tags = { source: read('source'), medium: read('medium'), campaign: read('campaign'), content: read('content'), term: read('term') }
    if (!Object.values(tags).some(Boolean) || Object.values(tags).some(value => value && value.length > 100)) return null
    return tags
  } catch { return null }
}

export function firstTouch(storage: Pick<Storage, 'getItem' | 'setItem'>, tags: Tags, now: string): boolean {
  if (storage.getItem('yf_first_touch')) return false
  storage.setItem('yf_first_touch', JSON.stringify({ ...tags, at: now }))
  return true
}

export function captureUtm(onComplete: () => void): void {
  try {
    const href = window.location.href
    const tags = parseUtm(href)
    if (!tags) { onComplete(); return }
    const run = () => {
      try {
        const storage = window.localStorage
        let anonId = storage.getItem('yf_anon_id')
        if (!anonId) { anonId = crypto.randomUUID(); storage.setItem('yf_anon_id', anonId) }
        const first = firstTouch(storage, tags, new Date().toISOString())
        const url = new URL(href)
        let host: string | null = null
        try { const ref = new URL(document.referrer); if (ref.host !== url.host) host = ref.host } catch { /* No referrer. */ }
        void Promise.resolve(supabase.rpc('record_utm_touch', { p_anon_id: anonId, p_landing_path: url.pathname, p_referrer_host: host, p_source: tags.source, p_medium: tags.medium, p_campaign: tags.campaign, p_content: tags.content, p_term: tags.term, p_first: first })).catch(() => {})
      } catch { /* Storage and tracking are optional. */ }
      onComplete()
    }
    if ('requestIdleCallback' in window) window.requestIdleCallback(run)
    else setTimeout(run, 0)
  } catch { onComplete() }
}

export async function claimFirstTouch(): Promise<void> {
  try {
    const storage = window.localStorage
    if (storage.getItem('yf_first_touch_claimed')) return
    const anonId = storage.getItem('yf_anon_id')
    const raw = storage.getItem('yf_first_touch')
    if (!anonId || !raw) return
    const tags: FirstTouch = JSON.parse(raw)
    const { error } = await supabase.rpc('claim_first_touch', { p_anon_id: anonId, p_source: tags.source, p_campaign: tags.campaign, p_content: tags.content })
    if (!error) storage.setItem('yf_first_touch_claimed', '1')
  } catch { /* Retry when a profile is available. */ }
}
