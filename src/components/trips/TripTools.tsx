import { useId, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'

/** Keep the controls mounted so a fold preserves filter choices and imports. */
export function TripTools({ phone, label, count = 0, children }: {
  phone: boolean
  label: 'More' | 'Filters'
  count?: number
  children: ReactNode
}) {
  const id = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-tools" onKeyDown={event => {
      if (phone && open && event.key === 'Escape' && !event.defaultPrevented && event.currentTarget.contains(event.target as Node)) {
        event.stopPropagation()
        setOpen(false)
        toggle.current?.focus()
      }
    }}>
      {phone && (
        <button type="button" className="btn btn-secondary mt-tools-toggle" ref={toggle}
          aria-controls={id} aria-expanded={open} onClick={() => setOpen(value => !value)}>
          {label === 'Filters' && <SlidersHorizontal size={16} aria-hidden />}
          {label}{count > 0 && <span className="mt-tools-count">{count}</span>}
          {label === 'More' && <ChevronDown size={16} aria-hidden />}
        </button>
      )}
      <div id={id} className="mt-tools-fold" inert={phone && !open} aria-hidden={phone && !open}>
        <div className="mt-tools-inner">{children}</div>
      </div>
    </div>
  )
}
