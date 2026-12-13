// ============ The Auth form checks the email itself ============
// Node env. The form sets noValidate, so the browser shows no bubble of its
// own. A filled email field with the wrong shape must get the app's form error
// line before any request. A reserved example address gets an error on the
// field before any request too (#1235). The scan folds CRLF to LF.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { isReservedEmailDomain, looksLikeEmail } from '../src/lib/emailShape'

const auth = readFileSync(new URL('../src/pages/Auth.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

describe('looksLikeEmail', () => {
  it('accepts an address with text on both sides of one @ and a dot in the domain', () => {
    expect(looksLikeEmail('you@example.com')).toBe(true)
    expect(looksLikeEmail('  a.b+c@mail.example.in  ')).toBe(true)
  })

  it('rejects text without the shape of an address', () => {
    for (const bad of ['you', 'you@', '@example.com', 'you@example', 'you @example.com', 'a@b@c.com']) {
      expect(looksLikeEmail(bad), bad).toBe(false)
    }
  })
})

describe('the Auth form owns email validation', () => {
  it('sets noValidate on the form', () => {
    expect(auth).toContain('<form className="auth-form" onSubmit={submit} noValidate>')
  })

  it('checks a filled email before the login and sign-up branches', () => {
    const guard = auth.indexOf("if (email.trim() && !looksLikeEmail(email)) {")
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(auth.indexOf("if (mode === 'login') {"))
    expect(auth.match(/setError\('Enter a valid email address\.'\)/g)).toHaveLength(1)
  })
})

describe('isReservedEmailDomain', () => {
  it('refuses the reserved example domains, with their subdomains', () => {
    const reserved = [
      'you@example.com', 'a.b@example.com', 'you@example.org', 'you@example.net',
      'you@shop.example', 'you@mail.test', 'you@ci.invalid',
    ]
    for (const bad of reserved) expect(isReservedEmailDomain(bad), bad).toBe(true)
  })

  it('reads a bare domain, upper case and a final dot as the same domain', () => {
    expect(isReservedEmailDomain('example.com')).toBe(true)
    expect(isReservedEmailDomain(' You@EXAMPLE.COM. ')).toBe(true)
    expect(isReservedEmailDomain('me@a@TEST')).toBe(true)
  })

  it('accepts a real domain, a lookalike and text with no domain', () => {
    const fine = ['asha@gmail.com', 'you@test.com', 'you@examples.com', 'you@example.com.au', 'you', '', '   ']
    for (const ok of fine) expect(isReservedEmailDomain(ok), ok).toBe(false)
  })
})

describe('the Auth form refuses a reserved example address before any request (#1235)', () => {
  const guard = 'if (email.trim() && isReservedEmailDomain(email)) {'

  it('checks the domain before the shape check, both branches and both store calls', () => {
    const at = auth.indexOf(guard)
    expect(at).toBeGreaterThan(-1)
    for (const later of ['if (email.trim() && !looksLikeEmail(email)) {', "if (mode === 'login') {", 'await login(', 'await signup(']) {
      expect(at, later).toBeLessThan(auth.indexOf(later))
    }
  })

  it('shows the error on the email field, and moves focus to it', () => {
    expect(auth.match(/setEmailErr\('Enter your own email address\./g)).toHaveLength(1)
    expect(auth).toContain('error={emailErr ?? undefined}')
    expect(auth).toMatch(/setEmailErr\('Enter your own email address\.[^\n]*\n\s*setSaving\(false\)\n\s*emailRef\.current\?\.focus\(\)\n\s*return/)
  })

  it('clears the field error when the visitor types or changes tab', () => {
    expect(auth).toContain('onChange={e => { setEmail(e.target.value); if (emailErr) setEmailErr(null) }}')
    expect(auth).toContain('setNameErr(null); setEmailErr(null); setPasswordErr(null); setDobErr(null); setAdultErr(null)')
    expect(auth).toMatch(/setEmailErr\(null\)\n\s*setPasswordErr\(null\)\n\s*setDobErr\(null\)\n\s*setSaving\(true\)/)
  })

  it('no longer shows an example address as the placeholder', () => {
    expect(auth).not.toContain('placeholder="you@example.com"')
    expect(auth).toContain('placeholder="Your email"')
  })

  it('keeps the autocomplete values as they were', () => {
    expect(auth).toContain('autoComplete="email"')
    expect(auth).toContain("autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}")
  })

  it('styles the placeholder as muted text, through the input component', () => {
    const inputCss = readFileSync(new URL('../src/styles/components/input.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(inputCss).toContain('.input--placeholder-muted::placeholder { color: var(--text-3); opacity: 1; }')
    expect(auth).toContain('<input className="input input--placeholder-muted" type="email"')
  })
})
