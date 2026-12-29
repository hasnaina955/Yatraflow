export function json(res, status, body) {
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.status(status)
  return res.send(JSON.stringify(body))
}

export function bearerToken(req) {
  const header = req.headers?.authorization
  if (typeof header !== 'string') return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match ? match[1] : null
}

/** Resolve the JWT's `sub` against Supabase auth — the token must actually
 *  belong to a live session, not merely decode. Returns the user id or null. */
export async function authUserId(anonKey, token, signal) {
  const authUrl = new URL(process.env.SUPABASE_URL)
  if (!['https:', 'http:'].includes(authUrl.protocol) || authUrl.username || authUrl.password || authUrl.search || authUrl.hash) {
    throw new Error('Invalid Supabase URL')
  }
  authUrl.pathname = `${authUrl.pathname.replace(/\/+$/, '')}/auth/v1/user`
  const response = await fetch(authUrl, {
    headers: { apikey: anonKey, authorization: `Bearer ${token}` },
    redirect: 'error',
    signal,
  })
  if (response.status === 401 || response.status === 403) return null
  if (!response.ok) throw new Error(`Auth service answered ${response.status}`)
  const user = await response.json()
  return typeof user?.id === 'string' && user.id ? user.id : null
}

export async function hmacHex(payload, secret) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(payload))
  return Array.from(new Uint8Array(mac)).map(b => b.toString(16).padStart(2, '0')).join('')
}

export function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const len = Math.max(a.length, b.length)
  let diff = a.length ^ b.length
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}
