import { expect, test } from '@playwright/test'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'


test('[E08952] rescue helicopter serves an ordered friendly group with one allotment per hospital visit', async({ page }) => {
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  // The actual QA fixture is the same normal save available in Dev Release Notes.
  await loadSharedScenario(page, 'E08952', 'rescue-fixture', true)
  await page.evaluate(() => {
    const state = window.gameState
    const rescue = state.units.find(unit => unit.id === 'rescue-fixture')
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
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await loadSharedScenario(page, 'E08953', 'mixed-rescue')
  await page.evaluate(() => {
    const selected = ['mixed-rescue', 'mixed-ambulance', 'mixed-rescue-2'].map(id => window.gameState.units.find(u => u.id === id))
    selected.forEach(unit => { unit.selected = true })
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, ...selected)
    window.gameState.gamePaused = true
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
  await loadSharedScenario(page, 'E08954', 'tankerTruck-one')
  await page.evaluate(() => {
    const selected = ['tankerTruck', 'recoveryTank', 'ammunitionTruck'].flatMap(type =>
      ['one', 'two'].map(suffix => window.gameState.units.find(u => u.id === type + '-' + suffix)))
    selected.forEach(unit => { unit.selected = true })
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, ...selected)
    window.gameState.gamePaused = true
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
  await loadSharedScenario(page, 'E09225', 'rescue-fixture')
  const result = await page.evaluate(async() => {
    const { UnitRenderer } = await import('/src/rendering/unitRenderer.js')
    const { getPreparedSprite } = await import('/src/rendering/prepared/preparedSpritePipeline.js')
    const state = window.gameState
    const rescue = state.units.find(unit => unit.id === 'rescue-fixture')
    state.gamePaused = true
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

test('[E09925] rescue helicopter map body renders at least 30 percent larger with the rotor scaled consistently', async({ page }) => {
  // IMP-64c22f17a8dc47d9b06e74eb64cee375: the shared QA fixture exposes the enlarged artwork
  // through the normal Dev Release Notes loading flow.
  await loadSharedScenario(page, 'E09925', 'rescue-fixture')
  const result = await page.evaluate(async() => {
    const { UnitRenderer } = await import('/src/rendering/unitRenderer.js')
    const { getPreparedSprite } = await import('/src/rendering/prepared/preparedSpritePipeline.js')
    const { RESCUE_HELICOPTER_MAP_RENDER_SCALE } = await import('/src/rendering/rescueHelicopterVisual.js')
    const state = window.gameState
    const wasPaused = state.gamePaused
    state.gamePaused = true
    const body = getPreparedSprite('aircraft:rescueHelicopter:body')
    const rotor = getPreparedSprite('aircraft:rescueHelicopter:rotor')
    if (!body || !rotor) { state.gamePaused = wasPaused; return { artReady: false } }
    const renderer = new UnitRenderer()
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 256
    const ctx = canvas.getContext('2d')
    const originalScale = ctx.scale
    const originalTranslate = ctx.translate
    const scaleCalls = []
    const translateCalls = []
    ctx.scale = function(x, y) { scaleCalls.push([x, y]); return originalScale.call(this, x, y) }
    ctx.translate = function(x, y) { translateCalls.push([x, y]); return originalTranslate.call(this, x, y) }
    // A fresh airborne probe has a settled visual pose (scale 1), the pre-enlargement baseline.
    const probe = { type: 'rescueHelicopter', flightState: 'airborne', altitude: 32, health: 40, direction: 0, selected: false }
    try {
      renderer.renderRescueHelicopter(ctx, probe, 128, 128)
    } finally {
      ctx.scale = originalScale
      ctx.translate = originalTranslate
      state.gamePaused = wasPaused
    }
    if (scaleCalls.length < 2) return { artReady: true, scaleCalls: scaleCalls.length }
    // drawPreparedSpriteCentered scales by logicalWidth * scale / backingWidth; invert it.
    const bodyScale = scaleCalls[0][0] * body.backingWidth / body.logicalWidth
    const rotorScale = scaleCalls[1][0] * rotor.backingWidth / rotor.logicalWidth
    return {
      artReady: true,
      renderScale: RESCUE_HELICOPTER_MAP_RENDER_SCALE,
      bodyLogicalWidth: body.logicalWidth,
      bodyScale,
      rotorScale,
      pivotY: translateCalls[2] ? translateCalls[2][1] : null,
      anchor: translateCalls[0]
    }
  })
  expect(result.artReady).toBe(true)
  expect(result.renderScale).toBeGreaterThanOrEqual(1.3)
  // The settled airborne baseline scale is 1, so the rendered body must be at least 1.30x larger.
  expect(result.bodyScale).toBeGreaterThanOrEqual(1.3)
  expect(result.bodyScale).toBeCloseTo(result.renderScale, 2)
  // The independent rotor is scaled with exactly the same factor as the body.
  expect(result.rotorScale).toBeCloseTo(result.bodyScale, 6)
  // The rotor pivot offset grows proportionally, keeping the rotor aligned on the larger body.
  expect(result.pivotY).toBeCloseTo(0.02 * 48 * result.renderScale, 2)
  // The lift anchor is unchanged: the enlarged body stays centred on the airborne visual centre.
  expect(result.anchor[0]).toBe(128)
  expect(result.anchor[1]).toBeCloseTo(128 - 32 * 0.4, 2)
})

test('[E10002] unarmed rescue helicopter replenishes exactly on the existing Hospital roof artwork pad', async({ page }, testInfo) => {
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await loadSharedScenario(page, 'E08952', 'rescue-fixture')
  const canvas = page.locator('#gameCanvas')
  const capture = async(name) => {
    const clip = await page.evaluate(() => {
      const state = window.gameState
      const hospital = state.buildings.find(b => b.id === 'rescue-fixture-hospital')
      const bounds = document.getElementById('gameCanvas').getBoundingClientRect()
      return { x: Math.max(0, bounds.left + hospital.x * 32 - state.scrollOffset.x - 25),
        y: Math.max(0, bounds.top + hospital.y * 32 - state.scrollOffset.y - 25), width: 146, height: 146 }
    })
    const path = testInfo.outputPath(name)
    await page.screenshot({ path, clip })
    await testInfo.attach(name, { path, contentType: 'image/png' })
  }
  await capture('hospital-pad-before.png')
  await page.evaluate(() => {
    const state = window.gameState
    const rescue = state.units.find(unit => unit.id === 'rescue-fixture')
    rescue.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, rescue)
    state.gamePaused = false
  })
  const box = await canvas.boundingBox()
  const point = (x, y) => page.evaluate(({ x, y }) => ({
    x: x * 32 + 16 - window.gameState.scrollOffset.x, y: y * 32 + 16 - window.gameState.scrollOffset.y
  }), { x, y })
  const a = await point(23, 21), b = await point(25, 23)
  await page.mouse.move(box.x + a.x, box.y + a.y)
  await page.mouse.down()
  await page.mouse.move(box.x + b.x, box.y + b.y, { steps: 12 })
  await page.mouse.up()
  const read = () => page.evaluate(() => {
    const state = window.gameState
    const rescue = state.units.find(unit => unit.id === 'rescue-fixture')
    const hospital = state.buildings.find(b => b.id === 'rescue-fixture-hospital')
    return { allotment: rescue.rescueSupport.allotment, phase: rescue.rescueSupport.phase, flightState: rescue.flightState,
      first: state.units.find(unit => unit.id === 'first-fixture').crew.driver,
      second: state.units.find(unit => unit.id === 'second-fixture').crew.driver,
      localX: rescue.x + 16 - hospital.x * 32, localY: rescue.y + 16 - hospital.y * 32,
      tileOffsetX: rescue.tileX - hospital.x, tileOffsetY: rescue.tileY - hospital.y }
  })
  await expect.poll(read, { timeout: 20000 }).toMatchObject({ first: true, second: false, allotment: 0 })
  await expect.poll(read, { timeout: 30000 }).toMatchObject({ allotment: 1, phase: 'idle', flightState: 'grounded', localX: 27.5, localY: 21.5, tileOffsetX: 0, tileOffsetY: 0 })
  await page.evaluate(() => { window.gameState.gamePaused = true })
  await capture('hospital-pad-landed.png')
})
