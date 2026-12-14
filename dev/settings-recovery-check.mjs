// Only the synthetic fixture installs this transport. Block external requests
// and exercise the same queue, receipt, controls and recovery as the app.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { openSettingsSection } from './settings-section.mjs'

const url = new URL(process.env.OVERVIEW_FIXTURE_URL ?? 'http://127.0.0.1:5178/dev/overview-fixture.html')
const browser = await chromium.launch({ executablePath: process.env.VERIFY_BROWSER })

async function trip(width, height, mode) {
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: width < 720, reducedMotion: width === 320 ? 'reduce' : 'no-preference',
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => new URL(route.request().url()).origin === url.origin && route.request().method() === 'GET'
    ? route.continue() : route.abort())
  const theme = width === 320 || mode === 'viewer' ? 'dark' : 'light'
  const role = mode === 'viewer' ? 'viewer' : 'owner'
  await page.goto(url + '?tab=settings&mode=rental&theme=' + theme + '&settingsSave=' + mode + '&role=' + role)
  const name = page.locator('#tset-name')
  const title = page.locator('.tset-save-title')
  const save = page.locator('.tset-save-btn')
  const discard = page.locator('.tset-discard')
  const tab = name => page.getByRole('tab', { name, exact: true }).first().click()
  const guard = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
  const click = el => width < 720 ? el.tap() : el.press('Enter')
  const clean = async () => {
    await title.waitFor({ state: 'detached' })
    assert.equal(await save.count(), 0)
    assert.equal(await discard.count(), 0)
    assert.equal(await guard(), false)
  }
  const open = key => openSettingsSection(page, key)
  await open('identity')
  await name.waitFor()
  await page.evaluate(() => document.fonts.ready)
  const original = await name.inputValue()
  assert.equal(await guard(), false)
  if (mode === 'viewer') {
    assert.ok(await name.isDisabled())
    assert.equal(await save.count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Show route photos' }).count(), 0)
    assert.match(await page.locator('.ts-savebar-note').innerText(), /Only editors/)
    assert.equal(await discard.count(), 0)
  } else if (mode === 'shared') {
    // The real store receives an updated row while the original form is open.
    const receive = change => page.evaluate(value => window.settingsFixture.receive(value), change)
    const writes = () => page.evaluate(() => window.settingsFixture.writes)
    const crew = page.locator('#ts-crew-custom')
    assert.equal(await crew.inputValue(), '4')
    await receive({ travellers: 5 })
    await page.waitForFunction(() => document.getElementById('ts-crew-custom').value === '5')
    await clean()
    await name.fill('Winter trip')
    assert.equal(await title.innerText(), '1 unsaved change')
    await click(save)
    await clean()
    assert.deepEqual(await writes(), [{ name: 'Winter trip', travellers: 5, base: 2 }])
    await name.fill('My trip')
    await receive({ name: 'Shared trip', travellers: 6 })
    const banner = page.locator('.remote-edit-banner')
    await banner.waitFor()
    assert.ok(await save.isDisabled())
    assert.equal((await writes()).length, 1)
    await click(banner.getByRole('button', { name: 'Keep mine' }))
    assert.equal(await crew.inputValue(), '6')
    assert.equal(await name.inputValue(), 'My trip')
    await click(save)
    await clean()
    assert.deepEqual((await writes())[1], { name: 'My trip', travellers: 6, base: 4 })
    await name.fill('Another draft')
    await receive({ name: 'Shared again' })
    await click(banner.getByRole('button', { name: 'Take theirs' }))
    await clean()
    assert.equal(await name.inputValue(), 'Shared again')
    assert.equal((await writes()).length, 2)
  } else {
    if (mode === 'retry') {
      await open('travel')
      await click(page.locator('.bench-mode-grid').getByRole('button', { name: /Mixed/ }))
      await tab('Budget')
      await page.locator('.bud-page').waitFor()
      assert.equal(await guard(), true)
      await tab('Settings')
      await open('travel')
      assert.equal(await title.innerText(), 'Check your settings')
      assert.ok(await save.isDisabled())
      await click(discard)
      await clean()
      await open('identity')
    }
    await name.fill('Goa in winter')
    await tab('Budget')
    await page.locator('.bud-page').waitFor()
    await tab('Settings')
    await open('identity')
    assert.equal(await name.inputValue(), 'Goa in winter')
    await click(discard)
    assert.equal(await name.inputValue(), original)
    await name.fill('A week in Goa')
    await click(save)
    await save.filter({ hasText: 'Saving…' }).waitFor()
    assert.ok(await save.isDisabled())
    if (mode === 'ok') {
      await name.fill('A newer draft')
      await page.getByText('Trip settings updated', { exact: true }).waitFor()
      assert.equal(await name.inputValue(), 'A newer draft')
      assert.ok(await save.isEnabled())
      await click(discard)
    } else if (mode === 'conflict') {
      await save.filter({ hasText: 'Review edits' }).waitFor()
      assert.equal(await page.getByText('Retry sync', { exact: true }).count(), 0)
      await click(save)
      assert.equal(await page.locator('.offline-banner-summary [role=status]:focus').count(), 1)
      await page.getByRole('button', { name: 'Use shared plan' }).waitFor()
      // Workspace tabs replace the path. Reset from the actual fixture URL.
      await page.goto(url + '?tab=settings&mode=rental&settingsSave=ok')
      await open('identity')
      await name.fill('New sample')
      await click(save)
      await page.getByText('Trip settings updated', { exact: true }).waitFor()
      assert.equal(await page.locator('.offline-recovery-list').count(), 0)
    } else {
      await page.getByText(/Changes are still on this device/).waitFor()
      await save.filter({ hasText: 'Retry sync' }).waitFor()
      assert.equal(await title.innerText(), 'Waiting to sync')
      if (width < 720) {
        const box = await save.boundingBox()
        const toast = await page.locator('.toast.err').boundingBox()
        assert.ok(box.height >= 44 && box.y + box.height <= height && toast.y + toast.height <= box.y)
      }
      if (width !== 320) {
        await tab('Budget')
        await page.locator('.bud-page').waitFor()
        await tab('Settings')
        await open('identity')
        await save.filter({ hasText: 'Retry sync' }).waitFor()
      }
      if (width === 320) {
        await page.context().setOffline(true)
        await page.locator('.tset-sync').filter({ hasText: 'Offline' }).waitFor()
        assert.ok(await save.isDisabled())
        await page.context().setOffline(false)
        await page.locator('.tset-sync').filter({ hasText: 'On this device' }).waitFor()
        await click(save)
        await page.getByText('Trip changes synced', { exact: true }).waitFor()
        assert.equal(await page.locator('.toast.err:not(.leaving)').count(), 0)
      } else if (width === 390) {
        await page.locator('.offline-banner').getByRole('button', { name: 'Retry', exact: true }).click()
      } else {
        await click(save)
      }
      await page.locator('.offline-recovery-list').waitFor({ state: 'detached' })
      await clean()
    }
    if (mode !== 'conflict') {
      assert.equal(await name.inputValue(), 'A week in Goa')
      await clean()
      await tab('Share')
      await tab('Settings')
      await open('identity')
      assert.equal(await name.inputValue(), 'A week in Goa')
    }
  }
  assert.deepEqual(errors, [])
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(width, height, theme, mode, 'passed')
  await page.close()
}

try {
  await trip(320, 568, 'retry')
  await trip(390, 768, 'retry')
  await trip(1280, 720, 'retry')
  await trip(320, 568, 'conflict')
  await trip(390, 768, 'viewer')
  await trip(1280, 720, 'ok')
  await trip(390, 768, 'shared')
  await trip(1280, 720, 'shared')
} finally {
  await browser.close()
}
