import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E00325] produces three quadcopters and uses recon, resupply and the single-use strike in-game @slow', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  const types = ['scoutQuadcopter', 'supplyQuadcopter', 'strikeQuadcopter']
  const button = type => page.locator(`[data-unit-type="${type}"]`)
  for (const type of types) await expect(button(type)).toBeHidden()

  await page.evaluate(async() => {
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { createUnit } = await import('/src/units.js')
    const { initializeShadowOfWar } = await import('/src/game/shadowOfWar.js')
    const state = window.gameState
    const owner = window.__regression.human
    const factory = createBuilding('droneFactory', 18, 19)
    factory.id = 'quad-test-factory'
    factory.owner = owner
    factory.rallyPoint = { x: 22, y: 20 }
    state.money = 100000
    state.shadowOfWarEnabled = true
    state.buildings.push(factory)
    placeBuilding(factory, state.mapGrid, state.occupancyMap)
    state.mapGrid[20][36].type = 'water'
    const ally = createUnit({ id: owner, owner }, 'tank_v1', 26, 23, { id: 'quad-ally' })
    ally.gas = 100
    ally.ammunition = 5
    ally.maxAmmunition = 30
    ally.canFire = false
    ally.alertMode = false
    window.gameInstance.units.push(ally)
    initializeShadowOfWar(state, state.mapGrid)
    window.remoteControlApi.setLongPressDuration(500)
    window.gameInstance.productionController.syncTechTreeWithBuildings()
    state.gamePaused = false
  })
  const unitsTab = page.locator('#productionTabs [data-tab="units"]')
  await expect(unitsTab).not.toHaveClass(/disabled/)
  await unitsTab.click()
  for (const type of types) {
    await expect(button(type)).toBeVisible()
    await expect(button(type)).not.toHaveClass(/disabled/, { timeout: 20000 })
    await expect.poll(() => button(type).locator('img').evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true)
  }

  const getUnit = type => page.evaluate(type => {
    const unit = window.gameState.units.find(u => u.type === type && u.owner === window.gameState.humanPlayer)
    return unit && { x: unit.tileX, y: unit.tileY, flight: unit.flightState, moveTarget: unit.moveTarget ?? null,
      supplyFuel: unit.supplyFuel ?? null, supplyAmmo: unit.supplyAmmo ?? null, health: unit.health }
  }, type)
  const canvas = page.locator('#gameCanvas')
  const center = async(type, rally) => page.evaluate(({ type, rally }) => {
    const state = window.gameState
    const unit = state.units.find(u => u.type === type && u.owner === state.humanPlayer)
    state.scrollOffset.x = 16 * 32
    state.scrollOffset.y = 16 * 32
    return {
      unit: { x: unit.x + 16 - state.scrollOffset.x, y: unit.y + 16 - unit.altitude * 0.4 - state.scrollOffset.y },
      target: { x: rally.x * 32 + 16 - state.scrollOffset.x, y: rally.y * 32 + 16 - state.scrollOffset.y }
    }
  }, { type, rally })
  async function produce(type) {
    const active = await unitsTab.evaluate(tab => tab.classList.contains('active'))
    if (!active) await unitsTab.click()
    await expect(button(type)).toBeVisible()
    await button(type).click()
    await expect.poll(() => getUnit(type), { timeout: 20000 }).toMatchObject({ x: 22, y: 20, flight: 'airborne', moveTarget: null })
  }
  async function select(type, rally) {
    const points = await center(type, rally)
    await canvas.click({ position: points.unit })
    await expect.poll(() => page.evaluate(type => window.gameState.units.some(unit => unit.type === type && unit.selected), type)).toBe(true)
    return points.target
  }
  await produce('scoutQuadcopter')
  expect(await getUnit('scoutQuadcopter')).toMatchObject({ supplyFuel: null, supplyAmmo: null })
  expect(await page.evaluate(() => window.gameState.visibilityMap[20][36].visible)).toBe(false)
  const tile = await select('scoutQuadcopter', { x: 36, y: 20 })
  await canvas.click({ position: tile })
  await expect.poll(() => getUnit('scoutQuadcopter')).toMatchObject({ x: 36, y: 20, moveTarget: null })
  await expect.poll(() => page.evaluate(() => window.gameState.visibilityMap[20][36].visible)).toBe(true)

  await produce('supplyQuadcopter')
  const recipient = await select('supplyQuadcopter', { x: 26, y: 23 })
  const canvasBox = await canvas.boundingBox()
  async function chooseSupply(action) {
    await page.mouse.move(canvasBox.x + recipient.x, canvasBox.y + recipient.y)
    await expect(canvas).toHaveClass(/move-into-mode/)
    await page.mouse.down()
    const menu = page.locator('[data-map-action-menu="true"]')
    const item = menu.locator(`[data-id="${action}"]`)
    await expect(item).toBeVisible()
    const box = await item.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.up()
    await expect(menu).toBeHidden()
  }
  const ally = () => page.evaluate(() => {
    const unit = window.gameState.units.find(u => u.id === 'quad-ally')
    return { gas: unit.gas, ammo: unit.ammunition }
  })
  await chooseSupply('scoutFuelUnit')
  await expect.poll(async() => (await ally()).gas).toBeGreaterThan(100)
  expect((await ally()).ammo).toBe(5)
  await chooseSupply('scoutAmmoUnit')
  await expect.poll(async() => (await ally()).ammo).toBe(30)
  const supply = await getUnit('supplyQuadcopter')
  expect(supply.supplyFuel).toBeLessThan(700)
  expect(supply.supplyAmmo).toBeCloseTo(35)

  await produce('strikeQuadcopter')
  await page.evaluate(async() => {
    const { createUnit } = await import('/src/units.js')
    const owner = window.__regression.enemy
    const enemy = createUnit({ id: owner, owner }, 'tank-v3', 31, 18, { id: 'quad-enemy' })
    const party = window.gameState.partyStates.find(entry => entry.partyId === owner)
    if (party) party.aiActive = false
    enemy.allowedToAttack = false
    window.gameInstance.units.push(enemy)
  })
  const enemy = await select('strikeQuadcopter', { x: 31, y: 18 })
  await page.mouse.move(canvasBox.x + enemy.x, canvasBox.y + enemy.y)
  await expect(canvas).toHaveClass(/attack-mode/)
  await canvas.click({ position: enemy })
  await expect.poll(() => page.evaluate(() => {
    const state = window.gameState
    return {
      remaining: state.units.filter(u => u.type === 'strikeQuadcopter' && u.health > 0).length,
      health: state.units.find(u => u.id === 'quad-enemy').health,
      crewOperational: Object.values(state.units.find(u => u.id === 'quad-enemy').crew).some(Boolean)
    }
  })).toEqual({ remaining: 0, health: 20, crewOperational: false })
})

