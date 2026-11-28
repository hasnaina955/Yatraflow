// ============ Home: the "Bought from <creator>" read (row 27d) ============
// Reads the user's entitlements once, and only when a trip on Home was forked
// from a publication. The read is a plain SELECT, limited to the user's own rows
// by RLS. A failed read shows NO label and no error: the label is extra detail,
// and a missing one never says "you did not buy this". The rule that turns the
// rows into a label is the pure `boughtFromLabel`.
import { useEffect, useState } from 'react'
import type { Trip } from '../../data/types'
import type { Entitlement } from '../../lib/payments'
import { fetchMyEntitlements } from '../../lib/unlock'
import { boughtFromLabel, forkedPubIds } from '../../lib/homeProvenance'
import { usePublished, useUsers } from '../../store/store'

/** Returns a function from a trip to its label, or null. */
export function useBoughtFrom(trips: readonly Trip[], meId: string | null): (trip: Trip) => string | null {
  const pubs = usePublished()
  const users = useUsers()
  const [rows, setRows] = useState<{ owner: string; entitlements: Entitlement[] } | null>(null)
  // The key is the sorted publication ids, so a re-render with the same trips
  // never starts a second read.
  const key = forkedPubIds(trips).join(',')

  useEffect(() => {
    if (!meId || !key) return
    const controller = new AbortController()
    fetchMyEntitlements(meId, { signal: controller.signal })
      .then(entitlements => { if (!controller.signal.aborted) setRows({ owner: meId, entitlements }) })
      .catch(() => { /* No label. The read already reported its own failure. */ })
    return () => controller.abort()
  }, [meId, key])

  return trip => (rows && rows.owner === meId ? boughtFromLabel(trip, rows.entitlements, pubs, users) : null)
}
