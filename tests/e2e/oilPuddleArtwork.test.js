import { expect, test } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { writeFile } from 'node:fs/promises'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E13100] stationary oil spot grows, uses normal fire, and moving oil extends within tiles', async({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/__oil-puddle-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }))
  await page.goto('/__oil-puddle-fixture')
  const result = await page.evaluate(async() => {
    const { prepareOilSprites, renderOilTrails } = await import('/src/rendering/oilTrailRenderer.js')
    const { prepareFireSprites, getFireSprites } = await import('/src/rendering/fireSprites.js')
    const { publishCanvasViewport } = await import('/src/rendering/prepared/canvasViewportRegistry.js')
    const { PreparedSmokeBatch } = await import('/src/rendering/preparedSmokeSprites.js')
    const { renderCriticalVehicleSmoke } = await import('/src/rendering/criticalVehicleSmoke.js')
    const { renderFires } = await import('/src/rendering/fireRenderer.js')
    prepareOilSprites()
    await prepareFireSprites()
    const grid = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => ({ type: 'land' })))
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    publishCanvasViewport(canvas, { logicalWidth: 256, logicalHeight: 256, density: 2 })
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.scale(2, 2)
    document.body.append(canvas)
    const sheet = getFireSprites()
    const original = ctx.drawImage.bind(ctx)
    const fireSizes = []
    ctx.drawImage = (source, ...args) => {
      if (source === sheet && args.length === 8) fireSizes.push([args[4], args[5], args[6], args[7]])
      return original(source, ...args)
    }
    const a = { x: 2, y: 2, expiresAt: 20000, litAt: null }
    const stationary = { humanPlayer: 'player1', simulationTime: 0, oilTrails: [a] }
    const stopped = { owner: 'player1', type: 'harvester', x: 64, y: 64, oilLeakActive: true }
    const paint = (state, unit, now, scroll = { x: 0, y: 0 }) => {
      state.simulationTime = now
      ctx.clearRect(0, 0, 256, 256)
      fireSizes.length = 0
      renderOilTrails(ctx, state, scroll, grid, [unit])
    }
    const area = () => {
      const pixels = ctx.getImageData(0, 0, 512, 512).data
      let visible = 0
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 45) visible++
      return visible
    }
    paint(stationary, stopped, 0); paint(stationary, stopped, 250)
    const early = area(), earlyImage = canvas.toDataURL()
    for (let t = 350; t <= 1950; t += 100) paint(stationary, stopped, t)
    stationary.oilTrails.push({ x: 3, y: 2, expiresAt: 20000, litAt: null })
    stationary.oilTrails.push({ x: 2, y: 3, expiresAt: 20000, litAt: null })
    for (let t = 2050; t <= 3950; t += 100) paint(stationary, stopped, t)
    const late = area(), lateImage = canvas.toDataURL()
    a.litAt = 4000
    paint(stationary, stopped, 4050)
    const normalFireWidth = Math.max(0, ...fireSizes.map(item => item[2]))
    const litImage = canvas.toDataURL()
    a.litAt = null
    paint(stationary, stopped, 4150)
    const extinguished = fireSizes.length === 0

    const moving = { humanPlayer: 'player1', simulationTime: 0, oilTrails: [{ x: 1, y: 1, expiresAt: 20000 }] }
    const driver = { owner: 'player1', type: 'harvester', x: 22, y: 24, oilLeakActive: true }
    paint(moving, driver, 0)
    driver.x = 30; driver.y = 26; paint(moving, driver, 100)
    driver.x = 38; driver.y = 28; paint(moving, driver, 200)
    driver.x = 46; driver.y = 30; paint(moving, driver, 300)
    const pixel = (x, y) => Array.from(ctx.getImageData(Math.round(x * 2), Math.round(y * 2), 1, 1).data)
    const subTileContinuous = [38, 42, 46, 50, 54, 58, 62].every(x => pixel(x, 40 + (x - 38) / 4)[3] > 60)
    const movingImage = canvas.toDataURL()
    moving.oilTrails[0].litAt = 400
    paint(moving, driver, 400)
    const smallFireWidth = Math.max(0, ...fireSizes.map(item => item[2]))
    const movingLitImage = canvas.toDataURL()

    // Existing ordinary burning state; check the actual rear fire draw anchor.
    ctx.clearRect(0, 0, 256, 256)
    fireSizes.length = 0
    const burning = { type: 'harvester', x: 96, y: 96, direction: 0, oilBurningUntil: 9000 }
    renderFires(ctx, { simulationTime: 500, fireTiles: [], smokeParticles: [] }, grid, [burning], { x: 0, y: 0 })
    const rearFire = fireSizes.find(item => item[2] === 18)
    const rearCorrect = rearFire && rearFire[0] + rearFire[2] / 2 < 112
    const smokeBatch = new PreparedSmokeBatch()
    ctx.clearRect(0, 0, 256, 256)
    const red = { type: 'tank-v2', x: 96, y: 96, direction: 0, health: 20, maxHealth: 100 }
    const smokeCount = renderCriticalVehicleSmoke(ctx, { simulationTime: 300, smokeParticles: [] }, [red], { x: 0, y: 0 }, smokeBatch)
    const smokeImage = canvas.toDataURL()
    return { early, late, normalFireWidth, extinguished, subTileContinuous, smallFireWidth, rearCorrect, smokeCount,
      images: { earlyImage, lateImage, litImage, movingImage, movingLitImage, smokeImage } }
  })
  for (const [name, data] of Object.entries(result.images)) {
    await writeFile(info.outputPath(name + '.png'), Buffer.from(data.split(',')[1], 'base64'))
  }
  expect(result.late).toBeGreaterThan(result.early * 1.5)
  expect(result.normalFireWidth).toBeGreaterThan(32)
  expect(result.extinguished).toBe(true)
  expect(result.subTileContinuous).toBe(true)
  expect(result.smallFireWidth).toBeLessThan(16)
  expect(result.rearCorrect).toBe(true)
  expect(result.smokeCount).toBe(1)
})

