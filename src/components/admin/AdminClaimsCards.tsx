// Overview panel: creator claims waiting for a decision. It reads the same
// invitation list as AdminCreatorHandoffPanel and offers the same write action
// (revoke, with the same confirmation). The API has no approve or decline
// action, so this panel adds none.
import { useEffect, useState, type JSX } from 'react'
import '../../styles/pages/admin-panels.css'
import '../../styles/pages/admin-content-claims.css'
import { supabase } from '../../lib/supabase'
import { claimError, record } from '../../lib/creatorClaim'
import {
  CLAIM_LIST_LIMIT,
  claimStatusLabel,
  resolveClaimStatus,
  type ClaimStatus,
} from '../../lib/creatorClaimAdminForm'
import { staggerDelay } from '../../lib/motion'
import { Chip, ConfirmDialog } from '../ui'
import { StateBlock } from '../page/StateBlock'

const API = '/api/admin-creator-claims'
const SHOWN_LIMIT = 3

interface ClaimRow {
  id: string
  target_name: string
  status: ClaimStatus
  expires_at: string
  target_avatar_url?: string | null
  outreach_note?: string | null
  created_at?: string | null
}

function isClaimRow(value: unknown): value is ClaimRow {
  if (!record(value)) return false
  if (typeof value.id !== 'string' || typeof value.target_name !== 'string') return false
  if (value.status !== 'unclaimed' && value.status !== 'claimed' && value.status !== 'revoked' && value.status !== 'expired') return false
  if (typeof value.expires_at !== 'string') return false
  if (!(value.target_avatar_url == null || typeof value.target_avatar_url === 'string')) return false
  if (!(value.outreach_note == null || typeof value.outreach_note === 'string')) return false
  if (!(value.created_at == null || typeof value.created_at === 'string')) return false
  return true
}

async function authorizedHeaders(): Promise<Record<string, string>> {
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session) throw new Error('Sign in to your admin account.')
  return { authorization: `Bearer ${data.session.access_token}` }
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts.slice(0, 2).map(part => part[0]).join('')
  return (letters || '?').toUpperCase()
}

function toneOf(name: string): number {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 7
  return hash + 1
}

function waitingMinutes(createdAt: string | null | undefined, now: number): number | null {
  if (!createdAt) return null
  const started = Date.parse(createdAt)
  if (!Number.isFinite(started)) return null
  return Math.max(0, Math.floor((now - started) / 60000))
}

function formatWaiting(minutes: number): string {
  if (minutes < 60) return `${minutes} m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h`
  return `${Math.floor(hours / 24)} d`
}

function waitingLabel(createdAt: string | null | undefined, now: number): string | null {
  const minutes = waitingMinutes(createdAt, now)
  return minutes === null ? null : formatWaiting(minutes)
}

function formatDate(value: string): string {
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return value
  return new Date(parsed).toLocaleDateString()
}

type ListState = { kind: 'loading' | 'failed' } | { kind: 'ready'; rows: ClaimRow[]; readAt: number }

