import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

const menu = page => page.locator('[data-map-action-menu="true"]')
async function open(page, point) {
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await expect(menu(page)).toBeVisible()
  await page.mouse.up()
}

test('[E15219] strike quadcopter wait and attack lifts off before engaging', async({ page }) => {
  await prepareRegressionScenario(page, 419, 64)
  const setup = await page.evaluate(async() => {
    const { applyMapAction } = await import('/src/ui/mapActions/mapActionCommands.js')
    const { updateScoutQuadcopter } = await import('/src/game/scoutQuadcopter.js')
    const r = window.__regression
    const state = window.gameState
    const party = state.partyStates?.find(entry => entry.partyId === r.enemy)
    if (party) party.aiActive = false
    const drone = r.unit('strikeQuadcopter', r.human, 23, 21)
    const holdX = 23 * 32
    const holdY = 21 * 32
    const ctx = { units: state.units, buildings: state.buildings, mapGrid: state.mapGrid, occupancyMap: state.occupancyMap, commands: window.unitCommandsHandler }
    const accepted = applyMapAction({ action: 'quadWaitAttackAt', x: holdX, y: holdY, entityIds: [drone.id] }, state.humanPlayer || 'player1', ctx)
    const map = state.mapGrid
    const byId = () => new Map(state.units.map(unit => [unit.id, unit]))
    for (let i = 0; i < 240; i++) updateScoutQuadcopter(drone, map, 1000 / 60, byId(), state)
    const landed = drone.quadcopterWaitAttack?.phase === 'holding' && drone.flightState === 'grounded' && drone.health > 0
    const foe = r.unit('lightTank', r.enemy, 35, 21)
    foe.x = 26 * 32
    foe.y = 21 * 32
    foe.tileX = 26
    foe.tileY = 21
    for (let i = 0; i < 160; i++) updateScoutQuadcopter(drone, map, 1000 / 60, byId(), state)
    return {
      accepted,
      landed,
      wait: drone.quadcopterWaitAttack,
      strike: drone.quadcopterStrikeOrder,
      foeId: foe.id,
      foeHealth: foe.health,
      flight: drone.flightState,
      droneHealth: drone.health
    }
  })
  expect(setup.accepted).toBe(true)
  expect(setup.landed, JSON.stringify(setup)).toBe(true)
  expect(setup.strike === setup.foeId || setup.droneHealth === 0, JSON.stringify(setup)).toBe(true)
  expect(setup.foeHealth).toBeLessThan(100)
  await page.screenshot({ path: '/opt/cursor/artifacts/quadcopter-wait-attack-desktop.png' })
})

test('[E15220] wait and attack appears in the ground map menu on desktop and touch', async({ page }) => {
  await prepareRegressionScenario(page, 419, 64)
  await page.evaluate(() => {
    const r = window.__regression
    const drone = r.unit('strikeQuadcopter', r.human, 20, 20)
    drone.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, drone)
    window.remoteControlApi.setLongPressDuration(400)
  })
  const rect = await page.locator('#gameCanvas').boundingBox()
  await open(page, { x: rect.x + 280, y: rect.y + 280 })
  await expect(menu(page).locator('[data-id="quadWaitAttackAt"]')).toBeVisible()
  await page.screenshot({ path: '/opt/cursor/artifacts/quadcopter-wait-attack-menu-desktop.png' })

  await page.setViewportSize({ width: 390, height: 844 })
  await prepareRegressionScenario(page, 419, 64)
  const menuOpened = await page.evaluate(() => {
    const r = window.__regression
    const drone = r.unit('strikeQuadcopter', r.human, 20, 20)
    drone.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, drone)
    return window.remoteControlApi.openMapActionMenu({
      x: window.gameState.scrollOffset.x + 280,
      y: window.gameState.scrollOffset.y + 280
    })
  })
  expect(menuOpened).toBe(true)
  const ids = await page.evaluate(() => [...document.querySelectorAll('[data-map-action-menu="true"] [data-id]')].map(el => el.dataset.id))
  expect(ids).toContain('quadWaitAttackAt')
  await page.screenshot({ path: '/opt/cursor/artifacts/quadcopter-wait-attack-menu-mobile.png' })
})
