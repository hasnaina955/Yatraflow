import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')

describe('styles delivered by lazy pages', () => {
  it('keeps an owner for every stylesheet removed from the startup bundle', () => {
    const lazy = [...read('styles.css').matchAll(/@import '\.\/styles\/([^']+)'; \/\* lazy \*\//g)].map(m => m[1])
    const owners: Record<string, string[]> = {
      'pages/TripWorkspace.tsx': ['pages/budget.css', 'pages/workspace-timeline.css', 'pages/overview-route-card.css', 'pages/group-input.css'],
      'pages/AdminPage.tsx': ['pages/admin.css'],
      'pages/PublicItinerary.tsx': ['pages/public-itinerary.css'],
      'pages/trip/MapTab.tsx': ['components/map-v2-rail.css'],
      'components/TripMap.tsx': ['components/map-v2-rail.css'],
    }
    expect(lazy.sort()).toEqual([...new Set(Object.values(owners).flat())].sort())
    for (const [owner, files] of Object.entries(owners)) {
      const imports = [...read(owner).matchAll(/^import '(?:\.\.\/)+styles\/([^']+)'/gm)].map(m => m[1])
      expect(imports.filter(file => lazy.includes(file)), owner).toEqual(files)
    }
  })
})
