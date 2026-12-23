import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'
import { gzipSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const scenarioId = 'E09591'
const markerId = 'flare-scenario-marker'
const visitorId = 'flare-scenario-visitor'
const witnessId = 'flare-scenario-ordinary-neighbour'

async function point(page, x, y) {
  return page.evaluate(({ x, y }) => {
    const rect = document.getElementById('gameCanvas').getBoundingClientRect()
    return { x: rect.left + x * 32 + 16 - window.gameState.scrollOffset.x, y: rect.top + y * 32 + 16 - window.gameState.scrollOffset.y }
  }, { x, y })
}

test('[E09591] normal game build card, Flame Carpet drawing and direct game entity clicks', async({ page }) => {
  if (process.env.CFB_GENERATE_FLARE_CARPET_SCENARIO === '1') {
    await prepareRegressionScenario(page, '419&size=64&players=2')
    const save = await page.evaluate(async({ markerId, visitorId, witnessId }) => {
      const { saveGame } = await import('/src/saveGame.js')
      const { decodeSaveObject } = await import('/src/saveFormat.js')
      const { getStoredItem } = await import('/src/storage/indexedDbStorage.js')
      const gs = window.gameState
      gs.shadowOfWarEnabled = false
      const { unit, building, human, enemy } = window.__regression
      const marker = unit('flareTank', human, 24, 24)
      marker.id = markerId
      const visitor = unit('ambulance', enemy, 28, 23)
      visitor.id = visitorId
      const witness = unit('tankerTruck', human, 25, 24)
      witness.id = witnessId
      building('vehicleFactory', human, 18, 19)
      building('fireDepartment', human, 18, 27)
      building('powerPlant', enemy, 27, 26)
      gs.money = 50000
      saveGame('Zippo Flame Carpet scenario')
      return decodeSaveObject(getStoredItem('rts_save_Zippo Flame Carpet scenario'))
    }, { markerId, visitorId, witnessId })
    writeFileSync('tests/fixtures/dev-scenarios/' + scenarioId + '.json.gz', gzipSync(JSON.stringify(save)))
    expect(JSON.parse(save.state).units.some(unit => unit.id === markerId)).toBe(true)
    return
  }
  await loadSharedScenario(page, scenarioId, markerId)
  await page.evaluate(id => {
    const gs = window.gameState
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    const unit = gs.units.find(u => u.id === id)
    unit.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, unit)
  }, markerId)
  const buildCard = page.locator('[data-unit-type="flareTank"]')
  await expect(buildCard).toContainText('Zippo Flame Tank')
  const origin = await point(page, 25, 22)
  await page.mouse.move(origin.x, origin.y)
  await page.mouse.down()
  const button = page.locator('[data-map-action-menu="true"] [data-id="flameCarpet"]')
  await expect(button).toBeVisible()
  await page.waitForTimeout(300)
  const box = await button.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.up()
  await expect(page.locator('#gameCanvas')).toHaveAttribute('data-map-order-draft', 'flameCarpet')
  const start = await point(page, 25, 21), end = await point(page, 27, 21)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 10 })
  expect(await page.evaluate(() => (window.gameState.oilTrails || []).length)).toBe(0)
  await page.mouse.up()
  await expect(page.locator('#gameCanvas')).not.toHaveAttribute('data-map-order-draft')
  expect(await page.evaluate(() => window.gameState.oilTrails)).toEqual([])
  await page.evaluate(() => { window.gameState.gamePaused = false })
  await expect.poll(() => page.evaluate(() => window.gameState.oilTrails.length)).toBe(3)
  await page.evaluate(() => { window.gameState.gamePaused = true })
  expect(await page.evaluate(() => window.gameState.oilTrails.map(tile => [tile.x, tile.y]))).toEqual([[25, 21], [26, 21], [27, 21]])
  expect(await page.evaluate(() => window.gameState.oilTrails.map(tile => tile.expiresAt - tile.litAt))).toEqual([20000, 20000, 20000])
  const restored = await page.evaluate(async id => {
    const { saveGame, loadGame, waitForSavedGamePreparation } = await import('/src/saveGame.js')
    const before = window.gameState.units.find(u => u.id === id).flareCarpetReadyAt
    saveGame('Synthetic Flame Carpet roundtrip')
    if (!loadGame('rts_save_Synthetic Flame Carpet roundtrip')) throw Error('Normal save could not be restored')
    await waitForSavedGamePreparation()
    const gs = window.gameState
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    const unit = gs.units.find(u => u.id === id)
    unit.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, unit)
    return { marks: gs.oilTrails.map(tile => [tile.x, tile.y]), durations: gs.oilTrails.map(tile => tile.expiresAt - tile.litAt), before, after: unit.flareCarpetReadyAt }
  }, markerId)
  expect(restored.marks).toEqual([[25, 21], [26, 21], [27, 21]])
  expect(restored.durations).toEqual([20000, 20000, 20000])
  expect(restored.after).toBe(restored.before)
  // Direct clicks now issue ordinary persistent attack orders.
  const initial = await page.evaluate(({ markerId, visitorId }) => {
    const gs = window.gameState
    const tank = gs.units.find(unit => unit.id === markerId)
    tank.flareCarpetReadyAt = 0
    tank.flareJet = null
    return gs.units.find(unit => unit.id === visitorId).health
  }, { markerId, visitorId })
  await page.waitForTimeout(600)
  const enemy = await point(page, 28, 23)
  await page.mouse.click(enemy.x, enemy.y)
  expect(await page.evaluate(id => window.gameState.units.find(u => u.id === id).target?.id, markerId)).toBe(visitorId)
  await page.evaluate(() => { window.gameState.gamePaused = false })
  await expect.poll(() => page.evaluate(() => window.gameState.oilTrails.some(t => t.x === 28 && t.y === 23))).toBe(true)
  await expect.poll(() => page.evaluate(id => window.gameState.units.find(u => u.id === id)?.health, visitorId)).toBeLessThan(initial)
  await page.evaluate(id => {
    const gs = window.gameState
    gs.gamePaused = true
    gs.units.find(unit => unit.id === id).flareCarpetReadyAt = 0
  }, markerId)
  const building = await point(page, 27, 26)
  await page.mouse.click(building.x, building.y)
  await page.evaluate(() => { window.gameState.gamePaused = false })
  await expect.poll(() => page.evaluate(() => window.gameState.fires.some(f => window.gameState.mapGrid[f.y][f.x].building?.type === 'powerPlant'))).toBe(true)
  const destruction = await page.evaluate(({ markerId, witnessId }) => {
    const gs = window.gameState
    const witness = gs.units.find(unit => unit.id === witnessId)
    gs.units.find(unit => unit.id === markerId).health = 0
    gs.gamePaused = false
    return { marks: gs.oilTrails.length, neighbourHealth: witness.health }
  }, { markerId, witnessId })
  await expect.poll(() => page.evaluate(id => window.gameState.units.some(u => u.id === id), markerId)).toBe(false)
  const after = await page.evaluate(() => window.gameState.oilTrails.length)
  expect(after).toBeGreaterThan(destruction.marks)
  await expect.poll(() => page.evaluate(id => window.gameState.units.find(u => u.id === id)?.health, witnessId)).toBeLessThan(destruction.neighbourHealth)
})

