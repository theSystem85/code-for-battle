import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E08952] rescue helicopter serves an ordered friendly group with one allotment per hospital visit', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  await page.evaluate(async() => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const state = window.gameState
    const owner = window.__regression.human
    const make = (type, x, y, id) => {
      const unit = createUnit({ id: owner, owner }, type, x, y, { id })
      state.units.push(unit)
      if (!unit.isAirUnit) updateUnitOccupancy(unit, -1, -1, state.occupancyMap)
      return unit
    }
    const rescue = make('rescueHelicopter', 20, 20, 'rescue-fixture')
    const first = make('ambulance', 24, 22, 'first-fixture')
    const second = make('ambulance', 27, 22, 'second-fixture')
    first.crew = { driver: false, commander: false }
    second.crew = { driver: false, commander: true }
    const hospital = createBuilding('hospital', 20, 27)
    Object.assign(hospital, { id: 'rescue-fixture-hospital', owner, constructionFinished: true })
    state.buildings.push(hospital)
    placeBuilding(hospital, state.mapGrid, state.occupancyMap)
    rescue.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, rescue)
    state.gamePaused = false
  })
  await page.evaluate(async() => (await import('/src/replaySystem.js')).startReplayRecording())
  const canvas = page.locator('#gameCanvas')
  const box = await canvas.boundingBox()
  const point = (x, y) => page.evaluate(({ x, y }) => ({
    x: x * 32 + 16 - window.gameState.scrollOffset.x, y: y * 32 + 16 - window.gameState.scrollOffset.y
  }), { x, y })
  const a = await point(23, 21), b = await point(28, 23)
  await page.mouse.move(box.x + a.x, box.y + a.y)
  await page.mouse.down()
  await page.mouse.move(box.x + b.x, box.y + b.y, { steps: 12 })
  await page.mouse.up()
  const read = () => page.evaluate(() => {
    const unit = id => window.gameState.units.find(u => u.id === id)
    const rescue = unit('rescue-fixture')
    return { allotment: rescue.rescueSupport.allotment, auto: rescue.rescueSupport.auto,
      phase: rescue.rescueSupport.phase, first: unit('first-fixture').crew.driver, second: unit('second-fixture').crew.driver }
  })
  await expect.poll(read, { timeout: 15000 }).toMatchObject({ first: true, second: false, allotment: 0, auto: false })
  await page.evaluate(async() => (await import('/src/saveGame.js')).saveGame('Rescue resource checkpoint'))
  await expect.poll(read, { timeout: 20000 }).toMatchObject({ first: true, second: true, allotment: 0 })
  await page.evaluate(async() => {
    const { stopReplayRecording, loadReplay, listReplays } = await import('/src/replaySystem.js')
    stopReplayRecording()
    await loadReplay(listReplays()[0].key)
  })
  await expect.poll(read, { timeout: 20000 }).toMatchObject({ first: true, second: true })
  await page.evaluate(async() => {
    const { loadGame, getSaveGames } = await import('/src/saveGame.js')
    await loadGame(getSaveGames().find(entry => entry.label === 'Rescue resource checkpoint').key)
  })
  await expect.poll(read).toMatchObject({ first: true, second: false, allotment: 0 })
  await expect.poll(read, { timeout: 20000 }).toMatchObject({ first: true, second: true })
})

