import { expect, test } from '@playwright/test'
import { observeSimulation, prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E00299] default repair and CFBL maintenance suspend when the Command Center is sold and resume after rebuilding', async({ page }) => {
  await prepareRegressionScenario(page, 521, 64, 60000)
  await page.evaluate(async() => {
    const { adjustPerkStars, applyPerkPurchase } = await import('/src/perks/perkState.js')
    const { human, building } = window.__regression
    const center = building('commandCenter', human, 31, 28)
    Object.defineProperty(center, 'isBeingSold', { value: false, configurable: true, writable: true })
    const plant = building('powerPlant', human, 24, 24)
    plant.health = plant.maxHealth * 0.8
    adjustPerkStars(human, 5)
    for (const id of ['cc.base.autoRepair', 'cc.base.start']) {
      if (!applyPerkPurchase(human, id).ok) throw new Error(`Could not purchase ${id}`)
    }
    window.__maintenance = { center, plant, initialHealth: plant.health }
  })

  await page.locator('#policiesBtn').click()
  const toggle = page.getByRole('switch', { name: 'Auto Repair Any Building' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await page.evaluate(() => { window.gameState.gamePaused = false })
  await expect.poll(() => page.evaluate(() => window.__maintenance.plant.health > window.__maintenance.initialHealth)).toBe(true)

  await page.evaluate(async() => {
    const { saveAutomationSource, setBuildAutomationOptIn, setPolicyEnabled } = await import('/src/policies/policyStore.js')
    const { human } = window.__regression
    function enable(id, action) {
      const result = saveAutomationSource(human, { id, name: id, source: `build building { scope global; run once; start 1; state 1 { do wait; if (always) goto 2; } state 2 { do ${action}; } }` })
      if (!result.ok || !setPolicyEnabled(human, id, true).ok) throw new Error(`Could not enable ${id}`)
    }
    if (!setBuildAutomationOptIn(human, true).ok) throw new Error('Could not turn on base automation')
    enable('sell-center', 'sellBuilding(buildingType=commandCenter)')
  })
  await expect(toggle).toBeDisabled()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  expect(await page.evaluate(() => window.__maintenance.center.isBeingSold)).toBe(true)
  await page.evaluate(() => {
    const { human, building } = window.__regression
    const refinery = building('oreRefinery', human, 19, 28)
    refinery.health = refinery.maxHealth * 0.8
    window.__maintenance.refinery = refinery
    window.__maintenance.refineryHealth = refinery.health
  })
  await observeSimulation(page, 400)
  expect(await page.evaluate(() => window.__maintenance.refinery.health)).toBe(await page.evaluate(() => window.__maintenance.refineryHealth))
  await page.evaluate(() => window.__regression.building('commandCenter', window.__regression.human, 32, 34))
  await expect(toggle).toBeEnabled()
  await expect.poll(() => page.evaluate(() => window.__maintenance.refinery.health > window.__maintenance.refineryHealth)).toBe(true)
  await toggle.click()
  await page.evaluate(async() => {
    const { saveAutomationSource, setPolicyEnabled } = await import('/src/policies/policyStore.js')
    const { human, building } = window.__regression
    const wall = building('concreteWall', human, 24, 34)
    wall.health = wall.maxHealth * 0.8
    window.__maintenance.wall = wall
    const source = 'build building { scope global; run once; start 1; state 1 { do wait; if (always) goto 2; } state 2 { do repairBuilding(buildingType=concreteWall); } }'
    const id = 'repair-wall'
    if (!saveAutomationSource(human, { id, name: id, source }).ok || !setPolicyEnabled(human, id, true).ok) throw new Error('Could not enable repair policy')
  })
  await expect.poll(() => page.evaluate(() => window.__maintenance.wall.health > window.__maintenance.wall.maxHealth * 0.8)).toBe(true)
})

test('[E00300] an attacking ground unit drives perpendicular near its maximum range and keeps firing', async({ page }) => {
  await prepareRegressionScenario(page, 521, 64, 60000)
  await page.evaluate(async() => {
    const { adjustPerkStars, applyPerkPurchase } = await import('/src/perks/perkState.js')
    const { human, enemy, unit, building } = window.__regression
    building('commandCenter', human, 33, 33)
    const tank = unit('tank_v1', human, 22, 27)
    const target = building('powerPlant', enemy, 29, 26)
    adjustPerkStars(human, 11)
    for (const id of ['cc.unit.start', 'cc.unit.do.patrol', 'cc.unit.do.evade', 'cc.unit.do.strafe']) {
      if (!applyPerkPurchase(human, id).ok) throw new Error(`Could not purchase ${id}`)
    }
    window.gameState.shadowOfWarEnabled = false
    tank.target = target
    tank.forcedAttack = true
    tank.direction = Math.PI / 2
    tank.turretDirection = 0
    window.__strafe = { tank, target, originalX: tank.x, originalY: tank.y, targetHealth: target.health }
    window.gameState.gamePaused = false
  })
  await expect.poll(() => page.evaluate(() => {
    const { tank, target, originalX, originalY, targetHealth } = window.__strafe
    return Math.abs(tank.y - originalY) > 18 && Math.abs(tank.y - originalY) > Math.abs(tank.x - originalX) && target.health < targetHealth
  }), { timeout: 35000 }).toBe(true)
})


test('[E00301] the Stance circle menu applies to the clicked combat unit or the selected group and survives a move order', async({ page }) => {
  await prepareRegressionScenario(page, 521, 64, 60000)
  const point = await page.evaluate(async() => {
    const { adjustPerkStars, applyPerkPurchase } = await import('/src/perks/perkState.js')
    const { human, unit, building } = window.__regression
    building('commandCenter', human, 33, 33)
    const first = unit('tank_v1', human, 23, 24)
    const second = unit('tank_v1', human, 25, 24)
    const support = unit('harvester', human, 27, 24)
    adjustPerkStars(human, 13)
    for (const id of ['cc.unit.start', 'cc.unit.do.patrol', 'cc.unit.do.evade', 'cc.unit.do.strafe', 'cc.unit.do.stance']) {
      if (!applyPerkPurchase(human, id).ok) throw new Error(`Could not purchase ${id}`)
    }
    window.__stances = [first, second, support]
    const rect = document.getElementById('gameCanvas').getBoundingClientRect()
    return { x: rect.left + first.x + 16 - window.gameState.scrollOffset.x, y: rect.top + first.y + 16 - window.gameState.scrollOffset.y }
  })
  async function chooseCircleItem(id) {
    const item = page.locator(`[data-map-action-menu] [data-id="${id}"]`)
    await expect(item).toBeVisible()
    await item.evaluate(async element => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      await Promise.all(element.getAnimations().map(animation => animation.finished))
    })
    const box = await item.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  async function pick(stance) {
    await page.mouse.click(point.x, point.y, { button: 'right' })
    await chooseCircleItem('stance')
    await chooseCircleItem(stance)
  }
  await pick('passive')
  expect(await page.evaluate(() => window.__stances.map(unit => unit.combatStance ?? null))).toEqual(['passive', null, null])
  await page.evaluate(() => {
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, ...window.__stances)
    for (const unit of window.__stances) unit.selected = true
  })
  await pick('returnFire')
  expect(await page.evaluate(() => {
    window.unitCommandsHandler.handleMovementCommand(window.__stances.slice(0, 2), 25 * 32, 29 * 32, window.gameState.mapGrid)
    return window.__stances.map(unit => unit.combatStance ?? null)
  })).toEqual(['returnFire', 'returnFire', null])
})
