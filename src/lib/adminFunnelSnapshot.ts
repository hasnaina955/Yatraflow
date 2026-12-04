import type { GrowthPoint } from './adminStats'
import type { ShareAttributionRow } from './unlock'
import { SHARE_SOURCE_LABELS } from './shareUrl'

export const ADMIN_ATTRIBUTION_DAYS = 90
export const ADMIN_LIFETIME_NOTE = 'These cached lifetime figures include demo and imported trips.'
export const ADMIN_ATTRIBUTION_NOTE = 'Views and forks count separate publication sessions. Card forks can occur without a publication view. This activity ratio does not measure visitor conversion.'

export const adminPercent = (value: number) => `${value.toFixed(1)}%`
export const adminWeekDate = (at: number) => new Date(at).toISOString().slice(0, 10)
export const adminShareSource = (source: string) => SHARE_SOURCE_LABELS[source] ?? source
export const adminForkRatio = (views: number, forks: number) =>
  views === 0 ? 'Not available' : adminPercent((forks / views) * 100)

interface FunnelSnapshot {
  capturedAt: number
  lifetime: { views: number; forks: number } | null
  growth: GrowthPoint[] | null
  attribution: ShareAttributionRow[] | null
}

export function formatAdminFunnelSnapshot({ capturedAt, lifetime, growth, attribution }: FunnelSnapshot): string {
  return [
    `YatraFlow funnel snapshot | ${adminWeekDate(capturedAt)} UTC`,
    '',
    'Lifetime publication activity',
    lifetime
      ? `${lifetime.views} views · ${lifetime.forks} forks · ${adminForkRatio(lifetime.views, lifetime.forks)} fork/view activity ratio`
      : 'Unavailable',
    ADMIN_LIFETIME_NOTE,
    '',
    'Growth · Last 12 weeks (week starts Monday UTC)',
    ...(growth?.map(({ week, signups, trips }) => `${adminWeekDate(week)} · ${signups} signups · ${trips} trips`) ?? ['Unavailable']),
    '',
    `Share attribution · Last ${ADMIN_ATTRIBUTION_DAYS} days`,
    ...(attribution
      ? attribution.map(({ source, views, forks }) => `${adminShareSource(source)} · ${views} views · ${forks} forks · ${adminForkRatio(views, forks)} fork/view activity ratio`)
      : ['Unavailable']),
    ...(attribution?.length === 0 ? ['No recorded traffic'] : []),
    ADMIN_ATTRIBUTION_NOTE,
  ].join('\n')
}
