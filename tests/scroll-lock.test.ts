import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isPageScrollLocked, lockPageScroll } from '../src/lib/scrollLock'

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(line => !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*'))
    .join('\n')
}

function readSource(relPath: string): string {
  return readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
}

function listSrcFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listSrcFiles(full))
    else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) out.push(full)
  }
  return out
}

function makeFakeEnv(opts?: {
  innerWidth?: number
  clientWidth?: number
  computedPaddingRight?: string
  overflow?: string
  scrollbarGutter?: string
  paddingRight?: string
}) {
  const html = {
    clientWidth: opts?.clientWidth ?? 1265,
    style: {
      overflow: opts?.overflow ?? '',
      scrollbarGutter: opts?.scrollbarGutter ?? '',
      paddingRight: opts?.paddingRight ?? '',
    },
  }
  const body = {
    style: {
      overflow: '',
    },
  }
  const doc = { documentElement: html, body }
  const win = {
    innerWidth: opts?.innerWidth ?? 1280,
    getComputedStyle: () => ({ paddingRight: opts?.computedPaddingRight ?? '0px' }),
  }
  return { doc, win, html, body }
}

describe('scrollLock helper', () => {
  it('locks the html element, sets scrollbar-gutter to auto, and pads by scrollbar width', () => {
    const { doc, win, html, body } = makeFakeEnv({ innerWidth: 1280, clientWidth: 1265 })
    const release = lockPageScroll(doc, win)

    expect(html.style.overflow).toBe('hidden')
    expect(html.style.scrollbarGutter).toBe('auto')
    expect(html.style.paddingRight).toBe('15px')
    expect(body.style.overflow).toBe('')
    expect(isPageScrollLocked(doc)).toBe(true)

    release()

    expect(html.style.overflow).toBe('')
    expect(html.style.scrollbarGutter).toBe('')
    expect(html.style.paddingRight).toBe('')
    expect(isPageScrollLocked(doc)).toBe(false)
  })

  it('adds scrollbar width to an existing computed padding-right', () => {
    const { doc, win, html } = makeFakeEnv({
      innerWidth: 1280,
      clientWidth: 1265,
      computedPaddingRight: '12px',
      paddingRight: '12px',
    })
    const release = lockPageScroll(doc, win)

    expect(html.style.paddingRight).toBe('27px')

    release()

    expect(html.style.paddingRight).toBe('12px')
  })

  it('does not add padding-right when scrollbar width is zero (phones and overlay bars)', () => {
    const { doc, win, html } = makeFakeEnv({ innerWidth: 390, clientWidth: 390, paddingRight: '4px' })
    const release = lockPageScroll(doc, win)

    expect(html.style.overflow).toBe('hidden')
    expect(html.style.scrollbarGutter).toBe('auto')
    expect(html.style.paddingRight).toBe('4px')

    release()

    expect(html.style.overflow).toBe('')
    expect(html.style.scrollbarGutter).toBe('')
    expect(html.style.paddingRight).toBe('4px')
  })

  it('clamps negative scrollbar deltas to zero', () => {
    const { doc, win, html } = makeFakeEnv({ innerWidth: 390, clientWidth: 400 })
    const release = lockPageScroll(doc, win)

    expect(html.style.paddingRight).toBe('')
    release()
    expect(html.style.paddingRight).toBe('')
  })

  it('restores prior inline overflow and scrollbar-gutter values on release', () => {
    const { doc, win, html } = makeFakeEnv({
      innerWidth: 1280,
      clientWidth: 1265,
      overflow: 'auto',
      scrollbarGutter: 'stable both-edges',
      paddingRight: '8px',
      computedPaddingRight: '8px',
    })
    const release = lockPageScroll(doc, win)

    expect(html.style.overflow).toBe('hidden')
    expect(html.style.scrollbarGutter).toBe('auto')
    expect(html.style.paddingRight).toBe('23px')

    release()

    expect(html.style.overflow).toBe('auto')
    expect(html.style.scrollbarGutter).toBe('stable both-edges')
    expect(html.style.paddingRight).toBe('8px')
  })

  it('keeps the page locked for nested overlays in LIFO close order', () => {
    const { doc, win, html } = makeFakeEnv({ innerWidth: 1280, clientWidth: 1265 })
    const releaseFirst = lockPageScroll(doc, win)
    // Simulate layout after the first lock removed the scrollbar gutter.
    html.clientWidth = 1280
    const releaseSecond = lockPageScroll(doc, win)

    releaseSecond()
    expect(html.style.overflow).toBe('hidden')
    expect(html.style.scrollbarGutter).toBe('auto')
    expect(html.style.paddingRight).toBe('15px')
    expect(isPageScrollLocked(doc)).toBe(true)

    releaseFirst()
    expect(html.style.overflow).toBe('')
    expect(html.style.scrollbarGutter).toBe('')
    expect(html.style.paddingRight).toBe('')
    expect(isPageScrollLocked(doc)).toBe(false)
  })

  it('keeps the page locked for nested overlays in FIFO close order', () => {
    const { doc, win, html } = makeFakeEnv({ innerWidth: 1280, clientWidth: 1265 })
    const releaseFirst = lockPageScroll(doc, win)
    html.clientWidth = 1280
    const releaseSecond = lockPageScroll(doc, win)

    releaseFirst()
    expect(html.style.overflow).toBe('hidden')
    expect(html.style.scrollbarGutter).toBe('auto')
    expect(html.style.paddingRight).toBe('15px')
    expect(isPageScrollLocked(doc)).toBe(true)

    releaseSecond()
    expect(html.style.overflow).toBe('')
    expect(html.style.scrollbarGutter).toBe('')
    expect(html.style.paddingRight).toBe('')
    expect(isPageScrollLocked(doc)).toBe(false)
  })

  it('ignores repeated release calls from the same overlay', () => {
    const { doc, win, html } = makeFakeEnv({ innerWidth: 1280, clientWidth: 1265 })
    const releaseFirst = lockPageScroll(doc, win)
    const releaseSecond = lockPageScroll(doc, win)

    releaseFirst()
    releaseFirst()
    expect(html.style.overflow).toBe('hidden')
    expect(isPageScrollLocked(doc)).toBe(true)

    releaseSecond()
    expect(html.style.overflow).toBe('')
    expect(isPageScrollLocked(doc)).toBe(false)
  })
})

