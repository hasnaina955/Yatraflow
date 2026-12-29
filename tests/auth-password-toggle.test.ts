// ============ The password field has a show and hide button (#1233) ============
// Node env. The test reads the first render through a server render, as
// tests/time-echo does. A click needs a DOM, so the toggle itself is pinned in
// the source. The localhost check drives it in a real browser.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import {
  SecretInput, SECRET_CLOSED, secretIsOpen, secretAnnouncement, toggleSecret, type SecretInputProps,
} from '../src/components/SecretInput'
import { Field } from '../src/components/ui'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const component = read('../src/components/SecretInput.tsx')
const auth = read('../src/pages/Auth.tsx')
const profile = read('../src/pages/Profile.tsx')
const inputCss = read('../src/styles/components/input.css')

function render(props: SecretInputProps = {}) {
  return renderToString(createElement(SecretInput, props))
}

function inputTag(html: string) {
  const tag = /<input[^>]*>/.exec(html)
  expect(tag, 'the render has one input').not.toBeNull()
  return tag![0]
}

describe('the first render hides the secret', () => {
  it('keeps the input, its class and the properties of the caller', () => {
    const html = render({ name: 'password', value: 'abc', onChange: () => {}, autoComplete: 'current-password', placeholder: '••••••••' })
    expect(html).toContain('<span class="input-secret"><input')
    const tag = inputTag(html)
    expect(tag).toContain('class="input"')
    expect(tag).toContain('type="password"')
    expect(tag).toContain('name="password"')
    expect(tag).toContain('value="abc"')
    expect(tag).toMatch(/autocomplete="current-password"/i)
  })

  it('adds the class of the caller after the shared one', () => {
    expect(inputTag(render({ className: 'extra' }))).toContain('class="input extra"')
  })

  it('owns the type, so a caller cannot open the field', () => {
    expect(inputTag(render({ type: 'text' }))).toContain('type="password"')
  })

  it('has the eye icon, and not the icon of the open field', () => {
    expect(render()).toContain('lucide-eye')
    expect(render()).not.toContain('lucide-eye-off')
  })
})

describe('the button', () => {
  const closed = '<button type="button" class="input-secret-toggle" aria-pressed="false" aria-label="Show password"'

  it('cannot submit the form, and names its job', () => {
    expect(render()).toContain(closed + '>')
  })

  it('names an API key as the secret', () => {
    const html = render({ secretLabel: 'API key' })
    expect(html).toContain('aria-label="Show API key"')
    expect(html).not.toContain('Show password')
  })

  it('is disabled with the field', () => {
    expect(render({ disabled: true })).toContain(closed + ' disabled="">')
  })

  it('has a polite status line for the change of state', () => {
    expect(render()).toContain('<span class="sr-only" role="status" aria-live="polite"></span>')
  })
})

function inField(field: { hint?: string; error?: string }) {
  const html = renderToString(
    createElement(Field, { label: 'Password', ...field, children: createElement(SecretInput, { name: 'password' }) }),
  )
  return { html, tag: inputTag(html) }
}

describe('inside a Field', () => {
  it('binds the label and the hint to the input', () => {
    const { html, tag } = inField({ hint: 'At least 8 characters' })
    const id = /<label class="label" for="([^"]+)" id="\1-label">Password<\/label>/.exec(html)?.[1]
    expect(id).toBeTruthy()
    expect(tag).toContain(`id="${id}"`)
    expect(tag).toContain('name="password"')
    expect(tag).toContain(`aria-describedby="${id}-hint"`)
    expect(tag).toContain('type="password"')
  })

  it('flags the input as invalid when the Field shows an error', () => {
    const { tag } = inField({ error: 'Passwords need at least 8 characters.' })
    expect(tag).toContain('aria-invalid="true"')
    expect(tag).toMatch(/aria-describedby="[^"]+-err"/)
  })
})

describe('the toggle itself', () => {
  it('swaps the type and the icon', () => {
    expect(component).toContain("type={shown ? 'text' : 'password'}")
    expect(component).toContain('{shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}')
  })

  it('keeps the focus and the caret in the field on a pointer press', () => {
    expect(component).toContain('onPointerDown={e => { e.preventDefault() }}')
    expect(component).toContain('onMouseDown={e => { e.preventDefault() }}')
    expect(component).toContain('input.setSelectionRange(range[0], range[1])')
  })

  it('derives the live text from the current mask and keeps the toggle name stable', () => {
    expect(component).toContain("secretAnnouncement(open, hideKey, secretLabel)")
    expect(component).toContain('aria-label={`Show ${secretLabel}`}')
    expect(component).toContain('aria-pressed={shown}')
  })

  it('hides the secret again when the hide key changes', () => {
    expect(component).toContain('const shown = secretIsOpen(open, hideKey)')
    expect(component).toContain('setOpen(toggleSecret(open, hideKey))')
    // The rule is derived state. The component runs no effect for it.
    expect(component).not.toContain('useEffect')
  })
})

