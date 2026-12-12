import { Headline } from './Headline'
import { motionTiming } from '../lib/motion'
import { appLink } from '../lib/appLink'
import { useRef, useEffect } from 'react'
import type { Play } from './model'
const limit = (n: number) => Math.max(0, Math.min(1, n))
const step = (start: number, end: number, p: number) => {
  const n = limit((p - start) / (end - start))
  return n * n * (3 - 2 * n)
}
export function Suitcase({ play, href }: { play: Play; href: `/${string}` }) {
  const root = useRef<HTMLElement>(null)
  const replay = useRef<() => void>(() => {})
  useEffect(() => {
    const el = root.current!,
      pieces = Array.from(el.querySelectorAll<HTMLElement>('.souvenir'))
    const box = el.querySelector<HTMLElement>('.case')!,
      lid = el.querySelector<HTMLElement>('.lid')!,
      tag = el.querySelector<HTMLElement>('.tag')!,
      message = el.querySelector<HTMLElement>('.goodbye')!
    let last = -1,
      frame = 0,
      again = 0,
      visible = true
    const replayDuration = 4 * motionTiming('--motion-slower').duration
    function animate(now: number) {
      frame = 0
      if (!visible) return
      const rect = el.getBoundingClientRect()
      const paused = el.closest('[data-motion=off]')
      const natural = limit(-rect.top / Math.max(1, rect.height - el.firstElementChild!.clientHeight))
      const p = paused ? 1 : again ? Math.min(1, (now - again) / replayDuration) : natural
      const close = step(0.48, 0.79, p)
      const end = step(0.72, 0.97, p)
      pieces.forEach((node, i) => {
        const t = 1 - step(0.02 + i * 0.055, 0.39 + i * 0.055, p)
        const x = [-129, 89, -98, 106, 0, 8][i],
          y = [-54, -78, 43, 32, -60, 128][i]
        node.style.transform =
          'translate(' +
          x * t +
          '%,' +
          (y * t - 15) +
          '%) rotate(' +
          [-19, 13, 17, -12, 7, -8][i] * t +
          'deg) scale(' +
          (0.67 + 0.33 * t) +
          ')'
        node.style.opacity = String(1 - step(0.49, 0.68, p))
      })
      box.style.transform = 'translateY(' + -15 * end + '%) rotate(' + (-4 + 4 * close) + 'deg)'
      lid.style.transform = 'perspective(850px) rotateX(' + 104 * (1 - close) + 'deg)'
      tag.style.transform =
        'rotate(' + (end * 18 + Math.sin(end * 10) * 30 * (1 - end)) + 'deg) scale(' + end * 1.04 + ')'
      message.style.transform = 'translateY(' + 30 * (1 - end) + 'px)'
      message.style.opacity = String(0.87 + 0.13 * end)
      if (last < 0.79 && last >= 0 && p >= 0.79 && !paused) play('snap')
      last = p
      if (again && p < 1) request()
      else again = 0
    }
    function request() {
      if (!frame) frame = requestAnimationFrame(animate)
    }
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      request()
    })
    io.observe(el)
    const mo = new MutationObserver(request)
    mo.observe(el.closest('.yf-story')!, { attributes: true, attributeFilter: ['data-motion'] })
    const scroll = () => {
      again = 0
      request()
    }
    replay.current = () => {
      again = performance.now()
      request()
    }
    window.addEventListener('scroll', scroll, { passive: true })
    window.addEventListener('resize', request)
    request()
    return () => {
      io.disconnect()
      mo.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', scroll)
      window.removeEventListener('resize', request)
    }
  }, [play])
  return (
    <section id="pack" ref={root} aria-label="Plan your own trip">
      <div className="packpin">
        <div className="case" aria-hidden="true">
          <div className="handle"></div>
          <div className="inside"></div>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={'souvenir image' + i} />
          ))}
          <div className="souvenir seal">
            ★<strong>Kerala</strong>India
          </div>
          <div className="souvenir pass">
            <strong>YF • 04</strong>
            <span>
              Kochi
              <br />
              16 Jan
            </span>
          </div>
          <div className="lid">
            <div className="strap"></div>
            <div className="strap"></div>
            <div className="stick">
              <svg width="34" height="34">
                <use href="#yfbrand" />
              </svg>
              YatraFlow
            </div>
            <span className="tag">Let’s go!</span>
          </div>
        </div>
        <div className="goodbye">
          <h2>
            <Headline>Where are we going next?</Headline>
          </h2>
          <a className="btn primary" {...appLink(href)}>
            Start planning free →
          </a>
          <button className="repack" onClick={() => replay.current()}>
            ↻ Pack again
          </button>
        </div>
      </div>
    </section>
  )
}