test('[E09592] Zippo build card queues and spawns the fictional vehicle through ordinary production', async({ page }) => {
  test.skip(process.env.CFB_GENERATE_FLARE_CARPET_SCENARIO === '1')
  await loadSharedScenario(page, scenarioId, markerId)
  await page.evaluate(() => {
    window.gameState.gamePaused = false
    window.gameState.speedMultiplier = 5
  })
  await page.locator('button.tab-button[data-tab="units"]').click()
  const card = page.locator('button.production-button.unlocked[data-unit-type="flareTank"]')
  await expect(card).toBeVisible()
  await expect(card).not.toHaveClass(/disabled/)
  const before = await page.evaluate(() => window.gameState.units.filter(unit => unit.type === 'flareTank').length)
  await card.click({ position: { x: 8, y: 8 } })
  await expect.poll(() => page.evaluate(() => window.gameState.units.filter(unit => unit.type === 'flareTank').length),
    { timeout: 35000 }).toBe(before + 1)
  await page.evaluate(() => { window.gameState.gamePaused = true })
})

test('[E09594] actual recorded game click replays the same Flame Carpet board state', async({ page }) => {
  test.skip(process.env.CFB_GENERATE_FLARE_CARPET_SCENARIO === '1')
  await loadSharedScenario(page, scenarioId, markerId)
  await page.evaluate(async id => {
    const gs = window.gameState
    const unit = gs.units.find(entry => entry.id === id)
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    unit.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, unit)
    const { startReplayRecording } = await import('/src/replaySystem.js')
    startReplayRecording()
  }, markerId)
  const target = await point(page, 28, 23)
  await page.mouse.click(target.x, target.y)
  await page.evaluate(() => { window.gameState.gamePaused = false })
  await expect.poll(() => page.evaluate(() => window.gameState.oilTrails.length)).toBe(1)
  await page.waitForTimeout(300)
  const recorded = await page.evaluate(async() => {
    const { stopReplayRecording, listReplays, loadReplay } = await import('/src/replaySystem.js')
    const { getStoredItem } = await import('/src/storage/indexedDbStorage.js')
    stopReplayRecording()
    const replay = listReplays()[0]
    const saved = JSON.parse(getStoredItem(replay.key))
    const marks = window.gameState.oilTrails.map(tile => [tile.x, tile.y, tile.kind, tile.expiresAt - tile.litAt])
    await loadReplay(replay.key)
    return { marks, commands: saved.commands.map(entry => entry.command.command) }
  })
  expect(recorded.marks).toEqual([[28, 23, 'carpet', 20000]])
  expect(recorded.commands).toContain('attack')
  await expect.poll(() => page.evaluate(() => ({
    finished: window.gameState.replay.playbackFinished,
    marks: window.gameState.oilTrails.map(tile => [tile.x, tile.y, tile.kind, tile.expiresAt - tile.litAt])
  }))).toEqual({ finished: true, marks: recorded.marks })
})