test('[E00329] the light tank counters quadcopters but keeps the Apache restriction @slow', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  const ids = await page.evaluate(async() => {
    const { human, enemy, unit } = window.__regression
    const state = window.gameState
    const party = state.partyStates.find(entry => entry.partyId === enemy)
    if (party) party.aiActive = false
    const bradley = unit('lightTank', human, 21, 21)
    const drone = unit('scoutQuadcopter', enemy, 25, 21)
    const apache = unit('apache', enemy, 25, 23)
    apache.canFire = false
    apache.allowedToAttack = false
    bradley.turretDirection = Math.atan2(-drone.altitude * 0.4, drone.x - bradley.x)
    window.unitCommandsHandler.handleAttackCommand([bradley], drone, state.mapGrid)
    state.gamePaused = false
    return { bradley: bradley.id, drone: drone.id, apache: apache.id, apacheHealth: apache.health }
  })
  await expect.poll(() => page.evaluate(ids => {
    const units = window.gameState.units
    const drone = units.find(unit => unit.id === ids.drone)
    return { destroyed: !drone || drone.health <= 0, didFire: Boolean(units.find(unit => unit.id === ids.bradley)?.lastShotTime) }
  }, ids), { timeout: 15000 }).toEqual({ destroyed: true, didFire: true })
  await page.evaluate(ids => {
    const state = window.gameState
    const bradley = state.units.find(unit => unit.id === ids.bradley)
    const apache = state.units.find(unit => unit.id === ids.apache)
    window.unitCommandsHandler.handleAttackCommand([bradley], apache, state.mapGrid)
  }, ids)
  await expect.poll(() => page.evaluate(ids => {
    const units = window.gameState.units
    return {
      targetingApache: units.find(unit => unit.id === ids.bradley)?.target?.id === ids.apache,
      apacheHealth: units.find(unit => unit.id === ids.apache)?.health
    }
  }, ids)).toEqual({ targetingApache: false, apacheHealth: ids.apacheHealth })
})

test('[E00330] one incoming strike can be stopped; two can overwhelm an attentive light tank @slow', async({ page }) => {
  for (const count of [1, 2]) {
    await prepareRegressionScenario(page, 418, 64)
    const fixture = await page.evaluate(async(count) => {
      const { orderQuadcopterStrike } = await import('/src/game/scoutQuadcopter.js')
      const { human, enemy, unit } = window.__regression
      const state = window.gameState
      const party = state.partyStates.find(entry => entry.partyId === enemy)
      if (party) party.aiActive = false
      const defender = unit('lightTank', human, 21, 21)
      const incoming = [
        unit('strikeQuadcopter', enemy, 26, 21),
        ...(count === 2 ? [unit('strikeQuadcopter', enemy, 26, 22)] : [])
      ]
      for (const drone of incoming) {
        orderQuadcopterStrike(drone, defender, state)
      }
      defender.turretDirection = Math.atan2(-incoming[0].altitude * 0.4, incoming[0].x - defender.x)
      window.unitCommandsHandler.handleAttackCommand([defender], incoming[0], state.mapGrid)
      state.gamePaused = false
      return { defender: defender.id, incoming: incoming.map(drone => drone.id), maxHealth: defender.maxHealth }
    }, count)
    if (count === 2) {
      // Retarget as soon as the first drone is down: this is not a test of forgetting to defend.
      await expect.poll(() => page.evaluate(ids => {
        const state = window.gameState
        const first = state.units.find(unit => unit.id === ids.incoming[0])
        const second = state.units.find(unit => unit.id === ids.incoming[1])
        const defender = state.units.find(unit => unit.id === ids.defender)
        if (!defender || !second || second.health <= 0) return true
        if (!first || first.health <= 0) {
          window.unitCommandsHandler.handleAttackCommand([defender], second, state.mapGrid)
          return true
        }
        return false
      }, fixture), { intervals: [25], timeout: 10000 }).toBe(true)
    }
    await expect.poll(() => page.evaluate(ids => {
      const units = window.gameState.units
      const defender = units.find(unit => unit.id === ids.defender)
      return {
        allResolved: ids.incoming.every(id => !units.some(unit => unit.id === id && unit.health > 0)),
        hp: defender?.health ?? 0
      }
    }, fixture), { timeout: 12000 }).toEqual({
      allResolved: true,
      hp: count === 1 ? fixture.maxHealth : fixture.maxHealth - Math.round(fixture.maxHealth * 0.9)
    })
  }
})
