/** Accept only a same-app path. Queries, fragments, schemes, and host redirects are refused. */
export function authNext(raw: string | null): string {
  if (!raw) return '/trips'
  let path = raw
  try { path = decodeURIComponent(raw) } catch { /* Validate the original value. */ }
  return /^\/[a-z0-9_\-/]*$/i.test(path) && !path.includes('//') ? path : '/trips'
}

/** Only a single invite code or legacy trip id may follow an email confirmation. */
export function inviteEmailRedirect(next: string, origin: string): string | undefined {
  if (!/^\/(?:join|invite)\/[a-z0-9_-]+$/i.test(next) || !/^https?:\/\//i.test(origin)) return undefined
  return origin + next
}

/** True when a validated `next` route points at an invite. The log in form shows its invite cue only then. */
export function isInviteNext(next: string): boolean {
  return next.startsWith('/join/') || next.startsWith('/invite/')
}
