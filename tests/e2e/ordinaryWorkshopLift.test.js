import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

async function runWorkshop(page, info, mobile) {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 })
  await prepareRegressionScenario(page, 821, 64, 90000)
  const setup = await page.evaluate(async mobile => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { getOrdinaryWorkshopGeometry, isOrdinaryWorkshopEligible } = await import('/src/game/ordinaryWorkshopLift.js')
    const { handleRepairWorkshopCommand } = await import('/src/input/unitCommands/supportCommands.js')
    const gs = window.gameState
    const human = window.__regression.human
    gs.shadowOfWarEnabled = false
    gs.scrollOffset = { x: (mobile ? 26 : 25) * 32, y: 23 * 32 }
    gs.money = 10000
    const ws = Object.assign(createBuilding('vehicleWorkshop', 30, 30), { owner: human, constructionFinished: true })
    gs.buildings.push(ws)
    placeBuilding(ws, gs.mapGrid, gs.occupancyMap, { recordTransition: false })
    const g = getOrdinaryWorkshopGeometry(ws)
    const unit = createUnit({ owner: human, id: human }, 'tankerTruck', g.entryTile.x - 2, g.entryTile.y + 1)
    unit.health = unit.maxHealth * 0.75
    gs.units.push(unit)
    updateUnitOccupancy(unit, -1, -1, gs.occupancyMap)
    const eligible = isOrdinaryWorkshopEligible(unit, ws, gs)
    handleRepairWorkshopCommand(window.unitCommandsHandler, [unit], ws, gs.mapGrid)
    window.__lift = { ws, unit, g, firstHealth: unit.health, firstMoney: gs.money }
    return { eligible, phase: unit.ordinaryWorkshopService?.phase, center: g.lift, entry: g.entry }
  }, mobile)
  expect(setup.eligible).toBe(true)
  expect(setup.phase).toBe('waiting')
  const aligned = await page.evaluate(async() => {
    const { updateWorkshopLogic } = await import('/src/game/workshopLogic.js')
    const { updateUnitMovement } = await import('/src/game/unitMovement.js')
    const { updateTankerTruckLogic } = await import('/src/game/tankerTruckLogic.js')
    const { unit, g, firstHealth, firstMoney } = window.__lift
    const gs = window.gameState
    let frames = 0, maxStep = 0, prematureRepair = false, approached = false
    const startedAt = performance.now()
    while (unit.ordinaryWorkshopService?.phase !== 'repairing' && frames++ < 800) {
      const x = unit.x, y = unit.y
      const phase = unit.ordinaryWorkshopService?.phase
      updateUnitMovement(gs.units, gs.mapGrid, gs.occupancyMap, gs, startedAt + frames * 50, gs.factories, [], 50)
      updateWorkshopLogic(gs.units, gs.buildings, gs.mapGrid, 50)
      updateTankerTruckLogic(gs.units, gs, 50)
      if (phase === 'approach' && Math.hypot(unit.x - x, unit.y - y) > 0) approached = true
      if (phase === 'entering' || phase === 'align') maxStep = Math.max(maxStep, Math.hypot(unit.x - x, unit.y - y))
      if (unit.health !== firstHealth || gs.money !== firstMoney) prematureRepair = true
    }
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    return { frames, maxStep, prematureRepair, approached, phase: unit.ordinaryWorkshopService?.phase, position: [unit.x + 16, unit.y + 16], facing: unit.direction, expected: g.angle }
  })
  expect(aligned.phase, JSON.stringify(aligned)).toBe('repairing')
  expect(aligned.maxStep).toBeLessThan(4)
  expect(aligned.approached).toBe(true)
  expect(aligned.prematureRepair).toBe(false)
  expect(aligned.position[0]).toBeCloseTo(setup.center.x)
  expect(aligned.position[1]).toBeCloseTo(setup.center.y)
  expect(aligned.facing).toBeCloseTo(aligned.expected)
  await page.screenshot({ path: info.outputPath('repair-on-painted-lift.png') })
  const terminal = await page.evaluate(async() => {
    const { updateWorkshopLogic } = await import('/src/game/workshopLogic.js')
    const { unit, firstMoney } = window.__lift
    const gs = window.gameState
    let frames = 0
    while (unit.ordinaryWorkshopService && frames++ < 400) updateWorkshopLogic(gs.units, gs.buildings, gs.mapGrid, 50)
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    return { frames, service: Boolean(unit.ordinaryWorkshopService), repaired: unit.health === unit.maxHealth, paid: firstMoney - gs.money, locked: unit.ordinaryWorkshopMotionLocked === true }
  })
  expect(terminal).toMatchObject({ service: false, repaired: true, locked: false })
  expect(terminal.paid).toBeGreaterThan(0)
  await page.screenshot({ path: info.outputPath('repair-exited-lift.png') })
}

