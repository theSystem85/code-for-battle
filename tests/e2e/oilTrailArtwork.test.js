import { expect, test } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { writeFile } from 'node:fs/promises'

test('[E09921] lit oil keeps its dark base pixels and adds the flame artwork', async({ page }) => {
  await page.route('**/__oil-artwork-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }))
  await page.goto('/__oil-artwork-fixture')
  const result = await page.evaluate(async() => {
    const { prepareOilSprites, renderOilTrails } = await import('/src/rendering/oilTrailRenderer.js')
    const { prepareFireSprites } = await import('/src/rendering/fireSprites.js')
    await prepareFireSprites()
    prepareOilSprites()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const grid = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ({ type: 'land', fire: true })))
    const mark = { x: 1, y: 1, expiresAt: 2000, litAt: null }
    const state = { simulationTime: 100, oilTrails: [mark] }
    function paint() {
      ctx.clearRect(0, 0, 128, 128)
      renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
      return [...ctx.getImageData(0, 0, 128, 128).data]
    }
    const before = paint()
    mark.litAt = 0
    const litBase = paint()
    grid[1][1].fire = false
    const litOverlay = paint()
    return {
      unlitPixels: before.filter((v, i) => i % 4 === 3 && v > 0).length,
      baseDifferences: before.reduce((n, v, i) => n + (v !== litBase[i]), 0),
      flameDifferences: litBase.reduce((n, v, i) => n + (v !== litOverlay[i]), 0)
    }
  })
  expect(result.unlitPixels).toBeGreaterThan(0)
  expect(result.baseDifferences).toBe(0)
  expect(result.flameDifferences).toBeGreaterThan(0)
})

test('[E09926] diagonal, horizontal, vertical and turn oil marks render as one continuous track', async({ page }, testInfo) => {
  await page.route('**/__oil-track-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }))
  await page.goto('/__oil-track-fixture')
  const result = await page.evaluate(async() => {
    const { prepareOilSprites, renderOilTrails } = await import('/src/rendering/oilTrailRenderer.js')
    const { publishCanvasViewport } = await import('/src/rendering/prepared/canvasViewportRegistry.js')
    prepareOilSprites()
    const TILE = 32
    const DENSITY = 2
    // Isolate base-ink pixels by suppressing the low-detail fixture's flame
    // ellipses; the overlay and tile ownership are separately verified.
    const grid = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => ({ type: 'land', fire: true })))
    const patterns = {
      horizontal: [[1, 1], [2, 1], [3, 1]],
      vertical: [[1, 1], [1, 2], [1, 3]],
      diagonal: [[1, 1], [2, 2], [3, 3]],
      turn: [[1, 1], [2, 1], [2, 2], [2, 3]]
    }
    const centre = ([x, y]) => [(x + 0.5) * TILE, (y + 0.5) * TILE]
    const paint = (cells, lit, scroll) => {
      const canvas = document.createElement('canvas')
      canvas.width = 160 * DENSITY
      canvas.height = 160 * DENSITY
      publishCanvasViewport(canvas, { logicalWidth: 160, logicalHeight: 160, density: DENSITY })
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.scale(DENSITY, DENSITY)
      ctx.ellipse = () => {}
      const state = { simulationTime: 100, oilTrails: cells.map(([x, y]) => ({ x, y, litAt: lit ? 0 : null, expiresAt: 5000 })) }
      renderOilTrails(ctx, state, scroll || { x: 0, y: 0 }, grid)
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      return {
        image: canvas.toDataURL('image/png'),
        alphaAt: (x, y) => pixels[(Math.round(y * DENSITY) * canvas.width + Math.round(x * DENSITY)) * 4 + 3]
      }
    }
    const samples = []
    for (const [name, cells] of Object.entries(patterns)) {
      const unlit = paint(cells, false)
      // Continuity: sample every edge between mark centres, including the
      // exact midpoint. Stair-stepped connector stamps leave gaps or breaks
      // there; one smooth track keeps every sample inked.
      const gaps = []
      for (let i = 0; i + 1 < cells.length; i++) {
        const [x0, y0] = centre(cells[i])
        const [x1, y1] = centre(cells[i + 1])
        for (let n = 0; n <= 8; n++) {
          const t = n / 8
          if (unlit.alphaAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t) < 64) gaps.push([i, n])
        }
      }
      // Ignition must not recolour the dark base artwork.
      const lit = paint(cells, true)
      let baseDifferences = 0
      for (let n = 0; n < 160 * 160; n++) {
        const x = n % 160, y = (n - x) / 160
        if (unlit.alphaAt(x, y) !== lit.alphaAt(x, y)) baseDifferences++
      }
      samples.push({ name, gaps, baseDifferences, image: unlit.image })
    }
    // Camera scroll: the same world ink moves exactly with the viewport.
    const scrolled = paint(patterns.diagonal, false, { x: TILE, y: TILE })
    const still = paint(patterns.diagonal, false)
    const shift = still.alphaAt(48, 48) === scrolled.alphaAt(16, 16) && scrolled.alphaAt(16, 16) > 64
    return { samples, shift, scrolledImage: scrolled.image }
  })
  for (const sample of result.samples) {
    await testInfo.attach(sample.name, { body: Buffer.from(sample.image.split(',')[1], 'base64'), contentType: 'image/png' })
    expect(sample.gaps, sample.name).toEqual([])
    expect(sample.baseDifferences, sample.name).toBe(0)
  }
  await testInfo.attach('diagonal-scrolled', { body: Buffer.from(result.scrolledImage.split(',')[1], 'base64'), contentType: 'image/png' })
  expect(result.shift).toBe(true)
})

