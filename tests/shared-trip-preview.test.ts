import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SharedTripPreview } from '../src/components/SharedTripPreview'
import type { Trip } from '../src/data/types'

const trip = {
  name: 'Goa <weekend>', destinations: ['Panaji', 'Palolem'],
  coverImageUrl: 'https://untrusted.invalid/cover.webp', inviteCode: 'private-code',
  days: [
    { index: 0, title: 'City walk', coverImageUrl: 'https://untrusted.invalid/day.jpg',
      stops: [{ orderInDay: 0, title: 'Fontainhas', notes: 'Private note' }] },
    { index: 1, stops: [] },
  ],
} as Trip

function preview(signedOut: boolean, data = trip) {
  return renderToStaticMarkup(createElement(SharedTripPreview, {
    trip: data, signedOut, actions: createElement('button', null, 'Save a copy'),
  }))
}

describe('shared itinerary preview', () => {
  it('shows the itinerary and labels empty days before login', () => {
    const html = preview(true)
    expect(html).toContain('Goa &lt;weekend&gt;')
    expect(html).toContain('Panaji → Palolem')
    expect(html).toContain('2 days · 1 stop')
    expect(html).toContain('City walk')
    expect(html).toContain('Fontainhas')
    expect(html).toContain('No stops planned')
    expect(html).toContain('reopen this link')
    expect(html).toContain('The sender cannot revoke it.')
  })

  it('does not render sender-provided media, private stop notes or a join code', () => {
    const html = preview(false)
    expect(html).not.toMatch(/untrusted\.invalid|private-code|Private note/)
    expect(html).toContain('The original plan stays the same.')
    expect(html).toContain('Save a copy')
    expect(html).not.toContain('reopen this link')
  })

  it('can offer a copy even when there are no days yet', () => {
    const html = preview(false, { ...trip, destinations: [], days: [] })
    expect(html).not.toContain('Day by day')
    expect(html).toContain('Save a copy')
  })
})
