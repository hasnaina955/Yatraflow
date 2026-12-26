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
