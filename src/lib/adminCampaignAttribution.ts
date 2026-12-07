// ============ #1160 — admin campaign attribution client adapter ============
// The admin console gates access before this module is used. The RPC repeats
// the same check, so this file adds no second role check in the client.
//
// The read fails closed. A count that is not a safe whole number, or a text
// field that is not text, makes the whole response malformed. A console that
// renders a friendly zero for a broken read has told the operator something
// false, so the caller gets a rejection and shows Retry instead.
import { supabase } from './supabase'

/** Visible windows. 30 days is the default; there is no native select. */
export const ADMIN_CAMPAIGN_DAYS = [7, 30, 90] as const
export type AdminCampaignWindow = (typeof ADMIN_CAMPAIGN_DAYS)[number]
export const ADMIN_CAMPAIGN_DEFAULT_DAYS: AdminCampaignWindow = 30

export interface AdminCampaignGroup {
  source: string | null
  campaign: string | null
  placement: string | null
  visits: number
  uniqueVisitors: number
  signups: number
  creatorName: string | null
  linkLabel: string | null
}

export interface AdminCampaignReport {
  groups: AdminCampaignGroup[]
  /** The row count before the RPC capped its result. Kept for the showing note. */
  totalGroups: number
}

export interface CampaignLabel {
  primary: string
  secondary: string | null
  manual: boolean
}

const COUNT_FIELDS = ['visits', 'unique_visitors', 'signups', 'total_groups'] as const
const TEXT_FIELDS = ['utm_source', 'utm_campaign', 'utm_content', 'creator_name', 'link_label'] as const

/** A value is a count only when it is a safe, non-negative whole number. */
function readCount(value: unknown, field: string): number {
  let count: number
  if (typeof value === 'number') {
    count = value
  } else if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    count = Number(value.trim())
  } else {
    throw new Error(`Campaign attribution: ${field} is not a count`)
  }
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(`Campaign attribution: ${field} is not a safe count`)
  }
  return count
}

function readText(value: unknown, field: string): string | null {
  if (value === undefined) {
    throw new Error(`Campaign attribution: ${field} is missing`)
  }
  if (value === null) return null
  if (typeof value !== 'string') {
    throw new Error(`Campaign attribution: ${field} is not text`)
  }
  return value
}

/** Map the PostgREST rows to a view model, or reject the whole response. */
export function parseAdminCampaignRows(raw: unknown): AdminCampaignReport {
  if (!Array.isArray(raw)) {
    throw new Error('Campaign attribution: response is not a row list')
  }
  let totalGroups = 0
  const groups = raw.map((row, index) => {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error(`Campaign attribution: row ${index} is not an object`)
    }
    const item = row as Record<string, unknown>
    for (const field of COUNT_FIELDS) {
      if (!(field in item)) {
        throw new Error(`Campaign attribution: row ${index} has no ${field}`)
      }
    }
    for (const field of TEXT_FIELDS) {
      if (!(field in item)) {
        throw new Error(`Campaign attribution: row ${index} has no ${field}`)
      }
    }
    const rowTotal = readCount(item.total_groups, 'total_groups')
    if (index === 0) totalGroups = rowTotal
    if (rowTotal !== totalGroups) {
      throw new Error('Campaign attribution: total_groups differs between rows')
    }
    return {
      source: readText(item.utm_source, 'utm_source'),
      campaign: readText(item.utm_campaign, 'utm_campaign'),
      placement: readText(item.utm_content, 'utm_content'),
      visits: readCount(item.visits, 'visits'),
      uniqueVisitors: readCount(item.unique_visitors, 'unique_visitors'),
      signups: readCount(item.signups, 'signups'),
      creatorName: readText(item.creator_name, 'creator_name'),
      linkLabel: readText(item.link_label, 'link_label'),
    }
  })
  return { groups, totalGroups }
}

/**
 * Referral rows resolve to a creator and a link label. Manual rows keep their
 * own campaign tag as the readable label. The raw tag stays on screen as
 * secondary copy for resolved rows, so a keyboard user is not left with a
 * hover-only tooltip.
 */
export function toCampaignLabel(group: AdminCampaignGroup): CampaignLabel {
  const raw = group.campaign?.trim() ?? ''
  const creator = group.creatorName?.trim() ?? ''
  const link = group.linkLabel?.trim() ?? ''
  if (creator) {
    return {
      primary: creator,
      secondary: [link, raw].filter(Boolean).join(' · ') || null,
      manual: false,
    }
  }
  if (link) {
    return { primary: link, secondary: raw || null, manual: false }
  }
  return {
    primary: raw || 'No campaign tag',
    secondary: raw ? 'Manual campaign' : null,
    manual: true,
  }
}

/** Read the admin report. The signal cancels the request on a window change. */
export async function fetchAdminCampaignAttribution(
  days: AdminCampaignWindow,
  signal?: AbortSignal,
): Promise<AdminCampaignReport> {
  const request = supabase.rpc('admin_campaign_attribution', { p_days: days })
  if (signal) request.abortSignal(signal)
  const { data, error } = await request
  if (error) {
    console.error('[yatraflow] admin campaign-attribution read failed', error)
    throw error
  }
  return parseAdminCampaignRows(data)
}
