import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import * as client from '../src/lib/creatorClaimAdminForm'
import * as server from '../api/_creatorClaimBudget.js'

const emptyValues = (): client.ClaimFormValues => ({
  name: '',
  homeCity: '',
  avatarUrl: '',
  instagramUrl: '',
  youtubeUrl: '',
  creatorBio: '',
  outreachNote: '',
})

const validValues = (overrides: Partial<client.ClaimFormValues> = {}): client.ClaimFormValues => ({
  ...emptyValues(),
  name: 'Asha Rao',
  ...overrides,
})

function makeTrip(dayCount: number, stopsPerDay: number) {
  return {
    name: 'Test trip',
    days: Array.from({ length: dayCount }, (_, i) => ({
      id: `d${i}`,
      index: i,
      stops: Array.from({ length: stopsPerDay }, (_, j) => ({ id: `s${i}-${j}` })),
    })),
  }
}

describe('creator claim client and server budget parity', () => {
  it('keeps identical constants and byte counter function name', () => {
    expect(server.CLAIM_MAX_BYTES).toBe(client.CLAIM_MAX_BYTES)
    expect(server.CLAIM_MAX_TRIPS).toBe(client.CLAIM_MAX_TRIPS)
    expect(server.CLAIM_MAX_DAYS_PER_TRIP).toBe(client.CLAIM_MAX_DAYS_PER_TRIP)
    expect(server.CLAIM_MAX_STOPS_PER_DAY).toBe(client.CLAIM_MAX_STOPS_PER_DAY)
    expect(server.measureClaimJsonBytes.name).toBe(client.measureClaimJsonBytes.name)

    const sample = { note: 'गोवा trip 🧭 café', count: 3 }
    expect(server.measureClaimJsonBytes(sample)).toBe(client.measureClaimJsonBytes(sample))
  })

  it('keeps every golden itinerary inside the 4x day and stop limits', () => {
    const dir = 'docs/examples/itineraries'
    const files = readdirSync(dir).filter(name => name.endsWith('.golden.json'))
    expect(files.length).toBeGreaterThan(0)
    let maxDays = 0
    let maxStops = 0
    for (const file of files) {
      const parsed = JSON.parse(readFileSync(join(dir, file), 'utf8')) as { trip?: { days?: { stops?: unknown[] }[] }; days?: { stops?: unknown[] }[] }
      const days = (parsed.trip ?? parsed).days ?? []
      maxDays = Math.max(maxDays, days.length)
      for (const day of days) {
        maxStops = Math.max(maxStops, (day.stops ?? []).length)
      }
    }
    expect(client.CLAIM_MAX_DAYS_PER_TRIP).toBeGreaterThanOrEqual(maxDays * 4)
    expect(client.CLAIM_MAX_STOPS_PER_DAY).toBeGreaterThanOrEqual(maxStops * 4)
  })
})

