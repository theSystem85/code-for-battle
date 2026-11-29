import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E00292] Vehicle Factory unlocks the Fire Department in the independently scrollable build grid', async({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await prepareRegressionScenario(page, '419', 64)
  const grid = page.locator('#sidebar #buildingsTabContent')
  const department = grid.locator('[data-building-type="fireDepartment"]')
  await expect(department).not.toHaveClass(/\bunlocked\b/)

  await page.evaluate(async() => {
    const { constructPlayerBuilding } = await import('/src/game/playerBuildingLifecycle.js')
    const state = window.gameState
    const controller = window.gameInstance.productionController
    constructPlayerBuilding('powerPlant', 18, 18, state, state.mapGrid, controller)
    constructPlayerBuilding('oreRefinery', 24, 18, state, state.mapGrid, controller)
    constructPlayerBuilding('vehicleFactory', 30, 18, state, state.mapGrid, controller)
  })

  await expect(department).toHaveClass(/\bunlocked\b/)
  await expect(department).not.toHaveClass(/\bdisabled\b/)
  const dimensions = await grid.evaluate(element => {
    const buttons = element.querySelectorAll('.production-button.unlocked')
    const bounds = element.getBoundingClientRect()
    return {
      visibleCount: [...buttons].filter(button => {
        const rectangle = button.getBoundingClientRect()
        return rectangle.height > 0 && rectangle.top >= bounds.top && rectangle.bottom <= bounds.bottom + 0.1
      }).length,
      scrollbarWidth: window.getComputedStyle(element).scrollbarWidth,
      height: element.clientHeight,
      scrollHeight: element.scrollHeight
    }
  })
  expect(dimensions.visibleCount).toBe(6)
  expect(dimensions.scrollbarWidth).toBe('none')
  expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.height)

  const sidebar = page.locator('#sidebarScroll')
  await grid.locator('.production-button.unlocked').first().hover()
  const initialSidebarScroll = await sidebar.evaluate(element => element.scrollTop)
  await page.mouse.wheel(0, 500)
  await expect.poll(() => grid.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  expect(await sidebar.evaluate(element => element.scrollTop)).toBe(initialSidebarScroll)
})
