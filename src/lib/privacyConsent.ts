/** The policy's "Last updated" date, ISO form. This is also the version that a
 *  signup records as accepted (#1145), so the page and the record cannot drift.
 *  A version bump needs the matching migration first (see accept_privacy_policy). */
export const PRIVACY_POLICY_VERSION = '2026-12-26'

// #1145: the one decision about recording privacy consent, kept pure and testable.

/** True only when the profile has no recorded consent. A recorded version stays,
 *  even after a newer policy ships, so the server records a new account once. */
export function needsPrivacyConsent(acceptedVersion: string | null | undefined): boolean {
  return acceptedVersion == null
}

// #1197: the explicit-acceptance prompt for existing accounts, kept pure and testable.

/** True when the recorded version is missing or older than the current one.
 *  ISO dates compare as strings. */
export function needsPrivacyAcceptance(accepted: string | null | undefined, current: string): boolean {
  return accepted == null || accepted === '' || accepted < current
}

export function privacyPromptDismissKey(version: string, userId: string, sessionId: string): string {
  return `yf.privacyPromptDismissed:${version}:${userId}:${sessionId}`
}

export function isPrivacyPromptDismissed(
  storage: { getItem(k: string): string | null } | null | undefined,
  version: string,
  userId: string,
  sessionId: string,
): boolean {
  if (!storage) return false
  try {
    return storage.getItem(privacyPromptDismissKey(version, userId, sessionId)) === '1'
  } catch {
    return false
  }
}

export function dismissPrivacyPrompt(
  storage: { setItem(k: string, v: string): void } | null | undefined,
  version: string,
  userId: string,
  sessionId: string,
): void {
  if (!storage) return
  try {
    storage.setItem(privacyPromptDismissKey(version, userId, sessionId), '1')
  } catch {
    // Storage may be unavailable.
  }
}

export const PENDING_GOOGLE_PRIVACY_KEY = 'yf.pendingGooglePrivacyVersion'
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Save the policy version that the page showed when Google sign-in started. */
export function rememberPendingPrivacyConsent(
  storage: { setItem(k: string, v: string): void } | null | undefined,
  version: string,
): void {
  if (!storage || !ISO_DATE.test(version)) return
  try {
    storage.setItem(PENDING_GOOGLE_PRIVACY_KEY, version)
  } catch {
    // Storage may be unavailable.
  }
}

/** Read and clear the saved policy version after Google sign-in returns. */
export function takePendingPrivacyConsent(
  storage: { getItem(k: string): string | null; removeItem(k: string): void } | null | undefined,
): string | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(PENDING_GOOGLE_PRIVACY_KEY)
    storage.removeItem(PENDING_GOOGLE_PRIVACY_KEY)
    return raw && ISO_DATE.test(raw) ? raw : null
  } catch {
    return null
  }
}

/** Clear the saved policy version when Google sign-in can no longer apply. */
export function clearPendingPrivacyConsent(
  storage: { removeItem(k: string): void } | null | undefined,
): void {
  if (!storage) return
  try {
    storage.removeItem(PENDING_GOOGLE_PRIVACY_KEY)
  } catch {
    // Storage may be unavailable.
  }
}
