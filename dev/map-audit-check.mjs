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
} finally {
  await browser.close()
}