test('[E09820] painted tile animation uses the existing atlas, restores its clock and fades at 20 simulation seconds', async({ page }) => {
  await loadSharedScenario(page, 'E09820', markerId)
  const evidence = await page.evaluate(async id => {
    const { restoreOilTrails, updateOilTrailEffects, FLARE_CARPET_TILE_LIFETIME, FLARE_CARPET_COOLDOWN } = await import('/src/game/oilTrails.js')
    const { renderFires } = await import('/src/rendering/fireRenderer.js')
    const { prepareFireSprites } = await import('/src/rendering/fireSprites.js')
    const { setFireDetail } = await import('/src/config.js')
    const gs = window.gameState
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    const unit = gs.units.find(entry => entry.id === id)
    const now = gs.simulationTime
    // Synthetic presentation fixture: use the same normal persisted record,
    // without modifying an attack order or the game's command processing.
    const mark = { x: 25, y: 21, kind: 'carpet', litAt: now, expiresAt: now + FLARE_CARPET_TILE_LIFETIME }
    restoreOilTrails(gs, gs.mapGrid, [mark])
    unit.flareCarpetReadyAt = now + FLARE_CARPET_COOLDOWN
    unit.flareJet = { cells: [{ x: 25, y: 21 }], next: 0, heading: 0 }
    await prepareFireSprites()
    setFireDetail('high')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d')
    const scroll = { x: 22 * 32, y: 20 * 32 }
    const pixels = (age, units) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      renderFires(ctx, { ...gs, simulationTime: now + age, fires: [] }, gs.mapGrid, units, scroll)
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      let visible = 0
      for (let i = 3; i < image.length; i += 4) if (image[i]) visible++
      return visible
    }
    const flash = pixels(250, [unit])
    const fireOnly = pixels(250, [])
    const stillBurning = pixels(9500, [])
    const expires = pixels(20000, [])
    gs.simulationTime = now + 10000
    restoreOilTrails(gs, gs.mapGrid, JSON.parse(JSON.stringify(gs.oilTrails)))
    const remaining = gs.oilTrails[0].expiresAt - gs.simulationTime
    gs.simulationTime = now + 19999
    updateOilTrailEffects(gs, gs.mapGrid, [], 0)
    const beforeExpiry = gs.oilTrails.length
    gs.simulationTime = now + 20000
    updateOilTrailEffects(gs, gs.mapGrid, [], 0)
    return { flash, fireOnly, stillBurning, expires, remaining, beforeExpiry, afterExpiry: gs.oilTrails.length }
  }, markerId)
  expect(evidence.flash).toBeGreaterThan(evidence.fireOnly)
  expect(evidence.fireOnly).toBeGreaterThan(100)
  expect(evidence.stillBurning).toBeGreaterThan(100)
  expect(evidence).toMatchObject({ expires: 0, remaining: expect.closeTo(10000, 7), beforeExpiry: 1, afterExpiry: 0 })
})

