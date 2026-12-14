// Run against dev/overview-fixture.html. All writes stay in the browser.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const fixture = process.env.OVERVIEW_FIXTURE_URL ?? 'http://127.0.0.1:5184/dev/overview-fixture.html'
const browser = await chromium.launch({ executablePath: process.env.VERIFY_BROWSER })

async function checkButtons(card) {
  const bad = await card.locator('.settled-row button:visible').evaluateAll(buttons =>
    buttons.filter(button => {
      const rect = button.getBoundingClientRect()
      const label = document.createRange()
      label.selectNodeContents(button)
      return rect.height < 44 || rect.width < 44 ||
        [...label.getClientRects()].some(box => box.left < rect.left - 1 || box.right > rect.right + 1) ||
        rect.right > document.documentElement.clientWidth || rect.left < 0
    }).map(button => button.getAttribute('aria-label')))
  assert.deepEqual(bad, [])
}

async function run(width, theme, state) {
  const page = await browser.newPage({
    viewport: { width, height: width === 320 ? 568 : 840 },
    hasTouch: width <= 721, reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference',
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', r => r.request().method() === 'GET' && new URL(r.request().url()).origin === new URL(fixture).origin
    ? r.continue() : r.abort())
  await page.goto(fixture + '?tab=budget&budget=tagged&travellers=3&theme=' + theme + '&' + state)
  const card = page.locator('.bud-crew-card')
  await card.waitFor()
  await page.evaluate(() => document.fonts.ready)
  const summary = card.locator('.bud-my-split')
  const history = card.locator('.settled-history')
  const button = name => card.getByRole('button', { name, exact: true })
  const focus = async name => {
    const control = button(name)
    await control.waitFor()
    assert.ok(await control.evaluate(el => el === document.activeElement), name)
    await checkButtons(card)
  }
  if (state.includes('read=') || state === 'empty=1') {
    assert.equal(await summary.count() + await history.count() + await card.locator('.settled-row').count(), 0)
    assert.match(await card.innerText(), state === 'empty=1' ? /Nothing to split yet/ :
      state === 'read=reading' ? /Loading expense lines/ : /Couldn’t load expense lines/)
  } else if (state === 'role=viewer') {
    assert.match(await summary.innerText(), /You owe\s*₹1,600/)
    await history.locator('summary').press('Enter')
    assert.equal(await card.locator('button').count(), 0)
    assert.match(await history.innerText(), /Stay/)
  } else {
    const original = await summary.innerText()
    assert.match(original, /You get back\s*₹3,200[\s\S]+Group split\s*₹4,800[\s\S]+Your share\s*₹1,600/)
    await checkButtons(card)
    await button('Mark Fuel settled').press('Enter')
    await focus('Reopen Fuel')
    assert.equal(await summary.count() + await card.locator('.bud-transfer-row').count(), 0)
    assert.match(await history.innerText(), /Settled \(2\) · ₹16,800/)
    assert.match(await card.innerText(), /Sunset cruise is outside the split/)
    await button('Mark Sunset cruise settled').press('Space')
    await focus('Reopen Sunset cruise')
    assert.match(await card.innerText(), /All expenses settled/)
    assert.match(await history.innerText(), /Settled \(3\) · ₹18,600/)
    await button('Reopen Fuel').press('Enter')
    await focus('Mark Fuel settled')
    assert.equal(await summary.innerText(), original)
    assert.equal(await card.locator('.bud-transfer-row').count(), 2)
  }
  assert.deepEqual(errors, [])
  console.log(width, theme, state || 'settle and reopen', 'passed')
  await page.close()
}

try {
  for (const [width, theme] of [[320, 'dark'], [390, 'light'], [721, 'light'], [1280, 'dark']]) {
    await run(width, theme, '')
    if (width === 320 || width === 1280) await run(width, theme, 'role=viewer')
    if (width === 320) {
      for (const state of ['empty=1', 'read=reading', 'read=failed', 'read=failed&empty=1']) await run(width, theme, state)
    }
  }
} finally {
  await browser.close()
}
