import { test, expect } from '@playwright/test'

test('[E00256] commanded ambulance heals without pushing a stationary patient on a street', async({ page }) => {
  await page.goto('/?seed=17')
  await page.waitForSelector('#gameCanvas', { state: 'visible' })
  const result = await page.evaluate(async() => {
    const { gameState } = await import('/src/gameState.js')
    const { assignAmbulanceToTarget } = await import('/src/input/unitCommands/utilityQueue.js')
    const { initializeUnitMovement, updateUnitPosition } = await import('/src/game/movementCore.js')
    const { updateAmbulanceLogic } = await import('/src/game/ambulanceSystem.js')
    const { SERVICE_SERVING_RANGE, TILE_SIZE } = await import('/src/config.js')
    gameState.gamePaused = true
    const map = Array.from({ length: 24 }, () => Array.from({ length: 24 }, () => ({ type: 'street' })))
    gameState.occupancyMap = Array.from({ length: 24 }, () => Array(24).fill(0))
    const patient = {
      id: 'service-patient', type: 'tank_v1', owner: 'player1', health: 100, maxHealth: 100,
      x: 16 * TILE_SIZE, y: 10 * TILE_SIZE, tileX: 16, tileY: 10,
      crew: { driver: true, commander: true, loader: true, gunner: false }, path: [], moveTarget: null
    }
    const ambulance = {
      id: 'service-provider', type: 'ambulance', owner: 'player1', health: 100,
      x: 5 * TILE_SIZE, y: 10 * TILE_SIZE, tileX: 5, tileY: 10,
      direction: 0, speedModifier: 3, medics: 5,
      crew: { driver: true, commander: true, loader: true, gunner: true }, path: []
    }
    initializeUnitMovement(patient)
    initializeUnitMovement(ambulance)
    gameState.occupancyMap[10][16] = 1
    gameState.occupancyMap[10][5] = 1
    const assigned = assignAmbulanceToTarget(ambulance, patient, map, { suppressNotifications: true })
    const state = { buildings: [], unitWrecks: [], mapGrid: map }
    let minimumDistance = Infinity
    let patientDisplaced = false
    for (let tick = 0; tick < 1200; tick++) {
      updateUnitPosition(ambulance, map, gameState.occupancyMap, tick * 16, [ambulance, patient], state)
      updateUnitPosition(patient, map, gameState.occupancyMap, tick * 16, [ambulance, patient], state)
      updateAmbulanceLogic([ambulance, patient], state, 16)
      minimumDistance = Math.min(minimumDistance, Math.hypot(ambulance.x - patient.x, ambulance.y - patient.y))
      patientDisplaced ||= patient.x !== 16 * TILE_SIZE || patient.y !== 10 * TILE_SIZE || Boolean(patient.moveTarget)
    }
    return {
      assigned, healed: patient.crew.gunner, patientDisplaced, minimumDistance,
      range: SERVICE_SERVING_RANGE * TILE_SIZE,
      stopped: !ambulance.movement.isMoving && ambulance.path.length === 0 && ambulance.moveTarget === null
    }
  })
  expect(result.assigned).toBe(true)
  expect(result.healed).toBe(true)
  expect(result.patientDisplaced).toBe(false)
  expect(result.stopped).toBe(true)
  expect(result.minimumDistance).toBeGreaterThanOrEqual(result.range - 0.002)
  expect(result.minimumDistance).toBeLessThanOrEqual(result.range + 0.001)
})

