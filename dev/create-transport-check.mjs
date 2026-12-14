// Run against two builds of dev/overview-fixture.html with templates enabled.
// Set VITE_CREATE_FUNNEL=templates,guided for one and templates for the other.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const variants = [
  ['guided', process.env.GUIDED_CREATE_URL ?? 'http://127.0.0.1:5183/dev/overview-fixture.html'],
  ['full', process.env.FULL_CREATE_URL ?? 'http://127.0.0.1:5184/dev/overview-fixture.html'],
]

async function checkChoices(page) {
  const tiles = page.locator('.ct-modes')
  assert.equal(await tiles.locator('button').count(), 9)
  assert.equal(await tiles.locator('.ct-choice-art').count(), 9)
  assert.equal(await tiles.locator('[aria-pressed=true]').count(), 1)
  const selected = tiles.locator('[aria-pressed=true]')
  assert.ok(await selected.evaluate(el => {
    const style = getComputedStyle(el)
    return ['::before', '::after'].every(part => getComputedStyle(el, part).content === 'none') &&
      style.boxShadow.includes('inset') && parseFloat(style.borderRadius) < 24
  }))
  const bad = await page.locator('.ct-mode, .ct-local-fares, .transport-answer-pair button, .trip-dock button').evaluateAll(controls =>
    controls.filter(el => {
      const box = el.getBoundingClientRect()
      if (!box.width) return false
      if (box.left < 0 || box.right > window.innerWidth || box.height < 44 || box.width < 44) return true
      const range = document.createRange()
      range.selectNodeContents(el.querySelector('span') ?? el)
      return [...range.getClientRects()].some(rect => rect.left < box.left - 1 || rect.right > box.right + 1)
    }).map(el => el.innerText))
  assert.deepEqual(bad, [])
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
}

async function checkTicket(page, guided) {
  if (!guided) {
    assert.match(await page.locator('.ticket').innerText(), /Train · Local fare/)
    return
  }
  const peek = page.locator('.gcf-peek')
  const modal = await peek.isVisible()
  if (modal) await peek.press('Enter')
  const ticket = page.locator(modal ? '[role=dialog] .gcf-ticket' : '.gcf-rail .gcf-ticket')
  await ticket.waitFor()
  const body = await ticket.innerText()
  assert.match(body, /Train · Local fare/)
  assert.match(body, /₹20,066/)
  assert.match(body, /₹5,017/)
  if (modal) {
    await page.keyboard.press('Escape')
    await ticket.waitFor({ state: 'hidden' })
    assert.ok(await peek.evaluate(el => document.activeElement === el))
  }
}

async function checkBill(page) {
  const dock = page.locator('.trip-dock')
  const mobile = await dock.isVisible()
  const toggle = mobile ? dock.locator('.dock-secondary') : page.locator('.tk-subrow button').first()
  await toggle.press('Enter')
  const bill = page.locator('.bill-printer')
  await bill.waitFor()
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
  await page.waitForFunction(() => document.activeElement?.classList.contains('bill-printer'))
  await page.waitForFunction(() => document.querySelector('.bill-printer .bill-total [aria-label="₹20,066"]') ||
    document.querySelector('.bill-printer .bill-total')?.innerText.includes('₹20,066'))
  assert.equal(await bill.locator('.bill-formula').first().innerText(), '147 km × ₹0.45/km (local train)')
  if (mobile) {
    await page.waitForFunction(() => document.querySelector('.bill-printer').getBoundingClientRect().bottom <=
      document.querySelector('.trip-dock').getBoundingClientRect().top + 1)
    assert.ok(await bill.evaluate(el => el.getBoundingClientRect().top >=
      parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) - 1))
    assert.ok((await dock.boundingBox()).height < 150)
  }
  await toggle.press('Space')
  assert.equal(await bill.count(), 0)
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.ok(await toggle.evaluate(el => document.activeElement === el))
}

async function checkReview(page) {
  for (const step of ['when', 'who', 'budget', 'review']) {
    await page.locator('.ct-next').press('Enter')
    await page.locator('[data-create-step=' + step + ']').waitFor()
  }
  const answer = page.locator('.ct-review-row').filter({ hasText: 'Travelling' })
  assert.match(await answer.innerText(), /Train · Local fare/)
  const print = page.getByRole('button', { name: 'Print the rough bill' })
  await print.press('Enter')
  const bill = page.getByRole('region', { name: 'Rough trip bill' })
  assert.match(await bill.innerText(), /147 km × ₹0\.45\/km \(local train\)/)
  assert.match(await bill.locator('.bill-total').innerText(), /₹20,066/)
  await page.getByRole('button', { name: 'Hide the rough bill' }).press('Space')
  assert.equal(await bill.count(), 0)
  await answer.locator('button').press('Enter')
  assert.ok(await page.locator('.ct-local-fares input').isChecked())
  await page.locator('.ct-local-fares input').press('Space')
  await page.locator('.gcf-return-review').press('Space')
  assert.match(await answer.innerText(), /Train · Standard fare/)
  await answer.locator('button').press('Space')
}

