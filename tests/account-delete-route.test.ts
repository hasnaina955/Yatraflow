import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import accountHandler from '../api/account.js'
import handleAccountDelete, {
  ACCOUNT_ROUTE_CODES, BAN_DURATION, PRIVACY_CONTACT, deletedEmail, resetAccountRateLimit,
} from '../api/_accountDelete.js'

const userId = '8914303d-004d-47a3-86f3-bcbc2c3d11cf'
const email = 'Traveller@Example.com'
const base = 'https://db.example'
const authUser = `${base}/auth/v1/user`
const rpc = `${base}/rest/v1/rpc/delete_my_account`
const record = `${base}/rest/v1/account_deletions?user_id=eq.${userId}&select=outcome,email&limit=1`
const admin = `${base}/auth/v1/admin/users/${userId}`

type Reply = { status: number; body: Record<string, unknown>; headers: Record<string, string> }

function response() {
  const out: Reply = { status: 0, body: {}, headers: {} }
  const res = {
    setHeader: (key: string, value: string) => { out.headers[key.toLowerCase()] = value },
    status: (code: number) => { out.status = code; return res },
    end: () => res,
    send: (text: string) => { out.body = JSON.parse(text); return res },
  }
  return { res, out }
}

function request(overrides: Record<string, unknown> = {}) {
  return {
    method: 'POST',
    headers: { authorization: 'Bearer user-token' },
    body: { email: '  traveller@example.COM ' },
    ...overrides,
  }
}

function env() {
  vi.stubEnv('SUPABASE_URL', base)
  vi.stubEnv('SUPABASE_ANON_KEY', 'anon-test-key')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_test-key')
}

type Step = [string, () => Response]
/** A fetch double that answers each expected call, one after another, and records it. */
function backend(steps: Step[]) {
  const calls: { url: string; method: string; body: unknown }[] = []
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const step = steps[calls.length]
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined })
    if (!step) throw new Error(`Unexpected call ${init.method ?? 'GET'} ${url}`)
    expect(url).toBe(step[0])
    return step[1]()
  })
  vi.stubGlobal('fetch', fetch)
  return calls
}

const signedIn: Step = [authUser, () => Response.json({ id: userId, email })]
const outcome = (value: string): Step => [rpc, () => Response.json(value)]
const sqlError = (code: string, status = 400): Step => [rpc, () => Response.json({ code, message: 'secret SQL detail' }, { status })]
const readAdmin: Step = [admin, () => Response.json({ id: userId, email, user_metadata: { name: 'Asha', avatar_url: 'x' } })]
const okAdmin: Step = [admin, () => Response.json({ id: userId })]
const failAdmin: Step = [admin, () => new Response('{}', { status: 500 })]
// Read, rotate the email and metadata, soft delete, ban.
const closeSteps: Step[] = [readAdmin, okAdmin, [admin, () => Response.json({})], okAdmin]

async function run(req = request(), options: Record<string, unknown> = { retryMs: 0, closeRetryMs: 0 }) {
  const { res, out } = response()
  await handleAccountDelete(req, res, options)
  return out
}

