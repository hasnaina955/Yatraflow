// Run against the local Overview fixture. You do not need an account or a map service.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.env.OVERVIEW_FIXTURE_URL ?? 'http://127.0.0.1:5178/dev/overview-fixture.html'
const browser = await chromium.launch({
  executablePath: process.env.VERIFY_BROWSER,
  args: ['--enable-unsafe-swiftshader'],
})

async function checkFocus(locator) {
  await locator.waitFor()
  assert.ok(await locator.evaluate(el => el === document.activeElement), 'Keyboard focus returned to the trigger')
  // No automatic scroll from Playwright. A clipped card must fail this check.
  assert.ok(await locator.evaluate(el => {
    const rect = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  }), 'Focused control is visible and clickable')
}

async function checkCrossDayDrop(page) {
  const card = page.locator('.board-row[data-stop-id="aguada"]')
  const grip = card.locator('.board-stop-grip')
  const target = page.locator('.board-row[data-stop-id="colva"]')
  await grip.scrollIntoViewIfNeeded()
  const start = await grip.boundingBox()
  const end = await target.boundingBox()
  assert.ok(start && end)
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(start.x + 6, start.y - 10, { steps: 6 })
  await page.mouse.move(end.x + 16, end.y + 10, { steps: 20 })
  await target.locator('.foreign-over').waitFor()
  await page.mouse.up()
  const day = index => page.locator('.board-col').nth(index).locator('.board-row[data-stop-id="aguada"]')
  await day(2).waitFor()
  const remove = page.getByRole('button', { name: 'Remove change', exact: true })
  await remove.click()
  await remove.waitFor({ state: 'hidden' })
  await day(1).waitFor()
  console.log('Cross-day drop and first click on Remove change passed')
}

try {
  for (const [width, height] of [[320, 568], [721, 800], [1100, 768], [1440, 900]]) {
    const touch = width <= 721
    const page = await browser.newPage({
      viewport: { width, height }, hasTouch: touch, reducedMotion: touch ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(60000)
    await page.route('https://**/*', route => new URL(route.request().url()).origin === new URL(url).origin
      ? route.continue() : route.abort())
    await page.goto(`${url}?tab=board&theme=${touch ? 'dark' : 'light'}`, { timeout: 90000 })
    const row = page.locator('.board-row[data-stop-id="palolem"]')
    const trigger = row.locator('.board-actions-toggle')
    const jump = row.locator('.board-time-link')
    if (width === 1440) await checkCrossDayDrop(page)
    await trigger.scrollIntoViewIfNeeded()
    if (touch) await trigger.tap()
    else await trigger.press('Enter')
    await jump.waitFor()
    await page.keyboard.press('Tab')
    await checkFocus(jump)
    await page.keyboard.press('Escape')
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
    await checkFocus(trigger)
    await page.keyboard.press('Enter')
    const edit = row.locator('.board-stop-actions').getByRole('button', { name: 'Edit Palolem beach' })
    await edit.press('Enter')
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)), 'Editor owns focus when it opens')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await checkFocus(edit)
    await jump.press('Enter')
    await page.waitForFunction(() => document.activeElement.dataset.stopId === 'palolem')
    const back = page.getByRole('button', { name: 'Back to Board', exact: true })
    await back.waitFor()
    assert.equal(await page.locator('.tl-row[data-stop-id="palolem"] .tl-board-return').count(), 1)
    await back.press('Enter')
    await checkFocus(trigger)
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
    await page.getByRole('tab', { name: 'Timeline', exact: true }).click()
    await page.locator('.tl-day-section').first().waitFor()
    assert.equal(await back.count(), 0)
    console.log(`${width}px: Day 4, Escape, editor, Timeline, Board and fresh Timeline passed`)
    await page.close()
  }
} finally {
  await browser.close()
}
