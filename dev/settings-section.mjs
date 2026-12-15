// The phone menu replaces the panel. On larger screens both stay in view.
export async function openSettingsSection(page, key) {
  const section = page.locator('#tset-' + key)
  const nav = page.locator('.tset-nav')
  await page.locator('.tset-grid').waitFor()
  if (await section.isVisible()) return
  if (!await nav.isVisible()) await page.getByRole('link', { name: 'All settings' }).click()
  await nav.locator(`[href="#tset-${key}"]`).click()
  await section.waitFor()
}
