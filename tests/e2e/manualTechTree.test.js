import { expect, test } from '@playwright/test'

test('[E00323] opens the generated Manual tech tree with real production artwork and prerequisites', async({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true }))
  })
  await page.goto('/?seed=41&size=64&players=2&oreFields=8')
  await page.locator('#loadingScreen').waitFor({ state: 'hidden', timeout: 90000 })

  const buttons = await page.locator('.production-button[data-unit-type], .production-button[data-building-type]').evaluateAll(elements =>
    elements.map(button => ({
      id: button.dataset.unitType || button.dataset.buildingType,
      kind: button.dataset.unitType ? 'unit' : 'building',
      artwork: '/' + button.querySelector('img').dataset.src
    })))
  expect(buttons.length).toBeGreaterThan(40)

  await page.locator('#userDocsBtn').click()
  const manual = page.frameLocator('#userDocsFrame')
  await manual.getByRole('link', { name: 'Tech Tree', exact: true }).click()
  const tree = manual.locator('#tech-tree')
  await expect(tree.getByRole('heading', { name: '4. Tech Tree' })).toBeVisible()
  const rows = tree.locator('[data-tech-unit], [data-tech-building]')
  await expect(rows).toHaveCount(buttons.length)
  expect(await rows.evaluateAll(elements =>
    elements.map(row => ({
      id: row.dataset.techUnit || row.dataset.techBuilding,
      kind: row.dataset.techUnit ? 'unit' : 'building',
      artwork: row.querySelector(':scope > .tech-node img').getAttribute('src')
    })).sort((a, b) => a.id.localeCompare(b.id)))).toEqual(buttons.sort((a, b) => a.id.localeCompare(b.id)))

  const lab = tree.locator('[data-tech-building="technologyResearchCenter"]')
  await expect(lab.locator('.tech-prerequisites')).toContainText(/Radar Station\s*AND\s*Command Center/)
  await lab.getByRole('link', { name: 'Command Center', exact: true }).first().click()
  await expect(manual.locator(':target')).toHaveAttribute('id', 'tech-item-commandCenter')
  const plane = tree.locator('[data-tech-building="planeFactory"]')
  await expect(plane.locator('.tech-or').first()).toContainText(/Helipad\s*OR\s*Airstrip/)
  await expect(tree.locator('[data-tech-unit="f35"] .tech-edge-note')).toContainText('Operational producer: Plane Factory')
  const shipyard = tree.locator('[data-tech-building="shipyard"]')
  await expect(shipyard.locator('.tech-prerequisites > a[href="#tech-item-vehicleFactory"]')).toHaveCount(1)
  const rocket = tree.locator('[data-tech-unit="rocketTank"] > .tech-node img')
  await rocket.scrollIntoViewIfNeeded()
  await expect.poll(() => rocket.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true)

  await page.setViewportSize({ width: 390, height: 844 })
  await plane.scrollIntoViewIfNeeded()
  const sizes = await plane.evaluate(row => ({
    row: row.scrollWidth,
    tree: row.closest('.tech-tree').clientWidth,
    viewport: document.documentElement.clientWidth
  }))
  expect(sizes.row).toBeLessThanOrEqual(sizes.tree)
  expect(sizes.tree).toBeLessThanOrEqual(sizes.viewport)
})
