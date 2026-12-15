// Run against dev/overview-fixture.html. All changes stay in synthetic browser contexts.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.env.OVERVIEW_FIXTURE_URL ?? 'http://127.0.0.1:5178/dev/overview-fixture.html'
const browser = await chromium.launch({ executablePath: process.env.VERIFY_BROWSER })

async function press(button, expected = true) {
  await button.press('Space')
  assert.equal(await button.getAttribute('aria-pressed'), String(expected))
  assert.ok(await button.evaluate(el => el === document.activeElement))
}

async function checkFit(section, selector) {
  const clipped = await section.evaluate((root, query) => {
    // The button halo extends beyond the element. Measure the text itself.
    const textOutside = (el, box) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      while (walker.nextNode()) {
        range.selectNodeContents(walker.currentNode)
        for (const rect of range.getClientRects()) {
          if (rect.width && (rect.left < box.left - 1 || rect.right > box.right + 1 ||
            rect.top < box.top - 1 || rect.bottom > box.bottom + 1)) return true
        }
      }
      return false
    }
    const bounds = root.getBoundingClientRect()
    return [...root.querySelectorAll(query)].filter(el => {
      const rect = el.getBoundingClientRect()
      if (!rect.width) return false
      return rect.left < bounds.left - 1 || rect.right > bounds.right + 1 ||
        rect.left < -1 || rect.right > window.innerWidth + 1 || rect.height < 43 ||
        rect.width < 43 || (el.tagName === 'BUTTON' && textOutside(el, rect))
    }).map(el => [el.className, el.innerText, el.offsetWidth, el.offsetHeight, el.getBoundingClientRect().x,
      bounds.left, bounds.right])
  }, selector)
  assert.deepEqual(clipped, [], 'All controls fit and reach the 44 px target')
}

async function checkExplore(page, theme) {
  await page.goto(url + '?surface=explore&theme=' + theme)
  const bar = page.locator('.ex-filterbar')
  const saved = bar.locator('.ex-chip-saved')
  const count = page.locator('.ex-result-count')
  await bar.waitFor()
  await page.evaluate(() => document.fonts.ready)
  const fold = bar.locator('.ex-filters-toggle')
  if (await fold.isVisible()) await fold.click()
  const styles = bar.locator('.ex-chips')
  const durations = bar.locator('.ex-seg')
  const packed = styles.getByRole('button', { name: /Packed/ })
  const short = durations.locator('[data-pill-key=short]')
  const initial = await count.innerText()
  await press(short)
  await press(packed)
  await page.waitForFunction(() => !document.querySelector('.ex-clear')?.getAnimations().some(a => a.playState === 'running'))
  await checkFit(bar, '.ex-chips button, .ex-seg button, .ex-chip-saved, .ex-filters-toggle, .ex-clear')
  for (const group of [styles, durations]) {
    assert.equal(await group.locator('[aria-pressed=true]').count(), 1)
    assert.equal(await group.locator('button svg:visible').count(), 1)
  }
  assert.equal(await count.innerText(), 'Showing 1 of 5')
  assert.equal(await page.locator('.ex-quick button').first().getAttribute('aria-pressed'), 'true')
  const filteredUrl = new URL(page.url())
  assert.equal(filteredUrl.searchParams.get('dur'), 'short')
  assert.equal(filteredUrl.searchParams.get('style'), 'packed')
  await press(saved)
  const back = page.getByRole('button', { name: 'Turn off Saved' })
  await back.waitFor()
  assert.equal(await count.innerText(), 'Showing 0 of 5')
  assert.equal(page.url(), filteredUrl.href)
  await back.press('Enter')
  assert.ok(await saved.evaluate(el => el === document.activeElement))
  assert.equal(await saved.getAttribute('aria-pressed'), 'false')
  assert.equal(await packed.getAttribute('aria-pressed'), 'true')
  assert.equal(await short.getAttribute('aria-pressed'), 'true')
  assert.equal(await count.innerText(), 'Showing 1 of 5')
  await bar.locator('.ex-clear').press('Enter')
  await page.waitForFunction(() => document.activeElement === document.querySelector('.ex-chips button'))
  assert.equal(await count.innerText(), initial)
  assert.equal(new URL(page.url()).search, '')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
}

