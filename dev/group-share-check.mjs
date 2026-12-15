// Run against dev/overview-fixture.html. All changes stay in synthetic browser contexts.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.env.OVERVIEW_FIXTURE_URL ?? 'http://127.0.0.1:5178/dev/overview-fixture.html'
const browser = await chromium.launch({ executablePath: process.env.VERIFY_BROWSER })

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

async function focused(locator) {
  await locator.evaluate(el => new Promise((resolve, reject) => {
    const start = performance.now()
    function check() {
      if (document.activeElement === el) resolve()
      else if (performance.now() - start > 2000) reject(new Error('Lost focus at ' + el.outerHTML.slice(0, 150)))
      else requestAnimationFrame(check)
    }
    check()
  }))
}

async function checkGroup(page, theme, width) {
  const group = url + '?tab=group&theme=' + theme + '&ballot='
  const card = page.locator('.gin-decision')
  const status = card.locator('.gin-ballot output')
  const first = card.getByRole('radio', { name: 'Palolem' })
  const second = card.getByRole('radio', { name: 'Colva' })
  const submit = card.locator('.gin-ballot .btn-primary')
  const tally = () => card.locator('.gin-option-pct').allTextContents()
  if (width === 390) {
    // Open immediately. A timer for an initially closed section used to
    // remove the buttons even though the disclosure said it was open.
    await page.goto(group + 'voted')
    await card.getByRole('button', { name: 'Details & resolve', exact: true }).click()
    const resolve = card.getByRole('button', { name: 'Resolve: Palolem', exact: true })
    await resolve.waitFor()
    await resolve.evaluate(async el => {
      const clip = el.closest('.day-body-clip')
      await Promise.all(clip.getAnimations({ subtree: true }).map(animation => animation.finished))
    })
    assert.ok(await resolve.isVisible())
  }
  await page.goto(group + 'voted')
  await first.waitFor()
  await page.evaluate(() => document.fonts.ready)
  assert.ok(await first.isChecked())
  assert.match(await status.innerText(), /Your vote · Palolem/)
  assert.equal(await submit.count(), 0)
  await first.press('ArrowDown')
  assert.ok(await second.isChecked())
  assert.match(await status.innerText(), /Your vote · Palolem\s+Not sent · Colva/)
  assert.deepEqual(await tally(), ['100%', '0%'])
  assert.equal(await submit.innerText(), 'Change vote')
  await checkFit(card, '.gin-foot button, .gin-option')
  assert.ok(await card.locator('.gin-option-label').evaluateAll(labels =>
    labels.every(label => label.scrollWidth <= label.clientWidth + 1)))
  await card.getByRole('button', { name: 'Cancel' }).press('Enter')
  await focused(first)
  assert.ok(await first.isChecked())
  await second.press('Space')
  await submit.press('Enter')
  assert.match(await status.innerText(), /Sending · Colva/)
  assert.ok(await submit.isDisabled() && await first.isDisabled())
  assert.deepEqual(await tally(), ['100%', '0%'])
  await status.filter({ hasText: 'Your vote · Colva' }).waitFor()
  await focused(second)
  assert.deepEqual(await tally(), ['50%', '50%'])
  if (width === 320) {
    await page.goto(group + 'retry')
    await second.press('Space')
    assert.equal(await submit.innerText(), 'Send vote')
    await submit.press('Enter')
    await submit.filter({ hasText: 'Try again' }).waitFor()
    assert.deepEqual(await tally(), ['100%', '0%'])
    assert.match(await status.innerText(), /Could not confirm · Colva/)
    assert.ok(await second.isChecked())
    await submit.press('Space')
    const details = card.getByRole('button', { name: 'Details & resolve', exact: true })
    await details.focus()
    await status.filter({ hasText: 'Your vote · Colva' }).waitFor()
    await focused(details)
    await page.goto(group + 'locked')
    await first.waitFor()
    assert.ok(await first.isDisabled() && await second.isDisabled())
    assert.equal(await status.count(), 0)
    assert.match(await card.innerText(), /Closed/i)
    await page.goto(group + 'voted&role=viewer')
    await first.waitFor()
    assert.ok(await first.isDisabled() && await second.isDisabled())
    assert.equal(await status.count(), 0)
    assert.equal(await card.locator('.btn-primary').count(), 0)
  }
}

