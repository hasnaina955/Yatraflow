// The app uses OpenFreeMap. Do not send Google Routes content to this map.
export function appRoadMeasurementEnabled(): boolean {
  return false
}

/** Reject old road results before a map, plan or cache reader can use them. */
export function allowedAppRoadResult<T>(result: T): T | undefined {
  return appRoadMeasurementEnabled() ? result : undefined
}
