// Exercise the real Timeline with the local Goa fixture, including its fixed hotel arrival.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.env.OVERVIEW_FIXTURE_URL ?? 'http://127.0.0.1:5178/dev/overview-fixture.html'
const browser = await chromium.launch({ executablePath: process.env.VERIFY_BROWSER })

async function checkLanding(target) {
  await target.evaluate(el => {
    if (document.activeElement !== el) throw new Error('Wrong focus target: ' + document.activeElement?.className)
  })
  await target.page().waitForFunction(el => {
    const rect = el.getBoundingClientRect()
    const center = document.elementFromPoint(rect.left + rect.width / 2, rect.top + Math.min(24, rect.height / 2))
    return el.contains(center)
  }, await target.elementHandle())
}

try {
  for (const [width, height] of [[1100, 800], [960, 640], [320, 800], [721, 800], [1440, 900]]) {
    const stacked = width < 1100
    const page = await browser.newPage({
      viewport: { width, height }, hasTouch: width <= 721, deviceScaleFactor: width === 960 ? 1.5 : 1,
      reducedMotion: stacked ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(60000)
    await page.route('https://**/*', route => new URL(route.request().url()).origin === new URL(url).origin
      ? route.continue() : route.abort())
    await page.goto(`${url}?tab=timeline&theme=${stacked ? 'dark' : 'light'}&route=${width === 1440 ? 'short' : 'long'}`)
    const day = page.locator('#day-card-1')
    await day.locator('.day-collapse').click()
    const hotel = day.locator('[data-stop-id="night-1"]')
    const jump = day.locator('.tl-brief-jump')
    const brief = day.locator('.day-brief')
    const fixed = brief.locator('.fixed-time-row')
    await hotel.waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await jump.isVisible(), stacked)
    // The fixture measures Panaji to Candolim and a return trip to Aguada.
    // Its road factor is 1.18 and the car costs ₹7.50 per km.
    const travel = Math.round((7.610852 + 2 * 3.107756) * 1.18 * 7.5)
    const inr = value => '₹' + value.toLocaleString('en-IN')
    await brief.locator('.brief-lines').getByText(inr(travel), { exact: true }).waitFor()
    assert.deepEqual(await brief.locator('.brief-lines dd').allInnerTexts(), [inr(travel), '₹4,200', '₹3,200'])
    assert.equal(await brief.locator('.tl-brief-cost b').innerText(), inr(travel + 4200 + 3200))
    assert.match(await fixed.innerText(), /Hotel check-in · 3:00 PM/)
    assert.doesNotMatch(await day.locator('[data-stop-id="candolim-beach"] .stop-meta').innerText(), /Candolim beach/)
    if (width !== 1440) assert.match(await day.locator('[data-stop-id="aguada"] .stop-meta').innerText(), /Sinquerim/)
    const overflow = await day.locator('.stop-title, .stop-tags, .tl-brief-cost, .brief-grid, .tps-dep, .tl-brief-jump').evaluateAll(
      nodes => nodes.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className))
    assert.deepEqual(overflow, [], 'No clipped titles, times or prices')
    if (stacked) {
      assert.match(await jump.innerText(), /3:00 PM/)
      await jump.press('Enter')
      await checkLanding(brief)
      await page.keyboard.press('Tab')
      await checkLanding(brief.locator('.tl-brief-back'))
      await page.keyboard.press('Enter')
      await checkLanding(jump)
    }
    await hotel.locator('.stop-fixed-pill').press('Enter')
    await checkLanding(fixed)
    await page.keyboard.press('Tab')
    await checkLanding(fixed.locator('.tl-linked-stop'))
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.activeElement.dataset.stopId === 'night-1')
    await checkLanding(hotel)
    console.log(`${width}px: times, prices, title layout and keyboard navigation passed`)
    await page.close()
  }
} finally {
  await browser.close()
}
