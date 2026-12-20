// ============ Segmented tabs ============
// One row of choices where exactly one is active. It has two semantics, because
// the two jobs differ in what a screen reader must hear.
//
//   'tablist' - the choices switch a panel. The row is a tablist. It follows
//               the useTablist keyboard contract (roving tab stop, arrows,
//               Home and End) and a PillNav glider slides behind the active tab.
//               The look is the tabbar and tab-btn rules in styles.css.
//   'toggle'  - the choices are a pressed-state group, such as Grid and List.
//               Each button carries aria-pressed. There is no roving focus.
//               PillNav measures the active button to place the glider.
//
// The semantics prop exists so a group of pressed buttons is never announced
// as tabs. A tab needs a panel to point at. A toggle does not have one.
import { useCallback, useMemo, type ReactNode } from 'react'
import { useTablist } from '../../hooks/useTablist'
import { PillNav } from '../PillNav'

export interface SegmentedTabItem {
  /** The stable key of the choice. It is the value passed to onChange. */
  key: string
  label: ReactNode
  /** An icon before the label. Pass it with aria-hidden. */
  icon?: ReactNode
  /** A count badge after the label. It shows for a non-zero value only. Tablist only. */
  count?: number
  /** The id of the tab button, so a panel can name it with aria-labelledby. Tablist only. */
  id?: string
  /** The id of the panel this tab controls. Tablist only. */
  controls?: string
}

export interface SegmentedTabsProps {
  semantics: 'tablist' | 'toggle'
  items: readonly SegmentedTabItem[]
  /** The key of the active item. */
  value: string
  onChange: (key: string) => void
  /** The accessible name of the row. */
  label: string
  /** The look class of the row. A tablist defaults to tabbar. A toggle has no default. */
  className?: string
  /**
   * Paint the labels in the glider's ink where the glider covers them. Set this
   * when the fill is a different colour from the rail, so one label ink cannot
   * be legible on both. It adds a decorative copy of each label; the tab keeps
   * its own name, focus and handler.
   */
  ink?: boolean
  /** Block toggle changes during a write while keeping the focused button reachable. */
  toggleBusy?: boolean
  /** Disable the sliding active state when the owner paints its own active state. */
  glider?: boolean
}

export function SegmentedTabs({ semantics, items, value, onChange, label, className, ink, toggleBusy, glider = true }: SegmentedTabsProps) {
  const keys = useMemo(() => items.map(item => item.key), [items])
  const activate = useCallback((key: string) => onChange(key), [onChange])
  // The hook is called for both semantics so the hook order never changes. A
  // toggle ignores what it returns.
  const { refs, tabProps } = useTablist(keys, value, activate)

  if (semantics === 'toggle') {
    return (
      <PillNav className={className} role="group" aria-label={label} activeKey={value} glider={glider}>
        {items.map(item => (
          <button key={item.key} type="button" data-pill-key={item.key} aria-pressed={value === item.key}
            aria-disabled={toggleBusy || undefined} onClick={() => { if (!toggleBusy) onChange(item.key) }}>
            {item.icon}{item.label}
          </button>
        ))}
      </PillNav>
    )
  }

  return (
    <PillNav className={className ?? 'tabbar'} role="tablist" aria-label={label} activeKey={value} glider={glider}
      ink={ink && glider ? items.map(item => {
        const hasCount = item.count !== undefined && item.count > 0
        return (
          <span key={item.key} className={`tab-btn${value === item.key ? ' active' : ''}`}>
            {item.icon}{item.label}{hasCount ? <span className="tab-count">{item.count}</span> : null}
          </span>
        )
      }) : undefined}>
      {items.map((item, index) => {
        const isActive = value === item.key
        const hasCount = item.count !== undefined && item.count > 0
        return (
          <button key={item.key} ref={refs(index)} type="button" role="tab" id={item.id} data-pill-key={item.key}
            aria-selected={isActive} aria-controls={item.controls} {...tabProps(item.key, index)}
            className={`tab-btn${isActive ? ' active' : ''}`} onClick={() => onChange(item.key)}>
            {item.icon}{item.label}{hasCount ? <span className="tab-count">{item.count}</span> : null}
          </button>
        )
      })}
    </PillNav>
  )
}
