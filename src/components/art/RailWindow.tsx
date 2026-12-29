// ============ A train window ============
// Decoration beside the words that name the train. Each layer is painted once
// and then only moved, by CSS, and only while the window is on screen.
import { useRef } from 'react'
import { grainRamp, hexToRgb, paintGrain, parseGrainStops } from '../../lib/art/grain'
import { colourList, paintHills, paintPoles, paintStreaks } from '../../lib/art/railArt'
import type { RailSky } from '../../lib/railWindow'
import { ArtCanvas, type ArtBox } from './ArtCanvas'
import { useOnScreen } from './useOnScreen'

type Paint = (context: CanvasRenderingContext2D, box: ArtBox) => void

const paintSky: Paint = (context, box) => {
  const image = context.createImageData(box.width, box.height)
  const width = box.width / box.scale
  const height = box.height / box.scale
  paintGrain(image.data, box.width, box.height, box.scale, [{
    ramp: grainRamp(parseGrainStops(box.read('--rail-sky'))), reach: height, amount: 0.2, top: () => -1,
    sun: { x: width * 0.74, y: height * 0.5, radius: 12, halo: height * 0.6, colour: hexToRgb(box.read('--rail-sun')) ?? [255, 244, 224] },
  }])
  context.putImageData(image, 0, 0)
}
const paintFar: Paint = (context, box) => { paintHills(context, box, colourList(box.read('--rail-hills')), 2) }
const paintNear: Paint = (context, box) => { paintPoles(context, box, colourList(box.read('--rail-pole'))[0] ?? '#0B3F44') }

/** From the far field to the ballast beside the track. */
const GROUND: Paint[] = [[40, 1], [72, 1.5], [120, 2.2], [190, 3.2]].map(([streak, row], index) => (context, box) => {
  paintStreaks(context, box, {
    colours: colourList(box.read(`--rail-ground-${index + 1}`)),
    lamp: colourList(box.read('--rail-lamp'))[0] ?? null,
    streak, row, seed: index * 9 + 1,
  })
})

export function RailWindow({ sky }: { sky: RailSky }) {
  const ref = useRef<HTMLDivElement | null>(null)
  const moving = useOnScreen(ref)
  return (
    <div ref={ref} className={`rail-window${moving ? ' is-moving' : ''}`} data-sky={sky} aria-hidden="true">
      <ArtCanvas className="rail-sky" paint={paintSky} />
      <ArtCanvas className="rail-run rail-hills" paint={paintFar} />
      {GROUND.map((paint, index) => <ArtCanvas key={index} className={`rail-run rail-ground-${index + 1}`} paint={paint} />)}
      <ArtCanvas className="rail-run rail-poles" paint={paintNear} />
    </div>
  )
}