async function checkPlannerLayout(page, fixture, guided, width) {
  await page.goto(fixture.replace('step=how', 'step=budget') + '&template=goa-weekend')
  await page.locator('.ct-tier:visible').waitFor()
  await page.evaluate(() => document.fonts.ready)
  if (guided) {
    assert.equal(await page.locator('.ct-progress-item').count(), 6)
    if (width >= 1024) {
      const list = page.locator('.ct-progress-list')
      assert.ok(await list.isVisible())
      assert.equal(await list.evaluate(el => getComputedStyle(el).flexDirection), 'column')
    }
  } else {
    assert.deepEqual(await page.locator('.ct-n:visible').allTextContents(), ['1', '2', '3', '4'])
  }
  for (const group of ['.ct-tier', '.ct-styles']) {
    const choices = page.locator(group)
    assert.equal(await choices.locator('.ct-choice-art').count(), await choices.locator('button').count())
    assert.equal(await choices.locator('[aria-pressed=true]').count(), 1)
    assert.ok(await choices.evaluate(el => [...el.children].every(b => b.scrollWidth <= b.clientWidth + 1)))
  }
  if (guided) {
    await page.locator('.ct-next').press('Enter')
    await page.locator('.gcf-details-toggle').press('Enter')
  }
  const row = page.locator('.commitment-row')
  await row.waitFor()
  const overflow = await row.locator('.field').evaluateAll(fields => fields.filter(field => {
    const box = field.getBoundingClientRect()
    const control = field.querySelector('input, button').getBoundingClientRect()
    return control.left < box.left - 1 || control.right > box.right + 1 || control.height < 44
  }).map(field => field.innerText))
  assert.deepEqual(overflow, [])
  const time = row.locator('input[type=time]')
  assert.ok((await time.boundingBox()).width >= 150)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await row.locator('#ct-composer-input').fill('Boarding')
  await time.fill('16:15')
  await row.getByRole('button', { name: 'Add pinned plan' }).press('Enter')
  await page.getByRole('button', { name: 'Remove Boarding' }).press('Enter')
  assert.equal(await page.getByRole('button', { name: 'Remove Boarding' }).count(), 0)
}

async function checkEnlargedProgress(page) {
  const counter = page.locator('.ct-progress-count')
  assert.match(await counter.innerText(), /Transport[\s\S]*2 of 6/i)
  const fits = await counter.evaluate(el => {
    const title = el.querySelector('b')
    const back = document.querySelector('.ct-back')
    const scaled = [el, title, back].map(node => [node, parseFloat(getComputedStyle(node).fontSize) * 1.5])
    for (const [node, size] of scaled) node.style.fontSize = size + 'px'
    const textBox = node => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return range.getBoundingClientRect()
    }
    const boxes = [back.getBoundingClientRect(), textBox(title), textBox(el.lastChild)]
    const bounded = boxes.every(box => box.width > 0 && box.left >= 0 && box.right <= innerWidth)
    const apart = boxes.every((a, i) => boxes.slice(i + 1).every(b =>
      a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top))
    for (const [node] of scaled) node.style.removeProperty('font-size')
    return bounded && apart
  })
  assert.ok(fits, 'Back, title and complete step count must fit at 150% text size')
}

async function run(page, url, guided, theme, width) {
  const fixture = url + '?surface=create&step=how&theme=' + theme
  // Each navigation starts a fresh fixture, including builds that save drafts.
  await page.addInitScript(() => localStorage.removeItem('yf.createDraft.v1'))
  await checkPlannerLayout(page, fixture, guided, width)
  await page.goto(fixture + '&template=goa-weekend')
  const choose = key => page.locator('.ct-mode[data-choice="' + key + '"]').press('Enter')
  await choose('train')
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.locator('.trip-starter.gcf').count(), guided ? 1 : 0)
  const fare = page.locator('#ct-train-estimate')
  const toggle = page.getByRole('switch', { name: 'Local or suburban fares' })
  // Panaji → Palolem → Gokarna. 1.25 × (57.481 + 60.074) rounds to 147 km.
  await fare.filter({ hasText: '≈₹235' }).waitFor()
  assert.match(await fare.innerText(), /Standard fare[\s\S]+147 km × ₹1\.6\/km/)
  if (guided && width === 320) await checkEnlargedProgress(page)
  await checkChoices(page)
  await toggle.press('Space')
  assert.ok(await toggle.isChecked())
  assert.match(await fare.innerText(), /Local fare[\s\S]+≈₹66[\s\S]+147 km × ₹0\.45\/km/)
  await checkTicket(page, guided)
  if (!guided) await checkBill(page)
  if (guided && width === 320) await checkReview(page)
  await choose('mixed')
  assert.equal(await toggle.count(), 0)
  const answers = page.locator('.transport-answer-pair')
  if (guided && width === 320) {
    await page.locator('.ct-next').press('Enter')
    await page.waitForFunction(() => document.activeElement === document.querySelector('.transport-answer-pair button'))
  }
  await answers.locator('button').last().press('Space')
  assert.equal(await answers.locator('button').last().getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.gcf-vehicle:visible').count(), 0)
  await checkChoices(page)
  await choose('train')
  assert.ok(!await toggle.isChecked())
  assert.match(await fare.innerText(), /Standard fare/)
  if (width === 320) {
    await page.goto(fixture)
    await choose('train')
    assert.match(await fare.innerText(), /Add two mapped places/)
    assert.equal(await fare.locator('b').count(), 0)
    await page.locator('.ct-local-fares').tap()
    assert.ok(await toggle.isChecked())
    assert.match(await fare.innerText(), /₹0\.45\/km/)
  }
}

const browser = await chromium.launch({ executablePath: process.env.VERIFY_BROWSER })
try {
  for (const [width, height, theme] of [
    [320, 568, 'dark'], [390, 844, 'light'], [720, 810, 'dark'], [721, 810, 'light'],
    [1024, 810, 'dark'], [1250, 886, 'light'], [1280, 900, 'light'], [1440, 900, 'dark'],
  ]) {
    for (const [mode, url] of variants) {
      const page = await browser.newPage({
        viewport: { width, height }, hasTouch: width <= 721,
        reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference',
      })
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.route('**/*', route => route.request().method() === 'GET' &&
        new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort())
      await run(page, url, mode === 'guided', theme, width)
      assert.deepEqual(errors, [])
      console.log(width, theme, mode, 'passed')
      await page.close()
    }
  }
} finally {
  await browser.close()
}
