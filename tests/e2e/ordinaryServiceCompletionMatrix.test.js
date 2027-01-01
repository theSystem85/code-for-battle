import { test, expect } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

const pairs = [
  { type: 'harvester', x: 21, y: 21, dx: -4, dy: 0 },
  { type: 'fireEngine', x: 32, y: 21, dx: 4, dy: 0 },
  { type: 'tankerTruck', x: 21, y: 30, dx: 0, dy: -4 },
  { type: 'ambulance', x: 32, y: 30, dx: 0, dy: 4 },
  { type: 'recoveryTank', x: 21, y: 37, dx: -4, dy: -3 },
  { type: 'hovercraft', x: 36, y: 37, dx: 3, dy: -3 }
]

for (const [mode, providerType, id] of [
  ['heal', 'ambulance', 'E99861'], ['refuel', 'tankerTruck', 'E99862'], ['repair', 'recoveryTank', 'E99863']
]) {
  test(`[E05226] [${id}] successful ${mode} via actual service queue across ground and amphibious recipients and cardinal and diagonal approaches`, async({ page }) => {
    await prepareRegressionScenario(page, 192, 64)
    const cases = mode === 'refuel' ? pairs.filter(pair => pair.type !== 'fireEngine') : pairs
    const assignments = await page.evaluate(async({ mode, providerType, pairs }) => {
      const r = window.__regression
      const gs = window.gameState
      const { interruptHarvesterAutomation } = await import('/src/game/harvesterLogic.js')
      const { TILE_SIZE } = await import('/src/config.js')
      const { buildOccupancyMap, createUnit, updateUnitOccupancy } = await import('/src/units.js')
      const unit = (type, x, y) => {
        const created = createUnit({ id: r.human }, type, x, y)
        created.alertMode = false
        window.gameInstance.units.push(created)
        updateUnitOccupancy(created, -1, -1, gs.occupancyMap)
        return created
      }
      const providers = []
      const recipients = []
      for (const pair of pairs) {
        const recipient = unit(pair.type, pair.x, pair.y)
        recipient.harvesting = false
        recipient.manualHarvestCommand = false
        recipient.path = []
        recipient.moveTarget = null
        const provider = unit(providerType, pair.x + pair.dx, pair.y + pair.dy)
        // Avoid coincident repair/refuel completion with any other pair.
        // Set just one resource deficient, using the unit's real capabilities.
        if (mode === 'heal') {
          recipient.crew.commander = false
        } else if (mode === 'refuel') {
          if (!(recipient.maxGas > 0)) throw new Error('Missing fuel capacity: ' + pair.type)
          recipient.gas = recipient.maxGas * 0.25
        } else recipient.health = recipient.maxHealth * 0.5
        // Explicit stop prevents ordinary harvesting from choosing an ore route.
        window.unitCommandsHandler.handleMovementCommand([recipient], pair.x * TILE_SIZE + 16, pair.y * TILE_SIZE + 16, gs.mapGrid)
        recipient.path = []
        recipient.moveTarget = null
        if (recipient.type === 'harvester') {
          interruptHarvesterAutomation(recipient, gs)
          recipient.manualHoldPosition = { x: pair.x, y: pair.y }
        }
        if (recipient.movement) recipient.movement.isMoving = false
        providers.push(provider)
        recipients.push(recipient)
      }
      gs.occupancyMap = buildOccupancyMap(window.gameInstance.units, gs.mapGrid)
      r.serviceMatrix = providers.map((provider, i) => ({ provider, recipient: recipients[i] }))
      gs.money = 100000
      const started = r.serviceMatrix.map(({ provider, recipient }) => ({
        type: recipient.type,
        started: window.unitCommandsHandler.setUtilityQueue(provider, [recipient], mode, gs.mapGrid, { suppressNotifications: true }).started
      }))
      // Whole game advances, including movement, occupancy and normal service updates.
      gs.speedMultiplier = 5
      gs.gamePaused = false
      return started
    }, { mode, providerType, pairs: cases })
    expect(assignments.every(item => item.started), JSON.stringify(assignments)).toBe(true)
    await expect.poll(async() => await page.evaluate(mode => {
      return window.__regression.serviceMatrix.map(({ recipient, provider }) => {
        const complete = mode === 'heal' ? recipient.crew.commander :
          mode === 'refuel' ? recipient.gas >= recipient.maxGas * 0.95 : recipient.health >= recipient.maxHealth * 0.99
        return { type: recipient.type, complete, ...(complete ? {} : {
          distance: Math.hypot(provider.x - recipient.x, provider.y - recipient.y),
          pathLength: provider.path?.length, queue: provider.utilityQueue,
          value: mode === 'heal' ? recipient.crew.commander : mode === 'refuel' ? recipient.gas / recipient.maxGas : recipient.health / recipient.maxHealth
        }) }
      })
    }, mode), { timeout: 35000 }).toEqual(cases.map(({ type }) => ({ type, complete: true })))
  })
}

