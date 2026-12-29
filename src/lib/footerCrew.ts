// ============ The "Everyone's in" footer, as numbers ============
// The dot of the question mark hops from friend to friend. Each friend it
// touches takes a seat in the Start a trip button. The dot then lands as the
// full stop of "Everyone's in."
// This file has no DOM. FooterCrew measures the page, runs `step` at a fixed
// rate, and writes the numbers to the elements.

export const CREW_SIZE = 6
/** One simulation step, in seconds. */
export const CREW_STEP = 1 / 120

export interface Point { x: number; y: number }

export interface CrewLayout {
  slim: boolean
  /** Diameter of a friend before they sit down. */
  avatar: number
  /** Size of a seat against that diameter. */
  seatScale: number
  /** Radius of the dot while it travels. */
  dotRadius: number
  home: Point[]
  seat: Point[]
  /** Under the hook of the question mark. */
  dotStart: Point
  /** The full stop of "Everyone's in." */
  dotEnd: Point
}

export interface Friend extends Point {
  vx: number
  vy: number
  scale: number
  squash: number
  squashV: number
  joined: boolean
  seated: boolean
  joinedAt: number
  from: { x: number; y: number; scale: number }
  /** How much of the thread to the next friend shows, 0 to 1. */
  thread: number
}

interface Hop { to: number; x: number; y: number; at: number; duration: number; lift: number }
const TO_START = -1
const TO_END = -2

const START = 1.05
const FLIGHT = 0.72
const WAVE_OFF = -9

/** Where friends stand, clockwise from the top right, as shares of the stage. */
const HOME_WIDE = [[0.77, 0.18], [0.94, 0.42], [0.83, 0.665], [0.17, 0.66], [0.06, 0.43], [0.235, 0.16]]
const HOME_SLIM = [[0.83, 0.16], [0.87, 0.575], [0.5, 0.605], [0.13, 0.575], [0.17, 0.16], [0.5, 0.095]]
const FIELD_MAX = 1180
/** Room for a whole friend, with sway, at the edge of a small window. */
const EDGE = 40

export function crewHomes(width: number, height: number, slim: boolean): Point[] {
  const field = Math.min(width, FIELD_MAX)
  const left = (width - field) / 2
  return (slim ? HOME_SLIM : HOME_WIDE).map(([x, y]) => ({
    x: Math.min(width - EDGE, Math.max(EDGE, left + x * field)),
    y: y * height,
  }))
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))
export const smooth = (value: number) => { const v = clamp(value); return v * v * (3 - 2 * v) }
export const between = (a: number, b: number, u: number) => a + (b - a) * u

export class FooterCrewMotion {
  friends: Friend[] = []
  dot: Point = { x: 0, y: 0 }
  /** 0 reads "Who's in?", 1 reads "Everyone's in." */
  roll = 0
  /** Vertical give of the button, in px. */
  dip = 0
  /** Everyone sits, so the button is filled. */
  full = false
  /** Nothing is left to play. */
  done = false
  lastJoined: number | null = null
  pointer: Point | null = null

  private layout: CrewLayout
  private time = 0
  private rollV = 0
  private rollTo = 0
  private dipV = 0
  private wave = WAVE_OFF
  private hovered = false
  private arrived = false
  private windUp = false
  private hop: Hop | null = null
  private bounces: Array<{ lift: number; duration: number }> = []

  constructor(layout: CrewLayout) {
    this.layout = layout
    this.restart()
  }

  get joinedCount(): number { return this.friends.filter(friend => friend.joined).length }
  /** True when a frame would draw the same picture again. */
  get resting(): boolean {
    return this.done && !this.hovered && this.time - this.wave > 1.2 && Math.abs(this.dip) < 0.02 && Math.abs(this.dipV) < 0.5
  }

  /** The first arrival: friends pop up in their places. */
  restart(): void {
    this.friends = this.layout.home.map(home => ({
      ...home, vx: 0, vy: 0, scale: 0, squash: 0, squashV: 0, joined: false, seated: false,
      joinedAt: 0, from: { ...home, scale: 1 }, thread: 0,
    }))
    this.dot = { ...this.layout.dotStart }
    this.roll = this.rollV = this.dip = this.dipV = 0
    this.time = 0
    this.arrived = false
    this.clear()
  }