test('[E15200] ordinary vehicle reverses onto measured workshop lift before repairing and exits on desktop', async({ page }, info) => {
  await runWorkshop(page, info, false)
})
test.describe('portrait ordinary workshop', () => {
  test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  test('[E15201] ordinary vehicle reverses onto measured workshop lift before repairing and exits on phone', async({ page }, info) => {
    await runWorkshop(page, info, true)
  })
})

async function runTowDelivery(page, info, mobile) {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 900, height: 640 })
  await prepareRegressionScenario(page, 821, 64, 90000)
  const result = await page.evaluate(async mobile => {
    const { registerUnitWreck } = await import('/src/game/unitWreckManager.js')
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { getOrdinaryWorkshopGeometry } = await import('/src/game/ordinaryWorkshopLift.js')
    const { assignRecoveryTankToWreck } = await import('/src/input/unitCommands/utilityQueue.js')
    const { updateRecoveryTankLogic } = await import('/src/game/recoveryTankSystem.js')
    const { updateUnitMovement } = await import('/src/game/unitMovement.js')
    const { updateWorkshopLogic } = await import('/src/game/workshopLogic.js')
    const gs = window.gameState
    const human = window.__regression.human
    gs.shadowOfWarEnabled = false
    gs.scrollOffset = { x: (mobile ? 26 : 25) * 32, y: 23 * 32 }
    const ws = Object.assign(createBuilding('vehicleWorkshop', 30, 30), { owner: human, constructionFinished: true })
    gs.buildings.push(ws)
    placeBuilding(ws, gs.mapGrid, gs.occupancyMap, { recordTransition: false })
    const g = getOrdinaryWorkshopGeometry(ws)
    const tank = createUnit({ owner: human, id: human }, 'recoveryTank', g.entryTile.x - 2, g.entryTile.y + 1)
    tank.direction = -Math.PI / 2
    gs.units.push(tank)
    updateUnitOccupancy(tank, -1, -1, gs.occupancyMap)
    const wreck = registerUnitWreck({ id: 'lift-tanker-fixture', type: 'tankerTruck', owner: human, x: tank.x, y: tank.y + 32, health: 0, maxHealth: 100, direction: -Math.PI / 2 }, gs)
    const started = assignRecoveryTankToWreck(tank, wreck, gs.mapGrid, { mode: 'tow', suppressNotifications: true })
    updateRecoveryTankLogic(gs.units, gs, 16)
    updateRecoveryTankLogic(gs.units, gs, 16)
    let frames = 0, maxStep = 0, minSeparation = Infinity, approached = false
    const startedAt = performance.now()
    while (!wreck.isBeingRestored && frames++ < 800) {
      const x = wreck.x, y = wreck.y, tx = tank.x, ty = tank.y
      const phase = tank.ordinaryWorkshopService?.phase
      updateUnitMovement(gs.units, gs.mapGrid, gs.occupancyMap, gs, startedAt + frames * 50, gs.factories, [], 50)
      updateWorkshopLogic(gs.units, gs.buildings, gs.mapGrid, 50)
      updateRecoveryTankLogic(gs.units, gs, 50)
      if (phase === 'approach' && Math.hypot(tank.x - tx, tank.y - ty) > 0) approached = true
      if (phase === 'align' || phase === 'entering') maxStep = Math.max(maxStep, Math.hypot(wreck.x - x, wreck.y - y))
      minSeparation = Math.min(minSeparation, Math.hypot(tank.x - wreck.x, tank.y - wreck.y))
    }
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    return { started, phase: tank.ordinaryWorkshopService?.phase, frames, maxStep, minSeparation, approached,
      dropped: wreck.isBeingRestored === true && !wreck.towedBy && !tank.towedWreck,
      liftDistance: Math.hypot(wreck.x + 16 - g.lift.x, wreck.y + 16 - g.lift.y),
      restored: ws.currentRestoration?.ordinaryLift === true || ws.restorationQueue?.some(r => r.ordinaryLift) }
  }, mobile)
  expect(result.started).toBe(true)
  expect(result.dropped, JSON.stringify(result)).toBe(true)
  expect(result.maxStep).toBeLessThan(5)
  expect(result.approached).toBe(true)
  expect(result.minSeparation).toBeGreaterThan(24)
  expect(result.liftDistance).toBeLessThan(0.1)
  expect(result.restored).toBe(true)
  await page.screenshot({ path: info.outputPath('wreck-delivered-to-painted-lift.png') })
}