beforeEach(() => resetAccountRateLimit())
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('POST /api/account (J6 slice 3)', () => {
  it('accepts POST only and never caches an answer', async () => {
    env()
    const calls = backend([])
    const out = await run(request({ method: 'GET' }))
    expect(out.status).toBe(405)
    expect(out.headers.allow).toBe('POST')
    expect(out.headers['cache-control']).toBe('no-store')
    expect(calls).toHaveLength(0)
  })

  it('answers 401 with no token and calls nothing', async () => {
    env()
    const calls = backend([])
    const out = await run(request({ headers: {} }))
    expect(out).toMatchObject({ status: 401, body: { code: 'signed_out' } })
    expect(calls).toHaveLength(0)
  })

  it('answers 401 for a token Auth rejects, and never reaches the RPC', async () => {
    env()
    const calls = backend([[authUser, () => new Response('{}', { status: 401 })]])
    const out = await run()
    expect(out).toMatchObject({ status: 401, body: { code: 'signed_out' } })
    expect(calls.map(c => c.url)).toEqual([authUser])
  })

  it('takes the user id from the token only, never from the body', async () => {
    env()
    const calls = backend([signedIn, outcome('deleted')])
    const out = await run(request({ body: { email, userId: '00000000-0000-4000-8000-000000000000', p_user_id: 'x' } }))
    expect(out.status).toBe(200)
    expect(calls[1].body).toEqual({ p_user_id: userId })
  })

  it('counts a wrong email toward the rate limit', async () => {
    env()
    backend([signedIn, [record, () => Response.json([])], signedIn])
    expect((await run(request({ body: { email: 'someone@else.com' } }))).status).toBe(400)
    expect((await run()).status).toBe(429)
  })

  it('refuses a typed email that does not match, and changes nothing', async () => {
    env()
    const calls = backend([signedIn, [record, () => Response.json([])]])
    const out = await run(request({ body: { email: 'someone@else.com' } }))
    expect(out).toMatchObject({ status: 400, body: { code: 'email_mismatch' } })
    expect(calls.map(c => c.method)).toEqual(['GET', 'GET'])
  })

  it('refuses an empty typed email before Auth', async () => {
    env()
    const calls = backend([])
    expect((await run(request({ body: {} }))).status).toBe(400)
    expect(calls).toHaveLength(0)
  })

  it('deleted: answers 200 and does not touch the Auth Admin API', async () => {
    env()
    const calls = backend([signedIn, outcome('deleted')])
    const out = await run()
    expect(out).toMatchObject({ status: 200, body: { code: 'deleted' } })
    expect(calls.map(c => c.url)).toEqual([authUser, rpc])
  })

  it('scrubbed: rotates the email and metadata, soft deletes, then bans, in that order', async () => {
    env()
    const calls = backend([signedIn, outcome('scrubbed'), ...closeSteps])
    const out = await run()
    expect(out).toMatchObject({ status: 200, body: { code: 'scrubbed' } })
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual([
      `GET ${authUser}`, `POST ${rpc}`, `GET ${admin}`, `PUT ${admin}`, `DELETE ${admin}`, `PUT ${admin}`,
    ])
    expect(calls[3].body).toEqual({
      email: deletedEmail(userId), email_confirm: true, user_metadata: { name: null, avatar_url: null },
    })
    expect(calls[4].body).toEqual({ should_soft_delete: true })
    expect(calls[5].body).toEqual({ ban_duration: BAN_DURATION })
  })

  it('scrubbed: retries a failed close once inside the call', async () => {
    env()
    const calls = backend([signedIn, outcome('scrubbed'), readAdmin, okAdmin, failAdmin, ...closeSteps])
    expect((await run())).toMatchObject({ status: 200, body: { code: 'scrubbed' } })
    expect(calls.filter(c => c.method === 'DELETE')).toHaveLength(2)
  })

  it('scrubbed: a close that fails twice answers 503, logs the id only, and a second call finishes it', async () => {
    env()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    // The soft delete fails after the email rotation, on both tries.
    backend([signedIn, outcome('scrubbed'), readAdmin, okAdmin, failAdmin, readAdmin, okAdmin, failAdmin])
    expect((await run())).toMatchObject({ status: 503, body: { code: 'unavailable' } })
    expect(log).toHaveBeenCalledWith('account_close_pending', userId)
    log.mockRestore()

    // The session still works, and the email is already rotated. The record keeps the typed one.
    const calls = backend([
      [authUser, () => Response.json({ id: userId, email: deletedEmail(userId) })],
      [record, () => Response.json([{ outcome: 'scrubbed', email }])],
      outcome('already_deleted'),
      ...closeSteps,
    ])
    const out = await run()
    expect(out).toMatchObject({ status: 200, body: { code: 'already_deleted' } })
    expect(calls.map(c => c.method)).toEqual(['GET', 'GET', 'POST', 'GET', 'PUT', 'DELETE', 'PUT'])
  })

  it('a failed ban after the soft delete is logged, and the call still succeeds', async () => {
    env()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    backend([signedIn, outcome('scrubbed'), readAdmin, okAdmin, [admin, () => Response.json({})], failAdmin])
    expect((await run())).toMatchObject({ status: 200, body: { code: 'scrubbed' } })
    expect(log).toHaveBeenCalledWith('account_ban_pending', userId)
    log.mockRestore()
  })

  it('a network error in the close frees the rate-limit slot', async () => {
    env()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    backend([signedIn, outcome('scrubbed'), [admin, () => { throw new Error('timeout') }], [admin, () => { throw new Error('timeout') }]])
    expect((await run()).status).toBe(503)
    backend([signedIn, outcome('already_deleted'), [record, () => Response.json([{ outcome: 'scrubbed', email }])], ...closeSteps])
    expect((await run()).status).toBe(200)
    log.mockRestore()
  })

  it('already_deleted with a scrubbed record redoes every close step', async () => {
    env()
    const calls = backend([signedIn, outcome('already_deleted'), [record, () => Response.json([{ outcome: 'scrubbed', email }])], ...closeSteps])
    const out = await run()
    expect(out).toMatchObject({ status: 200, body: { code: 'already_deleted' } })
    expect(calls.slice(3).map(c => c.method)).toEqual(['GET', 'PUT', 'DELETE', 'PUT'])
  })

  it('already_deleted with a deleted record answers 200 and bans nothing', async () => {
    env()
    const calls = backend([signedIn, outcome('already_deleted'), [record, () => Response.json([{ outcome: 'deleted', email }])]])
    expect((await run()).status).toBe(200)
    expect(calls).toHaveLength(3)
  })

  it('treats "user not found" from the Auth Admin API as done', async () => {
    env()
    backend([signedIn, outcome('scrubbed'), [admin, () => new Response('{}', { status: 404 })]])
    expect((await run())).toMatchObject({ status: 200, body: { code: 'scrubbed' } })
  })

  it.each(['refused_admin', 'refused_approved_seller'])('%s: answers 403 with the privacy contact', async code => {
    env()
    const calls = backend([signedIn, outcome(code)])
    const out = await run()
    expect(out).toMatchObject({ status: 403, body: { code, contact: PRIVACY_CONTACT } })
    expect(calls).toHaveLength(2)
  })

  it('not_found: answers 404', async () => {
    env()
    backend([signedIn, outcome('not_found')])
    expect((await run())).toMatchObject({ status: 404, body: { code: 'not_found' } })
  })

  it('a foreign-key race (23503) answers 409 and never echoes SQL text', async () => {
    env()
    backend([signedIn, sqlError('23503', 409)])
    const out = await run()
    expect(out).toMatchObject({ status: 409, body: { code: 'try_again' } })
    expect(JSON.stringify(out.body)).not.toMatch(/secret|SQL/)
  })

  it('retries a deadlock (40P01) once and returns the second outcome', async () => {
    env()
    const calls = backend([signedIn, sqlError('40P01', 500), outcome('deleted')])
    expect((await run())).toMatchObject({ status: 200, body: { code: 'deleted' } })
    expect(calls.filter(c => c.url === rpc)).toHaveLength(2)
  })

  it('a second deadlock answers 409, not a third try', async () => {
    env()
    const calls = backend([signedIn, sqlError('40P01', 500), sqlError('40P01', 500)])
    expect((await run())).toMatchObject({ status: 409, body: { code: 'try_again' } })
    expect(calls.filter(c => c.url === rpc)).toHaveLength(2)
  })

  it('any other SQL error answers 503 without its text', async () => {
    env()
    backend([signedIn, sqlError('XX000', 500)])
    const out = await run()
    expect(out).toMatchObject({ status: 503, body: { code: 'unavailable' } })
    expect(JSON.stringify(out.body)).not.toMatch(/secret/)
  })

  it('an unknown RPC answer is not read as success', async () => {
    env()
    backend([signedIn, outcome('maybe')])
    expect((await run()).status).toBe(503)
  })

  it('missing configuration answers 503 before Auth', async () => {
    const calls = backend([])
    expect((await run())).toMatchObject({ status: 503, body: { code: 'unavailable' } })
    expect(calls).toHaveLength(0)
  })

  it('allows one call per user per minute, and frees the slot after a failure', async () => {
    env()
    let now = 1_000_000
    const options = { retryMs: 0, closeRetryMs: 0, now: () => now }
    backend([signedIn, outcome('refused_admin'), signedIn])
    expect((await run(request(), options)).status).toBe(403)
    expect((await run(request(), options))).toMatchObject({ status: 429, body: { code: 'rate_limited' } })

    now += 60_000
    backend([signedIn, sqlError('23503', 409), signedIn, outcome('deleted')])
    expect((await run(request(), options)).status).toBe(409)
    expect((await run(request(), options)).status).toBe(200)
  })

  it('answers the Android app preflight, and only for its origins', async () => {
    env()
    const calls = backend([])
    const native = await run(request({ method: 'OPTIONS', headers: { origin: 'https://localhost' } }))
    expect(native.status).toBe(204)
    expect(native.headers['access-control-allow-origin']).toBe('https://localhost')
    expect(native.headers['access-control-allow-headers']).toBe('authorization, content-type')
    const other = await run(request({ method: 'OPTIONS', headers: { origin: 'https://evil.example' } }))
    expect(other.status).toBe(405)
    expect(other.headers['access-control-allow-origin']).toBeUndefined()
    expect(calls).toHaveLength(0)
  })

  it('a POST from the Android app carries the CORS origin', async () => {
    env()
    backend([signedIn, outcome('deleted')])
    const out = await run(request({ headers: { authorization: 'Bearer user-token', origin: 'https://localhost' } }))
    expect(out.status).toBe(200)
    expect(out.headers['access-control-allow-origin']).toBe('https://localhost')
    expect(out.headers.vary).toBe('Origin')
  })

  it('the Vercel entry point uses the same handler', async () => {
    env()
    backend([])
    const { res, out } = response()
    await accountHandler({ method: 'PUT', headers: {} }, res)
    expect(out.status).toBe(405)
  })

  it('every answer carries a known code', () => {
    expect(new Set(ACCOUNT_ROUTE_CODES).size).toBe(ACCOUNT_ROUTE_CODES.length)
    expect(ACCOUNT_ROUTE_CODES).toEqual(expect.arrayContaining(['deleted', 'scrubbed', 'already_deleted', 'try_again']))
  })
})
