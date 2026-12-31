// The app uses OpenFreeMap. Only Ola Maps routes may draw on this map (#791).
export function appRoadMeasurementEnabled(): boolean {
  return import.meta.env.VITE_OLA_ROUTES === 'on'
}

/** Reject old road results before a map, plan or cache reader can use them. */
export function allowedAppRoadResult<T>(result: T): T | undefined {
  return appRoadMeasurementEnabled() ? result : undefined
}

/** The line for an add with no usable road. With measurement off, a wait for a
 *  measurement cannot help, so the line does not ask for one. */
export function roadRefusalCopy(measuredCopy: string): string {
  return appRoadMeasurementEnabled() ? measuredCopy : 'Route · Changed or unavailable · Nothing added'
}