test('[E09927] the separate flame overlay still appears on lit oil without changing the dark base', async({ page }) => {
  await page.route('**/__oil-track-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }))
  await page.goto('/__oil-track-fixture')
  const result = await page.evaluate(async() => {
    const { prepareOilSprites, renderOilTrails } = await import('/src/rendering/oilTrailRenderer.js')
    const { publishCanvasViewport } = await import('/src/rendering/prepared/canvasViewportRegistry.js')
    prepareOilSprites()
    const grid = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => ({ type: 'land', fire: true })))
    const state = { simulationTime: 100, oilTrails: [{ x: 1, y: 1, litAt: null, expiresAt: 2000 }, { x: 2, y: 2, litAt: null, expiresAt: 2000 }] }
    const paint = (baseOnly = false) => {
      // Compare equivalent fresh contexts: on this Chromium build the first
      // readback of a reused Canvas can switch raster backends, affecting even
      // two identical unlit paints. Fresh contexts avoid that confounder.
      const canvas = document.createElement('canvas')
      canvas.width = 128
      canvas.height = 128
      publishCanvasViewport(canvas, { logicalWidth: 128, logicalHeight: 128, density: 1 })
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (baseOnly) ctx.ellipse = () => {}
      renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
      return [...ctx.getImageData(0, 0, 128, 128).data]
    }
    const unlit = paint()
    state.oilTrails.forEach(t => { t.litAt = 0 })
    // Isolate the base artwork while allowing tile-owned flames on fire tiles.
    const lit = paint(true)
    grid[1][1].fire = false
    grid[2][2].fire = false
    const withFlames = paint()
    let flameDifferences = 0
    let baseDifferences = 0
    for (let n = 0; n < 128 * 128 * 4; n++) {
      if (withFlames[n] !== lit[n]) flameDifferences++
      if (lit[n] !== unlit[n]) baseDifferences++
    }
    return { flameDifferences, baseDifferences }
  })
  // The diagonal pair keeps its dark track when lit; only the flame overlay changes.
  expect(result.baseDifferences).toBe(0)
  expect(result.flameDifferences).toBeGreaterThan(0)
})

