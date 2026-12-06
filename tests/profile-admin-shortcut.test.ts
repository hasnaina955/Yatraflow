import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const profile = readFileSync(new URL('../src/pages/Profile.tsx', import.meta.url), 'utf8')
const admin = readFileSync(new URL('../src/pages/AdminPage.tsx', import.meta.url), 'utf8')

describe('Profile admin shortcut', () => {
  it('uses the session admin role and keeps the internal link inside Account', () => {
    expect(profile).toContain('const isAdmin = useIsAdmin()')
    expect(profile.match(/appLink\('\/admin'\)/g)).toHaveLength(1)
    const account = profile.match(/<Section id="account"[\s\S]*?<\/Section>/)?.[0]
    expect(account).toMatch(/\{isAdmin && \(\s*<div>\s*<a[^>]*appLink\('\/admin'\)[^>]*>[\s\S]*?Master admin\s*<\/a>/)
  })

  it('keeps the independent authorization check for direct admin visits', () => {
    expect(admin).toContain('const isAdmin = useIsAdmin()')
    expect(admin).toContain("if (readyGate && loggedIn && !isAdmin) onNavigate('/')")
    expect(admin).toContain('if (!isAdmin) return null')
  })
})
