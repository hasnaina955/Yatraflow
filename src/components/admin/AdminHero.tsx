import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
    year: 'numeric',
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
    return () => { cancelAnimationFrame(raf) }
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

function axisTicks(peak: number): number[] {
  if (peak <= 3) return Array.from({ length: Math.max(1, peak) + 1 }, (_, i) => i)
  const unit = 10 ** Math.floor(Math.log10(peak / 4))
  const step = Math.max(1, Math.ceil(peak / 4 / unit) * unit)
  return Array.from({ length: Math.ceil(peak / step) + 1 }, (_, i) => i * step)
}

function DailyActiveChart({ daily }: { daily: Loadable<DailyActive[]> }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(360)
  const canMeasure = daily.status === 'ready' && daily.data.length > 0
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const measure = () => { if (el.clientWidth) setWidth(el.clientWidth) }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => { observer.disconnect() }
  }, [canMeasure])
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const chart = useMemo(() => {
    if (daily.status !== 'ready' || daily.data.length === 0) return null
    const rows = daily.data
    const w = width
    const h = w < 480 ? 174 : 226
    const rawMax = rows.reduce((max, row) => Math.max(max, row.active), 0)
    const yTicks = axisTicks(rawMax)
    const yMax = yTicks[yTicks.length - 1]
    const left = Math.max(26, formatAxisTick(yMax).length * 8 + 12)
    const right = w - 26
    const top = 15
    const bottom = h - 29
    const plotW = right - left
    const plotH = bottom - top

    const xAt = (i: number) => (rows.length === 1 ? left + plotW / 2 : left + (i / (rows.length - 1)) * plotW)
    const yAt = (val: number) => bottom - (Math.max(0, val) / yMax) * plotH

    const pts = rows.map((row, i) => ({ index: i, x: xAt(i), y: yAt(row.active), row }))
    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
    const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)} ${bottom} L${pts[0].x.toFixed(1)} ${bottom} Z`

    const peak = pts.reduce((best, pt) => pt.row.active > best.row.active ? pt : best)

    const labels = Math.min(rows.length, Math.max(2, Math.min(6, Math.floor(plotW / 75) + 1)))
    const labelIndices = new Set(Array.from({ length: labels }, (_, i) =>
      Math.round(i * (rows.length - 1) / Math.max(1, labels - 1))))
    const ticks = pts.filter(pt => labelIndices.has(pt.index))

    return { w, h, left, right, top, bottom, yTicks, yAt, pts, linePath, areaPath, peak, ticks }
  }, [daily, width])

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

  const activePt = hoverIdx === null ? chart.peak : chart.pts.find(pt => pt.index === hoverIdx) ?? chart.peak
  const activeIdx = activePt.index
  const selected = activePt.row
  const readout = `${formatLongDate(selected.date)} · ${formatCount(selected.active)} active`
  const maxIndex = chart.pts.length - 1

  function selectPoint(event: React.PointerEvent<SVGSVGElement>) {
    if (!chart) return
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left
    const index = Math.round((x - chart.left) / (chart.right - chart.left) * maxIndex)
    setHoverIdx(Math.max(0, Math.min(maxIndex, index)))
  }

  return (
    <div className="adm-hero-chart-wrap" ref={wrap}>
      <div className="adm-hero-legend">
        <span className="adm-legend-item"><i className="adm-legend-line" />Daily active</span>
        {chart.pts.length === 1 && <span>One recorded day</span>}
        <span className="adm-chart-reading">{readout}</span>
      </div>
      <svg
        className="adm-hero-chart"
        viewBox={`0 0 ${chart.w} ${chart.h}`}
        role="slider"
        tabIndex={0}
        aria-label="Daily active planners by date, UTC"
        aria-valuemin={0}
        aria-valuemax={maxIndex}
        aria-valuenow={activeIdx}
        aria-valuetext={readout}
        onPointerDown={selectPoint}
        onPointerMove={selectPoint}
        onKeyDown={event => {
          switch (event.key) {
            case 'ArrowRight':
            case 'ArrowUp': setHoverIdx(Math.min(maxIndex, activeIdx + 1)); break
            case 'ArrowLeft':
            case 'ArrowDown': setHoverIdx(Math.max(0, activeIdx - 1)); break
            case 'Home': setHoverIdx(0); break
            case 'End': setHoverIdx(maxIndex); break
            case 'Escape': setHoverIdx(null); break
            default: return
          }
          event.preventDefault()
        }}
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

        {chart.ticks.map(pt => (
          <text key={pt.index} x={pt.x} y={chart.h - 6} textAnchor="middle" className="adm-chart-axis">
            {formatShortDate(pt.row.date)}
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
        </g>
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
              {!tile.delta && tile.window}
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
  const peak = useMemo(() => daily.status === 'ready'
    ? daily.data.reduce<DailyActive | null>((best, day) => !best || day.active > best.active ? day : best, null)
    : null, [daily])
  const animatedTotal = useAnimatedNumber(peak?.active ?? null)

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
          {status.tone !== 'muted' && <span className={`adm-live-line adm-live-line--${status.tone}`}>
            <i className={`adm-live-dot adm-live-dot--${status.tone}`} aria-hidden="true" />
            {status.text}
          </span>}

          <div className="adm-hero-metric">
            <span className="adm-hero-eyebrow">
              Peak daily planners · {heroWindowLabel(windowDays)}
            </span>
            {daily.status === 'loading' ? (
              <b className="adm-hero-figure adm-hero-figure--text">Loading…</b>
            ) : daily.status === 'error' ? (
              <b className="adm-hero-figure adm-hero-figure--text">Unavailable</b>
            ) : peak ? (
              <b className="adm-hero-figure" aria-label={formatCount(peak.active)}>
                {formatCount(animatedTotal ?? peak.active)}
              </b>
            ) : (
              <b className="adm-hero-figure adm-hero-figure--text">Not tracked yet</b>
            )}
            <span className="adm-hero-trend">
              {peak ? peak.active > 0
                ? `${formatLongDate(peak.date)} · UTC`
                : 'No trip activity in this period'
                : daily.status === 'loading' ? 'Reading trip activity…' : 'Daily trip activity'}
            </span>
          </div>

          <div className="adm-window-switch" role="group" aria-label="Dashboard window">
            {WINDOW_OPTIONS.map(([days, label]) => (
              <button
                key={days}
                type="button"
                className={`adm-window-btn${windowDays === days ? ' is-active' : ''}`}
                aria-pressed={windowDays === days}
                onClick={() => { onWindowChange(days) }}
              >
                {label}
              </button>
            ))}
          </div>

        </div>

        <DailyActiveChart key={windowDays} daily={daily} />
      </div>

      <KpiRow kpis={kpis} />
    </section>
  )
}
