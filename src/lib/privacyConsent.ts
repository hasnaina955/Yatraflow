// #1145: the one decision about recording privacy consent, kept pure and testable.
import { PRIVACY_POLICY_VERSION } from './privacyContent'

/** True when the profile has no recorded consent, or accepted an older policy.
 *  The server RPC is idempotent, but the client asks only when it must. */
export function needsPrivacyConsent(acceptedVersion: string | null | undefined): boolean {
  return acceptedVersion !== PRIVACY_POLICY_VERSION
}
