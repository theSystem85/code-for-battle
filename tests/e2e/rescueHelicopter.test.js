import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

async function loadSharedScenario(page, id, firstUnitId, verifySaves = false) {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=418&size=64&players=2')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.unitCommandsHandler)
  await waitForLoadingScreenHidden(page)
  const before = verifySaves ? await page.evaluate(async() => {
    const { saveGame, getSaveGames } = await import('/src/saveGame.js')
    saveGame('Scenario guard save')
    return getSaveGames().find(entry => entry.label === 'Scenario guard save')
  }) : null
  await page.locator('#releaseNotesBtn').click()
  const scenario = page.locator(`#releaseNotesIndexPanel [data-release-scenario="${id}"]`).first()
  await expect(scenario).toBeVisible()
  if (verifySaves) {
    page.once('dialog', dialog => dialog.dismiss())
    await scenario.click()
    expect(await page.evaluate(unitId => window.gameState.units.some(unit => unit.id === unitId), firstUnitId)).toBe(false)
  }
  page.once('dialog', dialog => dialog.accept())
  await scenario.click()
  await page.waitForFunction(unitId => window.gameState.units.some(unit => unit.id === unitId), firstUnitId)
  await waitForLoadingScreenHidden(page)
  if (verifySaves) {
    const retained = await page.evaluate(async() => {
      const { getSaveGames } = await import('/src/saveGame.js')
      const list = getSaveGames()
      return { guard: list.find(entry => entry.label === 'Scenario guard save'), scenario: list.some(entry => entry.label === 'Rescue helicopter service scenario') }
    })
    expect(retained).toEqual({ guard: before, scenario: false })
  }
}

test('[E08952] rescue helicopter serves an ordered friendly group with one allotment per hospital visit', async({ page }) => {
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
