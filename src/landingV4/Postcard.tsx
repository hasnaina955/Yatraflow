import { appLink } from '../lib/appLink'
import { useEffect, useRef, useState } from 'react'
import { Icon } from './Car'
import type { Play } from './model'
import { postcardSizes, scenery } from './scenery'

const collection = [
  [scenery.kovalam, 'Kovalam, Kerala', '68% 47%'],
  [scenery.ladakh, 'Pangong Tso, Ladakh', '50% 52%'],
  [scenery.rajasthan, 'Jaipur, Rajasthan', '49% 40%'],
  [scenery.meghalaya, 'Sohra, Meghalaya', '55% 52%'],
  [scenery.kerala, 'Alleppey, Kerala', '50% 52%'],
] as const

export function Postcard({ play }: { play: Play }) {
  const [index, setIndex] = useState(0)
  const [{ shown, previous }, setDisplay] = useState({ shown: 0, previous: -1 })
  const pending = useRef<HTMLImageElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const next = (delta: number) => {
    play('flip')
    setIndex((i) => (i + delta + collection.length) % collection.length)
  }
  // Keep the outgoing image visible until the selected one is ready. Ignore a
  // late decode after another swipe. Retain the last image for the crossfade.
  useEffect(() => {
    const image = pending.current
    if (!image || index === shown) return
    let cancelled = false
    image.decode().then(
      () => { if (!cancelled) setDisplay({ shown: index, previous: shown }) },
      () => { if (!cancelled) setIndex(shown) },
    )
    return () => { cancelled = true }
  }, [index, shown])

  useEffect(() => {
    const scene = view.current!,
      track = scene.querySelector<SVGPathElement>('.yf-flight-path')!,
      mask = scene.querySelector<SVGPathElement>('.yf-trace')!,
      plane = scene.querySelector<SVGGElement>('.fly-paper')!
    const length = track.getTotalLength()
    mask.setAttribute('d', track.getAttribute('d')!)
    mask.style.strokeDasharray = String(length)
    let frame = 0,
      visible = false
    function update() {
      frame = 0
      if (!visible) return
      const rect = scene.getBoundingClientRect()
      const p = scene.closest('[data-motion=off]')
        ? 1
        : Math.min(
            1,
            Math.max(0, (innerHeight - rect.top) / Math.min(rect.height * 0.91, innerHeight * 0.83)),
          )
      const dist = (0.04 + 0.96 * p) * length,
        pt = track.getPointAtLength(dist),
        last = track.getPointAtLength(dist - 2)
      plane.setAttribute(
        'transform',
        'translate(' +
          pt.x +
          ' ' +
          pt.y +
          ') rotate(' +
          (Math.atan2(pt.y - last.y, pt.x - last.x) * 180) / Math.PI +
          ')',
      )
      mask.style.strokeDashoffset = String(length - dist)
      scene.style.setProperty('--unseen', String(1 - p))
    }
    const request = () => {
      if (visible && !frame) frame = requestAnimationFrame(update)
    }
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
      request()
    })
    io.observe(scene)
    window.addEventListener('scroll', request, { passive: true })
    window.addEventListener('resize', request)
    return () => {
      io.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', request)
      window.removeEventListener('resize', request)
    }
  }, [])
  return (
    <section className="yf-end" aria-label="Postcards from India">
      <div
        className="yf-backdrop"
        ref={view}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('button,a')) return
          touch.current = { x: e.clientX, y: e.clientY }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerCancel={() => {
          touch.current = null
        }}
        onPointerUp={(e) => {
          const start = touch.current
          touch.current = null
          if (!start) return
          const x = e.clientX - start.x
          if (Math.abs(x) > Math.max(38, Math.abs(e.clientY - start.y))) next(x > 0 ? -1 : 1)
        }}
      >
        <div className="postcard-art" aria-hidden="true">
          {collection.map(([art, name, pos], i) => (i === shown || i === previous || i === index) && (
            <img
              key={name}
              ref={i === index ? pending : null}
              className={i === shown ? 'on' : ''}
              alt=""
              draggable="false"
              loading={i === index && i !== shown ? 'eager' : 'lazy'}
              decoding="async"
              sizes={postcardSizes}
              {...art}
              style={{ objectPosition: pos }}
            />
          ))}
        </div>
        <div className="travel-title">
          <span>
            Yatra<em>Flow</em>
          </span>
          <svg viewBox="0 0 1000 252" className="airmail" aria-hidden="true">
            <defs>
              <mask
                id="yf-trail-mask"
                maskUnits="userSpaceOnUse"
                x="-200"
                y="-50"
                width="1400"
                height="420"
              >
                <path className="yf-trace" fill="none" stroke="white" strokeWidth="12" />
              </mask>
            </defs>
            <path
              className="yf-flight-path"
              mask="url(#yf-trail-mask)"
              stroke="#fff9dc"
              strokeWidth="3.5"
              strokeDasharray="7 11"
              strokeLinecap="round"
              fill="none"
              d="M-154 185C19 318 163 107 387 201S692 203 783 148C841 113 824 225 761 203S833 266 969 131"
            />
            <g className="fly-paper">
              <use href="#plane" transform="scale(1.65)" />
            </g>
          </svg>
        </div>
        <div className="yf-gallery shell">
          <div aria-live="polite">
            <span className="yf-number">Postcard 0{shown + 1} / 05</span>
            <strong>
              <Icon name="pin" />
              {collection.find((_, i) => i === shown)?.[1]}
            </strong>
          </div>
          <div className="yf-directions">
            <button aria-label="Previous postcard" onClick={() => next(-1)}>
              <Icon name="arrow" />
            </button>
            <button aria-label="Next postcard" onClick={() => next(1)}>
              <Icon name="arrow" />
            </button>
          </div>
        </div>
      </div>
      <div className="yf-credits shell">
        <a {...appLink('/dmca')}>Copyright and DMCA</a>
        <a href="#journey" className="go-home">
          Back to top <Icon name="arrow" />
        </a>
      </div>
    </section>
  )
}
