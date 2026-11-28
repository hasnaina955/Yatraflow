// Read a trusted rewrite marker before query values, which Vercel may merge.
export function runtimeRouteParam(req) {
  try {
    const pathname = new URL(req?.url ?? '/', 'https://localhost').pathname
    const match = /^\/api\/_dispatch\/[a-z-]+\/([a-z-]+)$/.exec(pathname)
    return match?.[1] ?? null
  } catch {
    return null
  }
}

export function routeParam(req) {
  const runtimeRoute = runtimeRouteParam(req)
  if (runtimeRoute) return runtimeRoute
  const raw = req?.query?._r
  if (Array.isArray(raw)) {
    const last = raw[raw.length - 1]
    return typeof last === 'string' ? last : null
  }
  if (typeof raw === 'string') return raw
  try {
    const values = new URL(req?.url ?? '/', 'https://localhost').searchParams.getAll('_r')
    return values.length ? values[values.length - 1] : null
  } catch {
    return null
  }
}