test('[E13101] actual ordinary vehicle movement samples real sub-tile oil artwork', async({ page }, info) => {
  await prepareRegressionScenario(page, '418&size=64&players=2')
  const id = await page.evaluate(async() => {
    const { registerDecorationLayout } = await import('/src/game/decorationLayoutRegistry.js')
    const gs = window.gameState
    // Neutral local test arena only; keep original tile state outside it.
    registerDecorationLayout(gs.mapGrid, null)
    for (let y = 18; y < 25; y++) for (let x = 18; x < 29; x++) {
      delete gs.mapGrid[y][x].tags
    }
    const unit = window.__regression.unit('harvester', window.__regression.human, 20, 20)
    unit.health = unit.maxHealth - 5
    unit.oilLeakObservedHealth = unit.health
    unit.oilLeakActive = true
    gs.gamePaused = false
    gs.speedMultiplier = 1
    window.unitCommandsHandler.handleMovementCommand([unit], 26 * 32, 22 * 32 + 8, gs.mapGrid)
    return unit.id
  })
  await page.waitForFunction(async() => {
    const { sampleOilVisualHistory } = await import('/src/rendering/oilVisualHistory.js')
    const gs = window.gameState
    const cache = sampleOilVisualHistory(gs, [], gs.simulationTime, () => null)
    return (gs.oilTrails || []).some(mark => cache.segments.get(mark)?.some(([x0, y0, x1, y1]) =>
      Math.hypot(x1 - x0, y1 - y0) > 5 && Math.floor(x0 / 32) === Math.floor(x1 / 32) && Math.floor(y0 / 32) === Math.floor(y1 / 32)))
  }, null, { timeout: 30000 })
  await page.evaluate(unitId => {
    const gs = window.gameState
    gs.gamePaused = true
    const unit = gs.units.find(u => u.id === unitId)
    if (unit) { gs.scrollOffset.x = Math.max(0, unit.x - 280); gs.scrollOffset.y = Math.max(0, unit.y - 180) }
  }, id)
  await page.locator('#gameCanvas').screenshot({ path: info.outputPath('real-moving-oil.png') })
})

test('[E13114] dense oil draws full translucent puddles with ordinary flame art, not track grids', async({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/__oil-density-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }))
  await page.goto('/__oil-density-fixture')
  const result = await page.evaluate(async() => {
    const { prepareOilSprites, renderOilTrails } = await import('/src/rendering/oilTrailRenderer.js')
    const { prepareFireSprites, getFireSprites } = await import('/src/rendering/fireSprites.js')
    const { publishCanvasViewport } = await import('/src/rendering/prepared/canvasViewportRegistry.js')
    prepareOilSprites()
    await prepareFireSprites()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    publishCanvasViewport(canvas, { logicalWidth: 256, logicalHeight: 256, density: 2 })
    const ctx = canvas.getContext('2d')
    ctx.scale(2, 2)
    document.body.append(canvas)
    const grid = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => ({ type: 'land' })))
    const state = { simulationTime: 100, oilTrails: [[2, 2], [3, 2], [2, 3], [3, 3]].map(([x, y]) => ({ x, y, litAt: null, expiresAt: 5000 })) }
    const fire = getFireSprites(), draws = []
    let strokes = 0, clips = 0
    const draw = ctx.drawImage.bind(ctx), stroke = ctx.stroke.bind(ctx), clip = ctx.clip.bind(ctx)
    ctx.drawImage = (source, ...args) => { draws.push({ fire: source === fire, width: args.at(-2), alpha: ctx.globalAlpha }); draw(source, ...args) }
    ctx.stroke = (...args) => { strokes++; stroke(...args) }
    ctx.clip = (...args) => { clips++; clip(...args) }
    renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
    const still = { strokes, clips, draws: draws.slice(), image: canvas.toDataURL() }
    state.oilTrails[0].litAt = 100
    // Established flame artwork after the new two-second visual fade.
    state.simulationTime = 2100
    ctx.clearRect(0, 0, 256, 256)
    draws.length = 0
    renderOilTrails(ctx, state, { x: 7, y: 9 }, grid)
    const burning = { draws: draws.slice(), image: canvas.toDataURL() }
    state.oilTrails[0].litAt = null
    state.oilTrails[3].expiresAt = 100
    ctx.clearRect(0, 0, 256, 256)
    strokes = 0; draws.length = 0
    renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
    return { still, burning, sparse: { strokes, draws, image: canvas.toDataURL() } }
  })
  for (const [name, frame] of Object.entries(result)) {
    await writeFile(info.outputPath(name + '.png'), Buffer.from(frame.image.split(',')[1], 'base64'))
  }
  expect(result.still.strokes).toBe(0)
  expect(result.still.clips).toBe(0)
  expect(result.still.draws).toHaveLength(4)
  expect(result.still.draws.every(item => item.width === 64 && item.alpha === 0.7)).toBe(true)
  expect(result.burning.draws.filter(item => item.fire).some(item => item.width > 32)).toBe(true)
  expect(result.burning.draws.filter(item => !item.fire).length).toBe(4)
  expect(result.sparse.strokes).toBeGreaterThan(0)
  expect(result.sparse.draws.every(item => item.width === 10 && !item.fire)).toBe(true)
})
