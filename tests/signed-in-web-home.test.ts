// #673: a signed-in reader on the website skips the landing and goes to /trips.
// Signed-out visitors and search engines keep the V4 landing at `/`, and the
// installed app keeps its own task-first home.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { SIGNED_IN_WEB_HOME, holdLandingForSession, signedInWebHomeRedirect } from '../src/lib/signedInHome'

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

describe('signedInWebHomeRedirect (#673)', () => {
  it('sends a signed-in web reader at / to /trips', () => {
    expect(SIGNED_IN_WEB_HOME).toBe('/trips')
    expect(signedInWebHomeRedirect({ native: false, bareRoute: true, signedIn: true })).toBe('/trips')
  })

  it('keeps the landing for a signed-out visitor or crawler', () => {
    expect(signedInWebHomeRedirect({ native: false, bareRoute: true, signedIn: false })).toBeNull()
  })

  it('leaves the installed app on its own home', () => {
    expect(signedInWebHomeRedirect({ native: true, bareRoute: true, signedIn: true })).toBeNull()
  })

  it('touches no other route', () => {
    expect(signedInWebHomeRedirect({ native: false, bareRoute: false, signedIn: true })).toBeNull()
  })
})

describe('holdLandingForSession (#673)', () => {
  it('holds / on the loading block while a stored session hydrates', () => {
    expect(holdLandingForSession({ native: false, bareRoute: true, ready: false, storedSession: 'present' })).toBe(true)
  })

  it('paints the landing at once with no stored session, as a crawler or first visit has', () => {
    expect(holdLandingForSession({ native: false, bareRoute: true, ready: false, storedSession: 'absent' })).toBe(false)
    expect(holdLandingForSession({ native: false, bareRoute: true, ready: false, storedSession: 'unknown' })).toBe(false)
  })

  it('stops holding once the store is ready', () => {
    expect(holdLandingForSession({ native: false, bareRoute: true, ready: true, storedSession: 'present' })).toBe(false)
  })

  it('leaves the native start-up gate and other routes alone', () => {
    expect(holdLandingForSession({ native: true, bareRoute: true, ready: false, storedSession: 'present' })).toBe(false)
    expect(holdLandingForSession({ native: false, bareRoute: false, ready: false, storedSession: 'present' })).toBe(false)
  })
})

describe('App wiring (#673)', () => {
  it('replaces the address rather than pushing it, so Back never bounces through /', () => {
    expect(app).toMatch(/if \(!signedInHomeRedirect\) return\n\s*replaceRoute\(signedInHomeRedirect\)\n[\s\S]{0,120}setRoute\(currentRoute\(\)\)/)
  })

  it('renders the loading block, not the landing, for a signed-in web reader at /', () => {
    expect(app).toContain(': signedInHomeRedirect ? lazyRouteFallback : <LandingPage onNavigate={navigate} />')
  })

  it('gates the bare route on hydrate only when a session is stored', () => {
    expect(app).toContain('(!bareRoute || isNative || holdLanding)')
  })
})