describe('creator claim field validators', () => {
  it('validates creator name as required and bounded to 120 raw characters', () => {
    expect(client.validateClaimName('')).toBe('Creator name is required.')
    expect(client.validateClaimName('   ')).toBe('Creator name is required.')
    expect(client.validateClaimName('a'.repeat(client.CLAIM_NAME_MAX))).toBeNull()
    expect(client.validateClaimName('a'.repeat(client.CLAIM_NAME_MAX + 1))).toContain('120')
    // Raw length is checked before trim, matching api/_admin-creator-claims.js.
    expect(client.validateClaimName(` ${'a'.repeat(client.CLAIM_NAME_MAX)}`)).toContain('120')
  })

  it('validates optional text fields against their exact raw length limits', () => {
    expect(client.validateClaimOptionalText('', client.CLAIM_HOME_CITY_MAX, 'Home city')).toBeNull()
    expect(client.validateClaimOptionalText('c'.repeat(client.CLAIM_HOME_CITY_MAX), client.CLAIM_HOME_CITY_MAX, 'Home city')).toBeNull()
    expect(client.validateClaimOptionalText('c'.repeat(client.CLAIM_HOME_CITY_MAX + 1), client.CLAIM_HOME_CITY_MAX, 'Home city')).toContain('120')
    expect(client.validateClaimOptionalText('b'.repeat(client.CLAIM_BIO_MAX), client.CLAIM_BIO_MAX, 'Creator bio')).toBeNull()
    expect(client.validateClaimOptionalText('b'.repeat(client.CLAIM_BIO_MAX + 1), client.CLAIM_BIO_MAX, 'Creator bio')).toContain('2,000')
    expect(client.validateClaimOptionalText('n'.repeat(client.CLAIM_OUTREACH_NOTE_MAX), client.CLAIM_OUTREACH_NOTE_MAX, 'Private admin note')).toBeNull()
    expect(client.validateClaimOptionalText('n'.repeat(client.CLAIM_OUTREACH_NOTE_MAX + 1), client.CLAIM_OUTREACH_NOTE_MAX, 'Private admin note')).toContain('2,000')
  })

  it('accepts blank or clean HTTPS URLs and rejects HTTP, credentials, malformed and oversized URLs', () => {
    expect(client.validateClaimHttpsUrl('', 'Avatar URL')).toBeNull()
    expect(client.validateClaimHttpsUrl('   ', 'Avatar URL')).toBeNull()
    expect(client.validateClaimHttpsUrl('https://example.com/a.png', 'Avatar URL')).toBeNull()
    expect(client.validateClaimHttpsUrl('http://example.com/a.png', 'Avatar URL')).toContain('https://')
    expect(client.validateClaimHttpsUrl('https://user:pass@example.com/a.png', 'Instagram URL')).toContain('username or password')
    expect(client.validateClaimHttpsUrl('not-a-url', 'YouTube URL')).toContain('valid HTTPS address')

    const exact = 'https://example.com/' + 'x'.repeat(client.CLAIM_URL_MAX - 'https://example.com/'.length)
    expect(exact.length).toBe(client.CLAIM_URL_MAX)
    expect(client.validateClaimHttpsUrl(exact, 'Avatar URL')).toBeNull()
    expect(client.validateClaimHttpsUrl(exact + 'x', 'Avatar URL')).toContain('2,048')
  })

  it('validates the full form and builds trimmed payloads', () => {
    expect(client.validateClaimForm(validValues())).toEqual({})
    const errors = client.validateClaimForm(validValues({
      homeCity: 'x'.repeat(client.CLAIM_HOME_CITY_MAX + 1),
      avatarUrl: 'http://example.com/a.png',
      instagramUrl: 'https://user@example.com/ig',
      youtubeUrl: 'ftp://example.com/yt',
      creatorBio: 'b'.repeat(client.CLAIM_BIO_MAX + 1),
      outreachNote: 'n'.repeat(client.CLAIM_OUTREACH_NOTE_MAX + 1),
    }))
    expect(Object.keys(errors).sort()).toEqual(['avatarUrl', 'creatorBio', 'homeCity', 'instagramUrl', 'outreachNote', 'youtubeUrl'])

    expect(client.buildClaimPayload(validValues({ homeCity: '  Goa ', instagramUrl: '  https://instagram.com/asha ' }), [])).toEqual({
      name: 'Asha Rao',
      avatarUrl: null,
      homeCity: 'Goa',
      creatorBio: null,
      outreachNote: null,
      socialLinks: { instagram: 'https://instagram.com/asha' },
      trips: [],
    })
  })
})

