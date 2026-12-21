import { record } from './creatorClaim'
import type { ClaimListItem } from './creatorClaimAdminForm'
import { supabase } from './supabase'

export const INVITATIONS_API = '/api/admin-creator-claims'

export interface ClaimRow extends ClaimListItem {
  target_avatar_url?: string | null
  outreach_note?: string | null
  created_at?: string | null
}

export function isClaimRow(value: unknown): value is ClaimRow {
  if (!record(value)) return false
  if (typeof value.id !== 'string' || typeof value.target_name !== 'string') return false
  if (value.status !== 'unclaimed' && value.status !== 'claimed' && value.status !== 'revoked' && value.status !== 'expired') return false
  if (typeof value.expires_at !== 'string') return false
  if (!(value.target_avatar_url == null || typeof value.target_avatar_url === 'string')) return false
  if (!(value.outreach_note == null || typeof value.outreach_note === 'string')) return false
  if (!(value.created_at == null || typeof value.created_at === 'string')) return false
  return true
}

export async function invitationHeaders(): Promise<Record<string, string>> {
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session) throw new Error('Sign in to your admin account.')
  return { authorization: `Bearer ${data.session.access_token}` }
}

/** An unreadable list must stay distinct from a successful empty response. */
export async function readAdminInvitations(signal: AbortSignal): Promise<ClaimRow[]> {
  const headers = await invitationHeaders()
  const response = await fetch(INVITATIONS_API, { headers, signal, cache: 'no-store' })
  if (!response.ok) throw new Error('Could not load creator invitations.')
  const body: unknown = await response.json()
  if (!Array.isArray(body) || !body.every(isClaimRow)) throw new Error('Invalid invitation list.')
  return body
}
