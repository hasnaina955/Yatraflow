// Exercise the real Settings editor on the synthetic Goa trip. Never press Save.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { openSettingsSection } from './settings-section.mjs'

const url = process.env.OVERVIEW_FIXTURE_URL ?? 'http://127.0.0.1:5178/dev/overview-fixture.html'
const browser = await chromium.launch({ executablePath: process.env.VERIFY_BROWSER })

async function checkGroup(group, size) {
  assert.equal(await group.locator('button').count(), size)
  assert.equal(await group.locator('button[aria-pressed=true]').count(), 1)
  assert.equal(await group.locator('.tset-check:visible').count(), 1)
  const issues = await group.locator('button').evaluateAll(buttons => buttons.filter(button => {
    const selected = button.getAttribute('aria-pressed') === 'true'
    const checked = button.querySelector('.tset-check').getClientRects().length > 0
    return selected !== checked || button.offsetHeight < 44 || button.offsetWidth < 44 ||
      button.scrollWidth > button.clientWidth + 1 || button.scrollHeight > button.clientHeight + 1
  }).map(button => button.innerText))
  assert.deepEqual(issues, [], 'Selection, wrapping and 44 px targets')
}

async function choose(button, key = 'Space') {
  await button.press(key)
  assert.equal(await button.getAttribute('aria-pressed'), 'true')
  assert.ok(await button.evaluate(el => document.activeElement === el && getComputedStyle(el).outlineStyle !== 'none'))
}

