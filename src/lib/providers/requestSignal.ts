// Provider requests must stop on caller cancellation or timeout.

/** Per-request timeout for every routing fetch. */
export const ROUTE_REQUEST_TIMEOUT_MS = 8000

export function requestSignal(signal: AbortSignal | undefined, timeoutMs = ROUTE_REQUEST_TIMEOUT_MS): AbortSignal {
  if (signal?.aborted) return signal
  const timeout = AbortSignal.timeout(timeoutMs)
  if (!signal) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout])

  // Safari before 17.4 has no AbortSignal.any. Either signal removes both
  // listeners, including on a timeout after a successful request.
  const controller = new AbortController()
  const abort = () => {
    signal.removeEventListener('abort', abort)
    timeout.removeEventListener('abort', abort)
    controller.abort(signal.aborted ? signal.reason : timeout.reason)
  }
  signal.addEventListener('abort', abort)
  timeout.addEventListener('abort', abort)
  return controller.signal
}
