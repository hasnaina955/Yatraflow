// Self-serve account deletion (J6, #1142): the Profile card's pure logic.
// The server route is api/_accountDelete.js. This file owns the copy for each
// answer of that route, so no answer can show a blank or generic message.

export const PRIVACY_CONTACT = 'privacy@yatraflow.in'

/** Every `code` that POST /api/account can answer with. Keep in step with
 *  ACCOUNT_ROUTE_CODES in api/_accountDelete.js; tests/account-delete-card.test.ts
 *  fails when the two lists differ. */
export const ACCOUNT_DELETE_CODES = [
  'deleted', 'scrubbed', 'already_deleted',
  'signed_out', 'email_mismatch', 'bad_request', 'method_not_allowed',
  'refused_admin', 'refused_approved_seller', 'not_found',
  'try_again', 'rate_limited', 'unavailable',
] as const

export type AccountDeleteCode = typeof ACCOUNT_DELETE_CODES[number]

/** What the card does with an answer. `done` signs out and leaves the page.
 *  `refused` shows the privacy contact. `failed` keeps the card open. */
export type AccountDeleteKind = 'done' | 'refused' | 'failed'

export const ACCOUNT_DELETE_RESULTS: Record<AccountDeleteCode, { kind: AccountDeleteKind; message: string }> = {
  deleted: { kind: 'done', message: 'Account deleted.' },
  scrubbed: { kind: 'done', message: 'Account deleted. Plans you sold stay for the buyers who paid.' },
  already_deleted: { kind: 'done', message: 'This account is already deleted.' },
  signed_out: { kind: 'failed', message: 'Your session ended. Log in again, then try again.' },
  email_mismatch: { kind: 'failed', message: 'This email does not match your account.' },
  bad_request: { kind: 'failed', message: 'Type your account email to confirm.' },
  method_not_allowed: { kind: 'failed', message: 'That request was not accepted. Nothing changed. Reload the page and try again.' },
  refused_admin: { kind: 'refused', message: 'You cannot delete an admin account here.' },
  refused_approved_seller: { kind: 'refused', message: 'An approved seller account needs a manual review.' },
  not_found: { kind: 'refused', message: 'We cannot find this account.' },
  try_again: { kind: 'failed', message: 'Nothing changed. Try again in a moment.' },
  rate_limited: { kind: 'failed', message: 'Wait one minute, then try again.' },
  unavailable: { kind: 'failed', message: 'We could not finish the deletion. Try again in a minute.' },
}

/** The message for a network failure, where no answer arrived. */
export const ACCOUNT_DELETE_OFFLINE = 'We could not reach YatraFlow. Nothing changed. Check your connection and try again.'

/** The line a seller sees on the card before they delete. */
export const SELLER_KEEP_LINE = 'Plans you sold stay for the buyers who paid. Your name and profile are removed.'

/** The notice on the sign-in page after a deletion. */
export const ACCOUNT_DELETED_NOTICE = 'Account deleted.'
/** The sign-in route that shows ACCOUNT_DELETED_NOTICE. */
export const ACCOUNT_DELETED_ROUTE = '/auth?deleted=1'

export function normalizeEmail(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

/** The button is live only when the typed email is the account email. Case and
 *  outer spaces do not count, the same as on the server. */
export function emailConfirms(typed: string, accountEmail: string | null | undefined): boolean {
  const want = normalizeEmail(accountEmail)
  return want.length > 0 && normalizeEmail(typed) === want
}

export interface AccountDeleteResult {
  kind: AccountDeleteKind
  code: AccountDeleteCode | 'offline' | 'unknown'
  message: string
  contact?: string
}

function isCode(value: unknown): value is AccountDeleteCode {
  return typeof value === 'string' && (ACCOUNT_DELETE_CODES as readonly string[]).includes(value)
}

/** Read one answer of the route. Only a 200 with a success code is success:
 *  any other status, or a body the card does not know, is a failure. */
export function readAccountDeleteAnswer(status: number, body: unknown): AccountDeleteResult {
  const code = body && typeof body === 'object' ? (body as { code?: unknown }).code : undefined
  if (!isCode(code)) {
    return { kind: 'failed', code: 'unknown', message: ACCOUNT_DELETE_RESULTS.unavailable.message }
  }
  const known = ACCOUNT_DELETE_RESULTS[code]
  if (known.kind === 'done' && status !== 200) {
    return { kind: 'failed', code: 'unknown', message: ACCOUNT_DELETE_RESULTS.unavailable.message }
  }
  if (known.kind !== 'done' && status === 200) {
    return { kind: 'failed', code: 'unknown', message: ACCOUNT_DELETE_RESULTS.unavailable.message }
  }
  return known.kind === 'refused'
    ? { kind: 'refused', code, message: known.message, contact: PRIVACY_CONTACT }
    : { kind: known.kind, code, message: known.message }
}

/** The card's states. Each one draws apart: a failure never looks like success. */
export type DeleteCardState =
  | { step: 'idle' }
  | { step: 'confirm'; typed: string }
  | { step: 'loading'; typed: string }
  | { step: 'refused'; typed: string; result: AccountDeleteResult }
  | { step: 'failed'; typed: string; result: AccountDeleteResult }
  | { step: 'done'; result: AccountDeleteResult }

export type DeleteCardEvent =
  | { type: 'open' }
  | { type: 'cancel' }
  | { type: 'type'; typed: string }
  | { type: 'submit' }
  | { type: 'answer'; result: AccountDeleteResult }

export function deleteCardReducer(state: DeleteCardState, event: DeleteCardEvent): DeleteCardState {
  switch (event.type) {
    case 'open':
      return state.step === 'idle' ? { step: 'confirm', typed: '' } : state
    case 'cancel':
      return state.step === 'loading' || state.step === 'done' ? state : { step: 'idle' }
    case 'type':
      if (state.step === 'confirm' || state.step === 'failed' || state.step === 'refused') {
        return { step: 'confirm', typed: event.typed }
      }
      return state
    case 'submit':
      if (state.step === 'confirm' || state.step === 'failed') return { step: 'loading', typed: state.typed }
      return state
    case 'answer':
      if (state.step !== 'loading') return state
      if (event.result.kind === 'done') return { step: 'done', result: event.result }
      if (event.result.kind === 'refused') return { step: 'refused', typed: state.typed, result: event.result }
      return { step: 'failed', typed: state.typed, result: event.result }
  }
}

/** What the card draws for a state and the account email. */
export function deleteCardView(state: DeleteCardState, accountEmail: string | null | undefined) {
  const typed = 'typed' in state ? state.typed : ''
  const matches = emailConfirms(typed, accountEmail)
  // Flag a wrong email only once it is as long as the account email, so the
  // warning does not flash on every key.
  const complete = normalizeEmail(typed).length >= Math.max(1, normalizeEmail(accountEmail).length)
  return {
    open: state.step !== 'idle',
    loading: state.step === 'loading',
    canSubmit: (state.step === 'confirm' || state.step === 'failed') && matches,
    /** Shown once the user typed something that is not the account email. */
    mismatch: state.step === 'confirm' && complete && !matches,
    error: state.step === 'failed' ? state.result.message : null,
    refusal: state.step === 'refused' ? state.result : null,
    done: state.step === 'done' ? state.result.message : null,
  }
}
