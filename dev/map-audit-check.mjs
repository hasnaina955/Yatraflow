// Start Vite with vite.map-fixture.config.ts. The fixture and provider data are synthetic.
// VERIFY_BROWSER can point at a local Chromium binary.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.env.MAP_FIXTURE_URL ?? 'http://127.0.0.1:5211/dev/map-workspace-fixture.html'
const browser = await chromium.launch({ executablePath: process.env.VERIFY_BROWSER, args: ['--enable-unsafe-swiftshader'] })

async function check(width, height, query, run) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort())
  try {
    await page.goto(url + query)
    await page.locator('.mv2-workspace').waitFor()
    await run(page)
    assert.deepEqual(errors, [])
    console.log(`Passed ${width} × ${height}  ${run.name}`)
  } finally {
    await page.close()
  }
}

try {
  for (const [width, height] of [[320, 568], [390, 844]]) {
    await check(width, height, '', async function search(page) {
      const search = page.locator('.mv2-omnibar')
      const field = search.locator('input')
      await field.fill('chai')
      assert.doesNotMatch(await search.innerText(), /No results/)
      await search.getByRole('button', { name: 'Find' }).tap()
      await search.getByRole('option').first().tap()
      await search.getByRole('button', { name: 'Add to Day 3' }).tap()
      assert.match(await page.getByRole('dialog').innerText(), /Day 3/)
    })
  }
  await check(390, 844, '', async function shortlist(page) {
    await page.locator('.mv2-peek-place').tap()
    await page.getByRole('button', { name: 'Shortlist', exact: true }).tap()
    await page.keyboard.press('Escape')
    await page.locator('.poi-tray').waitFor()
    await page.locator('.mv2-peek-place').click({ trial: true })
    await page.locator('.mv2-peek-add').tap()
    assert.match(await page.getByRole('dialog').innerText(), /Day 3/)
  })
  await check(390, 844, '', async function booking(page) {
    await page.locator('.mv2-lenses > button').nth(2).tap()
    await page.locator('.mv2-gap-fill').tap()
    const warning = page.locator('.mv2-suggestion-notes [role="alert"]')
    assert.match(await warning.innerText(), /No stops added.*Periyar boat.*boarding closes/)
    assert.doesNotMatch(await page.locator('.map-fixture-status').innerText(), /local preview was requested/)
  })
  await check(390, 844, '?scenario=fix&role=viewer', async function viewer(page) {
    await page.locator('.mv2-lenses > button').nth(3).tap()
    await page.locator('.mv2-lens-preview').first().tap()
    await page.locator('.mv2-fix-preview-actions').waitFor()
    assert.equal(await page.locator('.mv2-lens-apply, .mv2-fix-preview-actions .btn-primary').count(), 0)
    await page.getByRole('button', { name: 'Cancel fix preview' }).tap()
  })
  await check(390, 844, '?state=adaptive', async function repeatedDay(page) {
    const calls = count => page.waitForFunction(n => Number(document.body.dataset.fixturePlacesCalls) === n, count, { timeout: 5000 })
    await calls(4)
    await page.getByRole('button', { name: 'Next map day' }).tap()
    await calls(8)
    await page.getByRole('button', { name: 'Previous map day' }).tap()
    await page.locator('.mv2-lenses > button').first().tap()
    const more = page.getByRole('button', { name: 'More picks' })
    await more.waitFor({ timeout: 5000 })
    assert.equal(await page.locator('body').getAttribute('data-fixture-places-calls'), '8')
    await more.tap()
    await calls(12)
    await more.waitFor({ state: 'hidden', timeout: 5000 })
  })
  await check(768, 1024, '', async function tablet(page) {
    const day = page.locator('.mv2-itinerary')
    const panel = page.locator('#rail-see')
    await day.waitFor()
    await page.locator('.mv2-lenses > button').first().tap()
    await panel.waitFor()
    await day.waitFor({ state: 'hidden', timeout: 5000 })
    assert.ok((await panel.boundingBox()).x - (await page.locator('.map-ideas-grid').boundingBox()).x >= 320)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('.mv2-phone-day').waitFor()
    await page.setViewportSize({ width: 768, height: 1024 })
    await page.locator('.mv2-edge-tab--day').waitFor()
    await panel.waitFor()
    await page.locator('.mv2-edge-tab--day').tap()
    await day.waitFor()
    await panel.waitFor({ state: 'hidden', timeout: 5000 })
  })
  await check(844, 390, '', async function landscape(page) {
    await page.locator('.mv2-lenses > button').first().tap()
    await page.locator('.mv2-workspace[data-panel-fit="short"]').waitFor()
    const panel = await page.locator('#rail-see').boundingBox()
    assert.ok(panel.height >= 150 && panel.y + panel.height <= 390)
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight))
  })
  await check(390, 844, '?state=failed', async function retry(page) {
    const retry = page.locator('.mv2-provider-notice:visible').getByRole('button', { name: 'Retry' })
    await retry.waitFor({ timeout: 5000 })
    await page.evaluate(() => history.replaceState(null, '', '?state=ready'))
    await retry.tap()
    await page.locator('.mv2-peek-place').waitFor({ timeout: 5000 })
    assert.equal(await page.locator('.mv2-provider-notice:visible').count(), 0)
  })
  await check(390, 844, '', async function dailyReset(page) {
    await page.locator('.mv2-peek-place').waitFor()
    await page.clock.install({ time: new Date('2026-12-17T23:59:30Z') })
    // Only the fixture transport changes state. The same page stays open.
    await page.evaluate(() => history.replaceState(null, '', '?state=daily-quota'))
    const input = page.locator('.mv2-omnibar input')
    await input.fill('tea')
    await input.press('Enter')
    const notice = page.locator('.mv2-provider-notice:visible')
    await notice.waitFor({ timeout: 5000 })
    assert.equal(await notice.count(), 1)
    assert.match(await notice.innerText(), /Resets at.*[\s\S]*Showing picks from/)
    assert.equal(await input.isDisabled(), true)
    await page.evaluate(() => history.replaceState(null, '', '?state=ready'))
    await page.clock.fastForward(31_000)
    await notice.waitFor({ state: 'hidden', timeout: 5000 })
    assert.equal(await input.isEnabled(), true)
    await input.press('Enter')
    await page.locator('.mv2-omnibar [role="option"]').first().waitFor({ timeout: 5000 })
  })
} finally {
  await browser.close()
}