test('[E10027] ordinary oil follows sampled arbitrary movement and paints spaced upper flames', async({ page }, testInfo) => {
  await page.route('**/__oil-track-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }))
  await page.goto('/__oil-track-fixture')
  const result = await page.evaluate(async() => {
    const { prepareOilSprites, renderOilTrails } = await import('/src/rendering/oilTrailRenderer.js')
    const { publishCanvasViewport } = await import('/src/rendering/prepared/canvasViewportRegistry.js')
    prepareOilSprites()
    const grid = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => ({ type: 'land' })))
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    publishCanvasViewport(canvas, { logicalWidth: 128, logicalHeight: 128, density: 2 })
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.scale(2, 2)
    document.body.append(canvas)
    const a = { x: 1, y: 1, litAt: null, expiresAt: 5000 }, b = { x: 2, y: 1, litAt: null, expiresAt: 5000 }
    const state = { simulationTime: 100, humanPlayer: 'player1', oilTrails: [a] }
    const unit = { owner: 'player1', type: 'harvester', oilLeakActive: true, x: 22, y: 24 }
    renderOilTrails(ctx, state, { x: 0, y: 0 }, grid, [unit])
    state.oilTrails = [a, b]
    unit.x = 53; unit.y = 37
    function paint() {
      ctx.clearRect(0, 0, 128, 128)
      renderOilTrails(ctx, state, { x: 0, y: 0 }, grid, [unit])
    }
    paint()
    const pixels = (x, y) => Array.from(ctx.getImageData(Math.round(x * 2), Math.round(y * 2), 1, 1).data)
    const samples = Array.from({ length: 21 }, (_, i) => pixels(38 + 31 * i / 20, 40 + 13 * i / 20))
    const wrongAngle = pixels(54, 40)[3]
    const base = canvas.toDataURL()
    a.litAt = b.litAt = 0
    paint()
    const flames = Array.from({ length: 31 }, (_, i) => pixels(38 + 31 * i / 30, 37 + 13 * i / 30))
    const lit = canvas.toDataURL()
    grid[1][1].fire = grid[1][2].fire = true
    paint()
    const gridFireBefore = canvas.toDataURL()
    a.litAt = null
    grid[1][1].fire = false
    paint()
    const gridFireAfter = canvas.toDataURL()
    const leftChildGone = Array.from({ length: 10 }, (_, i) => pixels(38 + i * 1.8, 37 + i * 1.8 * 13 / 31)).every(p => p[0] < 100)
    const rightChildRemains = Array.from({ length: 8 }, (_, i) => pixels(65 + i * 0.75, 37 + (27 + i * 0.75) * 13 / 31)).some(p => p[0] > 150)
    a.litAt = 0
    grid[1][1].fire = grid[1][2].fire = false
    const { prepareFireSprites } = await import('/src/rendering/fireSprites.js')
    await prepareFireSprites()
    paint()
    const high = canvas.toDataURL()
    return { darkContinuous: samples.every(p => p[3] > 64), wrongAngle, flameCount: flames.filter(p => p[0] > 150 && p[1] > 70).length, base, lit, high, gridFireBefore, gridFireAfter, leftChildGone, rightChildRemains }
  })
  await writeFile(testInfo.outputPath('arbitrary-angle.png'), Buffer.from(result.base.split(',')[1], 'base64'))
  await testInfo.attach('arbitrary-angle', { path: testInfo.outputPath('arbitrary-angle.png'), contentType: 'image/png' })
  await writeFile(testInfo.outputPath('burning-arbitrary-angle.png'), Buffer.from(result.lit.split(',')[1], 'base64'))
  await testInfo.attach('burning-arbitrary-angle', { path: testInfo.outputPath('burning-arbitrary-angle.png'), contentType: 'image/png' })
  await writeFile(testInfo.outputPath('burning-arbitrary-angle-high.png'), Buffer.from(result.high.split(',')[1], 'base64'))
  await testInfo.attach('high-detail-flames', { path: testInfo.outputPath('burning-arbitrary-angle-high.png'), contentType: 'image/png' })
  await writeFile(testInfo.outputPath('grid-fired-oil.png'), Buffer.from(result.gridFireBefore.split(',')[1], 'base64'))
  await writeFile(testInfo.outputPath('one-grid-fire-extinguished.png'), Buffer.from(result.gridFireAfter.split(',')[1], 'base64'))
  expect(result.leftChildGone).toBe(true)
  expect(result.rightChildRemains).toBe(true)
  expect(result.high).not.toBe(result.base)
  expect(result.darkContinuous).toBe(true)
  expect(result.wrongAngle).toBe(0)
  expect(result.flameCount).toBeGreaterThan(12)
  expect(result.flameCount).toBeLessThan(31)
})
