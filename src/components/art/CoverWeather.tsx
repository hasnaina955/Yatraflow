// ============ Weather over a day's cover ============
// Rain when the day's forecast says rain is likely, and mist while the day is
// empty. Both are decoration: the forecast chip and the empty state hold the words.
import { useEffect, useRef, useState } from 'react'
import type { ItineraryDay } from '../../data/types'
import { useDayWeather } from '../../hooks/useDayWeather'
import { hexToRgb } from '../../lib/art/grain'
import { paintMist, paintRain, paintRunner, type Picture } from '../../lib/art/glass'
import { rainLikely } from '../../lib/weather'
import { ArtCanvas, useNearScreen, type ArtBox } from './ArtCanvas'
import { useOnScreen } from './useOnScreen'

/** Loose drops: where each one runs, and its size in CSS pixels. CSS holds the same places. */
const RUNNERS = [[0.17, 5], [0.42, 4], [0.63, 6], [0.86, 4.5]] as const
const MAX_SCALE = 2

function openCanvas(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
  const scale = Math.min(MAX_SCALE, window.devicePixelRatio || 1)
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d')
  context?.scale(scale, scale)
  return context
}

function pictureOf(image: HTMLImageElement): Picture {
  const [x, y] = getComputedStyle(image).objectPosition.split(' ').map(part => (part.endsWith('%') ? parseFloat(part) / 100 : 0.5))
  return { source: image, width: image.naturalWidth, height: image.naturalHeight, focusX: x, focusY: y }
}

/** Draws the cover beside it again, wet. It waits for the cover, and follows a change of picture. */
function RainGlass() {
  const ref = useRef<HTMLDivElement | null>(null)
  const near = useNearScreen(ref)
  const moving = useOnScreen(ref)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const host = ref.current
    const cover = host?.parentElement
    if (!host || !cover || !near) return
    const draw = () => {
      const image = cover.querySelector('img')
      const { clientWidth: width, clientHeight: height } = host
      if (!image?.complete || !image.naturalWidth || width === 0 || height === 0) return
      const picture = pictureOf(image)
      const [pane, ...runners] = Array.from(host.querySelectorAll('canvas'))
      const context = openCanvas(pane, width, height)
      if (!context) return
      paintRain(context, picture, width, height, document.createElement('canvas'))
      RUNNERS.forEach(([at, radius]) => {
        const canvas = runners.shift()
        const drop = canvas ? openCanvas(canvas, radius * 2 + 2, radius * 2.4 + 2) : null
        if (drop) paintRunner(drop, picture, width, height, at * width, radius)
      })
      setReady(true)
    }
    draw()
    // An image's load does not bubble, so listen on the way down.
    cover.addEventListener('load', draw, true)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(draw)
    observer?.observe(host)
    return () => {
      cover.removeEventListener('load', draw, true)
      observer?.disconnect()
    }
  }, [near])
  return (
    <div ref={ref} className={`cover-rain${ready ? ' is-ready' : ''}${moving ? ' is-moving' : ''}`} aria-hidden="true">
      <canvas className="cover-rain-pane" />
      {RUNNERS.map(([at], index) => <canvas key={at} className={`cover-rain-drop cover-rain-drop-${index + 1}`} />)}
    </div>
  )
}

const paintDrift = (seed: number) => (context: CanvasRenderingContext2D, box: ArtBox) => {
  // Mist is soft, so one pixel for each CSS pixel is enough, and it paints four times faster.
  const small = document.createElement('canvas')
  small.width = Math.max(1, Math.round(box.width / box.scale))
  small.height = Math.max(1, Math.round(box.height / box.scale))
  const paint = small.getContext('2d')
  if (!paint) return
  const image = paint.createImageData(small.width, small.height)
  paintMist(image.data, small.width, small.height, 1, hexToRgb(box.read('--mist')) ?? [254, 253, 251], seed)
  paint.putImageData(image, 0, 0)
  context.drawImage(small, 0, 0, box.width, box.height)
}
const NEAR_DRIFT = paintDrift(1)
const FAR_DRIFT = paintDrift(2)

function Mist({ clear }: { clear: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null)
  const moving = useOnScreen(ref)
  return (
    <div ref={ref} className={`cover-mist${clear ? ' is-clear' : ''}${moving ? ' is-moving' : ''}`} aria-hidden="true">
      <ArtCanvas className="cover-mist-drift" paint={NEAR_DRIFT} />
      <ArtCanvas className="cover-mist-drift cover-mist-far" paint={FAR_DRIFT} />
    </div>
  )
}

export function CoverWeather({ day, startDate, empty }: { day: ItineraryDay; startDate: string; empty: boolean }) {
  const { weather } = useDayWeather(day, startDate)
  // The first place clears the mist, so it stays mounted for its own fade.
  const [wasEmpty, setWasEmpty] = useState(empty)
  if (empty && !wasEmpty) setWasEmpty(true)
  return (
    <>
      {wasEmpty && <Mist clear={!empty} />}
      {!empty && rainLikely(weather) && <RainGlass />}
    </>
  )
}