async function checkContrast(group) {
  const contrast = await group.locator('[aria-pressed=true]').evaluate(button => {
    function luminance(color) {
      const [r, g, b] = color.match(/[\d.]+/g).map(n => Number(n) / 255)
        .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const back = luminance(getComputedStyle(button).backgroundColor)
    return Math.min(...[button, ...button.querySelectorAll('b, span')].map(label => {
      const text = luminance(getComputedStyle(label).color)
      return (Math.max(back, text) + 0.05) / (Math.min(back, text) + 0.05)
    }))
  })
  assert.ok(contrast >= 4.5, 'Selected text contrast ' + contrast)
  return contrast
}

try {
  for (const [width, theme] of [[320, 'dark'], [390, 'light'], [1024, 'dark'], [1280, 'light']]) {
    const page = await browser.newPage({
      viewport: { width, height: width < 720 ? 800 : 900 }, hasTouch: width < 720,
      reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(60000)
    const photos = []
    await page.route('**/*', route => {
      const requestUrl = new URL(route.request().url())
      if (requestUrl.hostname === 'en.wikipedia.org') {
        photos.push(requestUrl.href)
        return route.fulfill({ json: {} })
      }
      return requestUrl.origin === new URL(url).origin && route.request().method() === 'GET'
        ? route.continue() : route.abort()
    })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url + '?tab=settings&mode=rental&theme=' + theme)
    const modes = page.locator('.bench-mode-grid')
    const stays = page.locator('.tset-stays')
    const drivers = page.locator('.tset-drivers')
    const count = page.locator('.tset-choice-row')
    const pace = page.locator('.tset-pace-rows')
    const mixed = page.locator('.tset-mixed .transport-answer-pair')
    const limit = page.locator('.tset-driver-pace-pair .tset-effect b')
    const stayCost = page.locator('.tset-stays + .tset-effect')
    const total = page.locator('.bench-mode-block .tset-effect b')
    const summary = page.locator('.tset-glance-grid .tset-stat-v').last()
    const discard = page.locator(width <= 1180 ? '.ts-savebar .tset-discard' : '.tset-aside .tset-discard')
    const open = key => openSettingsSection(page, key)
    await open('travel')
    await page.evaluate(() => document.fonts.ready)
    const contrasts = []
    for (const [group, size] of [[modes, 9], [drivers, 2], [pace, 10]]) {
      await checkGroup(group, size)
      contrasts.push(await checkContrast(group))
    }
    const initial = await total.innerText()
    if (width <= 860) assert.equal(await summary.count(), 0)
    else assert.equal(initial, await summary.innerText())
    assert.equal(await limit.innerText(), '8h 30m')
    await open('group')
    await checkGroup(stays, 3)
    contrasts.push(await checkContrast(stays))
    assert.match(await stayCost.innerText(), /₹12,800/)
    await choose(stays.locator('[data-pill-key=budget]'), 'Enter')
    await checkGroup(stays, 3)
    assert.match(await stayCost.innerText(), /₹4,800/)
    await open('travel')
    assert.equal(await total.innerText(), await summary.innerText())
    const rupees = value => Number(value.replace(/[^0-9]/g, ''))
    assert.equal(rupees(initial) - rupees(await total.innerText()), 8000)
    await choose(drivers.locator('button').last())
    assert.equal(await limit.innerText(), '10h 30m')
    await choose(count.locator('button').last(), 'Enter')
    await checkGroup(count, 2)
    assert.equal(await limit.innerText(), '11h 30m')
    const vulnerable = page.getByRole('switch', { name: /Infants or seniors/ })
    await vulnerable.press('Space')
    assert.equal(await limit.innerText(), '10h 30m')
    await vulnerable.press('Space')
    await choose(pace.locator('[data-pill-key=packed]'))
    assert.equal(await limit.innerText(), '12h 00m')
    assert.match(await page.locator('.tset-pace-rows + .hint-text').innerText(), /Longer stretches/)
    await choose(modes.getByRole('button', { name: /Rented motorcycle/ }))
    await checkGroup(modes, 9)
    await choose(modes.getByRole('button', { name: /Train/ }))
    assert.equal(await drivers.count(), 0)
    assert.equal(await pace.count(), 0)
    assert.notEqual(await total.innerText(), initial)
    await choose(modes.getByRole('button', { name: /Mixed/ }))
    assert.equal(await drivers.count(), 0)
    assert.equal(await mixed.locator('[aria-pressed=true]').count(), 0)
    assert.ok(await page.locator('.tset-save-btn').isDisabled())
    assert.equal(await total.count(), 0)
    assert.equal(await page.locator('.tset-save-title').innerText(), 'Check your settings')
    assert.ok(await discard.isEnabled())
    await choose(mixed.locator('button').first())
    await checkGroup(mixed, 2)
    assert.ok(await mixed.evaluate(el => el.firstElementChild.offsetHeight === el.lastElementChild.offsetHeight))
    assert.equal(await count.locator('[aria-pressed=true]').innerText(), '3 drivers')
    assert.equal(await limit.innerText(), '12h 00m')
    await choose(mixed.locator('button').last())
    await checkGroup(mixed, 2)
    assert.equal(await drivers.count(), 0)
    assert.equal(await total.innerText(), await summary.innerText())
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    if (width < 720) {
      await discard.tap()
    } else {
      await discard.press('Enter')
    }
    assert.equal(await total.innerText(), initial)
    if (width <= 860) assert.equal(await summary.count(), 0)
    else assert.equal(await summary.innerText(), initial)
    assert.equal(await limit.innerText(), '8h 30m')
    await open('group')
    assert.match(await stayCost.innerText(), /₹12,800/)
    await open('travel')
    assert.match(await modes.locator('[aria-pressed=true]').innerText(), /Car rental/)
    assert.equal(await discard.count(), 0)
    await open('identity')
    const showPhotos = page.getByRole('button', { name: 'Show route photos' })
    await showPhotos.waitFor()
    assert.deepEqual(photos, [], 'Opening Settings and editing fields must not fetch photos')
    await showPhotos.click()
    const empty = page.getByText('No route photos found.', { exact: true })
    await empty.waitFor()
    assert.ok(photos.length > 0 && photos.length <= 10)
    assert.equal(new Set(photos).size, photos.length)
    const firstLoad = photos.length
    await open('group')
    await open('identity')
    await showPhotos.click()
    await empty.waitFor()
    assert.equal(photos.length, firstLoad, 'A recent miss can be reused')
    await open('travel')
    if (width === 320) {
      // An unanswered question blocks saving, but the way back still works.
      await choose(modes.getByRole('button', { name: /Mixed/ }))
      await discard.tap()
      assert.equal(await total.innerText(), initial)
      assert.equal(await mixed.count(), 0)
      const viewerUrl = new URL('trip-settings-fixture.html?role=viewer&theme=dark', url)
      await page.goto(viewerUrl.href)
      await open('group')
      for (const group of [stays, modes, drivers, pace]) {
        if (group === modes) await open('travel')
        assert.equal(await group.locator('button:enabled').count(), 0)
        assert.equal(await group.locator('.tset-check:visible').count(), 1)
      }
      assert.match(await page.locator('.ts-savebar-note').first().innerText(), /Only editors/)
      assert.equal(await page.locator('.tset-save-btn').count(), 0)
    }
    assert.deepEqual(errors, [])
    console.log(width, theme, 'passed, minimum selected text contrast', Math.min(...contrasts).toFixed(2))
    await page.close()
  }
} finally {
  await browser.close()
}
