import { Buffer } from 'node:buffer'
import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'
import { gzipSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const scenarioId = 'E09588'
const unitId = 'oil-scenario-leaking-vehicle'

// Generate only in a disposable browser; the checked-in gzip is a normal save.
test('[E09588] oil trail normal save and virtual status survive game restore', async({ page }) => {
  if (process.env.CFB_GENERATE_OIL_SCENARIO === '1') {
    await prepareRegressionScenario(page, '419&size=64&players=2')
    const save = await page.evaluate(async({ unitId }) => {
      const { observeOilLeak } = await import('/src/game/oilTrails.js')
      const { saveGame } = await import('/src/saveGame.js')
      const { decodeSaveObject } = await import('/src/saveFormat.js')
      const { getStoredItem } = await import('/src/storage/indexedDbStorage.js')
      const gs = window.gameState
      const truck = window.__regression.unit('tankerTruck', window.__regression.human, 24, 24)
      truck.id = unitId
      observeOilLeak(truck, gs, gs.mapGrid, () => 0)
      truck.health -= 5
      observeOilLeak(truck, gs, gs.mapGrid, () => 0)
      truck.x += 32
      observeOilLeak(truck, gs, gs.mapGrid, () => 0)
      truck.x += 32
      observeOilLeak(truck, gs, gs.mapGrid, () => 0)
      truck.tileX = 26
      truck.tileY = 24
      // Fix fixture occupancy to center-based unit location before export.
      const { buildOccupancyMap } = await import('/src/units.js')
      gs.occupancyMap = buildOccupancyMap(window.gameInstance.units, gs.mapGrid)
      saveGame('Oil trail status scenario')
      return decodeSaveObject(getStoredItem('rts_save_Oil trail status scenario'))
    }, { unitId })
    writeFileSync('tests/fixtures/dev-scenarios/' + scenarioId + '.json.gz', gzipSync(JSON.stringify(save)))
    expect(JSON.parse(save.state).oilTrails).toHaveLength(3)
    return
  }
  await loadSharedScenario(page, scenarioId, unitId)
  const before = await page.evaluate(async id => {
    const { activateOilTrailEffect } = await import('/src/game/oilTrails.js')
    const { consumeUnitGas } = await import('/src/game/movementHelpers.js')
    const gs = window.gameState
    gs.gamePaused = true
    const unit = window.gameInstance.units.find(u => u.id === id)
    const gas = unit.gas
    consumeUnitGas(unit, 1)
    const activated = activateOilTrailEffect(gs, gs.mapGrid, 24, 24)
    return { count: gs.oilTrails.length, active: unit.oilLeakActive, fuelConsumed: gas - unit.gas, activated }
  }, unitId)
  expect(before).toEqual({ count: 3, active: true, fuelConsumed: 2, activated: true })
  await page.evaluate(() => { window.gameState.gamePaused = false })
  await expect.poll(async() => page.evaluate(() => window.gameState.oilTrails.filter(trail => trail.litAt != null).length)).toBe(3)
  await page.evaluate(() => { window.gameState.gamePaused = true })
})

test('[E09863] oil has layered reflections, connected drops and animated ignition at all prepared densities', async({ page }, testInfo) => {
  await loadSharedScenario(page, scenarioId, unitId)
  const samples = await page.evaluate(async() => {
    const { renderOilTrails } = await import('/src/rendering/oilTrailRenderer.js')
    const { renderFires } = await import('/src/rendering/fireRenderer.js')
    const { publishCanvasViewport } = await import('/src/rendering/prepared/canvasViewportRegistry.js')
    const { setFireDetail } = await import('/src/config.js')
    setFireDetail('high')
    const gs = window.gameState
    gs.gamePaused = true
    const scroll = { x: 23 * 32, y: 22 * 32 }
    const state = { simulationTime: 500, oilTrails: gs.oilTrails.map(t => ({ ...t, expiresAt: 4500 })) }
    const result = []
    for (const density of [1, 2, 3]) {
      const canvas = document.createElement('canvas')
      canvas.width = 160 * density
      canvas.height = 112 * density
      publishCanvasViewport(canvas, { logicalWidth: 160, logicalHeight: 112, density })
      const ctx = canvas.getContext('2d')
      ctx.scale(density, density)
      const draw = (lit, time) => {
        ctx.clearRect(0, 0, 160, 112)
        for (const t of state.oilTrails) t.litAt = lit ? 0 : null
        state.simulationTime = time
        renderOilTrails(ctx, state, scroll)
        renderFires(ctx, state, gs.mapGrid, [], scroll)
        return canvas.toDataURL()
      }
      const cold = draw(false, 500)
      const coldPixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const shades = new Set(new Uint32Array(coldPixels.data.buffer)).size
      const linked = ctx.getImageData(64 * density, 80 * density, 1, 1).data[3]
      const span = ctx.getImageData(64 * density, 72 * density, 1, 16 * density).data
      let width = 0
      for (let n = 3; n < span.length; n += 4) if (span[n] > 64) width++
      const hot = draw(true, 500)
      const animated = hot !== draw(true, 790)
      const paused = draw(true, 790) === draw(true, 790)
      result.push({ density, shades, width: width / density, linked, animated, paused, cold, hot })
    }
    return result
  })
  for (const sample of samples) {
    for (const phase of ['cold', 'hot']) {
      await testInfo.attach(phase + sample.density, { body: Buffer.from(sample[phase].split(',')[1], 'base64'), contentType: 'image/png' })
    }
    expect(sample.width).toBeGreaterThanOrEqual(2)
    expect(sample.width).toBeLessThanOrEqual(6)
    expect(sample.shades).toBeGreaterThan(50)
    expect(sample.linked).toBeGreaterThan(100)
    expect(sample.animated && sample.paused).toBe(true)
  }
})

test('[E09864] runtime settings control fresh stationary oil expiry and survive save and load', async({ page }) => {
  await loadSharedScenario(page, scenarioId, unitId)
  await page.evaluate(async() => {
    window.gameState.gamePaused = true
    const { openSettingsModal } = await import('/src/ui/settingsModal.js')
    openSettingsModal('runtime')
  })
  const input = page.locator('#settingsOilTrailSeconds')
  await expect(input).toHaveValue('45')
  await input.fill('17')
  await input.press('Tab')
  const result = await page.evaluate(async id => {
    const { closeSettingsModal } = await import('/src/ui/settingsModal.js')
    const { observeOilLeak, OIL_TRAIL_LIFETIME } = await import('/src/game/oilTrails.js')
    const { saveGame, loadGame, waitForSavedGamePreparation } = await import('/src/saveGame.js')
    const config = await import('/src/config.js')
    closeSettingsModal()
    const gs = window.gameState
    const unit = window.gameInstance.units.find(u => u.id === id)
    gs.gamePaused = true
    unit.oilLeakIdleMs = 0
    observeOilLeak(unit, gs, gs.mapGrid, undefined, 2500)
    const remaining = gs.oilTrails.find(t => t.x === 26 && t.y === 24).expiresAt - gs.simulationTime
    saveGame('Oil lifetime')
    config.setOilTrailLifetime(5000)
    if (!loadGame('rts_save_Oil lifetime')) throw Error('Could not reload oil save')
    await waitForSavedGamePreparation()
    return [OIL_TRAIL_LIFETIME, remaining, config.OIL_TRAIL_LIFETIME, window.gameInstance.units.find(u => u.id === id).oilLeakIdleMs]
  }, unitId)
  expect(result).toEqual([17000, 17000, 17000, 500])
})
