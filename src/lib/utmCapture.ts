import { redactSnapshotUrl } from './snapshot'
import { redactClaimUrl } from './claimPrivacy'
import { supabase } from './supabase'

type Tags = { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null }
type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function safeLandingPath(path: string): string {
  const plain = path.split(/[?#]/, 1)[0] ?? ''
  const publicPaths = ['/', '/explore', '/creators', '/for-creators', '/about', '/faq', '/how-it-works', '/updates', '/privacy', '/trip-cost-calculators/', ...['goa', 'ladakh', 'meghalaya', 'rajasthan'].map(name => `/${name}-trip-cost-calculator/`)]
  if (publicPaths.includes(plain) || /^\/(trip|pub|creator)\/[A-Za-z0-9_-]+$/.test(plain)) return plain
  const first = plain.split('/')[1] ?? ''
  return /^[A-Za-z0-9_-]+$/.test(first) ? `/${first}` : '/'
}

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

export async function flushPendingTouch(storage: StorageAccess, send: (payload: Record<string, unknown>) => Promise<boolean>): Promise<boolean> {
  try {
    const raw = storage.getItem('yf_pending_touch')
    if (!raw) return true
    const parsed: unknown = JSON.parse(raw)
    const queue: unknown[] = Array.isArray(parsed) ? parsed : [parsed]
    for (const payload of queue.slice(0, 5)) {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false
      if (!await send(Object.fromEntries(Object.entries(payload)))) return false
      const current: unknown = JSON.parse(storage.getItem('yf_pending_touch') ?? '[]')
      const entries: unknown[] = Array.isArray(current) ? current : [current]
      const index = entries.findIndex(item => JSON.stringify(item) === JSON.stringify(payload))
      if (index >= 0) entries.splice(index, 1)
      if (entries.length) storage.setItem('yf_pending_touch', JSON.stringify(entries))
      else storage.removeItem('yf_pending_touch')
    }
    return true
  } catch { return false }
}

export function captureUtm(onComplete: (ready: boolean) => void): void {
  try {
    const href = window.location.href
    const tags = parseUtm(href)
    const run = async () => {
      try {
        const storage = window.localStorage
        const send = async (payload: Record<string, unknown>) => !(await supabase.rpc('record_utm_touch', payload)).error
        if (!await flushPendingTouch(storage, send)) { onComplete(false); return }
        if (tags) {
          let anonId = storage.getItem('yf_anon_id')
          if (!anonId) { anonId = crypto.randomUUID(); storage.setItem('yf_anon_id', anonId) }
          const first = firstTouch(storage, tags, new Date().toISOString())
          const url = new URL(href)
          let host: string | null = null
          try { const ref = new URL(document.referrer); if (ref.host !== url.host) host = ref.host } catch { /* No referrer. */ }
          const saved: unknown = JSON.parse(storage.getItem('yf_pending_touch') ?? '[]')
          const queue: unknown[] = Array.isArray(saved) ? saved : [saved]
          if (queue.length >= 5) { onComplete(false); return }
          queue.push({ p_anon_id: anonId, p_landing_path: safeLandingPath(url.pathname), p_referrer_host: host, p_source: tags.source, p_medium: tags.medium, p_campaign: tags.campaign, p_content: tags.content, p_term: tags.term, p_first: first })
          storage.setItem('yf_pending_touch', JSON.stringify(queue))
          if (!await flushPendingTouch(storage, send)) { onComplete(false); return }
        }
        onComplete(true)
      } catch { onComplete(false) }
    }
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => { void run() })
    else setTimeout(() => { void run() }, 0)
  } catch { onComplete(false) }
}

export function claimIsFinal(status: unknown): boolean {
  return status === 'claimed' || status === 'exists' || status === 'not_new' || status === 'no_touch'
}
export function saveClaimStatus(storage: Pick<Storage, 'setItem'>, userId: string, status: unknown): void {
  if (claimIsFinal(status)) storage.setItem(`yf_first_touch_claimed:${userId}`, '1')
}

export async function claimFirstTouch(userId: string): Promise<void> {
  try {
    const storage = window.localStorage
    const key = `yf_first_touch_claimed:${userId}`
    if (storage.getItem(key)) return
    const anonId = storage.getItem('yf_anon_id')
    if (!anonId || !storage.getItem('yf_first_touch')) return
    const { data, error } = await supabase.rpc('claim_first_touch', { p_anon_id: anonId })
    if (!error) saveClaimStatus(storage, userId, data)
  } catch { /* Retry when a profile is available. */ }
}