  /** Friends leave their seats and the question is asked once more. */
  replay(): void {
    this.friends.forEach((friend, index) => {
      const angle = index / CREW_SIZE * 2 * Math.PI
      Object.assign(friend, { joined: false, seated: false, squash: 0, squashV: 0, thread: 0, vx: Math.cos(angle) * 200, vy: -260 - 60 * (index % 3) })
    })
    this.time = 0.35
    this.arrived = true
    this.clear()
    this.jump(TO_START, 60, 0.55)
  }

  /** The finished picture, at once. It is also the reduced-motion version. */
  finish(): void {
    this.restart()
    this.friends.forEach((friend, index) => {
      Object.assign(friend, this.layout.seat[index], { joined: true, seated: true, scale: this.layout.seatScale })
      friend.from = { ...this.layout.seat[index], scale: this.layout.seatScale }
    })
    this.roll = this.rollTo = 1
    this.dot = { ...this.layout.dotEnd }
    this.arrived = this.full = this.done = true
  }

  /** The page changed size, or a font arrived late. */
  relayout(layout: CrewLayout, resized: boolean): void {
    this.layout = layout
    if (this.done) this.finish()
    else if (resized || this.time < START) this.restart()
    else if (!this.hop) this.dot = { ...(this.rollTo ? layout.dotEnd : layout.dotStart) }
  }

  /** True once the friends stand in their places, so the button may call them in. */
  get gathered(): boolean { return this.time > 0.5 }

  /** Someone tapped a friend. The friend gives a little, then sits down. */
  tap(index: number): boolean {
    if (!this.join(index)) return false
    this.friends[index].squashV = -5
    if (this.rollTo === 0 && !this.hop && this.joinedCount === CREW_SIZE) this.jumpOn()
    return true
  }

  join(index: number): boolean {
    const friend = this.friends[index]
    if (!friend || friend.joined) return false
    friend.joined = true
    friend.seated = false
    friend.joinedAt = this.time
    friend.from = { x: friend.x, y: friend.y, scale: friend.scale }
    this.lastJoined = index
    return true
  }

  /** The pointer or the keyboard focus is on the button. */
  hover(on: boolean): void {
    this.hovered = on
    if (on && this.done) this.wave = this.time
  }

  step(h: number = CREW_STEP): void {
    this.time += h
    this.friends.forEach((friend, index) => {
      friend.squashV += (-520 * friend.squash - 17 * friend.squashV) * h
      friend.squash += friend.squashV * h
      if (friend.joined) this.fly(friend, index)
      else this.drift(friend, index, h)
    })
    this.friends.forEach((friend, index) => {
      // Each length of thread lets go when either of its two friends leaves.
      const next = this.friends[(index + 1) % CREW_SIZE]
      const held = !friend.joined && !next.joined && this.time > (this.arrived ? 0.5 : 0.3 + index * 0.09)
      friend.thread = clamp(friend.thread + (held ? h / 0.42 : -h / 0.3))
    })
    if (this.time > 0.9) this.arrived = true
    this.dipV += (((this.hovered && this.done ? -2 : 0) - this.dip) * 420 - this.dipV * 19) * h
    this.dip += this.dipV * h
    this.rollV += ((this.rollTo - this.roll) * 120 - this.rollV * 20) * h
    this.roll += this.rollV * h
    this.moveDot()
    const lastSat = Math.max(...this.friends.map(friend => friend.joinedAt))
    if (!this.done && this.rollTo === 1 && !this.hop && this.friends.every(friend => friend.seated)
      && Math.abs(1 - this.roll) < 0.002 && this.time - lastSat > 1.5) this.done = true
  }

  private clear(): void {
    this.rollTo = 0
    this.wave = WAVE_OFF
    this.full = this.done = this.windUp = false
    this.lastJoined = null
    this.hop = null
    this.bounces = []
  }

  private drift(friend: Friend, index: number, h: number): void {
    const { slim, home } = this.layout
    const t = this.time
    const sway = slim ? 5 : 9
    let x = home[index].x + Math.sin(t * 0.8 + index * 2.1) * sway
    let y = home[index].y + Math.sin(t * 1.05 + index * 1.3) * sway
    if (this.pointer) {
      const distance = Math.hypot(this.pointer.x - x, this.pointer.y - y)
      const lean = 0.5 * Math.exp(-((distance / (slim ? 95 : 170)) ** 2))
      x += (this.pointer.x - x) * lean
      y += (this.pointer.y - y) * lean
    }
    friend.vx += ((x - friend.x) * 70 - friend.vx * 11) * h
    friend.vy += ((y - friend.y) * 70 - friend.vy * 11) * h
    friend.x += friend.vx * h
    friend.y += friend.vy * h
    const a = clamp((t - index * 0.07) / 0.55) - 1
    const size = this.arrived ? 1 : Math.max(0, 1 + 2.7 * a ** 3 + 1.7 * a * a)
    friend.scale += (size - friend.scale) * Math.min(1, h * (this.arrived ? 10 : 60))
  }

