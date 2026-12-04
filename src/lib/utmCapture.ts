import { redactSnapshotUrl } from './snapshot'
import { redactClaimUrl } from './claimPrivacy'
import { supabase } from './supabase'

type Tags = { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null }
type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const hasControl = (text: string) => [...text].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)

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
    if (['source', 'medium', 'campaign', 'content', 'term'].some(name => hasControl(params.get(`utm_${name}`) ?? ''))) return null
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

export function validPendingTouch(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const p = Object.fromEntries(Object.entries(value))
  const keys = ['p_anon_id', 'p_landing_path', 'p_referrer_host', 'p_source', 'p_medium', 'p_campaign', 'p_content', 'p_term', 'p_first']
  const tags = [p.p_source, p.p_medium, p.p_campaign, p.p_content, p.p_term]
  return Object.keys(p).length === keys.length && keys.every(key => key in p)
    && Object.values(p).every(item => typeof item !== 'string' || !hasControl(item))
    && typeof p.p_anon_id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(p.p_anon_id)
    && typeof p.p_landing_path === 'string' && p.p_landing_path.startsWith('/') && p.p_landing_path.length <= 300
    && (p.p_referrer_host === null || typeof p.p_referrer_host === 'string' && p.p_referrer_host.length <= 100)
    && tags.every(tag => tag === null || typeof tag === 'string' && tag.length <= 100) && tags.some(tag => typeof tag === 'string' && tag.trim().length > 0)
    && typeof p.p_first === 'boolean'
}

function readPending(storage: StorageAccess): unknown[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem('yf_pending_touch') ?? '[]')
    return (Array.isArray(parsed) ? parsed : [parsed]).slice(-5)
  } catch { return [] }
}

export async function flushPendingTouch(storage: StorageAccess, send: (payload: Record<string, unknown>) => Promise<unknown>): Promise<boolean> {
  try {
    const queue = readPending(storage)
    if (!queue.length) { storage.removeItem('yf_pending_touch'); return true }
    for (const payload of queue) {
      if (validPendingTouch(payload)) {
        const status = await send(payload)
        if (status !== 'recorded' && status !== 'rejected') return false
      }
      const entries = readPending(storage)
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
        const send = async (payload: Record<string, unknown>) => { const { data, error } = await supabase.rpc('record_utm_touch', payload); return error ? null : data }
        if (tags) {
          let anonId = storage.getItem('yf_anon_id')
          if (!anonId) { anonId = crypto.randomUUID(); storage.setItem('yf_anon_id', anonId) }
          const first = !storage.getItem('yf_first_touch')
          const url = new URL(href)
          let host: string | null = null
          try { const ref = new URL(document.referrer); if (ref.host !== url.host) host = ref.host } catch { /* No referrer. */ }
          const payload = { p_anon_id: anonId, p_landing_path: safeLandingPath(url.pathname), p_referrer_host: host, p_source: tags.source, p_medium: tags.medium, p_campaign: tags.campaign, p_content: tags.content, p_term: tags.term, p_first: first }
          if (validPendingTouch(payload)) {
            if (first) firstTouch(storage, tags, new Date().toISOString())
            const queue = readPending(storage)
            queue.push(payload)
            storage.setItem('yf_pending_touch', JSON.stringify(queue.slice(-5)))
          }
        }
        onComplete(await flushPendingTouch(storage, send))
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
