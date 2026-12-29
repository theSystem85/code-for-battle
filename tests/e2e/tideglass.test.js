import { readAsset } from '../../scripts/saveAsset.mjs'
import { test, expect } from '@playwright/test'
import { chapters } from '../../src/missions/tideglass.js'

async function open(page) {
  page.setDefaultTimeout(9000)
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=23&size=64&tutorial=0')
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 90000 })
  await menu(page)
}

async function menu(page) {
  const expand = page.getByRole('button', { name: 'Expand sidebar' })
  if (await expand.isVisible()) await expand.click()
  if (await page.locator('#mobileSidebarMenuBtn').isVisible()) await page.click('#mobileSidebarMenuBtn')
  if (await page.getAttribute('#saveLoadToggle', 'aria-expanded') !== 'true') await page.click('#saveLoadToggle', { timeout: 8000 })
  await page.click('#tideglassOpen')
  await expect(page.locator('.chapters button')).toHaveCount(10)
}

async function point(page, x, y) {
  return page.evaluate(([x, y]) => ({
    x: x * 32 + 16 - window.gameState.scrollOffset.x, y: y * 32 + 16 - window.gameState.scrollOffset.y
  }), [x, y])
}

async function tile(page, x, y) {
  await page.locator('#gameCanvas').click({ position: await point(page, x, y) })
}

async function build(page, type, count = 1) {
  const button = page.locator('#buildingsTabContent [data-building-type="' + type + '"]')
  if (!await button.isVisible()) await page.click('[data-tab="buildings"]')
  const targetPosition = type === 'technologyResearchCenter' ? await point(page, 22, 26) : await point(page, count === 3 ? 26 : 31, 35)
  await button.click({ position: { x: 25, y: 12 } })
  await page.waitForFunction(type => window.gameState.buildingPlacementMode || document.querySelector('[data-building-type="' + type + '"]').classList.contains('ready-for-placement'), type, { timeout: 20000 })
  if (!await page.evaluate(() => window.gameState.buildingPlacementMode)) await button.click()
  await page.locator('#gameCanvas').click({ position: targetPosition })
  await page.waitForFunction(([type, count]) => window.gameState.buildings.filter(b => b.type === type && b.constructionFinished !== false).length >= count, [type, count], { timeout: 25000 })
}

async function produce(page, type) {
  const button = page.locator('#unitsTabContent [data-unit-type="' + type + '"]')
  if (!await button.isVisible()) await page.click('[data-tab="units"]')
  await button.click({ position: { x: 20, y: 12 } })
  await page.waitForFunction(type => window.gameState.units.some(u => u.type === type), type, { timeout: 20000 })
}

async function repair(page, type) {
  await page.click('#repairBtn')
  const { x, y } = await page.evaluate(type => window.gameState.buildings.find(b => b.type === type), type)
  await tile(page, x + 1, y + 1)
  await page.waitForFunction(type => window.gameState.buildings.some(b => b.type === type && b.health === b.maxHealth), type, { timeout: 20000 })
  await page.keyboard.press('Escape')
}

