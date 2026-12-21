import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DAY_MS } from '../../lib/dayCount'
import { motionTiming, prefersReducedMotion } from '../../lib/motion'
import type { DailyActive, HealthItem, KpiTile, Loadable } from '../../lib/adminDashboard'

export type AdminWindowDays = 7 | 30 | 90 | 0

const WINDOW_OPTIONS: ReadonlyArray<readonly [AdminWindowDays, string]> = [
  [7, '7 days'],
  [30, '30 days'],
  [90, '90 days'],
  [0, 'All'],
]

const STARS: ReadonlyArray<readonly [number, number, boolean, number]> = [
  [6, 28, false, 0], [11, 72, false, 1], [15, 16, false, 2], [21, 58, true, 3],
  [27, 84, false, 1], [33, 36, false, 4], [39, 12, false, 2], [45, 76, false, 0],
  [51, 48, true, 3], [57, 22, false, 1], [63, 66, false, 4], [69, 32, false, 2],
  [75, 82, true, 0], [81, 18, false, 3], [86, 60, false, 1], [91, 40, false, 4],
  [95, 74, true, 2], [18, 90, false, 0], [42, 64, false, 2], [72, 10, false, 1],
  [8, 52, false, 3], [29, 8, false, 4], [60, 88, false, 2], [88, 26, false, 0],
]

function formatCount(n: number): string {
  return Math.round(n).toLocaleString('en-IN')
}

