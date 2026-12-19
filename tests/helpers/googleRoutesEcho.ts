// A Google Routes computeRoutes stub for routing tests (#791) that answers each request with its own waypoints.
// The public OSRM demo fallback is gone, so tests that need a MEASURED road
// drive the Google path: stub a key and answer each computeRoutes body with a
// polyline through exactly the requested waypoints (plus one midpoint per
// leg, so a measured leg is visibly more than a two-point chord).
import { encodePolyline } from '../../src/lib/providers/polyline'

export const GOOGLE_ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes'

export interface LatLngPoint { lat: number; lng: number }
interface Waypoint { location?: { latLng?: { latitude?: number; longitude?: number } } }
export interface RoutesBody { origin?: Waypoint; destination?: Waypoint; intermediates?: Waypoint[] }

/** The waypoints a computeRoutes body names, first to last. */
export function waypointsOf(body: RoutesBody): LatLngPoint[] {
  const ll = (w?: Waypoint): LatLngPoint[] => {
    const p = w?.location?.latLng
    return p?.latitude != null && p?.longitude != null ? [{ lat: p.latitude, lng: p.longitude }] : []
  }
  return [...ll(body.origin), ...(body.intermediates ?? []).flatMap(ll), ...ll(body.destination)]
}

/** The road shape the echo draws for a waypoint list: each leg runs a → midpoint → b. */
export function echoShape(points: LatLngPoint[]): [number, number][] {
  const out: [number, number][] = [[points[0].lng, points[0].lat]]
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    out.push([(a.lng + b.lng) / 2, (a.lat + b.lat) / 2], [b.lng, b.lat])
  }
  return out
}

/** A computeRoutes answer for `points`: 10 km and 10 min per leg. */
export function googleAnswer(points: LatLngPoint[], legCount = points.length - 1): Response {
  const polyline = { encodedPolyline: encodePolyline(echoShape(points)) }
  const route = { distanceMeters: 10_000 * (points.length - 1), duration: `${600 * (points.length - 1)}s`, polyline }
  const legs = Array.from({ length: legCount }, () => ({ distanceMeters: 10_000, duration: '600s' }))
  return new Response(JSON.stringify({ routes: [points.length > 2 ? { ...route, legs } : route] }), { status: 200 })
}

/** The body of a fetch call, parsed as a computeRoutes request. */
export function routesBodyOf(init?: RequestInit): RoutesBody {
  return JSON.parse(String(init?.body ?? '{}')) as RoutesBody
}

/** Coordinates rounded to 1e5, the polyline precision, for exact comparisons. */
export function round5(coords: [number, number][]): [number, number][] {
  return coords.map(([lng, lat]) => [Math.round(lng * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5])
}
