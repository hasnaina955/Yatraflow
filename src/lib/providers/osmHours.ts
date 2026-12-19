import type { OpeningInterval, PlaceHours, Weekday } from './hours'

const weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

// Use only complete, unambiguous OSM rules. A holiday exception, seasonal
// qualifier or other unsupported rule leaves the hours unknown.
function weeklyHours(value: string): PlaceHours | 'closed' | undefined {
  if (value.trim() === '24/7') {
    return {
      basis: 'pattern',
      pattern: weekdays.map((_, day) => ({ startDay: day as Weekday, startMin: 0, endMin: null })),
    }
  }
  const pattern: OpeningInterval[] = []
  const covered = new Set<Weekday>()
  const closed = new Set<Weekday>()
  for (const raw of value.split(';')) {
    const match = raw.trim().match(/^(?:([A-Z][a-z])(?:-([A-Z][a-z]))?\s+)?(.+)$/)
    if (!match) return
    const start = match[1] ? weekdays.indexOf(match[1]) : 0
    const end = match[1] ? weekdays.indexOf(match[2] ?? match[1]) : 6
    if (start < 0 || end < 0) return
    for (let i = 0; i <= (end - start + 7) % 7; i++) {
      const day = (start + i) % 7 as Weekday
      // A later explicit closure can override a daily rule, for example
      // "09:00-17:00; Mo off". Do not guess between overlapping shifts.
      if (/^(off|closed)$/i.test(match[3])) {
        closed.add(day)
        continue
      }
      if (covered.has(day) || closed.has(day)) return
      covered.add(day)
      for (const span of match[3].split(',')) {
        const clock = span.trim().match(/^(\d{1,2}):([0-5]\d)\s*-\s*(\d{1,2}):([0-5]\d)$/)
        if (!clock) return
        const startMin = Number(clock[1]) * 60 + Number(clock[2])
        const close = Number(clock[3]) * 60 + Number(clock[4])
        if (startMin >= 1440 || close > 1440 || startMin === close) return
        pattern.push({ startDay: day, startMin, endMin: close < startMin ? close + 1440 : close })
      }
    }
  }
  if (closed.size === 7) return 'closed'
  // A visit cannot spill into an explicitly closed day.
  const intervals = pattern.filter(iv => !closed.has(iv.startDay)).map(iv =>
    iv.endMin != null && iv.endMin > 1440 && closed.has(((iv.startDay + 1) % 7) as Weekday)
      ? { ...iv, endMin: 1440 }
      : iv)
  if (intervals.length) return { basis: 'pattern', pattern: intervals }
  if (closed.size) return { basis: 'pattern', pattern: [], closedDays: [...closed] }
}

/** An explicit denial applies even if the venue also lists hours. */
export function osmVenueHours(tags: Record<string, string>): PlaceHours | 'closed' | undefined {
  if ([tags.access, tags.foot].some(value => typeof value === 'string' && /^(private|no)$/i.test(value.trim())) ||
      [tags.closed, tags.disused, tags.abandoned].some(value => typeof value === 'string' && /^yes$/i.test(value.trim()))) return 'closed'
  return typeof tags.opening_hours === 'string' ? weeklyHours(tags.opening_hours) : undefined
}