function formatAxisTick(n: number): string {
  if (n >= 1000) {
    const k = n / 1000
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`
  }
  return String(Math.round(n))
}

function formatShortDate(iso: string): string {
  const parsed = Date.parse(`${iso}T00:00:00Z`)
  if (!Number.isFinite(parsed)) return iso
  return new Date(parsed).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}

function formatLongDate(iso: string): string {
  const parsed = Date.parse(`${iso}T00:00:00Z`)
  if (!Number.isFinite(parsed)) return iso
  return new Date(parsed).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}

function useAnimatedNumber(target: number | null): number | null {
  const [display, setDisplay] = useState<number>(() => (prefersReducedMotion() ? (target ?? 0) : 0))
  const prevRef = useRef<number>(prefersReducedMotion() ? (target ?? 0) : 0)

  useEffect(() => {
    if (target === null || prefersReducedMotion()) {
      prevRef.current = target ?? 0
      return
    }
    const from = prevRef.current
    const start = performance.now()
    const { duration } = motionTiming('--motion-slower')
    const total = Math.max(duration * 2, 0)
    let raf = 0
    const tick = (now: number) => {
      const p = total === 0 ? 1 : Math.min(1, (now - start) / total)
      const eased = 1 - Math.pow(1 - p, 3)
      const value = from + (target - from) * eased
      prevRef.current = value
      setDisplay(value)
      if (p < 1) {
        raf = requestAnimationFrame(tick)
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target])

  if (target === null) return null
  if (prefersReducedMotion()) return target
  return display
}

function deriveStatusLine(health: Loadable<HealthItem[]>): { tone: 'ok' | 'warn' | 'muted'; text: string } {
  if (health.status === 'loading') return { tone: 'muted', text: 'Checking system status…' }
  if (health.status === 'error') return { tone: 'warn', text: 'System status unavailable' }
  const tracked = health.data.filter(item => item.status !== 'untracked')
  if (tracked.length === 0) return { tone: 'muted', text: 'System status · Not tracked yet' }
  const alerts = tracked.filter(item => item.status === 'warn' || item.status === 'slow').length
  if (alerts > 0) {
    return { tone: 'warn', text: `${alerts} ${alerts === 1 ? 'service needs' : 'services need'} attention` }
  }
  return { tone: 'ok', text: 'All systems normal' }
}

function heroWindowLabel(windowDays: AdminWindowDays): string {
  return windowDays === 0 ? 'All time' : `Last ${windowDays} days`
}

function isContiguousSeries(rows: readonly DailyActive[]): boolean {
  if (rows.length <= 1) return true
  const first = Date.parse(`${rows[0].date}T00:00:00Z`)
  const last = Date.parse(`${rows[rows.length - 1].date}T00:00:00Z`)
  if (!Number.isFinite(first) || !Number.isFinite(last)) return false
  return last - first === (rows.length - 1) * DAY_MS
}

function deriveHeadlineStats(rows: readonly DailyActive[], windowDays: AdminWindowDays): {
  total: number
  deltaText: string | null
  deltaUp: boolean | null
} {
  // All-time dailyActiveFrom() omits inactive dates, so never treat it as
  // consecutive calendar weeks.
  if (windowDays === 0) {
    return {
      total: rows.reduce((sum, item) => sum + item.active, 0),
      deltaText: null,
      deltaUp: null,
    }
  }
  const recent = rows.slice(-7)
  const total = recent.reduce((sum, item) => sum + item.active, 0)
  if (rows.length >= 14 && isContiguousSeries(rows.slice(-14))) {
    const previous = rows.slice(-14, -7).reduce((sum, item) => sum + item.active, 0)
    if (previous > 0) {
      const pct = Math.round(((total - previous) / previous) * 100)
      if (pct > 0) return { total, deltaText: `▲ ${pct}% on previous week`, deltaUp: true }
      if (pct < 0) return { total, deltaText: `▼ ${Math.abs(pct)}% on previous week`, deltaUp: false }
      return { total, deltaText: 'No change on previous week', deltaUp: null }
    }
  }
  return { total, deltaText: null, deltaUp: null }
}

function niceMax(peak: number): number {
  if (peak <= 0) return 100
  if (peak <= 10) return 10
  if (peak <= 50) return Math.ceil(peak / 10) * 10
  if (peak <= 200) return Math.ceil(peak / 50) * 50
  if (peak <= 1000) return Math.ceil(peak / 200) * 200
  return Math.ceil(peak / 500) * 500
}

function DailyActiveChart({ daily }: { daily: Loadable<DailyActive[]> }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const chart = useMemo(() => {
    if (daily.status !== 'ready' || daily.data.length === 0) return null
    const rows = daily.data
    const w = 760
    const h = 230
    const left = 42
    const right = 732
    const top = 34
    const bottom = 198
    const plotW = right - left
    const plotH = bottom - top

    const rawMax = Math.max(...rows.map(r => r.active), 0)
    const yMax = niceMax(rawMax)
    const yTicks = [0, yMax / 3, (yMax * 2) / 3, yMax]

    const xAt = (i: number) => (rows.length === 1 ? left + plotW / 2 : left + (i / (rows.length - 1)) * plotW)
    const yAt = (val: number) => bottom - (Math.max(0, val) / yMax) * plotH

    const pts = rows.map((row, i) => ({ x: xAt(i), y: yAt(row.active), row }))
    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
    const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)} ${bottom} L${pts[0].x.toFixed(1)} ${bottom} Z`

    let peakIdx = 0
    for (let i = 1; i < rows.length; i += 1) {
      if (rows[i].active > rows[peakIdx].active) peakIdx = i
    }

    const labelIndices = rows.length <= 5
      ? rows.map((_, i) => i)
      : [0, Math.floor((rows.length - 1) * 0.25), Math.floor((rows.length - 1) * 0.5), Math.floor((rows.length - 1) * 0.75), rows.length - 1]

    return { w, h, left, right, top, bottom, yTicks, yAt, pts, linePath, areaPath, peakIdx, labelIndices }
  }, [daily])

  if (daily.status === 'loading') {
    return (
      <div className="adm-hero-chart-state" role="status">
        <span>Loading daily active chart…</span>
      </div>
    )
  }

  if (daily.status === 'error') {
    return (
      <div className="adm-hero-chart-state adm-hero-chart-state--err" role="status">
        <b>Daily active chart unavailable</b>
        <span>{daily.message}</span>
      </div>
    )
  }

  if (!chart) {
    return (
      <div className="adm-hero-chart-state" role="status">
        <b>Not tracked yet</b>
        <span>No daily active event series is available for this window.</span>
      </div>
    )
  }

  const activeIdx = hoverIdx !== null && hoverIdx >= 0 && hoverIdx < chart.pts.length ? hoverIdx : chart.peakIdx
  const activePt = chart.pts[activeIdx]
  const tipWidth = 176
  const tipHeight = 52
  const tipX = activePt.x > 520 ? activePt.x - tipWidth - 14 : activePt.x + 14
  const tipY = Math.max(8, Math.min(chart.bottom - tipHeight - 8, activePt.y - 24))

  return (
    <div className="adm-hero-chart-wrap" onMouseLeave={() => setHoverIdx(null)}>
      <svg
        className="adm-hero-chart"
        viewBox={`0 0 ${chart.w} ${chart.h}`}
        role="img"
        aria-label="Daily active planners"
      >
        <defs>
          <linearGradient id="admHeroAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3FB8AC" stopOpacity="0.42" />
            <stop offset="1" stopColor="#3FB8AC" stopOpacity="0" />
          </linearGradient>
          <filter id="admHeroGlow">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {chart.yTicks.map((tick, idx) => {
          const y = chart.yAt(tick)
          return (
            <g key={idx}>
              <line x1={chart.left} x2={chart.right} y1={y} y2={y} className="adm-chart-grid" />
              <text x={chart.left - 10} y={y + 4} textAnchor="end" className="adm-chart-axis">
                {formatAxisTick(tick)}
              </text>
            </g>
          )
        })}

        {chart.labelIndices.map(i => (
          <text key={i} x={chart.pts[i].x} y={220} textAnchor="middle" className="adm-chart-axis">
            {formatShortDate(chart.pts[i].row.date)}
          </text>
        ))}

        <path d={chart.areaPath} fill="url(#admHeroAreaGrad)" className="adm-motion-area" />
        <path
          d={chart.linePath}
          pathLength={1}
          fill="none"
          stroke="#3FB8AC"
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#admHeroGlow)"
          className="adm-motion-draw"
        />

        <g className="adm-motion-tip">
          <line
            x1={activePt.x}
            x2={activePt.x}
            y1={chart.top}
            y2={chart.bottom}
            className="adm-chart-cursor"
          />
          <circle
            cx={activePt.x}
            cy={activePt.y}
            r={5.5}
            fill="#3FB8AC"
            stroke="#0C1420"
            strokeWidth={2.5}
          />
          <rect
            x={tipX}
            y={tipY}
            width={tipWidth}
            height={tipHeight}
            rx={12}
            className="adm-chart-tip-box"
          />
          <text x={tipX + 12} y={tipY + 19} className="adm-chart-tip-date">
            {formatLongDate(activePt.row.date)}
          </text>
          <text x={tipX + 12} y={tipY + 39} className="adm-chart-tip-val">
            {formatCount(activePt.row.active)} active
          </text>
        </g>

        {chart.pts.map((pt, idx) => (
          <rect
            key={pt.row.date}
            x={pt.x - (chart.pts.length > 1 ? (chart.right - chart.left) / (chart.pts.length - 1) / 2 : 20)}
            y={chart.top}
            width={chart.pts.length > 1 ? (chart.right - chart.left) / (chart.pts.length - 1) : 40}
            height={chart.bottom - chart.top}
            fill="transparent"
            onMouseEnter={() => setHoverIdx(idx)}
          />
        ))}
      </svg>
    </div>
  )
}

