import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect } from 'vitest'
import { Postcard } from '../src/landingV4/Postcard'
import { Destinations } from '../src/landingV4/Trips'
import { computeBenchBill } from '../src/lib/planBench'
import { scenery } from '../src/landingV4/scenery'

describe('illustrated landing photos', () => {
  it('starts with one postcard and lets the browser choose a crop for portrait screens', () => {
    const html = renderToStaticMarkup(createElement(Postcard, { play: () => {} }))
    expect(html.match(/<img\b/g)).toHaveLength(1)
    expect(html).toContain('dest-kovalam-v2')
    expect(html).toContain('loading="lazy"')
    expect(html).toContain('150svh')
    expect(html).toContain('Next postcard')
    expect(html).toContain('Previous postcard')
  })

  it('keeps every destination but only requests the first pair of photos on entry', () => {
    const html = renderToStaticMarkup(createElement(Destinations, {
      play: () => {}, choose: () => {}, calculate: computeBenchBill,
    }))
    expect(html.match(/class="panorama"/g)).toHaveLength(5)
    expect(html.match(/<img\b/g)).toHaveLength(2)
    expect(html).toContain('dest-pangong-tso-v2')
    expect(html).toContain('dest-jaipur-v2')
    expect(html).not.toContain('dest-goa-v2')
    for (const { srcSet } of Object.values(scenery)) {
      expect(srcSet).toMatch(/640\.avif 640w, .*960\.avif 960w, .*1600\.avif 1600w/)
    }
  })
})
