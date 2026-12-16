import { useEffect, useState } from 'react'
import { failedOwnerRead, type OwnerRead } from '../lib/creatorOwnerReads'

export function useOwnerRows<T>(identity: string, enabled: boolean, attempt: number, load: (signal: AbortSignal) => Promise<T[]>): OwnerRead<T> {
  const [settled, setSettled] = useState<{ identity: string; attempt: number; load: typeof load; read: OwnerRead<T> } | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const ac = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new DOMException('The owner read timed out', 'TimeoutError')
        ac.abort(error)
        reject(error)
      }, 10_000)
    })
    void Promise.race([load(ac.signal), timeout]).then(data => {
      if (alive) setSettled({ identity, attempt, load, read: { kind: 'ready', data, at: Date.now() } })
    }).catch(() => {
      if (alive) setSettled(previous => {
        const kept = previous?.identity === identity ? previous.read : null
        const read = failedOwnerRead(kept)
        return { identity, attempt, load, read }
      })
    }).finally(() => { clearTimeout(timer) })
    return () => { alive = false; clearTimeout(timer); ac.abort() }
  }, [identity, enabled, attempt, load])
  if (settled?.identity !== identity) return { kind: 'reading', data: null, at: null }
  if (settled.attempt !== attempt || settled.load !== load) return { kind: 'reading', data: settled.read.data, at: settled.read.at }
  return settled.read
}
