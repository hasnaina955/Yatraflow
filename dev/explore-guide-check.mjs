// Run against the isolated Explore fixture. A review build that mounts App
// also supports EXPLORE_SHELL=1 to check the real router and public reader.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const fixture = new URL(process.env.OVERVIEW_FIXTURE_URL ?? 'http://127.0.0.1:5178/dev/overview-fixture.html')
const shell = process.env.EXPLORE_SHELL === '1'
const browser = await chromium.launch({ executablePath: process.env.VERIFY_BROWSER })

async function check(width, guest) {
  const page = await browser.newPage({ viewport: { width, height: 780 }, hasTouch: width < 720, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => route.request().method() === 'GET' && new URL(route.request().url()).origin === fixture.origin
    ? route.continue() : route.abort())
  const theme = width === 320 ? 'dark' : 'light'
  if (shell) await page.addInitScript(theme => localStorage.setItem('yatraflow_theme', theme), theme)
  async function load(params = {}) {
    const url = new URL(fixture)
    url.search = new URLSearchParams({
      surface: 'explore', catalog: 'long', theme, go: '/explore?sort=newest', sort: 'newest',
      ...(guest ? { guest: '1' } : {}), ...params,
    })
    await page.goto(url.href)
    await page.locator('.ex-page').waitFor()
    await page.evaluate(() => document.fonts.ready)
  }
  const find = page.locator('.ex-hero-search input')
  const free = page.getByRole('button', { name: 'Free plans', exact: true })
  const saved = page.locator('.ex-chip-saved')
  const packed = page.locator('.ex-chips').getByRole('button', { name: /Packed/ })
  const card = page.locator('.ex-card[data-id="pub_sample41"]')
  const link = card.locator('.ex-card-link')
  const offset = () => link.evaluate(el => el.getBoundingClientRect().top)
  async function roundTrip(back) {
    const from = page.url()
    const name = await link.innerText()
    const address = await link.getAttribute('href')
    await card.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const top = await offset()
    const src = await card.locator('.ex-cover-wrap img').first().getAttribute('src')
    assert.match(src, /dest-goa/)
    if (back) await link.press('Enter')
    else if (width < 720) await link.tap()
    else await link.click()
    await page.locator('.pi-hero-title').waitFor()
    assert.equal(new URL(page.url()).pathname, address)
    assert.equal(await page.locator('.pi-hero-title').innerText(), name)
    assert.equal(await page.locator('.pi-hero-route').innerText(), 'Mumbai → Baga → Anjuna → Old Goa')
    assert.equal(await page.locator('.pi-hero img').first().getAttribute('src'), src)
    if (back) await page.goBack()
    else await page.locator('.pi-hero-back').click()
    await card.locator('.ex-card-link:focus').waitFor()
    assert.equal(page.url(), from)
    assert.ok(Math.abs(await offset() - top) <= 4, 'same card position')
    assert.equal(await free.getAttribute('aria-pressed'), 'true')
  }

  await load()
  await free.click()
  await page.locator('button[aria-label^="Load more"]').click()
  await link.waitFor()
  assert.equal(await page.locator('.ex-grid .ex-card').count(), 15)
  if (shell) {
    await roundTrip(true)
    assert.equal(await page.locator('.ex-grid .ex-card').count(), 15)
  }
  await find.fill('Goa')
  await page.getByRole('button', { name: 'Up to 3 days', exact: true }).click()
  await page.locator('.ex-quick').getByRole('button', { name: /Under/ }).click()
  await packed.click()
  await card.locator('.ex-save').click()
  await saved.click()
  await page.locator('.ex-result-count').filter({ hasText: 'Showing 1 of 18' }).waitFor()
  assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), {
    q: 'Goa', dur: 'short', max: '20000', sort: 'newest', style: 'packed',
  })
  if (shell) await roundTrip(false)
  assert.equal(await find.inputValue(), 'Goa')
  for (const chip of [packed, saved, free]) assert.equal(await chip.getAttribute('aria-pressed'), 'true')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.equal(await page.locator('.ex-facts dd').evaluateAll(items => items.every(el => el.scrollWidth <= el.clientWidth + 1)), true)
  console.log(width, guest ? 'visitor' : 'member', 'pagination, filters, public cover and return checks passed')
  if (width === 320) {
    for (const [params, kind] of [[{ empty: '1' }, 'empty'], [{ read: 'reading' }, 'loading'], [{ read: 'failed' }, 'failed']]) {
      await load({ ...params, go: '/explore', sort: 'popular' })
      await page.locator(`#explore-results [data-kind="${kind}"]`).waitFor()
      assert.equal(await page.locator('.ex-card, .ex-feature').count(), 0)
    }
    console.log('Empty, loading and failed reads passed')
  }
  assert.deepEqual(errors, [])
  await page.close()
}

try {
  await check(320, false)
  await check(848, true)
  await check(1280, false)
} finally {
  await browser.close()
}
