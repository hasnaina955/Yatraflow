import type { StyleSpecification } from 'maplibre-gl'
import { WORKSPACE_BASEMAP_STYLES, WORKSPACE_DEM_SOURCE_ID, WORKSPACE_HILLSHADE_LAYER_ID } from './mapStyles'

// The Map tab v2 basemaps are the supplied Linen and Night styles. They live in
// src/lib/mapStyles/ and are chosen by theme. This name stays for old imports.
export const WORKSPACE_MAP_STYLES = WORKSPACE_BASEMAP_STYLES

/** A flat map needs no elevation downloads. Keep the supplied relief styles for Terrain and 3D. */
function flatStyle(style: StyleSpecification): StyleSpecification {
  const sources = { ...style.sources }
  delete sources[WORKSPACE_DEM_SOURCE_ID]
  return { ...style, sources, layers: style.layers.filter(layer => layer.id !== WORKSPACE_HILLSHADE_LAYER_ID) }
}

export const FLAT_WORKSPACE_STYLES = {
  light: flatStyle(WORKSPACE_MAP_STYLES.light),
  dark: flatStyle(WORKSPACE_MAP_STYLES.dark),
}
