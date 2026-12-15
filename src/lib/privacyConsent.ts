/** The policy's "Last updated" date, ISO form. This is also the version that a
 *  signup records as accepted (#1145), so the page and the record cannot drift. */
export const PRIVACY_POLICY_VERSION = '2026-12-14'

// #1145: the one decision about recording privacy consent, kept pure and testable.

/** True only when the profile has no recorded consent. A recorded version stays,
 *  even after a newer policy ships, so the server records a new account once. */
export function needsPrivacyConsent(acceptedVersion: string | null | undefined): boolean {
  return acceptedVersion == null
}
