import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test('[E00131] ammo tab cycles and a filled silo starts a tank-shell batch', async({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=23&size=64&players=1&tutorial=0')
  await waitForLoadingScreenHidden(page)
  await page.waitForFunction(() => window.gameState?.gameStarted)

  const cycle = await page.evaluate(async() => {
    const { gameState } = await import('/src/gameState.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    gameState.gamePaused = false
    gameState.money = 100000
    const owner = gameState.humanPlayer || 'player1'
    const factory = createBuilding('ammunitionFactory', 8, 8)
    factory.owner = owner
    factory.constructionFinished = true
    const silo = createBuilding('sulfurSilo', 12, 8)
    silo.owner = owner
    silo.constructionFinished = true
    silo.sulfurTnt = 4000
    silo.siloCapacityTnt = 4000
    const depot = createBuilding('ammunitionDepot', 16, 8)
    depot.owner = owner
    depot.constructionFinished = true
    gameState.buildings.push(factory, silo, depot)
    placeBuilding(factory, gameState.mapGrid)
    placeBuilding(silo, gameState.mapGrid)
    placeBuilding(depot, gameState.mapGrid)
    const { initializeNewMatchAmmoEconomy } = await import('/src/game/ammoProduction/simulation.js')
    initializeNewMatchAmmoEconomy(gameState)
    document.querySelector('.tab-button[data-tab="ammo"]')?.classList.remove('disabled')
    return {
      hasAmmoTab: Boolean(document.querySelector('.tab-button[data-tab="ammo"]')),
      hasTankButton: Boolean(document.querySelector('[data-ammo-type="tankShell120"]')),
      sulfurTiles: gameState.mapGrid.flat().filter(tile => tile.sulfur).length
    }
  })

  expect(cycle.hasAmmoTab).toBe(true)
  expect(cycle.hasTankButton).toBe(true)
  expect(cycle.sulfurTiles).toBeGreaterThan(0)

  await page.locator('.tab-button[data-tab="ammo"]').click()
  await expect(page.locator('#ammoTabContent')).toHaveClass(/active/)
  await page.locator('[data-ammo-type="tankShell120"]').click()

  const started = await page.evaluate(() => {
    const owner = window.gameState.humanPlayer || 'player1'
    return window.gameState.ammoEconomy?.owners?.[owner]?.batches?.length || 0
  })
  expect(started).toBeGreaterThan(0)

  await page.screenshot({ path: '/tmp/ammo-production-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: '/tmp/ammo-production-phone.png', fullPage: true })
})
