import { expect, test } from '@playwright/test'

for (const width of [320, 390, 768, 1024, 1440, 1920]) {
  test(`dashboard, issue table and board fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('See what moves engineering work forward.')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.getByRole('link', { name: 'Explore the demo' }).click()
    await expect(page).toHaveURL(/\/demo$/)
    for (const [route, title] of [['/demo', 'Engineering overview'], ['/demo/backlog', 'Backlog'], ['/demo/board', 'Delivery board']]) {
      await page.goto(route)
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    await page.getByRole('combobox', { name: 'Board stage' }).selectOption('Blocked')
    await expect(page.getByRole('button', { name: /PLAT-142/ }).first()).toBeVisible()
  })
}

test('mobile navigation, search, issue detail and theme work together', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Open navigation' }).tap()
  await page.getByRole('dialog').getByRole('link', { name: 'Backlog' }).tap()
  await page.getByRole('button', { name: 'Global search' }).tap()
  await page.getByRole('textbox', { name: 'Search workspace' }).fill('PLAT-142')
  await page.getByRole('dialog').getByRole('button', { name: /settlement retry/i }).tap()
  await expect(page.getByRole('dialog').getByRole('heading', { name: /settlement retry/i })).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Verification', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('checkbox').first()).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto('/demo/settings')
  await page.getByRole('button', { name: 'Dark', exact: true }).tap()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await context.close()
})

test('keyboard search and repository filters retain focus and navigation context', async ({ page }) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Global search' }).focus()
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('textbox', { name: 'Search workspace' })).toBeFocused()
  await page.keyboard.press('Escape')
  await page.getByRole('combobox', { name: 'Repository', exact: true }).selectOption('platform-api')
  await page.getByRole('navigation').getByRole('link', { name: 'Backlog', exact: true }).click()
  await expect(page).toHaveURL(/repo=platform-api/)
  await expect(page.getByRole('cell', { name: 'risk-engine', exact: true })).toHaveCount(0)
})

test('signed-out workspace routes present the product page instead of demo records', async ({ page }) => {
  for (const route of ['/workspace', '/backlog', '/integrations']) {
    await page.goto(route)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('See what moves engineering work forward.')
    await expect(page.getByText('Northstar Engineering')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Explore the demo' })).toHaveAttribute('href', '/demo')
  }
})
