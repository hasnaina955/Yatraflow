/** sessionStorage can throw at ACCESS time (some privacy modes), so the
 *  lookup itself is guarded. null means "no session storage here". */
export function browserSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null
  } catch {
    return null
  }
}

/**
 * The browser's localStorage, or null when reading it throws. Reading
 * `window.localStorage` itself can throw in private mode or with blocked site data.
 */
export function browserLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    return window.localStorage ?? null
  } catch {
    return null
  }
}
