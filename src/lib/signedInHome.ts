import type { StoredSessionHint } from './storedSession'

/**
 * #673: on the website, a signed-in reader's front door is their trips.
 * `/` stays the V4 landing for signed-out visitors and search engines (they
 * carry no session), and the installed app keeps its own task-first home.
 */
export const SIGNED_IN_WEB_HOME = '/trips'

/** Where a web visit to `/` goes instead of the landing, or null to stay. */
export function signedInWebHomeRedirect({ native, bareRoute, signedIn }: {
  native: boolean
  bareRoute: boolean
  signedIn: boolean
}): string | null {
  return !native && bareRoute && signedIn ? SIGNED_IN_WEB_HOME : null
}

/**
 * While the store hydrates, a web visit to `/` with a stored session waits on
 * the loading block instead of painting the landing, so a signed-in reader
 * never sees the marketing page flash before /trips. With no stored session
 * (every crawler, every first visit) the landing still paints at once.
 */
export function holdLandingForSession({ native, bareRoute, ready, storedSession }: {
  native: boolean
  bareRoute: boolean
  ready: boolean
  storedSession: StoredSessionHint
}): boolean {
  return !native && bareRoute && !ready && storedSession === 'present'
}
