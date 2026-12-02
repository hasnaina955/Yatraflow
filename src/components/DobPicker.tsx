// ============ Date-of-birth input (signup, D2) ============
// Sign-up checks that the user is 18+ using a real DOB check (lib/ageGate).
// D2 replaces the 3-dropdown select picker with one compact native date input
// while keeping the 'YYYY-MM-DD' format, future-date cap and 120-year floor.
import { type Ref } from 'react'

const YEAR_SPAN = 120

/** Minimum selectable 'YYYY-MM-DD' date, 120 years before `max`. */
export function minDobForMax(max: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(max)
  if (!m) return '1900-01-01'
  const minY = Math.max(1900, Number(m[1]) - YEAR_SPAN)
  return `${minY}-${m[2]}-${m[3]}`
}

interface Props {
  value: string
  onChange: (v: string) => void
  /** Inclusive upper bound 'YYYY-MM-DD' (today, local) — no future dates. */
  max: string
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  /** A ref the page focuses when the field fails. */
  focusRef?: Ref<HTMLInputElement>
}

export function DobPicker({ value, onChange, max, id, 'aria-describedby': describedBy, 'aria-invalid': invalid, focusRef }: Props) {
  const inv = invalid || undefined
  return (
    <input
      ref={focusRef}
      id={id}
      type="date"
      className="input dob-input"
      aria-label="Date of birth"
      aria-describedby={describedBy}
      aria-invalid={inv}
      autoComplete="bday"
      min={minDobForMax(max)}
      max={max}
      value={value}
      onChange={e => onChange(e.target.value)}
    />
  )
}