test('[E99981] Tideglass plays from the quay to the final return @slow', async({ page }) => {
  test.setTimeout(300000)
  await open(page)
  await expect(page.locator('.chapters button:disabled')).toHaveCount(9)
  await page.locator('.chapters button').first().click()
  const panel = page.locator('#tideglass')
  for (const [i, chapter] of chapters.entries()) {
    await test.step(chapter.title, async() => {
      await expect(panel.locator('h2')).toHaveText(chapter.title, { timeout: 45000 })
      await expect(panel).toContainText('Find & play')
      await panel.getByText('Find & play').click()
      await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 45000 })
      expect(await page.evaluate(() => [window.gameState.playerCount, window.gameState.gameOver, window.gameState.mapSeed])).toEqual([1, false, chapter.id])
      await page.locator('#speedMultiplier').press('End')
      await page.waitForFunction(() => !window.gameState.smoothScroll?.active, null, { timeout: 5000 })
      if (i === 0 || i === 6) {
        await tile(page, 32, 34)
        await tile(page, i ? 44 : 37, 34)
        await page.waitForFunction(x => window.gameState.units[0].tileX >= x, i ? 42 : 35, { timeout: 15000 })
      }
      if (i === 1) await build(page, 'powerPlant')
      if (i === 2) { await build(page, 'oreRefinery'); await produce(page, 'harvester') }
      if (i === 3) await repair(page, 'powerPlant')
      if (i === 4) { await build(page, 'gasStation'); await produce(page, 'tankerTruck') }
      if (i === 5) { await build(page, 'hospital'); await produce(page, 'ambulance') }
      if (i === 7) { await build(page, 'powerPlant', 2); await build(page, 'powerPlant', 3) }
      if (i === 8) await build(page, 'technologyResearchCenter')
      if (i === 9) { await repair(page, 'civilianReceiverStation'); await build(page, 'powerPlant', 3); await produce(page, 'harvester') }
      await page.click('#tideglassDock')
      await expect(panel).toContainText(chapter.update)
      if (i < 9) await panel.getByText(/^Next/).click()
    })
  }
  await panel.getByText('Chapters').click()
  await expect(panel.locator('button:disabled')).toHaveCount(0)
})

test('[E99982] Tideglass mobile chapter picker and restart', async({ browser }) => {
  test.setTimeout(120000)
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await open(page)
  const panel = page.locator('#tideglass')
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await panel.locator('.chapters button').first().tap()
  const restart = await panel.getByText('Restart').elementHandle({ timeout: 45000 })
  await restart.tap()
  await page.waitForFunction(button => !button.isConnected, restart)
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 45000 })
  await panel.getByText('Find & play').tap({ timeout: 45000 })
  await page.locator('#tideglassDock').tap()
  await expect(panel).toContainText('Move the ambulance')
  await page.close()
})

test('[E99983] named campaign saves resume and completed chapters stay unlocked on reload @slow', async({ page }) => {
  await open(page)
  const panel = page.locator('#tideglass')
  await panel.locator('.chapters button').first().click()
  await panel.getByText('Find & play').click({ timeout: 45000 })
  await page.waitForFunction(() => !window.gameState.smoothScroll?.active)
  await tile(page, 32, 34)
  await tile(page, 37, 34)
  await page.waitForFunction(() => window.gameState.units[0].tileX >= 35)
  await page.fill('#saveLabelInput', 'Tideglass logbook')
  await page.click('#saveGameBtn')
  const row = page.locator('.save-game-label-button').filter({ hasText: 'Tideglass logbook' })
  await expect(row).toBeVisible()
  await page.click('#tideglassDock')
  await panel.getByText(/^Next/).click()
  await expect(panel.locator('h2')).toHaveText('Lamp Street', { timeout: 45000 })
  await page.reload()
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 45000 })
  if (await panel.isVisible()) await panel.getByText('Back to map').click()
  await menu(page)
  await expect(panel.locator('button:disabled')).toHaveCount(8)
  await panel.getByText('Close', { exact: true }).click()
  await row.click()
  await expect(panel).toContainText(chapters[0].update, { timeout: 45000 })
})

test('[E99984] imports a CFBZ chapter then returns to the legacy JSON world @slow', async({ page }) => {
  await open(page)
  const panel = page.locator('#tideglass')
  await panel.getByText('Close', { exact: true }).click()
  const input = page.locator('#importSaveInput')
  await input.setInputFiles('src/missions/tideglass-01.cfbz')
  await expect(panel.locator('h2')).toHaveText(chapters[0].title, { timeout: 45000 })
  await panel.getByText('Back to map').click()
  const legacy = readAsset('src/missions/mission_01.cfbz')
  await input.setInputFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: legacy })
  await expect(page.locator('#tideglassDock')).toBeHidden({ timeout: 45000 })
  expect(await page.evaluate(() => [window.gameState.mapSeed, window.gameState.playerCount])).toEqual(['Mission_01', 2])
})
