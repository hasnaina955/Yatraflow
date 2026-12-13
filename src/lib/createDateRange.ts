/** The calendar uses local ISO dates. An earlier day starts a new range. */
export function selectTripDay(start: string, end: string, day: string) {
  if (!start || end || day < start) return { startDate: day, endDate: '' }
  return { startDate: start, endDate: day }
}
