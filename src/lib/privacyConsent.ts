// #1145: the one decision about recording privacy consent, kept pure and testable.

/** True only when the profile has no recorded consent. A recorded version stays,
 *  even after a newer policy ships, so the server records a new account once. */
export function needsPrivacyConsent(acceptedVersion: string | null | undefined): boolean {
  return acceptedVersion == null
}