describe('scroll lock source contracts (#1401)', () => {
  const overlayCallSites = [
    'src/components/ui.tsx',
    'src/components/AiDrawer.tsx',
    'src/components/PhoneChrome.tsx',
    'src/components/StopActionsSheet.tsx',
    'src/components/admin/AdminUserDetails.tsx',
    'src/landingV4/TravelLanding.tsx',
  ] as const

  it('has no direct body.style.overflow reads or writes anywhere in src/', () => {
    const srcRoot = new URL('../src', import.meta.url)
    const offenders: string[] = []
    for (const file of listSrcFiles(srcRoot.pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
      const raw = readFileSync(file, 'utf8')
      if (!raw.includes('body.style.overflow')) continue
      const code = stripComments(raw.replace(/\r\n/g, '\n'))
      if (/body\.style\.overflow/.test(code)) offenders.push(file)
    }
    expect(offenders).toEqual([])
  }, 30000)

  it.each(overlayCallSites)('uses lockPageScroll in %s', relPath => {
    const code = stripComments(readSource(relPath))
    expect(code).toContain('lockPageScroll(')
    expect(code).not.toContain('body.style.overflow')
  })

  it('reads and observes the html element lock in useOverlaySignals.ts', () => {
    const code = stripComments(readSource('src/lib/useOverlaySignals.ts'))
    expect(code).toContain('document.documentElement')
    expect(code).toContain('isPageScrollLocked')
    expect(code).not.toContain('document.body.style.overflow')
  })

  it('documents the root scroll-lock rule in CODING_STANDARDS.md', () => {
    const standards = readSource('CODING_STANDARDS.md')
    expect(standards).toMatch(/scroll lock on `body` does not reach the viewport/i)
  })

  it('guards open and releases on close, Escape, submit, and unmount in TravelLanding.tsx', () => {
    const code = stripComments(readSource('src/landingV4/TravelLanding.tsx'))
    expect(code).toMatch(/<dialog\b[^>]*id="join"[^>]*onClose=\{/)
    expect(code).not.toMatch(/<dialog\b[^>]*id="join"[^>]*onClose=\{unlockJoin\}/)
    expect(code).toMatch(/onClose=\{\(?event\)?\s*=>\s*\{\s*if \(!event\.currentTarget\.open\)\s*unlockJoin\(\)\s*\}\}/)
    expect(code).toMatch(/if \(!dialog\.open\)\s*dialog\.showModal\(\)/)
    expect(code).toMatch(/if \(!releaseJoinLock\.current\)\s*\{\s*releaseJoinLock\.current = lockPageScroll\(\)/)
    expect(code).toMatch(/useEffect\(\(\) => unlockJoin, \[unlockJoin\]\)/)
    expect(code).toMatch(/closeJoin\(\)\s*onNavigate\(path\)/)
    expect(code).toMatch(/onClick=\{closeJoin\}/)
    expect(code).toMatch(/onClick=\{openJoin\}/)
  })
})
