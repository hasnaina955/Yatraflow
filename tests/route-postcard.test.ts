import { describe, expect, it } from 'vitest'
import { postcardFileName, postcardRibbon, routePostcardGuide } from '../src/lib/routePostcard'

const publication = {
  tripId: 'trip-id', title: 'Goa, North to the Quiet South', premiumPriceInr: 199, freeDayIndexes: [0, 2],
}
const stop = (locationName: string, fields: Record<string, unknown> = {}) => ({ locationName, ...fields })

describe('route postcard public preview', () => {
  it('copies only the public title and safe labels from visible days', () => {
    const guide = routePostcardGuide([{
      id: 'trip-id', name: 'Owner draft title', start_location: 'Private start',
      destinations: ['An unpublished destination'], cover_image_url: 'private-owner-photo',
      days: [
        { index: 3, stops: [stop('Not on the free-day list')] },
        { index: 2, stops: [stop('Colva'), stop('Palolem'), stop('colva')] },
        { index: 1, locked: true, stops: [stop('Locked town')] },
        { index: 0, stops: [
          stop('Candolim', { description: 'private description', orderInDay: 4 }),
          stop('Panaji', { notes: 'private note', lat: 43, lng: 43, orderInDay: 2 }),
          stop('12 Private Road'), stop('Old start anchor', { auto: true }),
          stop('Marked start', { autoRole: 'start' }), stop('Rejected town', { status: 'rejected' }),
        ] },
      ],
    }], publication)
    expect(guide).toEqual({ title: publication.title, places: ['Panaji', 'Candolim', 'Colva', 'Palolem'] })
  })

  it('keeps wire-locked and malformed days out even when marked free in local metadata', () => {
    expect(routePostcardGuide([{ id: 'trip-id', days: [
      { index: 0, locked: true, stops: [stop('Keep out')] },
      { index: 2, locked: 'unknown', stops: [stop('Keep out')] },
      { index: '0', stops: [stop('Keep out')] },
    ] }], publication)).toBeNull()
  })

  it('does not invent data when the public guide is missing or for another trip', () => {
    expect(routePostcardGuide([], publication)).toBeNull()
    expect(routePostcardGuide([{ id: 'different', days: [] }], publication)).toBeNull()
    expect(routePostcardGuide([{ id: 'trip-id', destinations: ['Draft'], days: [] }], publication)).toBeNull()
  })

  it('includes every wire-open day for a free guide, in day order', () => {
    expect(routePostcardGuide([{ id: 'trip-id', days: [
      { index: 3, stops: [stop('Colva')] },
      { index: 1, stops: [null, stop('  Panaji  ')] },
    ] }], { ...publication, premiumPriceInr: undefined, freeDayIndexes: [] })?.places)
      .toEqual(['Panaji', 'Colva'])
  })
})

describe('route postcard file', () => {
  it('marks skipped stops and retains the first and last places', () => {
    expect(postcardRibbon(['A', 'B', 'C', 'D', 'E', 'F'])).toEqual(['A', 'B', '…', 'E', 'F'])
    expect(postcardRibbon(['A','B','C','D'])).toEqual(['A','B','C','D'])
  })

  it('uses a safe file name and a fallback for non-Latin names', () => {
    expect(postcardFileName('  Goa / North & South  ')).toBe('yatraflow-goa-north-south-postcard.png')
    expect(postcardFileName('गोवा')).toBe('yatraflow-route-postcard.png')
  })
})