for (const [mode, id] of [['heal', 'E99851'], ['refuel', 'E99852'], ['repair', 'E99853']]) {
  test(`[E05227] [${id}] ${mode} completes from multiple directions with blocked near-side parking`, async({ page }) => {
    await page.goto('/?seed=17&size=64&players=1&tutorial=0')
    await page.waitForSelector('#gameCanvas', { state: 'visible' })
    const results = await page.evaluate(async(mode) => {
      const { gameState } = await import('/src/gameState.js')
      const queue = await import('/src/input/unitCommands/utilityQueue.js')
      const { initializeUnitMovement, updateUnitPosition } = await import('/src/game/movementCore.js')
      const { updateAmbulanceLogic } = await import('/src/game/ambulanceSystem.js')
      const { updateTankerTruckLogic } = await import('/src/game/tankerTruckLogic.js')
      const { updateRecoveryTankLogic } = await import('/src/game/recoveryTankSystem.js')
      const { SERVICE_SERVING_RANGE, TILE_SIZE } = await import('/src/config.js')
      const { addMovableOccupancy } = await import('/src/game/occupancyTags.js')
      gameState.gamePaused = true
      const cases = [[5, 6, 1, 1], [19, 6, -1, 1], [5, 19, 1, -1], [19, 19, -1, -1]]
      const results = []
      const config = {
        heal: ['ambulance', queue.assignAmbulanceToTarget, updateAmbulanceLogic],
        refuel: ['tankerTruck', queue.assignTankerToTarget, updateTankerTruckLogic],
        repair: ['recoveryTank', queue.assignRecoveryTankToTarget, updateRecoveryTankLogic]
      }[mode]
      for (const [px, py, sx, sy] of cases) {
        const map = Array.from({ length: 25 }, () => Array.from({ length: 25 }, () => ({ type: 'street' })))
        const occupancy = Array.from({ length: 25 }, () => Array(25).fill(0))
        const recipient = {
          id: 'recipient-' + px + '-' + py, type: 'harvester', owner: 'player1', health: mode === 'repair' ? 50 : 100,
          maxHealth: 100, gas: mode === 'refuel' ? 20 : 100, maxGas: 100,
          x: (12 + sx * .48) * TILE_SIZE, y: (12 + sy * .48) * TILE_SIZE, tileX: 12, tileY: 12,
          crew: { driver: true, commander: true, loader: true, gunner: mode !== 'heal' }, path: []
        }
        const provider = {
          id: 'provider-' + px + '-' + py, type: config[0], owner: 'player1', health: 100, maxHealth: 100,
          x: px * TILE_SIZE, y: py * TILE_SIZE, tileX: px, tileY: py,
          direction: 0, speedModifier: 3, medics: 5, gas: 100, maxGas: 100, supplyGas: 100, maxSupplyGas: 100,
          crew: { driver: true, commander: true, loader: true, gunner: true }, path: []
        }
        // Block two near-side orthogonal positions. The diagonal is reachable,
        // but the recipient is at the far corner of its own tile.
        map[12][12 - sx] = { type: 'rock' }
        map[12 - sy][12] = { type: 'rock' }
        occupancy[12][12] = addMovableOccupancy(0, 1)
        occupancy[py][px] = addMovableOccupancy(0, 1)
        initializeUnitMovement(recipient)
        initializeUnitMovement(provider)
        gameState.occupancyMap = occupancy
        const state = { buildings: [], unitWrecks: [], money: 100000, humanPlayer: 'player1', mapGrid: map, occupancyMap: occupancy }
        const assigned = config[1](provider, recipient, map, { suppressNotifications: true })
        let reached = false
        let minDistance = Infinity
        for (let tick = 0; tick < 1400; tick++) {
          updateUnitPosition(provider, map, occupancy, tick * 16, [provider, recipient], state)
          config[2]([provider, recipient], state, 16)
          const distance = Math.hypot(provider.x - recipient.x, provider.y - recipient.y)
          minDistance = Math.min(minDistance, distance)
          reached ||= distance <= SERVICE_SERVING_RANGE * TILE_SIZE
          if (mode === 'heal' ? recipient.crew.gunner : mode === 'refuel' ? recipient.gas >= 95 : recipient.health >= 99.9) break
        }
        results.push({ assigned, reached, minDistance, complete: mode === 'heal' ? recipient.crew.gunner : mode === 'refuel' ? recipient.gas >= 95 : recipient.health >= 99.9 })
      }
      return results
    }, mode)
    for (const result of results) {
      expect(result.assigned, JSON.stringify(result)).toBe(true)
      expect(result.reached, JSON.stringify(result)).toBe(true)
      expect(result.complete, JSON.stringify(result)).toBe(true)
    }
  })
}