test('[E08953] mixed ground and airborne service drag assigns each crew job once and restores separate queues', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  await page.evaluate(async() => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const state = window.gameState
    const owner = window.__regression.human
    const make = (type, x, y, id) => {
      const unit = createUnit({ id: owner, owner }, type, x, y, { id })
      state.units.push(unit)
      if (!unit.isAirUnit) updateUnitOccupancy(unit, -1, -1, state.occupancyMap)
      return unit
    }
    const helicopter = make('rescueHelicopter', 20, 20, 'mixed-rescue')
    const ambulance = make('ambulance', 20, 24, 'mixed-ambulance')
    const secondRescue = make('rescueHelicopter', 20, 26, 'mixed-rescue-2')
    for (let i = 0; i < 6; i++) {
      const recipient = make('ambulance', 24 + i, 22, 'mixed-recipient-' + i)
      recipient.crew = { driver: false, loader: true }
    }
    const selected = [helicopter, ambulance, secondRescue]
    selected.forEach(unit => { unit.selected = true })
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, ...selected)
    state.gamePaused = true
  })
  await page.evaluate(async() => (await import('/src/replaySystem.js')).startReplayRecording())
  const canvas = page.locator('#gameCanvas')
  const box = await canvas.boundingBox()
  const point = (x, y) => page.evaluate(({ x, y }) => ({
    x: x * 32 + 16 - window.gameState.scrollOffset.x, y: y * 32 + 16 - window.gameState.scrollOffset.y
  }), { x, y })
  const a = await point(23, 21), b = await point(30, 23)
  await page.mouse.move(box.x + a.x, box.y + a.y)
  await page.mouse.down()
  await page.mouse.move(box.x + b.x, box.y + b.y, { steps: 12 })
  await page.mouse.up()
  const read = () => page.evaluate(() => {
    const unit = id => window.gameState.units.find(u => u.id === id)
    const queue = unit('mixed-ambulance').utilityQueue
    return [unit('mixed-rescue').rescueSupport.queue, unit('mixed-rescue-2').rescueSupport.queue,
      [queue?.currentTargetId, ...(queue?.targets || []).map(target => target.id)].filter(Boolean)]
  })
  const queues = await read()
  expect(queues.every(queue => queue.length === 2)).toBe(true)
  expect([...new Set(queues.flat())].sort()).toEqual(Array.from({ length: 6 }, (_v, i) => 'mixed-recipient-' + i))
  const recorded = await page.evaluate(() => window.gameState.replay.commands.map(entry => entry.command)
    .filter(command => ['rescue_crew_group', 'utility_service_queue'].includes(command.command))
    .map(command => [command.unitIds[0], command.targetRefs.map(reference => reference.id)]))
  expect(Object.fromEntries(recorded)).toEqual({ 'mixed-rescue': queues[0], 'mixed-rescue-2': queues[1], 'mixed-ambulance': queues[2] })
  await page.evaluate(async() => {
    (await import('/src/replaySystem.js')).stopReplayRecording()
    ;(await import('/src/saveGame.js')).saveGame('Mixed service queue checkpoint')
  })
  await page.evaluate(async() => {
    const { loadGame, getSaveGames } = await import('/src/saveGame.js')
    await loadGame(getSaveGames().find(entry => entry.label === 'Mixed service queue checkpoint').key)
    window.gameState.gamePaused = true
  })
  expect(await read()).toEqual(queues)
  await page.evaluate(() => { window.gameState.gamePaused = false })
  await expect.poll(() => page.evaluate(ids => ids.map(id => window.gameState.units.find(u => u.id === id)?.crew?.driver), queues[2]),
    { timeout: 18000 }).toEqual([true, true])
  await page.evaluate(async() => {
    const { loadReplay, listReplays } = await import('/src/replaySystem.js')
    await loadReplay(listReplays()[0].key)
  })
  try {
    await expect.poll(read, { timeout: 10000 }).toEqual(queues)
  } catch (error) {
    console.log('service replay diagnostic', await page.evaluate(() => {
      const unit = window.gameState.units.find(u => u.id === 'mixed-ambulance')
      const target = window.gameState.units.find(u => u.id === 'mixed-recipient-0')
      return { unit: { crew: unit.crew, medics: unit.medics, utilityQueue: unit.utilityQueue, healingTargetId: unit.healingTarget?.id,
        position: [unit.tileX, unit.tileY], path: unit.path }, target: { crew: target.crew, position: [target.tileX, target.tileY] },
      replay: { cursor: window.gameState.replay.playbackCursor, finished: window.gameState.replay.playbackFinished,
        commands: window.gameState.replay.playbackCommands.map(entry => entry.command.command) } }
    }))
    throw error
  }
})

