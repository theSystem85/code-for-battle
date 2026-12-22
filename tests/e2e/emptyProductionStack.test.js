import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

// BUG-0711b674aee74c5fa5ec0b35e17237d6
test('[E09229] either half queues the first civilian unit or power plant and positive stacks retain pause/remove behavior', async({ page }) => {
  await page.goto('/?seed=11&size=32&tutorial=0')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.productionController && window.gameInstance?.gameLoop)
  await waitForLoadingScreenHidden(page)
  await page.evaluate(() => {
    window.gameInstance.gameLoop.stop()
    const gs = window.gameState
    gs.gamePaused = false
    gs.money = 1000000
    gs.playerPowerSupply = 1000
    for (const [type, x] of [['vehicleFactory', 8], ['oreRefinery', 12]]) {
      if (!gs.buildings.some(b => b.type === type && b.owner === gs.humanPlayer)) {
        gs.buildings.push({ id: 'stack-test-' + type, type, owner: gs.humanPlayer, x, y: 8, width: 3, height: 3, health: 500, maxHealth: 500 })
      }
    }
    gs.availableUnitTypes.add('harvester')
    gs.availableBuildingTypes.add('powerPlant')
    document.querySelectorAll('[data-unit-type="harvester"], [data-building-type="powerPlant"]').forEach(button => {
      button.classList.add('unlocked')
      button.classList.remove('disabled')
    })
  })

  for (const [selector, tab] of [['.production-button[data-unit-type="harvester"]', 'units'], ['.production-button[data-building-type="powerPlant"]', 'buildings']]) {
    const closeTooltip = page.locator('#productionTooltip[aria-hidden="false"] .money-tooltip__close')
    if (await closeTooltip.isVisible()) await closeTooltip.click()
    await page.locator('.tab-button[data-tab="' + tab + '"]').click()
    const button = page.locator(selector)
    await button.evaluate(element => {
      element.closest('.tab-content')?.classList.add('active')
      element.style.display = 'block'
    })
    await button.scrollIntoViewIfNeeded()
    await expect(button).toBeVisible()
    const box = await button.boundingBox()
    const upper = { x: box.width / 2, y: box.height * 0.2 }
    const lower = { x: box.width / 2, y: box.height * 0.8 }
    const counter = button.locator('.batch-counter')
    const getCount = () => button.evaluate(async(element) => {
      const { productionQueue } = await import('/src/productionQueue.js')
      const items = element.hasAttribute('data-unit-type') ? productionQueue.getUnitLane(element).unitItems : productionQueue.buildingItems
      return items.filter(item => item.button === element).length
    })

    expect(await getCount()).toBe(0)
    await button.click({ position: lower })
    await expect.poll(getCount).toBe(1)
    await button.click({ position: upper })
    await expect(counter).toHaveText('2')
    // First lower click pauses an active stack, further lower clicks remove queued items.
    await button.click({ position: lower })
    await expect(counter).toHaveText('2')
    await expect(button).toHaveClass(/paused/)
    await button.click({ position: lower })
    await expect(counter).toHaveText('1')
    await button.click({ position: lower })
    await expect.poll(getCount).toBe(0)
    await button.click({ position: upper })
    await expect.poll(getCount).toBe(1)
    await button.click({ position: lower })
    await button.click({ position: lower })
    await expect.poll(getCount).toBe(0)
  }
})
