// Use the synthetic fixtures on the running dev server.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.env.OVERVIEW_FIXTURE_URL ?? 'http://127.0.0.1:5178/dev/overview-fixture.html'
const browser = await chromium.launch({ executablePath: process.env.VERIFY_BROWSER })

async function checkHighlight(rail, key) {
  const result = await rail.evaluate(el => {
    const tab = el.querySelector('[role=tab][aria-selected=true]')
    const active = tab.getBoundingClientRect()
    const bar = el.getBoundingClientRect()
    const errors = ['.pill-glider', '.pill-ink'].map(selector => {
      const box = el.querySelector(selector).getBoundingClientRect()
      return Math.max(
        Math.abs(box.left - active.left), Math.abs(box.right - active.right),
        Math.abs(box.top - active.top), Math.abs(box.bottom - active.bottom),
      )
    })
    return { key: tab.dataset.pillKey, visible: active.left >= bar.left && active.right <= bar.right, errors }
  })
  assert.equal(result.key, key)
  assert.ok(result.visible, key + ' stays in the rail')
  assert.ok(result.errors.every(error => error < 0.5), 'The highlight and ink both fit ' + key)
}

async function checkPills(page) {
  await page.goto(new URL('css3-pillnav-fixture.html?active=overview', url).href)
  const rail = page.locator('.yf-tabbar')
  await rail.waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => typeof window.__setTab === 'function')
  await page.waitForTimeout(450)
  // Reverse while the rail still scrolls. Board is already in view at this point.
  await page.evaluate(() => window.__setTab('health'))
  await page.waitForFunction(() => {
    const rail = document.querySelector('.yf-tabbar')
    if (rail.scrollLeft < 12) return false
    window.__setTab('board')
    return true
  })
  await page.waitForTimeout(650)
  await checkHighlight(rail, 'board')

  const timeline = rail.locator('[data-pill-key=timeline]')
  await timeline.tap()
  await page.waitForTimeout(500)
  await rail.locator('[data-pill-key=board]').tap()
  await page.waitForTimeout(500)
  const box = await timeline.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(180)
  await page.mouse.up()
  await page.waitForTimeout(500)
  await checkHighlight(rail, 'timeline')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await timeline.press('End')
  await checkHighlight(rail, 'health')
  await rail.locator('[data-pill-key=health]').press('Home')
  await checkHighlight(rail, 'overview')
}

async function checkMenu(page, theme) {
  await page.goto(url + '?tab=budget&budget=tagged&travellers=3&theme=' + theme)
  const form = page.locator('.bud-lines .quick-add')
  await page.locator('.bud-line-tools .btn-primary').tap()
  await form.locator('button[aria-expanded]:not([role=combobox])').tap()
  assert.equal(await form.locator('select').count(), 0)
  const field = form.getByRole('combobox', { name: 'Category' })
  const initial = await field.innerText()
  await field.evaluate(el => el.scrollIntoView({ block: 'end', behavior: 'instant' }))
  await page.waitForTimeout(350)
  const scroll = await page.evaluate(() => scrollY)
  await field.press('Enter')
  const menu = form.getByRole('listbox', { name: 'Category' })
  await menu.waitFor()
  await field.press('End')
  const last = menu.getByRole('option').last()
  assert.equal(await field.getAttribute('aria-activedescendant'), await last.getAttribute('id'))
  assert.equal(await page.evaluate(() => scrollY), scroll)
  const popup = await menu.boundingBox()
  assert.ok(popup.y >= 0 && popup.y + popup.height <= (await field.boundingBox()).y)
  assert.ok(popup.x >= 0 && popup.x + popup.width <= page.viewportSize().width)
  assert.ok(await last.evaluate(el => {
    const rect = el.getBoundingClientRect()
    return rect.height >= 44 && el.contains(document.elementFromPoint(rect.x + 24, rect.y + rect.height / 2))
  }), 'The last item clears the bottom bar and can receive a tap')
  await field.press('Escape')
  assert.equal(await field.innerText(), initial)
  assert.ok(await field.evaluate(el => el === document.activeElement))
  await field.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await field.tap()
  const other = menu.locator('[aria-selected=false]').first()
  const next = await other.innerText()
  await other.tap()
  assert.equal(await field.innerText(), next)
  await field.tap()
  await page.touchscreen.tap(4, Math.round(page.viewportSize().height / 2))
  assert.equal(await field.getAttribute('aria-expanded'), 'false')
}

try {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })
  page.setDefaultTimeout(8000)
  await checkPills(page)
  console.log('Pill reversal, held press, Home and End passed')
  for (const [width, theme] of [[320, 'dark'], [390, 'light']]) {
    await page.setViewportSize({ width, height: 740 })
    await checkMenu(page, theme)
    console.log(width, theme, 'Menu placement, keyboard, touch and dismissal passed')
  }
} finally {
  await browser.close()
}