async function checkShare(page, theme, width) {
  const share = url + '?tab=share&theme=' + theme + '&invite='
  const field = page.locator('.shr-invite-field')
  const roles = field.getByRole('group', { name: 'Joins as' })
  const editor = roles.getByRole('button', { name: 'Editor', exact: true })
  const viewer = roles.getByRole('button', { name: 'Viewer', exact: true })
  const code = page.locator('.shr-join-code')
  const dialog = page.getByRole('dialog')
  const hint = field.locator('.shr-role [role=status]')
  await page.goto(share + 'viewer')
  await viewer.waitFor()
  await page.evaluate(() => document.fonts.ready)
  const original = await code.innerText()
  assert.equal(await viewer.getAttribute('aria-pressed'), 'true')
  assert.ok(await viewer.locator('svg').isVisible())
  assert.ok(!await editor.locator('svg').isVisible())
  assert.match(await hint.innerText(), /Viewers.*replace/)
  await checkFit(field, 'button')
  assert.ok(await code.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await editor.press('Enter')
  await dialog.waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await focused(editor)
  assert.equal(await code.innerText(), original)
  await editor.press('Space')
  await focused(dialog.getByRole('button', { name: 'Cancel' }))
  await dialog.getByRole('button', { name: 'Make new link' }).press('Enter')
  await hint.filter({ hasText: 'Updating access to Editor' }).waitFor()
  assert.equal(await viewer.getAttribute('aria-pressed'), 'true')
  assert.ok(await editor.isDisabled() && await viewer.isDisabled())
  assert.equal(await page.locator('.shr-invite-link[inert], .shr-share-buttons[inert], .shr-join-tile[inert]').count(), 3)
  await viewer.press('Enter')
  await roles.locator('[aria-pressed=true][data-pill-key=editor]').waitFor()
  const rotated = await code.innerText()
  assert.notEqual(rotated, original)
  assert.match(await hint.innerText(), /Editors.*keep/)
  await viewer.press('Space')
  await roles.locator('[aria-pressed=true][data-pill-key=viewer]').waitFor()
  assert.equal(await code.innerText(), rotated)
  assert.equal(await field.locator('[inert]').count(), 0)
  if (width === 320) {
    await field.getByRole('button', { name: 'Reset link' }).press('Enter')
    await focused(dialog.getByRole('button', { name: 'Cancel' }))
    await dialog.getByRole('button', { name: 'Reset link' }).press('Space')
    await hint.filter({ hasText: 'Replacing' }).waitFor()
    await hint.filter({ hasText: 'Viewers' }).waitFor()
    assert.notEqual(await code.innerText(), rotated)
    await page.goto(share + 'editor&role=viewer')
    await field.locator('.shr-role-value').waitFor()
    assert.equal(await page.locator('.shr-member-action').count(), 0)
    assert.equal(await roles.count(), 0)
    assert.equal(await field.locator('.shr-reset-link').count(), 0)
    assert.match(await hint.innerText(), /Only the owner/)
    await page.goto(share + 'unknown')
    await editor.press('Enter')
    await focused(dialog.getByRole('button', { name: 'Cancel' }))
    await dialog.getByRole('button', { name: 'Make new link' }).press('Enter')
    await field.getByText('We could not confirm the link.').waitFor()
    assert.equal(await roles.count(), 0)
    assert.equal(await field.locator('.shr-invite-link, .shr-share-buttons').count(), 0)
    assert.equal(await page.locator('.shr-join-tile').count(), 0)
    await field.getByRole('button', { name: 'Try again' }).press('Enter')
    await editor.waitFor()
    assert.equal(await editor.getAttribute('aria-pressed'), 'true')
    assert.notEqual(await code.innerText(), original)
    assert.equal(await field.locator('[inert]').count(), 0)
  }
}

async function checkMemberRoles(page, theme) {
  await page.goto(url + '?tab=share&invite=editor&theme=' + theme)
  const members = page.locator('.shr-members')
  const edit = members.locator('.shr-member-action').first()
  const dialog = page.getByRole('dialog', { name: 'Change role' })
  const code = page.locator('.shr-join-code')
  const question = page.getByRole('combobox', { name: 'Question for WhatsApp or email' })
  await question.waitFor()
  assert.equal(await page.locator('#share-panel-plan select').count(), 0)
  await question.press('Enter')
  await question.press('ArrowDown')
  await question.press('Enter')
  assert.match(await question.innerText(), /Which beach/)
  assert.equal(await members.locator('.shr-member-action').count(), 2)
  await checkFit(members, '.shr-member-action')
  const before = await code.innerText()
  await edit.press('Enter')
  await focused(dialog.getByRole('button', { name: /^Editor/ }))
  assert.ok(await dialog.getByRole('button', { name: 'Save role' }).isDisabled())
  await dialog.getByRole('button', { name: /^Viewer/ }).click()
  await checkFit(dialog, '.shr-role-choice, .shr-role-actions button')
  await dialog.getByText(/Reducing access/).waitFor()
  await page.keyboard.press('Escape')
  await focused(edit)
  assert.equal(await edit.innerText(), 'Editor')
  assert.equal(await code.innerText(), before)
  await edit.click()
  await dialog.getByRole('button', { name: /^Commenter/ }).click()
  await dialog.getByRole('button', { name: 'Save and replace link' }).click()
  assert.ok(await edit.isDisabled())
  assert.equal(await edit.innerText(), 'Editor')
  await edit.filter({ hasText: 'Commenter' }).waitFor()
  await code.filter({ hasNotText: before }).waitFor()
  await checkFit(members, '.shr-member-action')
  assert.equal(await question.innerText(), 'Send the invite only')
  const replaced = await code.innerText()
  await edit.click()
  await dialog.getByRole('button', { name: /^Editor/ }).click()
  await dialog.getByRole('button', { name: 'Save role' }).click()
  await edit.filter({ hasText: 'Editor' }).waitFor()
  assert.equal(await code.innerText(), replaced)
}

async function checkSharingJourney(page) {
  await page.goto(url + '?tab=share&invite=viewer')
  const copy = page.getByRole('button', { name: 'Copy link', exact: true })
  await copy.waitFor()
  // The fixture never writes an actual invitation to the machine clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async () => { throw new Error('Clipboard blocked') },
    } })
  })
  await copy.click()
  await page.getByText('Could not copy.', { exact: false }).waitFor()
  assert.equal(await copy.innerText(), 'Copy link')
  await page.evaluate(() => {
    navigator.clipboard.writeText = async text => { window.fixtureCopy = text }
  })
  await copy.click()
  await page.getByText('Copied to clipboard', { exact: true }).waitFor()
  const code = await page.locator('.shr-join-code').innerText()
  assert.equal(await page.evaluate(() => window.fixtureCopy), new URL('/join/' + code, url).href)
  await page.getByRole('button', { name: 'Show QR' }).click()
  await page.getByAltText('QR code for the invite link').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })

  await page.locator('#share-tab-publish').click()
  await page.getByRole('button', { name: 'More details' }).click()
  const tagline = page.locator('#pub-more-details input').first()
  await tagline.fill('A quiet week by the sea')
  await page.setViewportSize({ width: 1100, height: 850 })
  await page.locator('.shr-columns').waitFor()
  assert.equal(await tagline.inputValue(), 'A quiet week by the sea')
  await page.setViewportSize({ width: 390, height: 850 })
  await page.locator('#share-tab-record').waitFor()
  assert.equal(await tagline.inputValue(), 'A quiet week by the sea')
  await page.locator('#share-tab-record').click()
  await page.getByText('Create snapshot link', { exact: true }).click()
  const link = await page.locator('.shr-snapshot-url').innerText()
  assert.equal(new URL(link).origin, new URL(url).origin)
  assert.match(new URL(link).hash, /^#\/share\/yf1_/)
  await page.goto(link)
  await page.locator('.snapshot-preview').waitFor()
  await page.locator('.snapshot-days summary').first().press('Enter')
  await page.locator('.snapshot-days ol li').first().waitFor()
  await page.locator('.snapshot-privacy summary').press('Space')
  await page.locator('.snapshot-privacy details[open] p').first().waitFor()
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 820 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  // A second snapshot must never display the previous itinerary or retry its import.
  await page.goto(new URL('/#/share/yf1_bad-link', url).href)
  await page.getByText('This snapshot didn’t load').waitFor()
  assert.equal(await page.locator('.snapshot-preview').count(), 0)
}

try {
  for (const [width, theme] of [[320, 'dark'], [390, 'light'], [1024, 'dark'], [1280, 'light']]) {
    const page = await browser.newPage({
      viewport: { width, height: 810 }, hasTouch: width <= 720,
      reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference',
    })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(30000)
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin &&
      route.request().method() === 'GET' ? route.continue() : route.abort())
    await checkGroup(page, theme, width)
    console.log(width, theme, 'Group passed')
    await checkShare(page, theme, width)
    await checkMemberRoles(page, theme)
    if (width === 390) await checkSharingJourney(page)
    assert.deepEqual(errors, [])
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    console.log(width, theme, 'Share passed')
    await page.close()
  }
} finally {
  await browser.close()
}
