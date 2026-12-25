import type { PlaceHit } from './providers/hits'
import type { SlotPlacementItem } from './slotPlacement'

export function placeForHit(hit: PlaceHit): SlotPlacementItem['place'] {
  return {
    title: hit.name,
    name: hit.name,
    locationName: hit.description ?? hit.name,
    lat: hit.latitude,
    lng: hit.longitude,
    ...(hit.placeId ? { placeId: hit.placeId } : {}),
    ...(hit.eLoc ? { eLoc: hit.eLoc } : {}),
    ...(hit.source ? { source: hit.source } : {}),
  }
}
