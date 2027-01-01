import { test, expect } from '@playwright/test'

async function open(page) {
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=11&size=64&players=1&tutorial=0')
  await page.locator('#loadingScreen').waitFor({ state: 'hidden', timeout: 90000 })
  await page.locator('#automationFilesToggle').click()
  await page.getByRole('button', { name: 'CFBL State-Machine Explorer' }).click()
  return page.getByRole('dialog', { name: 'State-Machine Explorer' })
}

test('[E98261] drills into a reservation routine and returns through history and parent links', { tag: '@slow' }, async({ page }, info) => {
  const panel = await open(page)
  await expect(panel.locator('code')).toContainText('evaluateOrdinaryBlueprintReservation')
  await panel.screenshot({ path: info.outputPath('explorer.png') })
  await panel.getByText('At least 10,000 sim ms', { exact: false }).click()
  await expect(panel.locator('.selection')).toContainText('Blocked time → Timed out')
  await panel.locator('.drill').first().click()
  await expect(panel.locator('code')).toContainText('retryOrdinaryBlueprintReservation')
  await panel.getByText('← Back').click()
  await expect(panel.locator('.crumbs')).toContainText('Blocked reservation')
  await panel.getByText('Forward →').click()
  await panel.getByText('↑ Parent').click()
  await panel.locator('.crumbs button').click()
  await panel.locator('.graph').getByText('Reservation creation').click()
  await panel.locator('.drill').click()
  await expect(panel.locator('code')).toContainText('overlapsBlueprintFootprint')
})

test('[E98262] finds unmapped workflows, refreshes the snapshot and disposes the dialog on Escape', { tag: '@slow' }, async({ page }) => {
  const panel = await open(page)
  await panel.getByRole('searchbox').fill('economy')
  await panel.getByText('Economy and resources').click()
  await expect(panel.locator('.graph')).toContainText('Missing mapping')
  await expect(panel.locator('code')).toBeEmpty()
  await panel.getByText('Refresh snapshot').click()
  await expect(panel.getByRole('status')).toContainText('0 owned')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await page.getByRole('button', { name: 'CFBL State-Machine Explorer' }).click()
  await expect(panel.getByRole('searchbox')).toHaveValue('')
  await panel.getByText('Close', { exact: true }).click()
  await expect(panel).toHaveCount(0)
})