function KpiRow({ kpis }: { kpis: Loadable<KpiTile[]> }) {
  if (kpis.status === 'loading') {
    return (
      <div className="adm-kpi-row" aria-label="Key metrics loading">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="adm-kpi-tile adm-kpi-tile--loading" data-stagger={i}>
            <span className="adm-kpi-label">Loading…</span>
            <span className="adm-kpi-untracked">-</span>
            <span className="adm-kpi-foot">Waiting for data</span>
          </div>
        ))}
      </div>
    )
  }

  if (kpis.status === 'error') {
    return (
      <div className="adm-kpi-error" role="status">
        <b>Metrics unavailable</b>
        <span>{kpis.message}</span>
      </div>
    )
  }

  if (kpis.data.length === 0) {
    return (
      <div className="adm-kpi-error" role="status">
        <b>Not tracked yet</b>
        <span>Key metric tiles have no data source for this window.</span>
      </div>
    )
  }

  return (
    <div className="adm-kpi-row" role="list" aria-label="Key platform metrics">
      {kpis.data.slice(0, 6).map((tile, i) => {
        const untracked = tile.value === null
        return (
          <div
            key={tile.key}
            role="listitem"
            className={`adm-kpi-tile adm-motion-up adm-lift${untracked ? ' adm-kpi-tile--untracked' : ''}`}
            data-stagger={Math.min(i, 5)}
          >
            <span className="adm-kpi-label">{tile.label}</span>
            <div className="adm-kpi-value-row">
              {untracked ? (
                <span className="adm-kpi-untracked">Not tracked yet</span>
              ) : (
                <b className="adm-kpi-value">{tile.value}</b>
              )}
            </div>
            <span className="adm-kpi-foot">
              {tile.delta ? (
                <b className={tile.delta.startsWith('▼') ? 'adm-delta-down' : 'adm-delta-up'}>{tile.delta}</b>
              ) : null}
              {tile.delta ? ' ' : ''}
              {tile.window}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export interface AdminHeroProps {
  header?: ReactNode
  windowDays: AdminWindowDays
  onWindowChange: (days: AdminWindowDays) => void
  daily: Loadable<DailyActive[]>
  kpis: Loadable<KpiTile[]>
  health: Loadable<HealthItem[]>
}

export function AdminHero({
  header,
  windowDays,
  onWindowChange,
  daily,
  kpis,
  health,
}: AdminHeroProps) {
  const status = deriveStatusLine(health)
  const headlineStats = useMemo(
    () => (daily.status === 'ready' && daily.data.length > 0 ? deriveHeadlineStats(daily.data, windowDays) : null),
    [daily, windowDays],
  )
  const animatedTotal = useAnimatedNumber(headlineStats ? headlineStats.total : null)

  return (
    <section className="adm-hero adm-motion-hero" aria-label="Platform overview hero">
      <div className="adm-stars" aria-hidden="true">
        {STARS.map(([leftPct, topPct, large, delaySlot], idx) => (
          <i
            key={idx}
            className={`adm-star${large ? ' adm-star--lg' : ''} adm-star--d${delaySlot}`}
            data-x={leftPct}
            data-y={topPct}
            style={{ left: `${leftPct}%`, top: `${topPct}%` }}
          />
        ))}
      </div>

      {header ? <div className="adm-hero-header">{header}</div> : null}

      <div className="adm-hero-body">
        <div className="adm-hero-summary">
          <span className={`adm-live-line adm-live-line--${status.tone}`}>
            <i className={`adm-live-dot adm-live-dot--${status.tone}`} aria-hidden="true" />
            {status.text}
          </span>

          <div className="adm-hero-metric">
            <span className="adm-hero-eyebrow">
              Planner-days · {windowDays > 0 && daily.status === 'ready' && daily.data.length >= 7 ? 'Last 7 days' : heroWindowLabel(windowDays)}
            </span>
            {daily.status === 'loading' ? (
              <b className="adm-hero-figure adm-hero-figure--text">Loading…</b>
            ) : daily.status === 'error' ? (
              <b className="adm-hero-figure adm-hero-figure--text">Unavailable</b>
            ) : headlineStats ? (
              <b className="adm-hero-figure" aria-label={formatCount(headlineStats.total)}>
                {formatCount(animatedTotal ?? headlineStats.total)}
              </b>
            ) : (
              <b className="adm-hero-figure adm-hero-figure--text">Not tracked yet</b>
            )}
            <span className="adm-hero-trend">
              {headlineStats?.deltaText ? (
                <b className={headlineStats.deltaUp === false ? 'adm-delta-down' : headlineStats.deltaUp === true ? 'adm-delta-up' : ''}>
                  {headlineStats.deltaText}
                </b>
              ) : daily.status === 'loading' ? (
                'Loading comparison…'
              ) : daily.status === 'error' ? (
                daily.message
              ) : daily.status === 'ready' && !headlineStats ? (
                'Waiting for daily active events'
              ) : (
                'Previous week comparison unavailable'
              )}
            </span>
          </div>

          <div className="adm-window-switch" role="group" aria-label="Dashboard window">
            {WINDOW_OPTIONS.map(([days, label]) => (
              <button
                key={days}
                type="button"
                className={`adm-window-btn${windowDays === days ? ' is-active' : ''}`}
                aria-pressed={windowDays === days}
                onClick={() => onWindowChange(days)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="adm-hero-legend" aria-hidden="true">
            <span className="adm-legend-item">
              <i className="adm-legend-line" />
              Daily active
            </span>
          </div>
        </div>

        <DailyActiveChart daily={daily} />
      </div>

      <KpiRow kpis={kpis} />
    </section>
  )
}
