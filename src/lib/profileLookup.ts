// Profile lookup state for the signed-in account. Pure, so tests can import it without loading App.tsx (#1128).
import { sliceState } from './readState'

export type ProfileLookupState = 'anonymous' | 'reading' | 'failed' | 'missing' | 'ready'

/** A lookup needs the page while no private profile is held for this session. */
export function needsProfileLookup(
  sessionUserId: string | null,
  hasProfile: boolean,
): boolean {
  return !!sessionUserId && !hasProfile
}

export function profileLookupState(
  sessionUserId: string | null,
  hasProfile: boolean,
  sliceReads: Record<string, 'ok' | 'failed'>,
): ProfileLookupState {
  if (!sessionUserId) return 'anonymous'
  // The signed-in account is the PRIVATE read (`self profile`), not the public
  // catalogue. A public catalogue that succeeded while the private read failed
  // used to read as "completed without an account", so the notice offered a
  // missing-profile message and no working retry.
  //
  // Self success stands on its OWN verdict. A public-only failure must not
  // override a private read that succeeded: the account's data is usable, and a
  // consumer that follows the public verdict would hide a working import action
  // behind a profile failure.
  //
  // A failure is checked BEFORE `hasProfile`, because a private row still in the
  // cache from an earlier successful read must not settle a lookup whose latest
  // read failed. A read that failed means the account's status is unproven,
  // whatever the cache happens to still hold.
  const selfRead = sliceState(sliceReads, 'self profile')
  if (selfRead === 'failed') return 'failed'
  if (selfRead === 'ready' && hasProfile) return 'ready'
  if (selfRead === 'reading' && 'self profile' in sliceReads) return 'reading'
  const profileRead = sliceState(sliceReads, 'profiles')
  if (profileRead === 'failed') return 'failed'
  if (hasProfile) return 'ready'
  if (profileRead === 'reading') return 'reading'
  return 'missing'
}

/** A failed first lookup takes the page, but a held private row stays usable. */
export function profileLookupBlocksRoute(
  sessionUserId: string | null,
  hasProfile: boolean,
  state: ProfileLookupState,
  bareRoute: boolean,
  native: boolean,
): boolean {
  if (!needsProfileLookup(sessionUserId, hasProfile)) return false
  return !bareRoute || native || state === 'failed'
}