test('[E15202] ordinary recovery command reverses attached wreck onto lift without a position jump', async({ page }, info) => {
  await runTowDelivery(page, info, false)
})
test.describe('portrait ordinary recovery delivery', () => {
  test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  test('[E15204] ordinary recovery command delivers its attached wreck onto the painted workshop lift on phone', async({ page }, info) => {
    await runTowDelivery(page, info, true)
  })
})

test('[E15203] ordinary workshop lift restores active repair after save and safely exits on explicit cancellation', async({ page }) => {
  await prepareRegressionScenario(page, 821, 64, 90000)
  const result = await page.evaluate(async() => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { getOrdinaryWorkshopGeometry, cancelOrdinaryWorkshopService } = await import('/src/game/ordinaryWorkshopLift.js')
    const { handleRepairWorkshopCommand } = await import('/src/input/unitCommands/supportCommands.js')
    const { updateWorkshopLogic } = await import('/src/game/workshopLogic.js')
    const { saveGame, loadGame, getSaveGames, waitForSavedGamePreparation } = await import('/src/saveGame.js')
    const gs = window.gameState
    const human = window.__regression.human
    gs.money = 10000
    const ws = Object.assign(createBuilding('vehicleWorkshop', 30, 30), { owner: human, constructionFinished: true })
    gs.buildings.push(ws)
    placeBuilding(ws, gs.mapGrid, gs.occupancyMap, { recordTransition: false })
    const g = getOrdinaryWorkshopGeometry(ws)
    const unit = createUnit({ owner: human, id: human }, 'tankerTruck', g.entryTile.x, g.entryTile.y)
    unit.health = unit.maxHealth * 0.5
    gs.units.push(unit)
    updateUnitOccupancy(unit, -1, -1, gs.occupancyMap)
    handleRepairWorkshopCommand(window.unitCommandsHandler, [unit], ws, gs.mapGrid)
    let frames = 0
    while (unit.ordinaryWorkshopService?.phase !== 'repairing' && frames++ < 250) updateWorkshopLogic(gs.units, gs.buildings, gs.mapGrid, 50)
    updateWorkshopLogic(gs.units, gs.buildings, gs.mapGrid, 500)
    const before = { phase: unit.ordinaryWorkshopService?.phase, paid: unit.workshopRepairPaid, health: unit.health, x: unit.x, y: unit.y }
    saveGame('Ordinary lift active checkpoint')
    const save = getSaveGames().find(row => row.label === 'Ordinary lift active checkpoint')
    if (!save) return { before, save: false }
    await loadGame(save.key)
    await waitForSavedGamePreparation()
    gs.gamePaused = true
    const loaded = gs.units.find(u => u.id === unit.id)
    if (!loaded) return { before, loaded: false }
    const after = { phase: loaded.ordinaryWorkshopService?.phase, paid: loaded.workshopRepairPaid, health: loaded.health, x: loaded.x, y: loaded.y }
    cancelOrdinaryWorkshopService(loaded)
    frames = 0
    while (loaded.ordinaryWorkshopService && frames++ < 400) updateWorkshopLogic(gs.units, gs.buildings, gs.mapGrid, 50)
    const { fixedOccupancyCount } = await import('/src/game/occupancyTags.js')
    const entryBlocked = fixedOccupancyCount(gs.occupancyMap[g.entryTile.y][g.entryTile.x]) > 0
    const safeExit = !gs.mapGrid[loaded.tileY][loaded.tileX].building && !fixedOccupancyCount(gs.occupancyMap[loaded.tileY][loaded.tileX])
    return { before, after, entryBlocked, safeExit, cancelled: !loaded.ordinaryWorkshopService && !loaded.repairingAtWorkshop, exitDistance: Math.hypot(loaded.x + 16 - g.entry.x, loaded.y + 16 - g.entry.y), health: loaded.health }
  })
  expect(result.before.phase, JSON.stringify(result)).toBe('repairing')
  expect(result.after).toEqual(result.before)
  expect(result.cancelled).toBe(true)
  expect(result.safeExit).toBe(true)
  if (!result.entryBlocked) expect(result.exitDistance).toBeLessThan(0.1)
  expect(result.health).toBe(result.before.health)
})