export function AdminClaimsCards({ onClaimsChanged }: { onClaimsChanged?: () => void } = {}): JSX.Element {
  const [list, setList] = useState<ListState>({ kind: 'loading' })
  const [listRetry, setListRetry] = useState(0)
  const [revoke, setRevoke] = useState<ClaimRow | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [revoked, setRevoked] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const headers = await authorizedHeaders()
        const response = await fetch(API, { headers, signal: controller.signal, cache: 'no-store' })
        const body: unknown = await response.json()
        if (!response.ok || !Array.isArray(body) || !body.every(isClaimRow)) throw new Error('List unavailable')
        if (!controller.signal.aborted) setList({ kind: 'ready', rows: body, readAt: Date.now() })
      } catch {
        if (!controller.signal.aborted) setList({ kind: 'failed' })
      }
    }
    void load()
    return () => controller.abort()
  }, [listRetry])

  function refreshList() {
    setList({ kind: 'loading' })
    setListRetry(n => n + 1)
  }

  async function revokeClaim(id: string) {
    if (revoking) return
    setRevoking(true)
    setRevoked(false)
    setListError(null)
    try {
      const headers = await authorizedHeaders()
      const response = await fetch(`${API}?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers })
      const body: unknown = await response.json()
      if (!response.ok || !record(body) || body.revoked !== true) throw new Error(claimError(body, 'We could not revoke the invitation.'))
      setRevoked(true)
      refreshList()
      onClaimsChanged?.()
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'We could not revoke the invitation.')
    } finally {
      setRevoking(false)
    }
  }

  const rows = list.kind === 'ready' ? list.rows : []
  const now = list.kind === 'ready' ? list.readAt : 0
  const capped = rows.length >= CLAIM_LIST_LIMIT
  const waiting = rows
    .filter(row => resolveClaimStatus(row, now) === 'unclaimed')
    .sort((a, b) => Date.parse(a.created_at ?? a.expires_at) - Date.parse(b.created_at ?? b.expires_at))
  const shown = waiting.slice(0, SHOWN_LIMIT)
  const oldestMinutes = waiting.reduce((max, row) => {
    const minutes = waitingMinutes(row.created_at, now)
    return minutes === null ? max : Math.max(max, minutes)
  }, -1)
  const oldest = oldestMinutes >= 0 ? formatWaiting(oldestMinutes) : null

  return (
    <section className="admp-card admcc-overview" aria-labelledby="admp-claims-title">
      <div className="admp-card-head">
        <div className="admp-head-stack">
          <h2 className="admp-title" id="admp-claims-title">Creator claim invitations</h2>
          {list.kind === 'ready' && rows.length > 0 && (
            <span className="admp-claim-more">
              {capped ? `${waiting.length} unclaimed in the newest ${CLAIM_LIST_LIMIT} invitations` : `${waiting.length} unclaimed`}
            </span>
          )}
        </div>
        {oldest && <span className="admp-badge admp-badge--warn">{capped ? 'Oldest loaded' : 'Oldest'} {oldest}</span>}
      </div>
      {listError && <p className="admp-error" role="alert">{listError}</p>}
      {revoking && <p className="admp-claim-more" role="status">Revoking invitation…</p>}
      {revoked && <p className="admp-claim-more" role="status">Invitation revoked.</p>}
      {list.kind === 'loading' && <StateBlock kind="loading" size="compact" title="Loading creator claims" />}
      {list.kind === 'failed' && (
        <StateBlock kind="failed" size="compact" title="Could not load creator claims" body="Check your connection and try again."
          actions={<button type="button" className="btn btn-outline btn-sm" onClick={refreshList}>Retry</button>} />
      )}
      {list.kind === 'ready' && rows.length === 0 && (
        <StateBlock kind="empty" size="compact" title="No invitations yet" body="Create an invitation in the Creator claims tab to see it here." />
      )}
      {list.kind === 'ready' && rows.length > 0 && waiting.length === 0 && (
        <StateBlock kind="empty" size="compact"
          title={capped ? `None unclaimed in the newest ${CLAIM_LIST_LIMIT} invitations` : 'No unclaimed invitations'}
          body="New invitations appear here until a creator claims them or the link expires." />
      )}
      {list.kind === 'ready' && shown.length > 0 && (
        <div className="admp-claim-list">
          {shown.map((row, index) => {
            const status = resolveClaimStatus(row, now)
            const wait = waitingLabel(row.created_at, now)
            return (
              <article className="admp-claim" key={row.id} style={{ animationDelay: staggerDelay(index) }}>
                <div className="admp-claim-head">
                  <span className={`admp-claim-avatar admp-avatar-tone-${toneOf(row.target_name)}`} aria-hidden="true">
                    {row.target_avatar_url
                      ? <img src={row.target_avatar_url} alt="" loading="lazy" />
                      : initialsOf(row.target_name)}
                  </span>
                  <span className="admp-claim-who">
                    <b>{row.target_name}</b>
                    <span>Expires {formatDate(row.expires_at)}</span>
                  </span>
                  {wait && <span className="admp-claim-wait">{wait}</span>}
                </div>
                {row.outreach_note && (
                  <p className="admp-claim-note" title={row.outreach_note}>{row.outreach_note}</p>
                )}
                <div className="admp-claim-actions">
                  <Chip tone={status === 'unclaimed' ? 'teal' : 'danger'}>{claimStatusLabel(status)}</Chip>
                  <button type="button" className="btn btn-outline btn-sm" disabled={revoking} onClick={() => setRevoke(row)}>
                    Revoke
                  </button>
                </div>
              </article>
            )
          })}
          {waiting.length > shown.length && (
            <p className="admp-claim-more">Showing {shown.length} of {waiting.length} unclaimed invitations in this list.</p>
          )}
        </div>
      )}
      <ConfirmDialog open={revoke !== null} title={`Revoke the invitation for ${revoke?.target_name ?? ''}?`}
        body="This deletes the unclaimed trips and disables the link. You cannot undo this." danger
        confirmLabel="Revoke invitation" onClose={() => setRevoke(null)}
        onConfirm={() => { if (revoke) void revokeClaim(revoke.id) }} />
    </section>
  )
}
