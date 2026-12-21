// ============ Shared Admin Tab Primitives (tabs 2–8) ============
import '../../styles/pages/admin-tabs.css'
import type { JSX, ReactNode } from 'react'
import { Search } from 'lucide-react'

/** 22px warm paper card shell with eyebrow, Sora title, optional meta/badge/action slot. */
export function AdminTabCard(props: {
  id?: string
  eyebrow: string
  title: string
  badge?: ReactNode
  actions?: ReactNode
  subtitle?: ReactNode
  className?: string
  children: ReactNode
}): JSX.Element {
  const { id, eyebrow, title, badge, actions, subtitle, className, children } = props
  const headingId = id ? `${id}-title` : undefined
  return (
    <section
      id={id}
      className={`admt-card${className ? ` ${className}` : ''}`}
      aria-labelledby={headingId}
      aria-label={headingId ? undefined : title}
    >
      <div className="admt-card-head">
        <div className="admt-heading">
          <span className="admt-eyebrow">{eyebrow}</span>
          <div className="admt-title-row">
            <h2 id={headingId} className="admt-title">{title}</h2>
            {badge !== undefined && badge !== null && <span className="admt-badge">{badge}</span>}
          </div>
          {subtitle !== undefined && subtitle !== null && <div className="admt-subtitle">{subtitle}</div>}
        </div>
        {actions !== undefined && actions !== null && <div className="admt-actions">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

/** Responsive pill toolbar inside a tab card header/top. */
export function AdminTabToolbar(props: {
  children: ReactNode
  className?: string
}): JSX.Element {
  return (
    <div className={`admt-toolbar${props.className ? ` ${props.className}` : ''}`}>
      {props.children}
    </div>
  )
}

/** Search field styled identically to AdminPeople's pill search box. */
export function AdminTabSearch(props: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  ariaLabel: string
}): JSX.Element {
  return (
    <label className="admt-search">
      <Search size={15} className="admt-search-icon" aria-hidden="true" />
      <input
        className="admt-search-input"
        type="search"
        value={props.value}
        onChange={e => { props.onChange(e.target.value) }}
        placeholder={props.placeholder}
        aria-label={props.ariaLabel}
      />
    </label>
  )
}

/** Pill filter chips with optional counts. */
export interface AdminFilterChip<K extends string = string> {
  key: K
  label: string
  count?: number
}

export function AdminFilterChips<K extends string>(props: {
  label: string
  items: ReadonlyArray<AdminFilterChip<K>>
  value: K
  onChange: (key: K) => void
}): JSX.Element {
  return (
    <div className="admt-chips" role="group" aria-label={props.label}>
      {props.items.map(item => {
        const active = props.value === item.key
        return (
          <button
            key={item.key}
            type="button"
            className={`admt-chip${active ? ' is-active' : ''}`}
            aria-pressed={active}
            onClick={() => { props.onChange(item.key) }}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className="admt-chip-count">{item.count.toLocaleString('en-IN')}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Scroll-safe container for numeric tables (prevents 761-1020px tablet overflow). */
export function AdminTableFrame(props: {
  label: string
  children: ReactNode
}): JSX.Element {
  return (
    <div className="admt-table-frame" role="region" aria-label={props.label} tabIndex={0}>
      {props.children}
    </div>
  )
}

/** KPI well tile (used inside Analytics cards — replaces legacy .stat-tile). */
export function AdminWellStat(props: {
  label: string
  value: ReactNode
  note?: ReactNode
  muted?: boolean
}): JSX.Element {
  return (
    <div className="admt-well-stat">
      <span className="admt-well-label">{props.label}</span>
      <span className={`admt-well-value${props.muted ? ' is-muted' : ''}`}>{props.value}</span>
      {props.note !== undefined && props.note !== null && (
        <span className="admt-well-note">{props.note}</span>
      )}
    </div>
  )
}