  private fly(friend: Friend, index: number): void {
    const { slim, seat, seatScale } = this.layout
    const v = clamp((this.time - friend.joinedAt) / FLIGHT)
    const e = smooth(v)
    friend.x = between(friend.from.x, seat[index].x, e)
    friend.y = between(friend.from.y, seat[index].y, v * v * (1.9 - 0.9 * v))
      - (slim ? 34 : 60) * Math.sin(Math.PI * v) * (1 - 0.35 * v)
    friend.scale = between(friend.from.scale, seatScale, e)
    if (v < 1) return
    if (!friend.seated) {
      friend.seated = true
      friend.squashV = -3.6
      this.full = this.friends.every(other => other.seated)
      this.dipV += this.full ? 190 : 95
    }
    const w = (this.time - this.wave - index * 0.055) / 0.44
    if (w > 0 && w < 1) friend.y -= (slim ? 9 : 12) * Math.sin(Math.PI * w)
  }

  private jump(to: number, lift?: number, duration?: number): void {
    const target = to >= 0 ? this.friends[to] : to === TO_START ? this.layout.dotStart : this.layout.dotEnd
    const distance = Math.hypot(target.x - this.dot.x, target.y - this.dot.y)
    this.hop = {
      to, x: this.dot.x, y: this.dot.y, at: this.time,
      duration: duration ?? Math.min(0.62, 0.3 + distance / 1500),
      lift: lift ?? Math.min(this.layout.slim ? 70 : 110, Math.max(34, distance * 0.26)),
    }
  }

  /** To the next friend who is still out, or home as the full stop. */
  private jumpOn(): void {
    const next = this.friends.findIndex(friend => !friend.joined)
    if (next >= 0) { this.jump(next); return }
    const slim = this.layout.slim
    this.rollTo = 1
    this.windUp = false
    this.jump(TO_END, slim ? 78 : 130, 0.7)
    this.bounces = [{ lift: slim ? 9 : 17, duration: 0.26 }, { lift: slim ? 3 : 5, duration: 0.15 }]
  }

  private moveDot(): void {
    const { avatar, dotRadius, dotStart, dotEnd, slim } = this.layout
    const hop = this.hop
    if (!hop) {
      if (this.done || this.rollTo === 1) return
      if (this.time > START) { this.windUp = false; this.jumpOn() }
      else if (this.time > START - 0.3 && !this.windUp) { this.windUp = true; this.jump(TO_START, slim ? 9 : 16, 0.26) }
      return
    }
    const friend = hop.to >= 0 ? this.friends[hop.to] : null
    const target = friend
      ? { x: friend.x, y: friend.y - avatar / 2 * friend.scale - dotRadius }
      : hop.to === TO_START ? dotStart : dotEnd
    const v = clamp((this.time - hop.at) / hop.duration)
    this.dot = { x: between(hop.x, target.x, v), y: between(hop.y, target.y, v) - 4 * hop.lift * v * (1 - v) }
    if (friend?.joined) { this.jumpOn(); return } // someone tapped them first
    if (v < 1) return
    this.hop = null
    if (friend) { this.tap(hop.to); if (!this.hop) this.jumpOn(); return }
    const bounce = this.bounces.shift()
    if (bounce) this.jump(TO_END, bounce.lift, bounce.duration)
  }
}

/** The curve of thread from one friend to the next. Friends who left keep the place they left from. */
export function threadPath(friends: Friend[], index: number): string {
  const at = (i: number) => { const friend = friends[(i + CREW_SIZE) % CREW_SIZE]; return friend.joined ? friend.from : friend }
  const [a, p, q, z] = [at(index - 1), at(index), at(index + 1), at(index + 2)]
  const k = 0.19
  const n = (value: number) => value.toFixed(2)
  return `M${n(p.x)} ${n(p.y)}C${n(p.x + (q.x - a.x) * k)} ${n(p.y + (q.y - a.y) * k)} ${n(q.x - (z.x - p.x) * k)} ${n(q.y - (z.y - p.y) * k)} ${n(q.x)} ${n(q.y)}`
}