describe('creator claim size budget', () => {
  it('counts multi-byte UTF-8 characters by bytes, not string length', () => {
    const devanagari = 'गोवा' // 4 code units, 12 UTF-8 bytes
    const emoji = '🧭' // 2 code units, 4 UTF-8 bytes
    const value = { text: `${devanagari}${emoji}` }
    const expected = Buffer.byteLength(JSON.stringify(value), 'utf8')
    expect(expected).toBeGreaterThan(JSON.stringify(value).length)
    expect(client.measureClaimJsonBytes(value)).toBe(expected)
    expect(server.measureClaimJsonBytes(value)).toBe(expected)
  })

  it('passes at the exact byte limit and fails one byte over', () => {
    const base = { p: '' }
    const overhead = Buffer.byteLength(JSON.stringify(base), 'utf8')
    const atLimit = { p: 'a'.repeat(client.CLAIM_MAX_BYTES - overhead) }
    const overLimit = { p: 'a'.repeat(client.CLAIM_MAX_BYTES - overhead + 1) }

    expect(client.measureClaimJsonBytes(atLimit)).toBe(client.CLAIM_MAX_BYTES)
    expect(client.evaluateClaimBudget(atLimit, [makeTrip(1, 1)], 1).overBudget).toBe(false)
    expect(server.checkClaimBudgetError(atLimit)).toBeNull()

    expect(client.measureClaimJsonBytes(overLimit)).toBe(client.CLAIM_MAX_BYTES + 1)
    const report = client.evaluateClaimBudget(overLimit, [makeTrip(1, 1)], 1)
    expect(report.overBudget).toBe(true)
    expect(report.reason).toContain('3.5 MB')
    expect(server.checkClaimBudgetError(overLimit)).toMatchObject({ code: 'claim_too_large' })
  })

  it('enforces trip, day, and stop boundaries identically on client and server', () => {
    const maxTrips = Array.from({ length: client.CLAIM_MAX_TRIPS }, () => makeTrip(1, 1))
    const tooManyTrips = [...maxTrips, makeTrip(1, 1)]
    expect(client.evaluateClaimBudget({ trips: maxTrips }, maxTrips, maxTrips.length).overBudget).toBe(false)
    expect(server.checkClaimBudgetError({ trips: maxTrips })).toBeNull()
    expect(client.evaluateClaimBudget({ trips: tooManyTrips }, tooManyTrips, tooManyTrips.length).overBudget).toBe(true)
    expect(server.checkClaimBudgetError({ trips: tooManyTrips })).toMatchObject({ code: 'claim_too_large' })

    const maxDays = [makeTrip(client.CLAIM_MAX_DAYS_PER_TRIP, 1)]
    const tooManyDays = [makeTrip(client.CLAIM_MAX_DAYS_PER_TRIP + 1, 1)]
    expect(client.evaluateClaimBudget({ trips: maxDays }, maxDays, 1).overBudget).toBe(false)
    expect(server.checkClaimBudgetError({ trips: maxDays })).toBeNull()
    expect(client.evaluateClaimBudget({ trips: tooManyDays }, tooManyDays, 1).overBudget).toBe(true)
    expect(server.checkClaimBudgetError({ trips: tooManyDays })).toMatchObject({ code: 'claim_too_large' })

    const maxStops = [makeTrip(1, client.CLAIM_MAX_STOPS_PER_DAY)]
    const tooManyStops = [makeTrip(1, client.CLAIM_MAX_STOPS_PER_DAY + 1)]
    expect(client.evaluateClaimBudget({ trips: maxStops }, maxStops, 1).overBudget).toBe(false)
    expect(server.checkClaimBudgetError({ trips: maxStops })).toBeNull()
    expect(client.evaluateClaimBudget({ trips: tooManyStops }, tooManyStops, 1).overBudget).toBe(true)
    expect(server.checkClaimBudgetError({ trips: tooManyStops })).toMatchObject({ code: 'claim_too_large' })
  })

  it('formats budget summary lines cleanly', () => {
    expect(client.formatClaimBytes(410_000)).toBe('410 KB')
    expect(client.formatClaimBytes(3_500_000)).toBe('3.5 MB')
    const summary = client.formatBudgetSummary({
      fileCount: 3,
      tripCount: 3,
      bytes: 410_000,
      maxDaysInTrip: 5,
      maxStopsInDay: 4,
      overBudget: false,
      reason: null,
    })
    expect(summary).toBe('3 files, 3 trips, 410 KB of 3.5 MB')
    expect(client.formatBudgetSummary({
      fileCount: 1,
      tripCount: 1,
      bytes: 512,
      maxDaysInTrip: 1,
      maxStopsInDay: 1,
      overBudget: false,
      reason: null,
    })).toBe('1 file, 1 trip, 512 B of 3.5 MB')
  })

  it('blocks submit with a clear reason for each invalid state', () => {
    const okBudget: client.ClaimBudgetReport = {
      fileCount: 1, tripCount: 1, bytes: 100, maxDaysInTrip: 1, maxStopsInDay: 1, overBudget: false, reason: null,
    }
    const base = {
      busy: false, parsing: false, hasGeneratedUrl: false, errors: {},
      fileCount: 1, budget: okBudget, hasDroppedStops: false, hasWarnings: false, reviewed: false,
    }
    expect(client.claimSubmitBlockReason(base)).toBeNull()
    expect(client.claimSubmitBlockReason({ ...base, errors: { name: 'Creator name is required.' } })).toBe('Creator name is required.')
    expect(client.claimSubmitBlockReason({ ...base, fileCount: 0 })).toContain('trip JSON file')
    expect(client.claimSubmitBlockReason({ ...base, budget: { ...okBudget, overBudget: true, reason: 'Too large.' } })).toBe('Too large.')
    expect(client.claimSubmitBlockReason({ ...base, hasDroppedStops: true })).toContain('usable location')
    expect(client.claimSubmitBlockReason({ ...base, hasWarnings: true, reviewed: false })).toContain('reviewed')
  })
})

