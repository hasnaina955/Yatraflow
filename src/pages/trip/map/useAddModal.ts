/**
 * #420, slice 9 — the "add from map / nearby" draft as a hook.
 *
 * The pending draft keeps its stable day id. An unassigned place in All days
 * waits for a choice. MapTab owns the confirmation and the write.
 */
import { useState } from 'react'
import { toast } from '../../../components/ui'
import type { PlaceHit } from '../../../lib/geocode'
import { isAlreadyAdded, type PlaceIdentity } from '../../../lib/placeIdentity'
import type { Trip } from '../../../data/types'

/** Every page value the day default reads. */
export type UseAddModalDeps = {
  /** The shared presence identity — one answer to "is this already mine?" */
  identity: PlaceIdentity
  /** Which day an along-route km belongs to (null when unknown). */
  dayForKm: (km: number | null | undefined) => number | null
  /** Resolve saved day ids on each render, even after a reorder. */
  days: Trip['days']
}

/** An unassigned result in All days always needs an explicit choice. */
export function resolvePickDay(
  kmForPick: number | null | undefined,
  dayOverride: number | null | undefined,
  dayForKm: (km: number | null | undefined) => number | null,
  days: readonly { index: number }[],
): number | null {
  const index = dayOverride ?? (kmForPick == null ? null : dayForKm(kmForPick))
  return days.some(day => day.index === index) ? index : null
}

export function useAddModal({ identity, dayForKm, days }: UseAddModalDeps): {
  poiDraft: { hit: PlaceHit } | null
  setPoiDraft: (draft: { hit: PlaceHit } | null) => void
  pickDay: number | null
  setPickDay: (index: number) => void
  openAddModal: (hit: PlaceHit, kmOverride?: number | null, dayOverride?: number | null) => void
} {
  // pending "add from map / nearby" — pick a day, then confirm
  const [poiDraft, setPoiDraft] = useState<{ hit: PlaceHit } | null>(null)
  const [pickedId, setPickedId] = useState<string | null>(null)
  const pickDay = days.find(day => day.id === pickedId)?.index ?? null
  const setPickDay = (index: number | null) => { setPickedId(days.find(day => day.index === index)?.id ?? null) }

  function openAddModal(hit: PlaceHit, kmOverride?: number | null, dayOverride?: number | null) {
    // Duplicate guard (#179 family): a place already in the plan (matched by
    // title) can't be added again from ANY path — the map-pin "+", a search
    // row, or the shortlist tray — so the modal never opens for a repeat.
    if (isAlreadyAdded(hit, identity)) { toast(`“${hit.name}” · Already planned`); return }
    setPickDay(resolvePickDay(kmOverride ?? hit.cumKm, dayOverride, dayForKm, days))
    setPoiDraft({ hit })
  }

  return {
    poiDraft,
    setPoiDraft,
    pickDay,
    setPickDay,
    openAddModal,
  }
}
