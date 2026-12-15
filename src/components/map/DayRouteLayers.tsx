import { MapRoute, type MapRouteProps } from '../mapcn/map'
import { ROUTE_PAINT, type DayRoadSlice } from '../../lib/mapStyles/routeTreatment'

type Decorate = NonNullable<MapRouteProps['decorate']>

// The casing and arrows use the line's existing GeoJSON source. Each line
// owns its image so removing one route leaves the other arrows intact.
function arrows(dark: boolean, selectedDay = false): Decorate {
  return (map, source, line) => {
    const casing = line + '-casing'
    const layer = line + '-arrows'
    const image = line + '-arrow'
    if (selectedDay) {
      // React can reorder sibling components without remounting their layers.
      map.moveLayer(line)
      map.addLayer({
        id: casing, type: 'line', source,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': dark ? '#0B2545' : '#FFFFFF',
          'line-width': ROUTE_PAINT.selectedCasingWidth,
          'line-opacity': dark ? 0.6 : 0.75,
        },
      }, line)
    }
    const size = 9
    const data = new Uint8Array(size * size * 4)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (Math.abs(x - 4) <= y / 2 + 0.5) data.set([255, 255, 255, 230], (y * size + x) * 4)
      }
    }
    map.addImage(image, { width: size, height: size, data })
    map.addLayer({
      id: layer, type: 'symbol', source,
      layout: {
        'symbol-placement': 'line', 'symbol-spacing': 130, 'icon-image': image,
        'icon-rotate': 0, 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      },
      paint: { 'icon-opacity': dark ? 0.75 : 0.6 },
    })
    return () => {
      // map.remove() clears the style, and hasImage reads it. The removed map
      // has no layers or images left to clean up.
      if (!map.style) return
      if (map.getLayer(layer)) map.removeLayer(layer)
      if (map.hasImage(image)) map.removeImage(image)
      if (selectedDay && map.getLayer(casing)) map.removeLayer(casing)
    }
  }
}

export const routeArrows = { light: arrows(false), dark: arrows(true) }
const selectedStyle = { light: arrows(false, true), dark: arrows(true, true) }

/** Keep one source per day. A new selection only changes its paint and layers. */
export function DayRouteLayers({ slices, dark, colorFor }: { slices: DayRoadSlice[]; dark: boolean; colorFor: (dayIndex: number) => string }) {
  return <>
    {slices.map(slice => (
      <MapRoute key={slice.dayIndex} id={`yf-all-day-${slice.dayIndex}`}
        coordinates={slice.coordinates} color={colorFor(slice.dayIndex)}
        width={slice.selected ? ROUTE_PAINT.selectedWidth : ROUTE_PAINT.contextWidth}
        opacity={slice.selected ? 0.95 : ROUTE_PAINT.contextOpacity}
        decorate={slice.selected ? selectedStyle[dark ? 'dark' : 'light'] : undefined}
        interactive={false} />
    ))}
  </>
}