for (const [mode, providerType, id] of [
  ['heal', 'ambulance', 'E99864'], ['refuel', 'tankerTruck', 'E99865'], ['repair', 'recoveryTank', 'E99866']
]) {
  test(`[E05230] [${id}] explicit ${mode} request survives a recipient move and completes at the new stop`, async({ page }) => {
    await prepareRegressionScenario(page, 193, 64)
    const result = await page.evaluate(async({ mode, providerType }) => {
      const r = window.__regression
      const gs = window.gameState
      const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
      const { updateUnitPosition, initializeUnitMovement } = await import('/src/game/movementCore.js')
      const { updateAmbulanceLogic } = await import('/src/game/ambulanceSystem.js')
      const { updateTankerTruckLogic } = await import('/src/game/tankerTruckLogic.js')
      const { updateRecoveryTankLogic } = await import('/src/game/recoveryTankSystem.js')
      const ticks = { heal: updateAmbulanceLogic, refuel: updateTankerTruckLogic, repair: updateRecoveryTankLogic }
      const unit = (type, x, y) => {
        const created = createUnit({ id: r.human }, type, x, y)
        created.alertMode = false
        window.gameInstance.units.push(created)
        updateUnitOccupancy(created, -1, -1, gs.occupancyMap)
        initializeUnitMovement(created)
        return created
      }
      const provider = unit(providerType, 20, 25)
      const recipient = unit('ambulance', 25, 25)
      if (mode === 'heal') recipient.crew.loader = false
      else if (mode === 'refuel') recipient.gas = recipient.maxGas * 0.25
      else recipient.health = recipient.maxHealth * 0.5
      const started = window.unitCommandsHandler.setUtilityQueue(provider, [recipient], mode, gs.mapGrid, { suppressNotifications: true }).started
      window.unitCommandsHandler.handleMovementCommand([recipient], 36 * 32 + 16, 25 * 32 + 16, gs.mapGrid)
      gs.money = 100000
      const units = [provider, recipient]
      let completed = false
      let stopped = false
      let moved = false
      for (let tick = 0; tick < 6000; tick++) {
        gs.simulationTime += 16
        updateUnitPosition(recipient, gs.mapGrid, gs.occupancyMap, tick * 16, units, gs)
        updateUnitPosition(provider, gs.mapGrid, gs.occupancyMap, tick * 16, units, gs)
        ticks[mode](units, gs, 16)
        moved ||= recipient.tileX > 25
        stopped = recipient.tileX >= 35 && !recipient.movement?.isMoving && !recipient.path?.length
        completed = mode === 'heal' ? recipient.crew.loader :
          mode === 'refuel' ? recipient.gas >= recipient.maxGas * 0.95 : recipient.health >= recipient.maxHealth * 0.99
        if (completed && stopped) break
      }
      return { started, moved, stopped, completed, recipient: [recipient.tileX, recipient.tileY], provider: [provider.tileX, provider.tileY], queue: provider.utilityQueue }
    }, { mode, providerType })
    expect(result, JSON.stringify(result)).toMatchObject({ started: true, moved: true, stopped: true, completed: true })
  })
}
