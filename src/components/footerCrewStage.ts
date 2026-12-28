// ============ Puts the footer crew on the page ============
// Reads the layout from the CSS, runs the numbers from lib/footerCrew, and
// writes transforms. Nothing here can hide or delay the button or a link.
import {
  between, CREW_STEP, crewHomes, FooterCrewMotion, smooth, threadPath, type CrewLayout,
} from '../lib/footerCrew'

/** Sora's baseline, as a share of the type size, in a 1.24 line box. */
const BASELINE = 0.96
/** The most time one frame may catch up on, in seconds. */
const MAX_CATCH_UP = 0.05
/** The crew starts when this share of it shows. */
const START_AT = 0.55
const RUSH_GAP = 70

interface Measured extends CrewLayout {
  width: number
  height: number
  left: number
  /** Radius of the dot while it is part of the type. */
  dotRest: number
  /** Left edge of the shared "'s in", before and after the roll. */
  tail: [number, number]
  who: number
  everyone: number
  hook: number
  rise: number
  /** On a phone the words settle lower, into the room the friends leave. */
  drop: number
}

const px = (value: number) => value.toFixed(2)
const place = (element: HTMLElement | SVGElement, x: number, y: number, more = '') => {
  element.style.transform = `translate3d(${px(x)}px,${px(y)}px,0)${more}`
}

