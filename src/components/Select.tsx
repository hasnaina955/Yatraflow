// ============ Select — the custom listbox behind the A-family work (#107) ============
// Native <select> triggers are themed, but their popups are OS-rendered — on
// Capacitor Android that ships as a stock system dialog (the "still looks
// html" complaint). This is the WAI-ARIA APG select-only combobox, matching
// LocationInput's contract: focus stays on the trigger, the popup is
// aria-activedescendant-driven, Esc / outside-click / Tab dismiss it.
//
// `Field` clones custom controls with id / aria-describedby / aria-invalid —
// all three land on the trigger button, so labels and errors associate the
// same way they do for `.input` (the PayerSelect lesson, batch 1).
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { moveActive, typeaheadIndex, type ListboxMove } from '../lib/listbox'

export interface SelectOption {
  value: string
  label: string
  /** Optional leading node (icon/dot) shown in the popup and on the trigger. */
  icon?: ReactNode
}

interface Props {
  value: string
  onChange: (v: string) => void
  options: readonly SelectOption[]
  disabled?: boolean
  /** Inline-row variant (travel panel halt fields) — auto width, smaller. */
  compact?: boolean
  /** Shown on the trigger when `value` matches no option (or is empty). */
  placeholder?: string
  id?: string
  /** Ref to the trigger button — lets parents keep their focus-on-error wiring. */
  buttonRef?: (el: HTMLButtonElement | null) => void
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  'aria-label'?: string
}

export function Select({ value, onChange, options, disabled, compact, placeholder, id, buttonRef, 'aria-describedby': describedby, 'aria-invalid': invalid, 'aria-label': ariaLabel }: Props) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const wrapRef = useRef<HTMLDivElement>(null)
  const popupRef = useRef<HTMLUListElement>(null)
  const typeahead = useRef<{ buffer: string; at: number }>({ buffer: '', at: 0 })
  const listId = useId()

  const current = options.find(o => o.value === value)
  const label = current?.label ?? placeholder ?? value

  const shown = open && !disabled && options.length > 0
  if (open && !shown) setOpen(false)
  if (shown && active >= options.length) setActive(options.length - 1)

  useEffect(() => {
    if (!shown) return
    function dismiss(event: Event) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('focusin', dismiss)
    }
  }, [shown])

  // A top-layer list stays inside the dialog's DOM and above clipped cards.
  // Older web views keep the inline list. Only the list scrolls on arrow keys.
  useLayoutEffect(() => {
    const menu = popupRef.current
    const trigger = wrapRef.current?.querySelector('button')
    if (!shown || !menu || !trigger || typeof menu.showPopover !== 'function') return
    menu.showPopover()
    const viewport = window.visualViewport
    const place = () => {
      const box = trigger.getBoundingClientRect()
      const left = viewport?.offsetLeft ?? 0
      const top = viewport?.offsetTop ?? 0
      const bottom = top + (viewport?.height ?? window.innerHeight)
      const right = left + (viewport?.width ?? document.documentElement.clientWidth)
      if (box.bottom <= top || box.top >= bottom || !box.width) {
        setOpen(false)
        return
      }
      const width = Math.min(Math.max(box.width, 212), right - left - 24)
      menu.style.width = width + 'px'
      menu.style.left = Math.max(left + 12, Math.min(box.left, right - width - 12)) + 'px'
      const below = bottom - box.bottom - 18
      const above = box.top - top - 18
      const up = below < Math.min(280, menu.scrollHeight + 2) && above > below
      menu.style.maxHeight = Math.max(0, Math.min(280, up ? above : below)) + 'px'
      menu.style.top = (up ? box.top - 6 - menu.offsetHeight : box.bottom + 6) + 'px'
    }
    place()
    const onScroll = (event: Event) => { if (event.target !== menu) place() }
    const observer = new ResizeObserver(place)
    observer.observe(trigger)
    observer.observe(menu)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', place)
    viewport?.addEventListener('resize', place)
    viewport?.addEventListener('scroll', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', place)
      viewport?.removeEventListener('resize', place)
      viewport?.removeEventListener('scroll', place)
      if (menu.isConnected) menu.hidePopover()
    }
  }, [shown])

  useLayoutEffect(() => {
    if (!shown) return
    const menu = popupRef.current
    const item = menu?.children.item(active)
    if (!menu || !(item instanceof HTMLElement)) return
    const top = item.offsetTop - 5
    const bottom = item.offsetTop + item.offsetHeight + 5
    if (top < menu.scrollTop) menu.scrollTop = top
    else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight
  }, [shown, active])

  function openPopup() {
    if (disabled || open || options.length === 0) return
    typeahead.current.buffer = ''
    const i = options.findIndex(o => o.value === value)
    setActive(i === -1 ? 0 : i)
    setOpen(true)
  }

  function commit(v: string) {
    if (disabled) return
    wrapRef.current?.querySelector('button')?.focus({ preventScroll: true })
    onChange(v)
    setOpen(false)
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Tab') { setOpen(false); return }
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        openPopup()
      }
      return
    }
    if (e.key === 'Escape') {
      // Stop the propagation so a surface dialog (StopEditor in Modal) doesn't
      // close the whole sheet when the user only meant to dismiss the list.
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      return
    }
    const moves: Record<string, ListboxMove> = { ArrowDown: 'down', ArrowUp: 'up', Home: 'home', End: 'end' }
    const move = moves[e.key]
    if (move) {
      e.preventDefault()
      setActive(a => moveActive(options.length, a, move))
      return
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (options[active]) commit(options[active].value)
      return
    }
    // Typeahead: printable characters cycle to the next matching option.
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now()
      const buffer = now - typeahead.current.at < 500 ? typeahead.current.buffer + e.key : e.key
      typeahead.current = { buffer, at: now }
      const i = typeaheadIndex(options.map(o => o.label), buffer, active)
      if (i !== -1) { e.preventDefault(); setActive(i) }
    }
  }

  return (
    <div ref={wrapRef} className={`cselect${compact ? ' compact' : ''}`}>
      <button
        type="button"
        id={id ?? `${listId}-button`}
        ref={buttonRef}
        className={`select cselect-trigger${compact ? ' compact' : ''}`}
        disabled={disabled || options.length === 0}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-opt-${active}` : undefined}
        aria-describedby={describedby}
        aria-invalid={invalid}
        aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openPopup())}
        onKeyDown={onKeyDown}
      >
        {current?.icon && <span className="cselect-ico" aria-hidden>{current.icon}</span>}
        <span className="cselect-label">{label}</span>
        <ChevronDown className="cselect-chevron" size={16} aria-hidden />
      </button>
      {shown && (
        <ul ref={popupRef} popover="manual" className="cselect-pop popover" role="listbox" id={listId}
          aria-label={ariaLabel} aria-labelledby={ariaLabel ? undefined : id ? `${id}-label` : `${listId}-button`}>
          {options.map((o, i) => (
            <li key={o.value} role="presentation">
              <button
                type="button"
                role="option"
                id={`${listId}-opt-${i}`}
                aria-selected={o.value === value}
                tabIndex={-1}
                className={`cselect-option${i === active ? ' active' : ''}`}
                onMouseDown={e => { e.preventDefault() }}
                onPointerMove={e => { if (e.pointerType === 'mouse') setActive(i) }}
                onClick={() => commit(o.value)}
              >
                {o.icon && <span className="cselect-ico" aria-hidden>{o.icon}</span>}
                <span>{o.label}</span>
                {o.value === value && <Check size={13} aria-hidden className="cselect-check" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