test('[E99911] booked harvesters obey new ground and ore orders after an obstructed workshop exit', async({ page }) => {
  await prepareRegressionScenario(page, 821, 64, 90000)
  const result = await page.evaluate(async() => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { getOrdinaryWorkshopGeometry, requestOrdinaryWorkshopService } = await import('/src/game/ordinaryWorkshopLift.js')
    const { addFixedOccupancy } = await import('/src/game/occupancyTags.js')
    const { handleMovementCommand } = await import('/src/input/unitCommands/movementCommands.js')
    const { handleHarvesterCommand } = await import('/src/input/unitCommands/supportCommands.js')
    const { updateWorkshopLogic } = await import('/src/game/workshopLogic.js')
    const { updateUnitMovement } = await import('/src/game/unitMovement.js')
    const { updateHarvesterLogic } = await import('/src/game/harvesterLogic.js')
    const gs = window.gameState, human = window.__regression.human
    gs.money = 10000
    const ws = Object.assign(createBuilding('vehicleWorkshop', 30, 30), { owner: human, constructionFinished: true })
    gs.buildings.push(ws)
    placeBuilding(ws, gs.mapGrid, gs.occupancyMap, { recordTransition: false })
    const g = getOrdinaryWorkshopGeometry(ws)
    const a = createUnit({ owner: human, id: human }, 'harvester', g.entryTile.x, g.entryTile.y)
    const b = createUnit({ owner: human, id: human }, 'harvester', 24, 35)
    for (const unit of [a, b]) {
      unit.health = unit.maxHealth * 0.75
      gs.units.push(unit)
      updateUnitOccupancy(unit, -1, -1, gs.occupancyMap)
      requestOrdinaryWorkshopService(unit, ws, gs)
    }
    let frames = 0
    while (a.ordinaryWorkshopService?.phase !== 'repairing' && frames++ < 250) updateWorkshopLogic(gs.units, gs.buildings, gs.mapGrid, 50)
    const booked = [a.ordinaryWorkshopService?.phase, b.ordinaryWorkshopService?.phase]
    const destination = { x: 23, y: 25 }, ore = { x: 23, y: 35 }
    gs.mapGrid[ore.y][ore.x].ore = true
    gs.mapGrid[ore.y][ore.x].oreDensity = 1
    gs.occupancyMap[g.entryTile.y][g.entryTile.x] = addFixedOccupancy(gs.occupancyMap[g.entryTile.y][g.entryTile.x])
    handleMovementCommand(window.unitCommandsHandler, [a], (destination.x + 0.5) * 32, (destination.y + 0.5) * 32, gs.mapGrid)
    handleHarvesterCommand(window.unitCommandsHandler, [b], ore, gs.mapGrid)
    const cancelled = [a.ordinaryWorkshopService?.cancelled, b.ordinaryWorkshopService?.cancelled]
    const c = createUnit({ owner: human, id: human }, 'harvester', 34, 34)
    c.health = c.maxHealth * 0.75
    gs.units.push(c)
    updateUnitOccupancy(c, -1, -1, gs.occupancyMap)
    gs.mapGrid[34][34].ore = true
    gs.mapGrid[34][34].oreDensity = 1
    handleHarvesterCommand(window.unitCommandsHandler, [c], { x: 34, y: 34 }, gs.mapGrid)
    let harvested = false, nearbyHarvested = false, requeued = false
    const start = performance.now()
    for (let i = 0; i < 1000; i++) {
      const now = start + i * 50
      updateUnitMovement(gs.units, gs.mapGrid, gs.occupancyMap, gs, now, gs.factories, [], 50)
      updateWorkshopLogic(gs.units, gs.buildings, gs.mapGrid, 50)
      updateHarvesterLogic(gs.units, gs.mapGrid, gs.occupancyMap, gs, gs.factories, now)
      harvested ||= b.oreCarried > 0
      nearbyHarvested ||= c.oreCarried > 0
      requeued ||= Boolean(c.ordinaryWorkshopService)
      if (harvested && nearbyHarvested && !a.ordinaryWorkshopService && a.tileX === destination.x && a.tileY === destination.y) break
    }
    return { booked, cancelled, harvested, nearbyHarvested, requeued, aAtDestination: a.tileX === destination.x && a.tileY === destination.y,
      noLock: !a.ordinaryWorkshopMotionLocked && !a.ordinaryWorkshopService && !b.ordinaryWorkshopMotionLocked && !b.ordinaryWorkshopService,
      aTile: [a.tileX, a.tileY], bTile: [b.tileX, b.tileY], bHarvesting: b.harvesting, bCargo: b.oreCarried }
  })
  expect(result.booked).toEqual(['repairing', 'waiting'])
  expect(result.cancelled).toEqual([true, true])
  expect(result, JSON.stringify(result)).toMatchObject({ harvested: true, nearbyHarvested: true, requeued: false, aAtDestination: true, noLock: true })
})