test('[E08954] mixed ordinary support groups divide independent game resource jobs among compatible helpers', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  await page.evaluate(async() => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const state = window.gameState
    const owner = window.__regression.human
    const make = (type, x, y, id) => {
      const unit = createUnit({ id: owner, owner }, type, x, y, { id })
      state.units.push(unit)
      updateUnitOccupancy(unit, -1, -1, state.occupancyMap)
      return unit
    }
    const selected = []
    for (const [index, type] of ['tankerTruck', 'recoveryTank', 'ammunitionTruck'].entries()) {
      selected.push(make(type, 20, 20 + index * 2, type + '-one'), make(type, 21, 20 + index * 2, type + '-two'))
    }
    for (let i = 0; i < 4; i++) {
      const recipient = make('ambulance', 25 + i, 22, 'ordinary-recipient-' + i)
      Object.assign(recipient, { health: 15, maxHealth: 25, maxGas: 10, gas: 5, maxAmmunition: 10, ammunition: 1 })
    }
    selected.forEach(unit => { unit.selected = true })
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, ...selected)
    state.gamePaused = true
  })
  const canvas = page.locator('#gameCanvas')
  const box = await canvas.boundingBox()
  const point = (x, y) => page.evaluate(({ x, y }) => ({
    x: x * 32 + 16 - window.gameState.scrollOffset.x, y: y * 32 + 16 - window.gameState.scrollOffset.y
  }), { x, y })
  const a = await point(24, 21), b = await point(29, 23)
  await page.mouse.move(box.x + a.x, box.y + a.y)
  await page.mouse.down()
  await page.mouse.move(box.x + b.x, box.y + b.y, { steps: 12 })
  await page.mouse.up()
  const queues = await page.evaluate(() => ['tankerTruck', 'recoveryTank', 'ammunitionTruck'].map(type =>
    ['one', 'two'].map(suffix => window.gameState.units.find(u => u.id === type + '-' + suffix).utilityQueue?.targets.map(target => target.id) || [])))
  const expected = Array.from({ length: 4 }, (_v, i) => 'ordinary-recipient-' + i)
  for (const resource of queues) {
    expect(resource.every(queue => queue.length === 2), JSON.stringify(queues)).toBe(true)
    expect(resource.flat().sort()).toEqual(expected)
  }
  await page.evaluate(() => { window.gameState.gamePaused = false })
  await expect.poll(() => page.evaluate(() => ['tankerTruck', 'recoveryTank', 'ammunitionTruck'].map(type =>
    ['one', 'two'].map(suffix => Boolean(window.gameState.units.find(u => u.id === type + '-' + suffix).utilityQueue?.currentTargetId)))),
  { timeout: 5000 }).toEqual([[true, true], [true, true], [true, true]])

})

test('[E09225] rescue helicopter displays intermediate heading in the paused game canvas', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  const result = await page.evaluate(async() => {
    const { createUnit } = await import('/src/units.js')
    const { UnitRenderer } = await import('/src/rendering/unitRenderer.js')
    const { getPreparedSprite } = await import('/src/rendering/prepared/preparedSpritePipeline.js')
    const state = window.gameState
    const owner = window.__regression.human
    const rescue = createUnit({ id: owner, owner }, 'rescueHelicopter', 20, 20, { id: 'rescue-heading-fixture' })
    state.units.push(rescue)
    state.gamePaused = true
    rescue.flightState = 'airborne'
    rescue.altitude = 32
    rescue.direction = 0
    const renderer = new UnitRenderer()
    const ctx = document.querySelector('#gameCanvas').getContext('2d')
    const originalRotate = ctx.rotate
    const originalTime = state.simulationTime
    const sample = (elapsed) => {
      state.simulationTime = originalTime + elapsed
      let firstRotation
      ctx.rotate = function(angle) {
        if (firstRotation === undefined) firstRotation = angle
        return originalRotate.call(this, angle)
      }
      try {
        renderer.renderRescueHelicopter(ctx, rescue, 200, 200)
      } finally {
        ctx.rotate = originalRotate
      }
      return firstRotation
    }
    const before = sample(0)
    rescue.direction = Math.PI / 2
    const during = sample(125)
    const paused = sample(125)
    const after = sample(300)
    state.simulationTime = originalTime
    return { before, during, paused, after, direction: rescue.direction,
      artReady: Boolean(getPreparedSprite('aircraft:rescueHelicopter:body') && getPreparedSprite('aircraft:rescueHelicopter:rotor')) }
  })
  expect(result.artReady).toBe(true)
  expect(result.before).toBeCloseTo(-Math.PI / 2)
  expect(result.during).toBeCloseTo(-Math.PI / 4)
  expect(result.paused).toBe(result.during)
  expect(result.after).toBeCloseTo(0)
  expect(result.direction).toBe(Math.PI / 2)
})
