import { correlateSession, type ObservedSession } from '../store/sessionOwner'
import type { SessionStorageReader } from './storedSession'

/** Identify the local pack shelf after a token expires without a connection.
 * This cannot sign a user in or authorize a server read. It only selects local
 * data this browser already holds, and never trusts an owner from the URL. */
export function offlinePackOwner(storage: SessionStorageReader | null, sessionKey: string | undefined): string | null {
  if (!storage || !sessionKey) return null
  try {
    const session: ObservedSession = JSON.parse(storage.getItem(sessionKey) ?? 'null')
    const identity = correlateSession(session, null, 0)
    return identity.kind === 'active' ? identity.owner.userId : null
  } catch { return null }
}

export function subscribeBrowserStorage(update: () => void): () => void {
  window.addEventListener('storage', update)
  return () => window.removeEventListener('storage', update)
}
