// ============ Shell palette drift: one page ground, every copy in step ============
// The page ground is --pw-paper in src/styles/tokens.css: light in :root, graphite
// in :root:where([data-theme='dark']). The browser bar, the web manifest, the 404
// page, the Android splash and the static calculator pages repeat it as literals,
// because they load before the app's CSS or cannot import TypeScript. This test
// reads both values from tokens.css and fails when any copy moves alone. Source
// reads turn CRLF into LF.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const readBytes = (rel: string) => readFileSync(new URL('../' + rel, import.meta.url))
const exists = (rel: string) => existsSync(new URL('../' + rel, import.meta.url))

const LIGHT_SELECTOR = ':root'
const DARK_SELECTOR = ":root:where([data-theme='dark'])"

/** Every `selector { body }` pair, comments removed. A rule nested in an @media
 *  wrapper is matched by its own selector, the last line before its brace. */
function blocksOf(css: string): { selector: string; body: string }[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({
    selector: (m[1].split('\n').pop() ?? '').trim(),
    body: m[2],
  }))
}

/** The hex colour variables one selector declares. A later declaration wins. */
function declared(css: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const block of blocksOf(css)) {
    if (block.selector !== selector) continue
    for (const d of block.body.matchAll(/--([\w-]+)\s*:\s*(#[0-9A-Fa-f]{6})\s*(?:;|$)/gm)) out[d[1]] = d[2].toUpperCase()
  }
  return out
}

/** The theme-color value for one scheme, from whichever meta tag names that scheme. */
function themeColor(markup: string, scheme: 'light' | 'dark'): string | undefined {
  const tags = markup.match(/<meta[^>]*name="theme-color"[^>]*>/gi) ?? []
  const tag = tags.find(meta => meta.includes(`prefers-color-scheme: ${scheme}`))
  return tag?.match(/content="(#[0-9A-Fa-f]{6})"/i)?.[1].toUpperCase()
}

/** The top-left pixel of an 8-bit RGB PNG. Row 0 has zeros to its left and above,
 *  so the filter bytes of its first pixel equal the stored colour bytes. */
function topLeftPixel(png: Buffer): string {
  expect(png[24], 'bit depth').toBe(8)
  expect(png[25], 'colour type (RGB)').toBe(2)
  const idat: Buffer[] = []
  for (let off = 8; off < png.length; ) {
    const len = png.readUInt32BE(off)
    if (png.toString('latin1', off + 4, off + 8) === 'IDAT') idat.push(png.subarray(off + 8, off + 8 + len))
    off += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  return ('#' + [raw[1], raw[2], raw[3]].map(v => v.toString(16).padStart(2, '0')).join('')).toUpperCase()
}

const OLD_NAVY = '#0c1420'
const OLD_CREAM = '#faf7f2'

// ---------- The page ground, read from its one source ----------

const tokens = read('src/styles/tokens.css')
const LIGHT = declared(tokens, LIGHT_SELECTOR)['pw-paper']
const DARK = declared(tokens, DARK_SELECTOR)['pw-paper']

const sheet = read('calculators/shared.css')
const page404 = read('public/404.html')
const style404 = page404.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? ''
const [style404Light, style404Dark = ''] = style404.split('@media')

/** Every generated page the build writes, from the manifest the build also writes. */
const generated = JSON.parse(read('calculators/manifest.json')) as {
  hub: string
  calculators: { slug: string }[]
  pages: { slug: string }[]
}
const GENERATED_PAGES = [
  ...generated.calculators.map(c => `public/${c.slug}/index.html`),
  `public/${generated.hub}/index.html`,
  ...generated.pages.map(p => `public/${p.slug}/index.html`),
]

describe('shell palette drift: the page ground in tokens.css', () => {
  it('declares one light and one dark --pw-paper, and they differ', () => {
    expect(LIGHT).toMatch(/^#[0-9A-F]{6}$/)
    expect(DARK).toMatch(/^#[0-9A-F]{6}$/)
    expect(DARK).not.toBe(LIGHT)
  })

  it('pins the values, so a palette change is one deliberate edit of every copy', () => {
    expect({ light: LIGHT, dark: DARK }).toEqual({ light: '#F8F5F0', dark: '#13181C' })
  })
})

describe('shell palette drift: every copy matches tokens.css', () => {
  it('index.html paints the browser bar with the same two values', () => {
    const html = read('index.html')
    expect(themeColor(html, 'light')).toBe(LIGHT)
    expect(themeColor(html, 'dark')).toBe(DARK)
  })

  it('THEME_COLOR in src/lib/theme.ts is the one constant the app paints from', () => {
    const pair = read('src/lib/theme.ts').match(
      /export const THEME_COLOR = \{\s*light: '(#[0-9A-Fa-f]{6})',\s*dark: '(#[0-9A-Fa-f]{6})',?\s*\} as const/,
    )
    expect(pair, 'THEME_COLOR literal').not.toBeNull()
    expect(pair?.[1].toUpperCase()).toBe(LIGHT)
    expect(pair?.[2].toUpperCase()).toBe(DARK)
  })

  it('App.tsx paints through the shared helper instead of a literal', () => {
    const app = read('src/App.tsx')
    expect(app).toMatch(/import \{[^}]*\bpaintThemeColor\b[^}]*\} from '\.\/lib\/theme'/)
    expect(app).toContain('paintThemeColor(dark)')
  })

  it('the web manifest uses the light ground for both its colours', () => {
    const manifest = JSON.parse(read('public/manifest.webmanifest')) as { background_color: string; theme_color: string }
    expect(manifest.background_color.toUpperCase()).toBe(LIGHT)
    expect(manifest.theme_color.toUpperCase()).toBe(LIGHT)
  })

  it('public/404.html paints its bar and its page ground with the same values', () => {
    expect(themeColor(page404, 'light')).toBe(LIGHT)
    expect(themeColor(page404, 'dark')).toBe(DARK)
    expect(declared(style404Light, LIGHT_SELECTOR).bg).toBe(LIGHT)
    expect(declared(style404Dark, LIGHT_SELECTOR).bg).toBe(DARK)
  })

  it('the calculator sources paint the same ground: template, bike-rent page, hub and theme script', () => {
    for (const rel of ['calculators/template.html', 'calculators/bike-rent.mjs', 'scripts/build-calculators.mjs']) {
      const src = read(rel)
      expect(themeColor(src, 'light'), rel).toBe(LIGHT)
      expect(themeColor(src, 'dark'), rel).toBe(DARK)
    }
    const script = read('calculators/theme.js').match(/dark \? '(#[0-9A-Fa-f]{6})' : '(#[0-9A-Fa-f]{6})'/)
    expect(script?.[1].toUpperCase(), 'theme.js dark').toBe(DARK)
    expect(script?.[2].toUpperCase(), 'theme.js light').toBe(LIGHT)
  })

  it('the shared stylesheet sets --bg to the ground in both themes', () => {
    const light = declared(sheet, LIGHT_SELECTOR)
    const dark = { ...light, ...declared(sheet, ':root:not([data-theme="light"])'), ...declared(sheet, ':root[data-theme="dark"]') }
    expect(light.bg).toBe(LIGHT)
    expect(dark.bg).toBe(DARK)
  })

  it('the published copies under public/calculators are byte-identical to their sources', () => {
    expect(read('public/calculators/shared.css')).toBe(sheet)
    expect(read('public/calculators/theme.js')).toBe(read('calculators/theme.js'))
  })

  it('every generated calculator page, the hub and the bike-rent page paint the same ground', () => {
    expect(GENERATED_PAGES.length).toBeGreaterThanOrEqual(6)
    for (const rel of GENERATED_PAGES) {
      const html = read(rel)
      expect(themeColor(html, 'light'), rel).toBe(LIGHT)
      expect(themeColor(html, 'dark'), rel).toBe(DARK)
    }
  })

  it('the Android splash background is the light ground at every density', () => {
    const splashes = readdirSync(new URL('../android/app/src/main/res', import.meta.url), { withFileTypes: true })
      .filter(d => d.isDirectory() && d.name.startsWith('drawable'))
      .map(d => `android/app/src/main/res/${d.name}/splash.png`)
      .filter(exists)
    expect(splashes.length).toBeGreaterThanOrEqual(11)
    for (const rel of splashes) expect(topLeftPixel(readBytes(rel)), rel).toBe(LIGHT)
  })

  it('no owned shell file still carries the old navy night or the old cream', () => {
    const owned = [
      'index.html', 'src/App.tsx', 'src/lib/theme.ts', 'src/lib/appShell.ts', 'public/manifest.webmanifest',
      'public/404.html', 'calculators/template.html', 'calculators/bike-rent.mjs', 'calculators/theme.js',
      'calculators/shared.css', 'scripts/build-calculators.mjs', 'public/calculators/theme.js',
      'public/calculators/shared.css', ...GENERATED_PAGES,
    ]
    for (const rel of owned) {
      const s = read(rel).toLowerCase()
      expect(s, rel).not.toContain(OLD_NAVY)
      expect(s, rel).not.toContain(OLD_CREAM)
    }
  })
})
