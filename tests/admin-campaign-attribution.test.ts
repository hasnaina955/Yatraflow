// ============ #1160 — client side of the campaign attribution report ============
// The adapter fails closed on a malformed response, and the console shows one
// report under Share attribution. These tests pin both halves without a DOM.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  parseAdminCampaignRows, toCampaignLabel, type AdminCampaignGroup,
} from '../src/lib/adminCampaignAttribution'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/** Code only. Explanatory comments quote labels and would skew source pins. */
function codeOf(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(line => !/^\s*(\/\/|--)/.test(line))
    .join('\n')
}

function row(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    utm_source: 'copy', utm_campaign: 'creator-1:link-2', utm_content: 'card',
    visits: 4, unique_visitors: 3, signups: 1,
    creator_name: 'Asha', link_label: 'Goa plan', total_groups: 2,
    ...over,
  }
}

afterEach(() => {
  vi.doUnmock('../src/lib/supabase')
  vi.restoreAllMocks()
  vi.resetModules()
})

describe('parseAdminCampaignRows', () => {
  it('accepts counts as numbers or numeric strings and keeps null text', () => {
    const report = parseAdminCampaignRows([
      row({ visits: '4', unique_visitors: '3', signups: '1', total_groups: '2' }),
      row({ utm_source: null, creator_name: null, link_label: null, utm_content: null, visits: 0, unique_visitors: 0, signups: 0 }),
    ])
    expect(report.totalGroups).toBe(2)
    expect(report.groups).toHaveLength(2)
    expect(report.groups[0]).toEqual({
      source: 'copy', campaign: 'creator-1:link-2', placement: 'card',
      visits: 4, uniqueVisitors: 3, signups: 1,
      creatorName: 'Asha', linkLabel: 'Goa plan',
    })
    expect(report.groups[1].source).toBeNull()
    expect(report.groups[1].creatorName).toBeNull()
    expect(report.groups[1].visits).toBe(0)
  })

  it('has no rows and no groups when the report is empty', () => {
    expect(parseAdminCampaignRows([])).toEqual({ groups: [], totalGroups: 0 })
  })

  it.each([
    ['a non-list', 'not a list'],
    ['a null row', [null]],
    ['a missing count', [row({ visits: undefined })]],
    ['a missing text field', [row({ utm_campaign: undefined })]],
    ['a decimal count', [row({ visits: 1.5 })]],
    ['a negative count', [row({ signups: -1 })]],
    ['an unsafe count', [row({ visits: Number.MAX_SAFE_INTEGER + 1 })]],
    ['a numeric text count', [row({ visits: 'four' })]],
    ['an exponential count string', [row({ visits: '1e3' })]],
    ['a boolean count', [row({ signups: true })]],
    ['a numeric text field', [row({ creator_name: 7 })]],
    ['a differing total', [row(), row({ total_groups: 9 })]],
  ])('rejects %s', (_label, raw) => {
    expect(() => parseAdminCampaignRows(raw)).toThrow(/Campaign attribution/)
  })
})

describe('toCampaignLabel', () => {
  const base: AdminCampaignGroup = {
    source: 'copy', campaign: 'creator-1:link-2', placement: 'card',
    visits: 4, uniqueVisitors: 3, signups: 1,
    creatorName: null, linkLabel: null,
  }

  it('groups a creator and a link label, with the raw tag as secondary copy', () => {
    expect(toCampaignLabel({ ...base, creatorName: 'Asha', linkLabel: 'Goa plan' })).toEqual({
      primary: 'Asha', secondary: 'Goa plan · creator-1:link-2', manual: false,
    })
  })

  it('keeps a link label readable when no creator resolves', () => {
    expect(toCampaignLabel({ ...base, linkLabel: 'Goa plan' })).toEqual({
      primary: 'Goa plan', secondary: 'creator-1:link-2', manual: false,
    })
  })

  it('keeps a manual campaign tag as the label', () => {
    expect(toCampaignLabel({ ...base, campaign: 'monsoon-offer' })).toEqual({
      primary: 'monsoon-offer', secondary: 'Manual campaign', manual: true,
    })
  })

  it('names an untagged row without inventing a campaign', () => {
    expect(toCampaignLabel({ ...base, campaign: null, creatorName: '', linkLabel: '  ' })).toEqual({
      primary: 'No campaign tag', secondary: null, manual: true,
    })
  })
})