test('[E09861] Zippo follows the remote fire key, requires its gunner and consumes one charge', async({ page }) => {
  await loadSharedScenario(page, scenarioId, markerId)
  const starting = await page.evaluate(id => {
    const gs = window.gameState
    const unit = gs.units.find(u => u.id === id)
    unit.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, unit)
    unit.turretDirection = -Math.PI / 2
    const gunner = unit.crew.gunner
    unit.crew.gunner = false
    gs.gamePaused = false
    return { gunner, ammo: unit.ammunition }
  }, markerId)
  expect(starting).toEqual({ gunner: true, ammo: 12 })
  await page.keyboard.down('Space')
  await page.waitForTimeout(400)
  await page.keyboard.up('Space')
  expect(await page.evaluate(id => {
    const unit = window.gameState.units.find(u => u.id === id)
    unit.crew.gunner = true
    return unit.ammunition
  }, markerId)).toBe(12)
  await page.keyboard.down('Space')
  await expect.poll(() => page.evaluate(() => window.gameState.oilTrails.map(tile => [tile.x, tile.y])))
    .toEqual([[24, 23], [24, 22], [24, 21], [24, 20], [24, 19]])
  await page.keyboard.up('Space')
  expect(await page.evaluate(id => window.gameState.units.find(u => u.id === id).ammunition, markerId)).toBe(11)
})

test('[E09862] Zippo closes from outside range before turning and firing on a building', async({ page }) => {
  await loadSharedScenario(page, scenarioId, markerId)
  await page.evaluate(async id => {
    const gs = window.gameState
    const { removeUnitOccupancy, updateUnitOccupancy } = await import('/src/units.js')
    const unit = gs.units.find(u => u.id === id)
    removeUnitOccupancy(unit, gs.occupancyMap)
    unit.x = 20 * 32
    unit.tileX = 20
    updateUnitOccupancy(unit, -1, -1, gs.occupancyMap)
    unit.turretDirection = Math.PI
    unit.selected = true
    gs.shadowOfWarEnabled = false
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, unit)
    gs.gamePaused = true
  }, markerId)
  const building = await point(page, 27, 26)
  await page.mouse.click(building.x, building.y)
  await page.evaluate(() => { window.gameState.gamePaused = false })
  await expect.poll(() => page.evaluate(() => window.gameState.fires.some(f => window.gameState.mapGrid[f.y][f.x].building?.type === 'powerPlant'))).toBe(true)
  expect(await page.evaluate(id => {
    const unit = window.gameState.units.find(u => u.id === id)
    return unit.tileX > 20 && Math.cos(unit.turretDirection) > 0 && unit.ammunition === 11
  }, markerId)).toBe(true)
})