describe('the hide rule', () => {
  const login = 'login|0|0'
  const signup = 'signup|1|0'

  it.each([signup, 'login|0|1'])('reports a reset and another reveal at %s', next => {
    const open = toggleSecret(SECRET_CLOSED, login)
    expect(secretAnnouncement(open, login, 'password')).toBe('password shown.')
    expect(secretAnnouncement(open, next, 'password')).toBe('password hidden.')
    expect(secretAnnouncement(toggleSecret(open, next), next, 'password')).toBe('password shown.')
  })

  it('starts closed', () => {
    expect(secretIsOpen(SECRET_CLOSED, login)).toBe(false)
  })

  it('opens at one press, and closes at the next', () => {
    const once = toggleSecret(SECRET_CLOSED, login)
    expect(secretIsOpen(once, login)).toBe(true)
    const twice = toggleSecret(once, login)
    expect(secretIsOpen(twice, login)).toBe(false)
  })

  it('closes when the key changes, by a tab change or by a submit', () => {
    const open = toggleSecret(SECRET_CLOSED, login)
    expect(secretIsOpen(open, signup)).toBe(false)
    expect(secretIsOpen(open, 'login|0|1')).toBe(false)
  })

  it('opens again at a new key after one that closed it', () => {
    const open = toggleSecret(SECRET_CLOSED, login)
    const again = toggleSecret(open, signup)
    expect(secretIsOpen(again, signup)).toBe(true)
  })

  it('needs no hide key', () => {
    const open = toggleSecret(SECRET_CLOSED, undefined)
    expect(secretIsOpen(open, undefined)).toBe(true)
    expect(secretIsOpen(toggleSecret(open, undefined), undefined)).toBe(false)
  })
})

describe('the auth form', () => {
  const at = auth.indexOf('<Field label="Password"')
  const field = auth.slice(at, auth.indexOf('</Field>', at))

  it('has no plain password input left, on the auth page or on Profile', () => {
    expect(auth).not.toContain('type="password"')
    expect(profile).not.toContain('type="password"')
  })

  it('uses the shared field for the password, on both tabs', () => {
    expect(at).toBeGreaterThan(-1)
    expect(auth.match(/<SecretInput /g)).toHaveLength(1)
    expect(field).toContain('hint={meter.text}')
    expect(field).toContain("autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}")
    expect(field).toContain("data-short={mode === 'signup' && meter.short ? 'true' : undefined}")
    expect(field).toContain("minLength={mode === 'signup' ? 8 : undefined}")
    expect(field).toContain('ref={passwordRef}')
  })

  it('hides the password on a tab change, on a new visit of sign-up and on each submit', () => {
    expect(field).toContain('hideKey={`${mode}|${signupVisit}|${submitCount}`}')
    expect(auth).toContain('const [submitCount, setSubmitCount] = useState(0)')
    expect(auth).toContain('const [signupVisit, setSignupVisit] = useState(0)')
  })

  it('counts each submit before the first request', () => {
    const start = auth.indexOf('async function submit(e: React.FormEvent) {')
    const count = auth.indexOf('setSubmitCount(count => count + 1)')
    expect(start).toBeGreaterThan(-1)
    expect(count).toBeGreaterThan(start)
    expect(count).toBeLessThan(auth.indexOf('await login('))
    expect(count).toBeLessThan(auth.indexOf('await signup('))
  })
})

describe('the API key fields on Profile', () => {
  it('get the same button, with the name of their secret', () => {
    expect(profile).toContain("import { SecretInput } from '../components/SecretInput'")
    expect(profile.match(/<SecretInput\n\s+secretLabel="API key"/g)).toHaveLength(2)
  })
})

describe('the styles of the button', () => {
  const toggle = inputCss.slice(inputCss.indexOf('.input-secret-toggle {'), inputCss.indexOf('.flight-w-airline'))

  it('keeps the 44px target floor, and keeps the text clear of the button', () => {
    expect(toggle).toContain('width: 44px; height: 44px;')
    // --space-14 is 48px, so the text ends past the right edge of the button.
    expect(read('../src/styles/tokens.css')).toContain('--space-14: 48px;')
    expect(inputCss).toContain('.input-secret .input { padding-right: var(--space-14); }')
  })

  it('shows the focus ring to a keyboard', () => {
    expect(toggle).toContain('.input-secret-toggle:focus-visible { outline: 3px solid var(--lagoon-focus); outline-offset: 3px; }')
  })

  it('moves with the shared tokens only, and stops on a reduced motion setting', () => {
    expect(toggle).toContain('transition: color var(--motion-instant) var(--ease-paper), background-color var(--motion-fast) var(--ease-paper);')
    expect(toggle).not.toMatch(/\d+(\.\d+)?ms\b/)
    expect(toggle).toContain('@media (prefers-reduced-motion: reduce) { .input-secret-toggle { transition: none; } }')
  })
})
