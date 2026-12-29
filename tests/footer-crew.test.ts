// The "Everyone's in" footer: the motion as numbers, and source pins for the
// promises around it. The button is a real link, the friends are decoration,
// and reduced motion gets the finished picture.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { crewHomes, CREW_SIZE, CREW_STEP, FooterCrewMotion, threadPath, type CrewLayout } from '../src/lib/footerCrew'

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function layout(width: number): CrewLayout {
  const slim = width <= 640
  const height = slim ? 397 : 489
  const avatar = slim ? 46 : 60
  const gap = width < 340 ? 20.5 : slim ? 28 : 38
  const firstSeat = width < 340 ? 42 : slim ? width / 2 - 132 : width / 2 - 187
  return {
    slim, avatar, seatScale: slim ? 36 / 46 : 46 / 60, dotRadius: 6,
    home: crewHomes(width, height, slim),
    seat: Array.from({ length: CREW_SIZE }, (_, index) => ({ x: firstSeat + index * gap, y: height * 0.7 })),
    dotStart: { x: width * 0.62, y: height * 0.36 },
    dotEnd: { x: width * 0.78, y: height * 0.36 },
  }
}
const play = (crew: FooterCrewMotion, seconds: number) => {
  for (let step = 0; step < Math.round(seconds / CREW_STEP); step++) crew.step()
}
const expectFinished = (crew: FooterCrewMotion, plan: CrewLayout) => {
  expect(crew.done).toBe(true)
  expect(crew.full).toBe(true)
  expect(crew.joinedCount).toBe(CREW_SIZE)
  crew.friends.forEach((friend, index) => {
    expect(friend.x).toBeCloseTo(plan.seat[index].x, 3)
    expect(friend.y).toBeCloseTo(plan.seat[index].y, 3)
  })
  expect(crew.dot).toEqual(plan.dotEnd)
}

describe('the crew takes its seats', () => {
  it.each([320, 360, 390, 768, 1280, 1600])('seats everyone in under 6 seconds at %i px, then rests', width => {
    const plan = layout(width)
    const crew = new FooterCrewMotion(plan)
    expect(crew.joinedCount).toBe(0)
    play(crew, 6)
    expectFinished(crew, plan)
    play(crew, 1)
    expect(crew.resting).toBe(true)
  })

  it('keeps every friend inside the page on the way', () => {
    for (const width of [320, 360, 680, 768, 1280]) {
      const plan = layout(width)
      const crew = new FooterCrewMotion(plan)
      for (let step = 0; step < 6 / CREW_STEP; step++) {
        crew.step()
        for (const friend of crew.friends) {
          const reach = plan.avatar / 2 * friend.scale
          expect(friend.x - reach).toBeGreaterThan(0)
          expect(friend.x + reach).toBeLessThan(width)
        }
      }
    }
  })

  it.each([0.4, 1.1, 1.5, 2.2])('takes a tapped friend out of turn at %fs and still finishes', at => {
    const plan = layout(360)
    const crew = new FooterCrewMotion(plan)
    play(crew, at)
    crew.tap(5)
    crew.tap(2)
    expect(crew.tap(5)).toBe(false)
    play(crew, 7)
    expectFinished(crew, plan)
  })

  it('finishes when all six are called in at once', () => {
    const plan = layout(1280)
    const crew = new FooterCrewMotion(plan)
    play(crew, 0.6)
    crew.friends.forEach((_, index) => { crew.join(index) })
    play(crew, 5)
    expectFinished(crew, plan)
  })

  it('asks again from the seats, and ends the same way', () => {
    const plan = layout(390)
    const crew = new FooterCrewMotion(plan)
    play(crew, 7)
    crew.replay()
    expect(crew.joinedCount).toBe(0)
    expect(crew.full).toBe(false)
    play(crew, 7)
    expectFinished(crew, plan)
  })

  it('gives reduced motion the finished picture with no steps', () => {
    const plan = layout(390)
    const crew = new FooterCrewMotion(plan)
    crew.finish()
    expectFinished(crew, plan)
    expect(crew.roll).toBe(1)
    expect(crew.resting).toBe(true)
  })

  it('stays finished, in the new seats, when the page changes size', () => {
    const crew = new FooterCrewMotion(layout(390))
    play(crew, 7)
    const wide = layout(1280)
    crew.relayout(wide, true)
    expectFinished(crew, wide)
  })

  it('leans a friend towards the pointer', () => {
    const plan = layout(1280)
    const crew = new FooterCrewMotion(plan)
    play(crew, 0.9)
    const before = crew.friends[4].x
    crew.pointer = { x: plan.home[4].x + 90, y: plan.home[4].y }
    play(crew, 0.5)
    expect(crew.friends[4].x - before).toBeGreaterThan(10)
  })

  it('draws no thread to a friend who has left', () => {
    const crew = new FooterCrewMotion(layout(390))
    play(crew, 7)
    expect(crew.friends.every(friend => friend.thread === 0)).toBe(true)
    expect(threadPath(crew.friends, 0)).toMatch(/^M-?[\d.]+ -?[\d.]+C/)
  })
})

describe('the scene keeps its promises', () => {
  const view = read('src/components/FooterCrew.tsx')
  const stage = read('src/components/footerCrewStage.ts')
  const css = read('src/styles/components/footer-crew.css')

  it('makes the button one real link to signup and then a new trip', () => {
    expect(view.match(/<a\s/g)).toHaveLength(1)
    expect(view).toContain('<a className="footer-crew-button" {...appLink(signupThenCreatePath())}>')
    expect(stage).not.toMatch(/preventDefault|\.hidden|inert|tabIndex/)
  })

  it('hides the decoration from assistive tech and says the line once', () => {
    expect(view).toContain('<span className="sr-only">Who’s in? Everyone’s in.</span>')
    expect(view).toContain('<div className="footer-crew-people" aria-hidden="true">')
    expect(view).toContain('aria-hidden={filled || undefined}')
  })

  it('shows the finished words and a filled button before any script runs', () => {
    expect(css).toMatch(/\.footer-crew-words \{ display: none; \}/)
    expect(css).toMatch(/\.footer-crew-people \{ display: none; \}/)
    // The filled face is clipped only once the scene is live.
    expect(css).not.toMatch(/^\.footer-crew-face\.is-filled \{[^}]*clip-path/m)
  })

  it('stops under reduced motion, in the script and in the stylesheet', () => {
    expect(stage).toContain("matchMedia('(prefers-reduced-motion: reduce)')")
    expect(stage).toMatch(/if \(!begun \|\| calm\.matches\) return/)
    const calm = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(calm).toContain('animation: none')
    expect(calm).toContain('transition: none')
  })

  it('paints with tokens only', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(css).not.toMatch(/\b(rgb|hsl)a?\(/)
    expect(css).not.toMatch(/\d\s*ms\b/)
  })
})
