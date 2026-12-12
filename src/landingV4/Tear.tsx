import { motionTiming } from '../lib/motion'
import { pullProgress, shouldTear } from './model'
import { nativeCopyText } from '../lib/native'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Icon } from './Car'
import type { Play } from './model'

const clamp = (x: number) => Math.max(0, Math.min(x, 1))
// A shared, slightly irregular profile mates the two pieces at rest.
const edge = Array.from(
  { length: 113 },
  (_, i) => Math.round((Math.sin(i * 25.62) * 1.2 + Math.sin(i * 12.13) * 0.6 + (i % 2 ? 2 : 0)) * 10) / 10,
)
function contour(amount: number, reverse: boolean, bottom: boolean, slope = 0) {
  const points = edge.map((y, i) => {
    const x = i / (edge.length - 1)
    const along = reverse ? 1 - x : x
    const depth = clamp((amount - along) * 18 + amount * 0.95)
    // Keep the unpeeled part level while the free end rotates around the tear.
    const rise = slope * Math.max(0, along - amount)
    return (
      (x * 100).toFixed(2) +
      '% ' +
      (bottom
        ? 'calc(100% - ' + (5 - y * depth).toFixed(1) + 'px)'
        : (5 + y * depth + rise).toFixed(1) + 'px')
    )
  })
  return bottom
    ? 'polygon(0 0,100% 0,' + points.reverse().join(',') + ')'
    : 'polygon(' + points.join(',') + ',100% 100%,0 100%)'
}
export function Tear({ text, play }: { text: string; play: Play }) {
  const root = useRef<HTMLDivElement>(null),
    stub = useRef<HTMLButtonElement>(null)
  const clip = useRef<HTMLTextAreaElement>(null)
  const [torn, setTorn] = useState(false),
    [copied, copy] = useState(false)
  const drag = useRef<{ x: number; y: number; id: number; travel: number } | null>(null)
  const r = useRef({ p: 0, right: false, frame: 0, busy: false, suppress: false })
  const stop = () => cancelAnimationFrame(r.current.frame)
  function paint(n: number) {
    const el = root.current!,
      sheet = stub.current!,
      state = r.current
    state.p = n
    const p = clamp(n),
      fall = clamp((n - 1) * 2),
      start = state.right ? 1 : -1
    const offset = fall * fall * 124,
      angle = start * (Math.sin(p * Math.PI * 0.85) * 7 + p * 2 + fall * 10)
    const slope = sheet.offsetWidth * Math.tan((Math.abs(angle) * Math.PI) / 180)
    const pivot = (state.right ? 1 - p : p) * 100
    el.parentElement!.style.setProperty('--paper-edge', contour(p, state.right, true))
    sheet.style.clipPath = contour(p, state.right, false, slope)
    sheet.style.transformOrigin = pivot + '% 5px'
    sheet.style.transform = 'translateY(' + offset + 'px) rotate(' + angle + 'deg)'
    sheet.style.opacity = String(1 - fall ** 1.5)
    el.style.setProperty('--cut', String(1 - p))
    el.style.setProperty('--seam-side', state.right ? 'left' : 'right')
    el.style.setProperty('--crease', (state.right ? (1 - p) * 100 : p * 100) + '%')
    el.style.setProperty('--paper-shade', String(Math.sin(p * Math.PI) * 0.39))
  }
  function settle(finish: boolean, keyboard = false) {
    stop()
    const state = r.current
    state.busy = true
    const from = state.p,
      start = performance.now()
    const snap = motionTiming('--motion-med').duration
    const ms = finish ? snap + motionTiming('--motion-slow').duration * (1 - from) : snap
    if (finish) play('rip')
    function tick(now: number) {
      const reduced = root.current!.closest('[data-motion=off]')
      const t = reduced ? 1 : clamp((now - start) / ms)
      const value = finish ? from + (1.5 - from) * t : from * (1 - t) ** 3
      paint(value)
      if (t < 1) state.frame = requestAnimationFrame(tick)
      else {
        state.busy = false
        if (finish) {
          setTorn(true)
          if (keyboard)
            state.frame = requestAnimationFrame(() =>
              root.current?.querySelector('button')?.focus({ preventScroll: true }),
            )
        }
      }
    }
    state.frame = requestAnimationFrame(tick)
  }
  function begin(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0 || r.current.busy) return
    const rect = e.currentTarget.getBoundingClientRect()
    r.current.right = e.clientX > rect.left + rect.width / 2
    r.current.suppress = false
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0 }
  }
  function pull(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    d.travel = Math.max(d.travel, Math.hypot(dx, dy))
    if (d.travel > 5) paint(pullProgress(dx, dy, r.current.right))
  }
  function release(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    drag.current = null
    r.current.suppress = true
    settle(shouldTear(e.type, d.travel, r.current.p))
  }
  useEffect(() => {
    const holder = root.current!.parentElement!
    return () => {
      stop()
      holder.style.removeProperty('--paper-edge')
    }
  }, [])
  return (
    <div className={'perforation' + (torn ? ' separated' : '')} ref={root}>
      {!torn ? (
        <button
          className="tear"
          ref={stub}
          onPointerDown={begin}
          onPointerMove={pull}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
          onClick={(e) => {
            if (r.current.busy || (e.detail && r.current.suppress)) return
            r.current.right = false
            settle(true, e.detail === 0)
          }}
        >
          <Icon name="snip" />
          <span>Tear off to share</span>
          <span className="pull-arrow">
            <Icon name="down" />
          </span>
        </button>
      ) : (
        <div className="share">
          <button
            onClick={async () => {
              if (await nativeCopyText(text)) {
                copy(true)
              } else {
                if (clip.current) {
                  clip.current.hidden = false
                  clip.current.select()
                }
              }
            }}
          >
            <Icon name={copied ? 'check' : 'copy'} />
            {copied ? 'Copied' : 'Copy bill'}
          </button>
          <a
            target="_blank"
            rel="noopener noreferrer"
            href={'https://wa.me/?text=' + encodeURIComponent(text)}
          >
            <Icon name="send" />
            WhatsApp
          </a>
          <button
            onClick={(e) => {
              const keyboard = e.detail === 0
              setTorn(false)
              copy(false)
              r.current.p = 0
              r.current.suppress = false
              root.current!.parentElement!.style.removeProperty('--paper-edge')
              root.current!.removeAttribute('style')
              if (keyboard)
                r.current.frame = requestAnimationFrame(() => stub.current?.focus({ preventScroll: true }))
            }}
            aria-label="Reattach receipt"
          >
            <Icon name="undo" />
          </button>
          <textarea ref={clip} aria-label="Copy this estimate" hidden readOnly value={text} />
        </div>
      )}
    </div>
  )
}
