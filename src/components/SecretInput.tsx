// ============ A password input with a show and hide button (#1233) ============
// The button sits inside the right edge of the field. A pointer press on it
// keeps the focus and the caret in the field. The keyboard reaches the button
// in the tab order, and Enter or Space toggles it.
import { useLayoutEffect, useRef, useState, type InputHTMLAttributes, type Ref } from 'react'
import { Eye, EyeOff } from 'lucide-react'

/** Where the person left the field, and at which hide key. */
export type SecretOpenState = { open: boolean; at: string | number | undefined }

export const SECRET_CLOSED: SecretOpenState = { open: false, at: undefined }

/** The field is open only at the key at which the person opened it. A new key
 *  closes it, with no effect to run. */
export function secretIsOpen(state: SecretOpenState, hideKey: string | number | undefined): boolean {
  return state.open && state.at === hideKey
}

export function secretAnnouncement(state: SecretOpenState, hideKey: string | number | undefined, label: string) {
  if (state === SECRET_CLOSED) return null
  return `${label} ${secretIsOpen(state, hideKey) ? 'shown' : 'hidden'}.`
}

/** The state after one press on the button. */
export function toggleSecret(state: SecretOpenState, hideKey: string | number | undefined): SecretOpenState {
  return { open: !secretIsOpen(state, hideKey), at: hideKey }
}

export interface SecretInputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** The word that the labels of the button use for the secret. */
  secretLabel?: 'password' | 'API key'
  /** The field closes when this value changes. A page changes it when a tab
   *  changes or when it sends the form. */
  hideKey?: string | number
  ref?: Ref<HTMLInputElement>
}

export function SecretInput({ secretLabel = 'password', hideKey, className, ref, ...rest }: SecretInputProps) {
  const [open, setOpen] = useState<SecretOpenState>(SECRET_CLOSED)
  const shown = secretIsOpen(open, hideKey)
  const announcement = secretAnnouncement(open, hideKey, secretLabel)
  const inputRef = useRef<HTMLInputElement>(null)
  const caret = useRef<[number, number] | null>(null)

  // The change of the input type can move the caret. The caret goes back to
  // where it was.
  useLayoutEffect(() => {
    const input = inputRef.current
    const range = caret.current
    if (!input || !range) return
    caret.current = null
    try { input.setSelectionRange(range[0], range[1]) } catch { /* a browser can refuse a selection on a hidden field */ }
  }, [shown])

  const setRef = (node: HTMLInputElement | null) => {
    inputRef.current = node
    if (typeof ref === 'function') ref(node)
    else if (ref) ref.current = node
  }

  function toggle() {
    const input = inputRef.current
    if (input) caret.current = [input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length]
    setOpen(toggleSecret(open, hideKey))
  }

  return (
    <span className="input-secret">
      <input {...rest} ref={setRef} className={className ? `input ${className}` : 'input'} type={shown ? 'text' : 'password'} />
      <button
        type="button"
        className="input-secret-toggle"
        aria-pressed={shown}
        aria-label={`Show ${secretLabel}`}
        disabled={rest.disabled}
        onPointerDown={e => { e.preventDefault() }}
        onMouseDown={e => { e.preventDefault() }}
        onClick={toggle}
      >
        {shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
      <span className="sr-only" role="status" aria-live="polite">{announcement}</span>
    </span>
  )
}
