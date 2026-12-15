// Use the synthetic owner only. The shell build also exercises real routing.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = new URL(process.env.OVERVIEW_FIXTURE_URL ?? 'http://127.0.0.1:5178/dev/overview-fixture.html')
const shell = process.env.MY_TRIPS_SHELL === '1'
const browser = await chromium.launch({ executablePath: process.env.VERIFY_BROWSER })

async function run(width, height, theme) {
  const phone = width <= 720
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: phone, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => new URL(route.request().url()).origin === url.origin && route.request().method() === 'GET'
    ? route.continue() : route.abort())
  if (shell) await page.addInitScript(theme => localStorage.setItem('yatraflow_theme', theme), theme)
  async function load(list = 'many', read = 'ready') {
    const sample = new URL(url)
    sample.search = new URLSearchParams({ surface: 'trips', theme, list, read, go: '/trips' })
    await page.goto(sample.href)
    await page.locator('.mt-greet').waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme)
  }
  const find = page.locator('.mt-listhead input[type=search]')
  const shortcut = page.locator('.mt-greet-find')
  const matches = page.locator('.mt-listhead-title .mt-count')
  const style = page.locator('.mt-chips').getByRole('button', { name: 'Relaxed', exact: true })
  const sort = page.getByRole('combobox', { name: 'Sort by' })
  const trips = page.locator('.mt-card-link')
  const activate = target => phone ? target.tap() : target.click()
  async function searchFocused() {
    await page.waitForFunction(() => {
      const input = document.querySelector('.mt-listhead input')
      if (!input || document.activeElement !== input) return false
      const { top, bottom } = input.getBoundingClientRect()
      return top >= 44 && bottom < innerHeight - 80
    })
  }
  async function fits() {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    // Text bounds exclude the buttons' deliberately enlarged touch targets.
    const clipped = await page.locator('.mt-greet-actions button, .mt-card-title, .mt-meta, .mt-task-label').evaluateAll(
      elements => elements.filter(el => {
        if (el.closest('[inert]') || !el.getClientRects().length) return false
        const box = el.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(el)
        const text = range.getBoundingClientRect()
        return text.left < box.left - 2 || text.right > box.right + 2
      }).map(e => e.className))
    assert.deepEqual(clipped, [])
  }
  await load()
  await trips.first().waitFor()
  await fits()
  if (phone) {
    await activate(shortcut)
    await searchFocused()
  }
  await find.fill('friends goa')
  await matches.filter({ hasText: '1 match' }).waitFor()
  assert.deepEqual(await trips.allTextContents(), ['Goa with friends'])
  await find.fill('reunion')
  await page.locator('a.mt-pc-link').waitFor()
  assert.match(await matches.innerText(), /1 match · 1 past/)
  assert.equal(await page.locator('.mt-catalog .yf-state[data-kind=empty]').count(), 0)
  await find.fill('nowhere')
  await activate(page.getByRole('button', { name: 'Clear filters', exact: true }))
  await searchFocused()
  assert.equal(await find.inputValue(), '')
  await find.fill('Goa')
  await matches.filter({ hasText: '7 matches' }).waitFor()
  assert.equal(await trips.count(), 6)
  await activate(page.locator('.ex-search-clear'))
  await searchFocused()
  await find.fill('Goa')
  if (phone) await activate(page.locator('.mt-listhead .mt-tools-toggle'))
  await activate(style)
  await activate(sort)
  await activate(page.getByRole('option', { name: 'Name A–Z' }))
  await activate(page.locator('.mt-seg').getByRole('button', { name: 'List' }))
  await page.locator('.mt-grid.is-list').waitFor()
  await fits()
  if (shell) {
    for (const step of ['browser', 'workspace']) {
      const card = trips.last()
      const name = await card.innerText()
      const href = await card.getAttribute('href')
      await card.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      const before = await card.evaluate(el => el.getBoundingClientRect().top)
      if (phone) await card.tap()
      else await card.press('Enter')
      await page.locator('.yf-back').waitFor({ state: 'attached' })
      assert.equal(new URL(page.url()).pathname, href)
      assert.equal(await page.locator('h1').first().innerText(), name)
      if (step === 'browser') await page.goBack()
      else {
        await page.getByRole('tab', { name: 'Budget', exact: true }).first().click()
        await page.locator('.bud-page').waitFor()
        await page.locator('.yf-back').first().click()
      }
      await page.locator('.mt-grid.is-list .mt-card-link:focus').waitFor()
      assert.equal(await find.inputValue(), 'Goa')
      assert.equal(await sort.innerText(), 'Name A–Z')
      assert.equal(await page.locator('.mt-chips [aria-pressed=true]').innerText(), 'Relaxed')
      assert.equal(await page.locator('.mt-card-link:focus').getAttribute('href'), href)
      const after = await card.evaluate(el => el.getBoundingClientRect().top)
      assert.ok(Math.abs(before - after) < 4, step + ' moved the card from ' + before + ' to ' + after)
    }
  }
  console.log(width, theme, 'search, filters, list and focus passed', shell ? 'with both returns' : '')
  if (width === 320) {
    for (const [list, read, kind] of [['empty', 'ready', 'empty'], ['empty', 'reading', 'loading'], ['empty', 'failed', 'failed'], ['many', 'failed', 'kept']]) {
      await load(list, read)
      await page.locator('.trips-page .yf-state[data-kind=' + kind + ']').first().waitFor()
      await fits()
    }
    await load('memory')
    await page.locator('a.mt-pc-link').waitFor()
    assert.equal(await shortcut.count(), 0)
    await load('one')
    await page.locator('.mt-feat').waitFor()
    assert.equal(await shortcut.count(), 0)
    console.log('Empty, loading, failed, kept, memory and one trip passed')
  }
  assert.deepEqual(errors, [])
  await page.close()
}

try {
  await run(320, 568, 'dark')
  await run(800, 780, 'light')
  await run(1280, 800, 'light')
} finally {
  await browser.close()
}
