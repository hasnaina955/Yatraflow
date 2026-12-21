import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { guidePath } from '../src/lib/guideAddress.js'
import { ForCreatorsPage } from '../src/pages/ForCreatorsPage'
import { currentUser } from '../src/store/store'

vi.mock('../src/store/store', () => ({ useDb: vi.fn(), currentUser: vi.fn() }))

function renderPage(role: 'creator' | 'traveller' | null) {
  vi.mocked(currentUser).mockReturnValue(role && {
    id: 'user-id', kind: 'private', email: 'test@example.com', createdAt: 0,
    profile: { name: 'Traveller', isCreator: role === 'creator', creatorAvailable: true, languages: [], travelStyles: [], privacyPolicyVersion: null },
  })
  return renderToStaticMarkup(createElement(ForCreatorsPage))
}

describe('For creators', () => {
  it('keeps a single page heading and leaves navigation to the app shell', () => {
    const html = renderPage(null)
    expect(html.match(/<h1\b/g)).toHaveLength(1)
    expect(html).not.toMatch(/<(nav|main)\b/)
    expect(html.replace(/<[^>]*>/g, '')).toContain('Turn the trips you post into plans your followers can actually follow.')
  })

  it('makes all three full itineraries available before JavaScript loads', () => {
    const html = renderPage(null)
    for (const guide of ['pub_aed09cb9e3c5', 'pub_goa2026', 'pub_meghalaya2026']) {
      expect(html).toContain(`href="${guidePath(guide)}"`)
    }
    expect(html).toContain('href="/creators"')
  })

  it('sends new travellers to their trips after signup', () => {
    const html = renderPage(null)
    expect(html.match(/href="\/auth\?mode=signup&amp;next=%2Ftrips"/g)).toHaveLength(2)
    expect(html).toContain('available by invitation')
    expect(html).not.toContain('href="/creator-hub"')
  })

  it('keeps both actions on the trips page for travellers without creator access', () => {
    const html = renderPage('traveller')
    expect(html.match(/href="\/trips"/g)).toHaveLength(2)
    expect(html).not.toContain('href="/creator-hub"')
  })

  it('takes signed-in creators straight to Creator Hub', () => {
    const html = renderPage('creator')
    expect(html.match(/href="\/creator-hub"/g)).toHaveLength(2)
    expect(html).not.toContain('mode=signup')
  })
})
