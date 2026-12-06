// ============ Download JSON: web anchor vs device share sheet ============
// A Capacitor WebView has no download manager for a blob URL, so the anchor
// path only works on the web. On a device the file goes to the cache and out
// through the system share sheet. No existing test called downloadTripJson,
// so this file holds both halves.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { seedData } from '../src/data/seed'
import { downloadTripJson } from '../src/lib/snapshot'

type FakeDocument = { document?: unknown }
const originalDocument = (globalThis as FakeDocument).document

afterEach(() => {
  if (originalDocument === undefined) delete (globalThis as FakeDocument).document
  else (globalThis as FakeDocument).document = originalDocument
  vi.restoreAllMocks()
})

describe('downloadTripJson — the web path stays a blob download', () => {
  it('clicks an anchor carrying the exported file name', () => {
    const clicks: Array<{ href: string; download: string }> = []
    ;(globalThis as FakeDocument).document = {
      createElement: () => {
        const a = {
          href: '',
          download: '',
          click() { clicks.push({ href: a.href, download: a.download }) },
        }
        return a
      },
    }
    downloadTripJson({ ...structuredClone(seedData.trips[0]), name: 'Goa: North' })
    expect(clicks).toHaveLength(1)
    expect(clicks[0].download).toBe('Goa_North_yatraflow.json')
    expect(clicks[0].href.startsWith('blob:')).toBe(true)
  })
})

describe('downloadTripJson — a device hands the file to the share sheet', () => {
  const src = readFileSync('src/lib/snapshot.ts', 'utf8')

  it('branches on the native platform before the web anchor path', () => {
    const native = src.indexOf('Capacitor.isNativePlatform()')
    const blob = src.indexOf('const blob = new Blob')
    expect(native).toBeGreaterThan(-1)
    expect(blob).toBeGreaterThan(native)
    expect(src).toContain('void saveTripFile(fileName, json)')
  })

  it('writes to the cache and shares the file URI', () => {
    expect(src).toContain("import('@capacitor/filesystem')")
    expect(src).toContain("import('@capacitor/share')")
    expect(src).toContain('Filesystem.writeFile({ path: fileName, data: json, directory: Directory.Cache })')
    expect(src).toContain('Share.share({ title: fileName, dialogTitle: fileName, files: [uri] })')
  })
})
