import { afterEach, describe, expect, it, vi } from 'vitest'

const safari = 'Version/18.1 Mobile/15E148 Safari/604.1'
const iphone = 'Mozilla/5.0 (iPhone) ' + safari

async function browser({ ua = 'Chrome/141', touch = 0, standalone = false, iosApp = false, native = false } = {}) {
  vi.resetModules()
  vi.doMock('../src/lib/native', () => ({ isNative: native }))
  const media = Object.assign(new EventTarget(), { matches: standalone })
  const win = Object.assign(new EventTarget(), { matchMedia: () => media })
  vi.stubGlobal('window', win)
  vi.stubGlobal('navigator', { userAgent: ua, maxTouchPoints: touch, standalone: iosApp })
  const api = await import('../src/lib/pwaInstall')
  function offer(outcome = 'dismissed') {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: vi.fn(async () => {}),
      userChoice: Promise.resolve({ outcome }),
    })
    win.dispatchEvent(event)
    return event
  }
  return { ...api, win, media, offer }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('../src/lib/native')
})

describe('YatraFlow web installation', () => {
  it('holds an early browser offer and uses it once, only when asked', async () => {
    const app = await browser()
    expect(app.installMode()).toBeNull()
    const event = app.offer()
    expect(event.defaultPrevented).toBe(true)
    expect(event.prompt).not.toHaveBeenCalled()
    expect(app.installMode()).toBe('prompt')
    const choice = app.promptInstall()
    expect(event.prompt).toHaveBeenCalledTimes(1)
    expect(app.installMode()).toBeNull()
    expect(await app.promptInstall()).toBe(false)
    expect(await choice).toBe(false)
    expect(event.prompt).toHaveBeenCalledTimes(1)
    app.offer('accepted')
    expect(await app.promptInstall()).toBe(true)
    app.offer()
    expect(app.installMode()).toBeNull()
  })

  it('clears stale offers on external installation and on a failed prompt', async () => {
    const app = await browser()
    const broken = app.offer()
    broken.prompt.mockRejectedValueOnce(new Error('expired'))
    expect(await app.promptInstall()).toBe(false)
    expect(app.installMode()).toBeNull()
    const stale = app.offer()
    app.win.dispatchEvent(new Event('appinstalled'))
    expect(app.installMode()).toBeNull()
    expect(await app.promptInstall()).toBe(false)
    expect(stale.prompt).not.toHaveBeenCalled()
  })

  it('offers manual steps only in Safari on iPhone and iPad', async () => {
    expect((await browser({ ua: iphone })).installMode()).toBe('ios')
    const mac = 'Mozilla/5.0 (Macintosh) Version/17.6 Safari/605.1'
    expect((await browser({ ua: mac, touch: 5 })).installMode()).toBe('ios')
    expect((await browser({ ua: mac })).installMode()).toBeNull()
    expect((await browser({ ua: iphone + ' CriOS/142' })).installMode()).toBeNull()
    expect((await browser({ ua: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1' })).installMode()).toBeNull()
  })

  it('keeps installed and native apps free of prompts', async () => {
    for (const options of [{ native: true }, { standalone: true }, { iosApp: true, ua: iphone }]) {
      const app = await browser(options)
      const event = app.offer()
      expect(event.defaultPrevented).toBe(false)
      expect(app.installMode()).toBeNull()
      expect(await app.promptInstall()).toBe(false)
    }
    const app = await browser()
    app.offer()
    app.media.matches = true
    app.media.dispatchEvent(new Event('change'))
    expect(app.installMode()).toBeNull()
    expect(await app.promptInstall()).toBe(false)
  })
})
