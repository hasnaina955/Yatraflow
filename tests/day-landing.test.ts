import { afterEach, describe, expect, it, vi } from 'vitest'
import { afterDayLayout } from '../src/lib/dayLanding'

function layout() {
  const viewport = Object.assign(new EventTarget(), { scrollY: 0 })
  vi.stubGlobal('window', viewport)
  let pending: (() => void) | undefined
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { pending = callback; return 1 })
  vi.stubGlobal('cancelAnimationFrame', () => { pending = undefined })
  const box = { top: 0, height: 0 }
  const card = { isConnected: true, getBoundingClientRect: () => box }
  const land = vi.fn()
  const cancel = afterDayLayout(card as unknown as HTMLElement, land)
  function frame(top: number, height: number) {
    Object.assign(box, { top, height })
    const callback = pending
    pending = undefined
    callback?.()
  }
  return { viewport, card, frame, cancel, land }
}

afterEach(() => vi.unstubAllGlobals())

describe('Timeline day navigation', () => {
  it('waits for the old day to fold and for the new day to grow before scrolling once', () => {
    const { frame, land, viewport } = layout()
    frame(850, 100)
    frame(690, 450)
    frame(410, 550)
    frame(410, 750)
    frame(410, 950)
    frame(410, 1150)
    expect(land).not.toHaveBeenCalled()
    viewport.scrollY = 210
    for (let i = 0; i < 5; i++) frame(200, 1150)
    expect(land).toHaveBeenCalledOnce()
  })

  it('lands as soon as two successive measurements agree', () => {
    const { frame, land } = layout()
    frame(200, 900)
    expect(land).not.toHaveBeenCalled()
    frame(200, 900)
    expect(land).toHaveBeenCalledOnce()
  })

  it.each(['touchstart', 'wheel', 'keydown'])('respects user navigation via %s', type => {
    const { viewport, frame, land } = layout()
    frame(200, 900)
    viewport.dispatchEvent(new Event(type))
    for (let i = 0; i < 5; i++) frame(200, 900)
    expect(land).not.toHaveBeenCalled()
  })

  it('does not focus a detached or superseded day', () => {
    const first = layout()
    first.cancel()
    const second = layout()
    second.card.isConnected = false
    for (const { frame, land } of [first, second]) {
      for (let i = 0; i < 5; i++) frame(0, 500)
      expect(land).not.toHaveBeenCalled()
    }
  })
})
