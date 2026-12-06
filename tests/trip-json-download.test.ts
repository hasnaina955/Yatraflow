// ============ Download JSON: web anchor vs device share sheet ============
// A Capacitor WebView has no download manager for a blob URL, so the anchor
// path only works on the web. On a device the file goes to the cache and out
// through the system share sheet. No existing test called downloadTripJson,
// so this file holds both halves.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

const mocks = vi.hoisted(() => ({
  isNative: false,
  writeFile: vi.fn(async () => undefined),
  getUri: vi.fn(async ({ path }: { path: string }) => ({ uri: `file:///cache/${path}` })),
  share: vi.fn(async () => undefined),
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => mocks.isNative },
}))
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: { writeFile: mocks.writeFile, getUri: mocks.getUri },
}))
vi.mock('@capacitor/share', () => ({
  Share: { share: mocks.share },
}))

import { seedData } from '../src/data/seed'
import { downloadTripJson } from '../src/lib/snapshot'

type FakeDocument = { document?: unknown }
const originalDocument = (globalThis as FakeDocument).document

beforeEach(() => {
  mocks.isNative = false
  mocks.writeFile.mockClear()
  mocks.getUri.mockClear()
  mocks.share.mockClear()
})

afterEach(() => {
  if (originalDocument === undefined) delete (globalThis as FakeDocument).document
  else (globalThis as FakeDocument).document = originalDocument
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
    expect(mocks.writeFile).not.toHaveBeenCalled()
  })
})

describe('downloadTripJson — a device hands the file to the share sheet', () => {
  const src = readFileSync('src/lib/snapshot.ts', 'utf8')

  it('branches on the native platform before the web anchor path', () => {
    const native = src.indexOf('Capacitor.isNativePlatform()')
    const blob = src.indexOf('const blob = new Blob')
    expect(native).toBeGreaterThan(-1)
    expect(blob).toBeGreaterThan(native)
  })

  it('writes UTF-8 JSON to the cache and opens the system share sheet', async () => {
    mocks.isNative = true
    downloadTripJson({ ...structuredClone(seedData.trips[0]), name: 'Goa: North' })
    await vi.waitFor(() => {
      expect(mocks.share).toHaveBeenCalledTimes(1)
    })
    expect(mocks.writeFile).toHaveBeenCalledWith({
      path: 'Goa_North_yatraflow.json',
      data: expect.any(String),
      directory: 'CACHE',
      encoding: 'utf8',
    })
    const written = (mocks.writeFile.mock.calls[0] as unknown as [{ data: string }])[0].data
    expect(() => JSON.parse(written)).not.toThrow()
    expect(mocks.getUri).toHaveBeenCalledWith({
      path: 'Goa_North_yatraflow.json',
      directory: 'CACHE',
    })
    expect(mocks.share).toHaveBeenCalledWith({
      title: 'Goa_North_yatraflow.json',
      dialogTitle: 'Goa_North_yatraflow.json',
      files: ['file:///cache/Goa_North_yatraflow.json'],
    })
  })
})
