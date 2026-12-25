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
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${route} at ${width}px`).toBeLessThanOrEqual(width)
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

test('Wayline pilot keeps filters, density and detail keyboard navigation in dark mode', async ({ page }) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Switch to dark theme' }).click()
  const pilot = page.locator('[data-product="relay"]')
  await expect(pilot).toHaveAttribute('data-mode', 'dark')
  await page.getByRole('combobox', { name: 'Date range' }).selectOption('7')
  await expect(page.getByRole('button', { name: /Merged pull requests.*last 7 days/ })).toBeVisible()
  await page.getByRole('button', { name: /^Open issues/ }).click()

  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('Blocked')
  await page.getByRole('combobox', { name: 'Priority', exact: true }).selectOption('Critical')
  await page.getByRole('button', { name: 'Compact' }).click()
  await expect(page.getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'true')
  expect(new URL(page.url()).searchParams.get('stage')).toBe('Blocked')
  const results = page.getByRole('region', { name: 'Backlog results' })
  await expect(results.getByRole('table', { name: 'Backlog work items' }).getByRole('row')).toHaveCount(2)
  const issue = results.getByRole('button', { name: /PLAT-142/ })
  await issue.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog').getByRole('heading', { name: /settlement retry/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(issue).toBeFocused()

  await page.getByRole('navigation').getByRole('link', { name: 'Pull requests' }).click()
  await expect(pilot).toHaveCount(0)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('agent activity explains missing attribution without filling the timeline', async ({ page }) => {
  await page.goto('/demo/agents?repo=client-portal')
  await expect(page.getByText('No attributed work in this view')).toBeVisible()
  await expect(page.getByText(/apply agent:dot or agent:codex.*Sync now in Integrations/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Agent activity timeline' })).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Repository', exact: true }).selectOption('')
  await expect(page.getByRole('heading', { name: 'Agent activity timeline' })).toBeVisible()
  await expect(page.getByRole('button', { name: /RISK-87.*Explicit demo agent assignment/ })).toBeVisible()
})

test('signed-out workspace routes present the product page instead of demo records', async ({ page }) => {
  for (const route of ['/workspace', '/backlog', '/agents', '/integrations']) {
    await page.goto(route)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('See what moves engineering work forward.')
    await expect(page.getByText('Northstar Engineering')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Explore the demo' })).toHaveAttribute('href', '/demo')
  }
})