describe('creator claim list filter and view states', () => {
  const now = Date.parse('2026-12-20T00:00:00Z')
  const rows: client.ClaimListItem[] = [
    { id: '1', target_name: 'Asha Rao', status: 'unclaimed', expires_at: '2027-01-20T00:00:00Z' },
    { id: '2', target_name: 'Kabir Mehta', status: 'unclaimed', expires_at: '2026-12-01T00:00:00Z' },
    { id: '3', target_name: 'Meera Nair', status: 'claimed', expires_at: '2027-01-20T00:00:00Z' },
    { id: '4', target_name: 'Rohan Das', status: 'revoked', expires_at: '2027-01-20T00:00:00Z' },
  ]

  it('derives expired status for past-due unclaimed claims and capitalizes labels', () => {
    expect(client.resolveClaimStatus(rows[0], now)).toBe('unclaimed')
    expect(client.resolveClaimStatus(rows[1], now)).toBe('expired')
    expect(client.claimStatusLabel('unclaimed')).toBe('Unclaimed')
    expect(client.claimStatusLabel('claimed')).toBe('Claimed')
    expect(client.claimStatusLabel('expired')).toBe('Expired')
    expect(client.claimStatusLabel('revoked')).toBe('Revoked')
  })

  it('filters by creator name case-insensitively and by status', () => {
    expect(client.filterClaimRows(rows, '  kabir ', 'all', now).map(r => r.id)).toEqual(['2'])
    expect(client.filterClaimRows(rows, '', 'expired', now).map(r => r.id)).toEqual(['2'])
    expect(client.filterClaimRows(rows, '', 'unclaimed', now).map(r => r.id)).toEqual(['1'])
    expect(client.filterClaimRows(rows, 'asha', 'claimed', now)).toEqual([])
  })

  it('separates loading, failed, empty, no-match, and ready states', () => {
    expect(client.claimListViewState('loading', 0, 0)).toBe('loading')
    expect(client.claimListViewState('failed', 0, 0)).toBe('failed')
    expect(client.claimListViewState('ready', 0, 0)).toBe('empty')
    expect(client.claimListViewState('ready', 4, 0)).toBe('no-match')
    expect(client.claimListViewState('ready', 4, 2)).toBe('ready')
  })
})
