import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'
import { gzipSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const scenarioId = 'E09590'
const engineId = 'oil-cleanup-fire-engine'

test('[E09590] existing fire-engine click service cleans both ordinary and lit oil marks', async({ page }) => {
  if (process.env.CFB_GENERATE_OIL_CLEANUP_SCENARIO === '1') {
    await prepareRegressionScenario(page, '419&size=64&players=2')
    const save = await page.evaluate(async({ engineId }) => {
      const { saveGame } = await import('/src/saveGame.js')
      const { decodeSaveObject } = await import('/src/saveFormat.js')
      const { getStoredItem } = await import('/src/storage/indexedDbStorage.js')
      const { restoreOilTrails } = await import('/src/game/oilTrails.js')
      const gs = window.gameState
      gs.shadowOfWarEnabled = false
      const engine = window.__regression.unit('fireEngine', window.__regression.human, 20, 24)
      engine.id = engineId
      restoreOilTrails(gs, gs.mapGrid, [
        { x: 25, y: 24, expiresAt: gs.simulationTime + 45000, litAt: null },
        { x: 26, y: 24, expiresAt: gs.simulationTime + 45000, litAt: null }
      ])
      saveGame('Oil cleanup service scenario')
      return decodeSaveObject(getStoredItem('rts_save_Oil cleanup service scenario'))
    }, { engineId })
    writeFileSync('tests/fixtures/dev-scenarios/' + scenarioId + '.json.gz', gzipSync(JSON.stringify(save)))
    expect(JSON.parse(save.state).oilTrails).toHaveLength(2)
    return
  }
  await loadSharedScenario(page, scenarioId, engineId)
  await page.evaluate(id => {
    const gs = window.gameState
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    const engine = gs.units.find(unit => unit.id === id)
    engine.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, engine)
  }, engineId)
  const canvas = page.locator('#gameCanvas')
  const box = await canvas.boundingBox()
  const point = await page.evaluate(() => ({
    x: 25 * 32 + 16 - window.gameState.scrollOffset.x, y: 24 * 32 + 16 - window.gameState.scrollOffset.y
  }))
  await page.mouse.move(box.x + point.x, box.y + point.y)
  await expect(canvas).toHaveClass(/move-into-mode/)
  await page.mouse.click(box.x + point.x, box.y + point.y)
  expect(await page.evaluate(id => Boolean(window.gameState.units.find(u => u.id === id).moveTarget), engineId)).toBe(true)
  await page.evaluate(() => { window.gameState.gamePaused = false })
  await expect.poll(() => page.evaluate(() => window.gameState.oilTrails.some(t => t.x === 25 && t.y === 24)), { timeout: 20000 }).toBe(false)
  const lit = await page.evaluate(async() => {
    const { activateOilTrailEffect } = await import('/src/game/oilTrails.js')
    const gs = window.gameState
    return activateOilTrailEffect(gs, gs.mapGrid, 26, 24)
  })
  expect(lit).toBe(true)
  await expect.poll(() => page.evaluate(() => window.gameState.oilTrails.length), { timeout: 10000 }).toBe(0)
})

test('[E09810] expired oil no longer offers service before the next simulation sweep', async({ page }) => {
  await loadSharedScenario(page, scenarioId, engineId)
  const before = await page.evaluate(id => {
    const gs = window.gameState
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    const engine = gs.units.find(unit => unit.id === id)
    engine.x = 24 * 32
    engine.y = 24 * 32
    engine.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, engine)
    for (const trail of gs.oilTrails) trail.expiresAt = gs.simulationTime
    return gs.oilTrails.length
  }, engineId)
  expect(before).toBe(2)
  const canvas = page.locator('#gameCanvas')
  const box = await canvas.boundingBox()
  const point = await page.evaluate(() => ({
    x: 25 * 32 + 16 - window.gameState.scrollOffset.x, y: 24 * 32 + 16 - window.gameState.scrollOffset.y
  }))
  await page.mouse.move(box.x + point.x, box.y + point.y)
  await expect(canvas).not.toHaveClass(/move-into-mode/)
  const result = await page.evaluate(async(id) => {
    const { updateFireSystem } = await import('/src/game/fireSystem.js')
    const { updateOilTrailEffects } = await import('/src/game/oilTrails.js')
    const gs = window.gameState
    const engine = gs.units.find(unit => unit.id === id)
    const water = engine.water
    updateFireSystem([engine], gs, gs.mapGrid, 100)
    const consumed = water - engine.water
    const sprayed = Boolean(engine.extinguishing)
    updateOilTrailEffects(gs, gs.mapGrid, [], 100)
    return { consumed, sprayed, remaining: gs.oilTrails.length }
  }, engineId)
  expect(result).toEqual({ consumed: 0, sprayed: false, remaining: 0 })
})