describe('the client read and its wiring', () => {
  function mockRpc(data: unknown, error: unknown = null) {
    const abortSignal = vi.fn()
    const rpc = vi.fn(() => ({
      abortSignal,
      then: (resolve: (value: { data: unknown; error: unknown }) => unknown) =>
        Promise.resolve({ data, error }).then(resolve),
    }))
    vi.doMock('../src/lib/supabase', () => ({ supabase: { rpc } }))
    return { rpc, abortSignal }
  }

  it('sends the window and the abort signal, then maps the rows', async () => {
    const { rpc, abortSignal } = mockRpc([row({ visits: '4' })])
    const { fetchAdminCampaignAttribution } = await import('../src/lib/adminCampaignAttribution')
    const controller = new AbortController()
    const report = await fetchAdminCampaignAttribution(7, controller.signal)
    expect(rpc).toHaveBeenCalledWith('admin_campaign_attribution', { p_days: 7 })
    expect(abortSignal).toHaveBeenCalledWith(controller.signal)
    expect(report.groups[0].visits).toBe(4)
    expect(report.totalGroups).toBe(2)
  })

  it('rejects a failed read instead of a friendly zero', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockRpc(null, { message: 'permission denied' })
    const { fetchAdminCampaignAttribution } = await import('../src/lib/adminCampaignAttribution')
    await expect(fetchAdminCampaignAttribution(30)).rejects.toThrow()
  })

  it('places one report under Share attribution, with visible window buttons', () => {
    const page = codeOf(read('../src/components/admin/AdminAnalyticsTab.tsx'))
    const panel = codeOf(read('../src/components/admin/AdminCampaignAttribution.tsx'))
    const adapter = codeOf(read('../src/lib/adminCampaignAttribution.ts'))

    expect(page.match(/<AdminCampaignAttribution \/>/g)).toHaveLength(1)
    const shareAt = page.indexOf('Share attribution · Last')
    const campaignAt = page.indexOf('<AdminCampaignAttribution />')
    const revenueAt = page.indexOf('title="Platform revenue"')
    expect(shareAt).toBeGreaterThan(-1)
    expect(campaignAt).toBeGreaterThan(shareAt)
    expect(revenueAt).toBeGreaterThan(-1)
    expect(revenueAt).toBeLessThan(shareAt)

    expect(panel).toContain('semantics="toggle"')
    expect(panel).not.toMatch(/<select\b/)
    expect(panel).toContain('Campaign attribution · Last')
    expect(panel).toContain('Unique browsers')
    expect(panel).toContain('Attributed signups')
    expect(panel).not.toContain('Forks')
    expect(panel).toContain('toCampaignLabel(group)')
    expect(panel).not.toContain('.reduce(')
    expect(panel).not.toMatch(/\btoFixed\b|\bconversion\b|\bratio\b/i)
    expect(panel).not.toContain('useIsAdmin')
    expect(panel).toContain('A signup goes to the first campaign visit recorded in that browser.')
    expect(panel).toContain('Visitor and signup identities stay private.')
    expect(panel).toContain('controller.signal.aborted')
    expect(panel).toContain('ticket !== generation.current')
    expect(panel).toContain('setState(LOADING)')
    expect(panel).toContain('Showing {state.groups.length} of {state.totalGroups} campaign groups')
    expect(adapter).toContain('request.abortSignal(signal)')
    expect(adapter).toContain("rpc('admin_campaign_attribution', { p_days: days })")
  })

  it('keeps the new selectors in the admin CSS owner', () => {
    const css = read('../src/styles/pages/admin.css')
    expect(css).toContain('.adm-campaign-name')
    expect(css).toContain('.adm-campaign-table .num { font-variant-numeric: tabular-nums; }')
  })

  it('ships a final-state change note', () => {
    // The note lives in its pending fragment until a release consumes it into
    // CHANGELOG.md, so accept it in either place.
    let note: string
    try {
      note = read('../changelog.d/pending/4996a7de-439e-48d9-bc9c-873efa6d6ac8.md')
    } catch {
      note = read('../CHANGELOG.md')
    }
    expect(note).toContain('### Added')
    expect(note).toContain('**Admin Analytics shows campaign attribution by campaign group.**')
  })
})
