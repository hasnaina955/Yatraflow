const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/

/** Format an ISO calendar date in the reader's locale. */
export function formatCalendarDate(
  day: string | null | undefined,
  options: Omit<Intl.DateTimeFormatOptions, 'timeZone'>,
  locale?: string,
): string | null {
  if (!day || !ISO_DAY.test(day)) return null
  const date = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null
  return date.toLocaleDateString(locale, { ...options, timeZone: 'UTC' })
}

/** True when the string is a real local calendar date. */
export function isISODate(value: string | null | undefined): value is string {
  if (!value) return false
  const m = ISO_DAY.exec(value)
  if (!m) return false
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const d = new Date(year, month - 1, day)
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day
}

/**
 * Local ISO date of a trip day. Null when the start date is unreadable or the
 * day index is invalid. The date is the trip's own calendar day, never today.
 */
export function visitDateForDay(startDate: string | null | undefined, dayIndex: number): string | null {
  if (!isISODate(startDate)) return null
  if (!Number.isInteger(dayIndex) || dayIndex < 0) return null
  return isoAddDays(startDate, dayIndex)
}

export function isoAddDays(iso: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return ''
  const d = new Date(iso + 'T00:00')
  if (Number.isNaN(d.getTime())) return ''
  d.setDate(d.getDate() + days)
  // Format from LOCAL getters — toISOString() shifts the date back a day on
  // positive-UTC-offset timezones (e.g. IST, +5:30) because the local-midnight
  // timestamp converts to a UTC date that is one calendar day behind.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
