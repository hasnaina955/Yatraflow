// Run with the Overview fixture on port 5178. Set VERIFY_BROWSER for a local Chromium build.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.env.OVERVIEW_FIXTURE_URL ?? 'http://127.0.0.1:5178/dev/overview-fixture.html'
const browser = await chromium.launch({
  executablePath: process.env.VERIFY_BROWSER,
  args: ['--enable-unsafe-swiftshader'],
})

async function checkPin(page) {
  const pin = page.locator('.mv2-map-stop[aria-current="location"][title="Fort Aguada"]')
  await pin.waitFor()
  assert.equal(await page.locator('.yf-stop-jump').count(), 0)
  // A marker can have a box but sit behind a dialog, the sheet or the retry button.
  await pin.click({ trial: true })
}

try {
  for (const [width, height, theme] of [[320, 568, 'dark'], [1440, 900, 'light']]) {
    const phone = width <= 760
    const page = await browser.newPage({
      viewport: { width, height }, hasTouch: phone, reducedMotion: phone ? 'reduce' : 'no-preference',
    })
    await page.route('https://**/*', route => new URL(route.request().url()).origin === new URL(url).origin
      ? route.continue() : route.abort())
    await page.goto(`${url}?tab=overview&theme=${theme}`, { timeout: 90000 })
    if (phone) {
      await page.locator('.ovw-stop-toggle').nth(1).click()
      await page.locator('.ovw-stop-preview button').filter({ hasText: 'Fort Aguada' }).click()
      await page.waitForFunction(() => document.activeElement.dataset.stopId === 'aguada')
    } else {
      await page.locator('.mx-daybtn:visible').nth(1).click()
    }
    await page.getByLabel('More actions for Fort Aguada', { exact: true }).press('Enter')
    await page.getByText('Show on the map', { exact: true }).filter({ visible: true }).click()
    await page.locator('.mv2-basemap-status').waitFor()
    const back = page.getByRole('button', { name: /Back to Fort Aguada/ })
    assert.ok(await back.evaluate(button => button === document.activeElement))
    await checkPin(page)
    if (phone) {
      await page.locator('.mv2-sheet-handle:visible').press('ArrowUp')
      await page.locator('.mv2-workspace[data-snap="half"]').waitFor()
      await checkPin(page)
      await back.tap()
    } else {
      await page.keyboard.press('Enter')
    }
    await page.waitForFunction(() => document.activeElement.dataset.stopId === 'aguada')
    console.log(`${width} × ${height} · ${theme} · returned to Fort Aguada`)
    await page.close()
  }
} finally {
  await browser.close()
}
