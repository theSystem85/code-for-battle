import { expect, test } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { writeFile } from 'node:fs/promises'

test('[E13140] transparent map decorations and crystals cover both ordinary oil shapes while flames fade independently', async({ page }, info) => {
  await page.route('**/__oil-foreground-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }))
  await page.goto('/__oil-foreground-fixture')
  const result = await page.evaluate(async() => {
    const { prepareOilSprites, renderOilTrails } = await import('/src/rendering/oilTrailRenderer.js')
    const { renderFires } = await import('/src/rendering/fireRenderer.js')
    const { prepareFireSprites, getFireSprites } = await import('/src/rendering/fireSprites.js')
    const { MapRenderer } = await import('/src/rendering/mapRenderer.js')
    const { publishCanvasViewport } = await import('/src/rendering/prepared/canvasViewportRegistry.js')
    const { setFireDetail } = await import('/src/config.js')
    setFireDetail('high')
    await prepareFireSprites()
    prepareOilSprites()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 640
    publishCanvasViewport(canvas, { logicalWidth: 320, logicalHeight: 320, density: 2 })
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.scale(2, 2)
    const grid = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({ type: 'land' })))
    grid[2][2].ore = true
    grid[4][6].ore = true
    const crystalImage = document.createElement('canvas')
    crystalImage.width = crystalImage.height = 32
    const crystal = crystalImage.getContext('2d')
    crystal.fillStyle = '#72dc9c'
    crystal.fillRect(12, 12, 8, 8)
    const manager = { allTexturesLoaded: true, selectCrystalTileByTags: () => ({ image: crystalImage, rect: { x: 0, y: 0, width: 32, height: 32 } }) }
    const map = new MapRenderer(manager)
    map.queueDecorativeChunk = () => {}
    map.captureOilForeground = true
    const decoration = document.createElement('canvas')
    decoration.width = decoration.height = 320
    const deco = decoration.getContext('2d')
    deco.fillStyle = '#d1a26a'
    // Overhanging foreground image pixels in the middle of the narrow track,
    // and over the body of the dense oil spot. Transparent surrounding pixels.
    deco.fillRect(60, 75, 8, 10)
    deco.fillRect(172, 140, 8, 8)
    const chunk = { decorativeCanvas: decoration, decorativeReadyAt: 0 }
    const state = { simulationTime: 5000, oilTrails: [[1, 2], [2, 2], [5, 4], [6, 4], [5, 5], [6, 5]].map(([x, y]) => ({ x, y, expiresAt: 20000, litAt: null })) }
    const scroll = { x: 0, y: 0 }
    const samples = [[64, 80], [80, 80], [176, 144], [208, 144], [52, 80], [176, 150]]
    const pixels = () => samples.map(([x, y]) => Array.from(ctx.getImageData(x * 2, y * 2, 1, 1).data))
    const background = () => {
      ctx.clearRect(0, 0, 320, 320)
      ctx.fillStyle = '#566a46'
      ctx.fillRect(0, 0, 320, 320)
      map.groupingMapGrid = grid
      map.drawOreOverlay(ctx, 2, 2, 64, 64, true)
      map.drawOreOverlay(ctx, 6, 4, 192, 128, true)
      map.oilForegroundPages.length = 0
      map.drawPreparedDecorations(ctx, chunk, grid, true, 0, 0, 1000, false)
    }
    const mask = ink => map.maskOilForeground(ink, grid, scroll, canvas, state)
    background(); const original = pixels()
    renderOilTrails(ctx, state, scroll, grid, []); const before = pixels()
    background(); renderOilTrails(ctx, state, scroll, grid, [], mask); const after = pixels()
    const image = canvas.toDataURL()
    const sheet = getFireSprites()
    const originalDraw = ctx.drawImage.bind(ctx)
    const strengths = []
    ctx.drawImage = (source, ...args) => {
      if (source === sheet) strengths.push(ctx.globalAlpha)
      return originalDraw(source, ...args)
    }
    const oilFade = (now) => {
      strengths.length = 0
      state.simulationTime = now
      background()
      renderOilTrails(ctx, state, scroll, grid, [], mask)
      return Math.max(0, ...strengths)
    }
    const track = state.oilTrails[0]
    track.litAt = 5000
    const trackFade = [5000, 6000, 7000].map(t => oilFade(t))
    track.litAt = null
    const trackOut = oilFade(7100)
    const pool = state.oilTrails[2]
    pool.litAt = 8000
    const poolFade = [8000, 9000, 10000].map(t => oilFade(t))
    pool.litAt = null
    const poolOut = oilFade(10100)
    const fire = { x: 4, y: 3, age: 0, suppression: 0 }
    grid[3][4].fire = fire
    const fireState = { fires: [fire], simulationTime: 10000 }
    const gridFade = [0, 1, 2, 80].map(age => {
      fire.age = age
      strengths.length = 0
      renderFires(ctx, fireState, grid, [], scroll)
      return Math.max(0, ...strengths)
    })
    fireState.fires = []
    delete grid[3][4].fire
    strengths.length = 0
    renderFires(ctx, fireState, grid, [], scroll)
    const gridOut = strengths.length
    const ordinaryBurningUnit = { type: 'harvester', x: 96, y: 96, direction: 0, oilBurningUntil: 15000 }
    renderFires(ctx, fireState, grid, [ordinaryBurningUnit], scroll)
    const unitOpacity = Math.max(0, ...strengths)
    return { original, before, after, image, trackFade, trackOut, poolFade, poolOut, gridFade, gridOut, unitOpacity }
  })
  await writeFile(info.outputPath('oil-under-foreground.png'), Buffer.from(result.image.split(',')[1], 'base64'))
  for (let i = 0; i < 4; i++) {
    expect(result.before[i]).not.toEqual(result.original[i])
    expect(result.after[i]).toEqual(result.original[i])
  }
  expect(result.after[4]).toEqual(result.before[4])
  expect(result.after[4]).not.toEqual(result.original[4])
  expect(Math.max(...result.after[5].map((value, i) => Math.abs(value - result.before[5][i])))).toBeLessThanOrEqual(1)
  expect(result.after[5]).not.toEqual(result.original[5])
  for (const fade of [result.trackFade, result.poolFade, result.gridFade]) {
    expect(fade[0]).toBe(0)
    expect(fade[1]).toBeCloseTo(0.425)
    expect(fade[2]).toBeCloseTo(0.85)
  }
  expect(result.gridFade[3]).toBeCloseTo(0.85)
  expect(result.trackOut).toBe(0)
  expect(result.poolOut).toBe(0)
  expect(result.gridOut).toBe(0)
  expect(result.unitOpacity).toBeCloseTo(0.85)
})