export function attachFooterCrew(root: HTMLElement): () => void {
  const one = <T extends Element = HTMLElement>(name: string): T => {
    const element = root.querySelector<T>(`.footer-crew-${name}`)
    if (!element) throw new Error(`The footer crew has no ${name}`)
    return element
  }
  const all = <T extends Element = HTMLElement>(selector: string) => [...root.querySelectorAll<T>(selector)]
  const line = one('line')
  const dot = one('dot')
  const button = one('button')
  const count = one('count')
  const number = one('number')
  const news = one('news')
  const word = { who: one('who'), everyone: one('everyone'), tail: one('tail'), hook: one<SVGSVGElement>('hook') }
  const threads = new Map(all<SVGPathElement>('.footer-crew-thread path').entries())
  const people = all('.footer-crew-friend')
  const byIndex = new Map(people.entries())
  const seats = all('.footer-crew-face:first-child .footer-crew-seats i')
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
  const off = new AbortController()
  const on = { signal: off.signal }
  const timers = new Set<number>()

  root.dataset.live = 'true'
  let layout = measure()
  const crew = new FooterCrewMotion(layout)
  let begun = false
  let running = 0
  let last = 0
  let owed = 0
  let shownCount = -1
  let shownNews: number | null = null

  function measure(): Measured {
    const width = root.clientWidth
    const height = root.clientHeight
    const slim = getComputedStyle(root).getPropertyValue('--crew-slim').trim() === '1'
    const size = parseFloat(getComputedStyle(line).fontSize)
    const avatar = people[0].offsetWidth
    const who = word.who.offsetWidth
    const everyone = word.everyone.offsetWidth
    const tail = word.tail.offsetWidth
    const dotRest = size * 0.1
    const gap = size * 0.02
    const drop = slim ? 26 : 0
    const y = line.offsetTop + size * BASELINE - dotRest
    const before = (width - who - tail - gap - size * 0.54) / 2 + who
    const after = (width - everyone - tail - size * 0.27) / 2 + everyone
    return {
      width, height, slim, avatar, who, everyone, dotRest, drop,
      left: line.offsetLeft,
      tail: [before, after],
      hook: tail + gap,
      rise: line.offsetHeight * 1.02,
      seatScale: seats[0].offsetWidth / avatar,
      dotRadius: Math.max(dotRest * 0.82, 6),
      home: crewHomes(width, height, slim),
      seat: seats.map(seat => ({
        x: button.offsetLeft + seat.offsetLeft + seat.offsetWidth / 2,
        y: button.offsetTop + seat.offsetTop + seat.offsetHeight / 2,
      })),
      dotStart: { x: before + tail + gap + size * 0.257, y },
      dotEnd: { x: after + tail + dotRest + size * 0.03, y: y + drop },
    }
  }

  function draw(): void {
    const { avatar, left, dotRest } = layout
    crew.friends.forEach((friend, index) => {
      const person = byIndex.get(index)
      const thread = threads.get(index)
      if (!person || !thread) return
      const wide = Math.max(0, friend.scale * (1 - friend.squash * 0.9))
      const tall = Math.max(0, friend.scale * (1 + friend.squash))
      place(person, friend.x - avatar / 2, friend.y - avatar / 2 + (friend.seated ? crew.dip : 0), ` scale(${px(wide)},${px(tall)})`)
      person.toggleAttribute('data-in', friend.joined)
      const shows = smooth(friend.thread)
      thread.setAttribute('d', threadPath(crew.friends, index))
      thread.style.strokeDasharray = `${px(shows)} 2`
      thread.style.strokeDashoffset = friend.joined ? px(shows - 1) : '0'
      thread.style.opacity = shows > 0 ? '1' : '0'
    })
    button.style.transform = `translate3d(0,${px(crew.dip)}px,0)`

    const roll = crew.roll
    const tail = between(layout.tail[0], layout.tail[1], roll) - left
    place(line, 0, layout.drop * roll)
    place(count, 0, layout.drop * roll)
    place(word.tail, tail, 0)
    place(word.who, tail - layout.who, -layout.rise * roll)
    place(word.everyone, tail - layout.everyone, layout.rise * (1 - roll))
    const gone = Math.min(1, Math.max(0, roll * 2.2))
    place(word.hook, tail + layout.hook, 0, ` rotate(${px(26 * Math.min(1, Math.max(0, roll * 2)))}deg) scale(${px(1 - gone)})`)

    // The dot is as big as type at both of its rests, and smaller while it travels.
    const fromRest = (rest: { x: number; y: number }, hidden: number) =>
      Math.hypot(crew.dot.x - rest.x, crew.dot.y - rest.y) + 99 * hidden
    const away = Math.min(1, Math.max(0, Math.min(fromRest(layout.dotStart, roll), fromRest(layout.dotEnd, 1 - roll)) / 40))
    dot.style.width = dot.style.height = `${px(2 * dotRest)}px`
    place(dot, crew.dot.x - dotRest, crew.dot.y - dotRest, ` scale(${px(between(1, layout.dotRadius / dotRest, away))})`)

    root.toggleAttribute('data-full', crew.full)
    if (shownCount !== crew.joinedCount) number.textContent = String(shownCount = crew.joinedCount)
    const latest = crew.full ? null : crew.lastJoined
    if (shownNews !== latest) {
      shownNews = latest
      news.textContent = latest === null ? '' : ` · ${byIndex.get(latest)?.dataset.name ?? ''}’s in`
      if ('getAnimations' in news) news.getAnimations().forEach(animation => { animation.cancel(); animation.play() })
    }
  }

  function frame(now: number): void {
    running = 0
    if (!begun || calm.matches) return
    owed += Math.min(MAX_CATCH_UP, Math.max(0, (now - last) / 1000))
    last = now
    for (; owed >= CREW_STEP; owed -= CREW_STEP) crew.step()
    draw()
    if (!crew.resting) running = requestAnimationFrame(frame)
  }
  function run(): void {
    if (running || !begun || calm.matches) return
    last = performance.now()
    owed = 0
    running = requestAnimationFrame(frame)
  }
  function reset(): void {
    if (calm.matches) crew.finish()
    else crew.restart()
    draw()
    run()
  }
  function replay(): void {
    if (calm.matches) return
    timers.forEach(timer => { window.clearTimeout(timer) })
    timers.clear()
    crew.replay()
    run()
  }
  function relayout(): void {
    const old = layout
    layout = measure()
    if (old.width === layout.width && old.height === layout.height && old.tail[0] === layout.tail[0]) return
    crew.relayout(layout, old.width !== layout.width)
    if (calm.matches) crew.finish()
    draw()
    run()
  }

  // A pointer or the keyboard on the button: whoever is still out hurries in.
  function hurry(): void {
    crew.hover(true)
    if (!crew.done && crew.gathered) {
      crew.friends.forEach((friend, index) => {
        if (friend.joined) return
        const timer = window.setTimeout(() => { timers.delete(timer); crew.join(index); run() }, RUSH_GAP * index)
        timers.add(timer)
      })
    }
    run()
  }
  const leave = () => { crew.hover(false) }
  const point = (event: PointerEvent) => {
    const box = root.getBoundingClientRect()
    crew.pointer = { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const unpoint = () => { crew.pointer = null }

  root.addEventListener('pointermove', point, on)
  root.addEventListener('pointerdown', point, on)
  root.addEventListener('pointerleave', unpoint, on)
  root.addEventListener('pointercancel', unpoint, on)
  root.addEventListener('pointerup', event => { if (event.pointerType !== 'mouse') unpoint() }, on)
  root.addEventListener('click', event => {
    const target = event.target as Element
    const friend = people.findIndex(person => person.contains(target))
    if (friend >= 0) { if (!calm.matches && crew.tap(friend)) run() }
    else if (target.closest('.footer-crew-again') || (crew.done && !target.closest('a, button'))) replay()
  }, on)
  button.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') hurry() }, on)
  button.addEventListener('pointerleave', leave, on)
  button.addEventListener('focus', () => { if (button.matches(':focus-visible')) hurry() }, on)
  button.addEventListener('blur', leave, on)
  calm.addEventListener('change', reset, on)

  // It starts when most of it shows, and pauses only when it has left the screen.
  const sight = new IntersectionObserver(entries => {
    const entry = entries[entries.length - 1]
    begun = entry.isIntersecting
      && (begun || entry.intersectionRatio >= START_AT || entry.intersectionRect.height > window.innerHeight * 0.6)
    run()
  }, { threshold: [0, 0.2, 0.4, START_AT, 0.8] })
  sight.observe(root)
  const size = new ResizeObserver(relayout)
  size.observe(root)
  size.observe(word.everyone)

  reset()
  return () => {
    off.abort()
    sight.disconnect()
    size.disconnect()
    cancelAnimationFrame(running)
    timers.forEach(timer => { window.clearTimeout(timer) })
  }
}