async function checkBudget(page, theme, width) {
  const budget = url + '?tab=budget&budget=tagged&travellers=3&theme=' + theme
  await page.goto(budget)
  const lines = page.locator('.bud-lines')
  const toggle = lines.locator('.bud-line-tools .btn-primary')
  const ledger = lines.locator('.bud-ledger-scroll')
  const capture = lines.locator('.quick-add')
  const edit = lines.locator('.expense-edit')
  const name = capture.getByLabel('Expense name')
  const amount = capture.getByLabel('Amount in rupees')
  const summary = capture.getByRole('status')
  const options = capture.locator('button[aria-expanded]:not([role=combobox])')
  await toggle.click()
  assert.ok(await name.evaluate(el => el === document.activeElement))
  await name.fill('Sunset ferry')
  await amount.fill('450')
  assert.match(await summary.innerText(), /Group total ₹450/)
  await options.press('Enter')
  const each = capture.getByRole('button', { name: 'Per person' })
  const optional = capture.getByRole('button', { name: 'Optional' })
  await press(each)
  assert.match(await summary.innerText(), /₹450 × 3 travellers/)
  await press(optional)
  assert.match(await summary.innerText(), /Optional/)
  assert.match(await summary.innerText(), /Group total ₹1,350/)
  await checkFit(capture, 'button, input, select')
  await options.press('Enter')
  assert.match(await summary.innerText(), /Optional .*₹450 × 3 travellers/)
  assert.match(await summary.innerText(), /Group total ₹1,350/)
  await amount.fill('-50')
  assert.doesNotMatch(await summary.innerText(), /Group total/)
  await amount.fill('450')
  await options.press('Enter')
  assert.equal(await each.getAttribute('aria-pressed'), 'true')
  await press(each, false)
  assert.match(await summary.innerText(), /Group total ₹450/)
  assert.equal(await optional.getAttribute('aria-pressed'), 'true')
  await toggle.click()
  assert.equal(await capture.count(), 0)
  const trigger = ledger.getByRole('button', { name: 'Edit Sunset cruise' })
  await trigger.press('Enter')
  await edit.waitFor()
  assert.ok(await edit.getByLabel('Expense name').evaluate(el => el === document.activeElement))
  assert.ok(await ledger.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await checkFit(ledger, '.expense-edit button, input, select')
  assert.match(await edit.getByRole('status').innerText(), /Group total ₹1,800/)
  await press(edit.getByRole('button', { name: 'Per person' }))
  assert.match(await edit.getByRole('status').innerText(), /Group total ₹5,400/)
  await edit.getByRole('button', { name: 'Cancel' }).press('Enter')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Edit Sunset cruise')
  assert.equal(await edit.count(), 0)
  assert.doesNotMatch(await ledger.innerText(), /5,400/)
  assert.match(await ledger.innerText(), /1,800/)
  if (width <= 720) await checkFit(ledger, 'button')
  await press(lines.getByRole('button', { name: 'Settled', exact: true }))
  assert.equal(await ledger.locator('tbody tr').count(), 1)
  await press(lines.getByRole('button', { name: 'All', exact: true }))
  assert.equal(await ledger.locator('tbody tr').count(), 3)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (width === 320) {
    await page.goto(budget + '&role=viewer')
    await ledger.waitFor()
    assert.equal(await toggle.count(), 0)
    assert.equal(await ledger.locator('button').count(), 0)
    await page.goto(budget + '&empty=1')
    await toggle.click()
    assert.match(await lines.innerText(), /No expense lines yet/)
    await amount.fill('600')
    assert.match(await summary.innerText(), /Group total ₹600/)
  }
}

try {
  for (const [width, theme] of [[1280, 'light'], [320, 'dark'], [390, 'light'], [721, 'dark']]) {
    const page = await browser.newPage({
      viewport: { width, height: 810 }, hasTouch: width <= 721,
      reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference',
    })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(45000)
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin
      ? route.continue() : route.abort())
    await checkExplore(page, theme)
    console.log(width, theme, 'Explore passed')
    await checkBudget(page, theme, width)
    assert.deepEqual(errors, [])
    console.log(width, theme, 'Budget passed')
    await page.close()
  }
} finally {
  await browser.close()
}
