import { expect, test } from '@playwright/test'
import { Buffer } from 'node:buffer'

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
    // Fire tiles keep the flame overlay out of the base-ink comparison; the
    // overlay itself is verified separately below.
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
    const paint = () => {
      // Compare equivalent fresh contexts: on this Chromium build the first
      // readback of a reused Canvas can switch raster backends, affecting even
      // two identical unlit paints. Fresh contexts avoid that confounder.
      const canvas = document.createElement('canvas')
      canvas.width = 128
      canvas.height = 128
      publishCanvasViewport(canvas, { logicalWidth: 128, logicalHeight: 128, density: 1 })
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      renderOilTrails(ctx, state, { x: 0, y: 0 }, grid)
      return [...ctx.getImageData(0, 0, 128, 128).data]
    }
    const unlit = paint()
    state.oilTrails.forEach(t => { t.litAt = 0 })
    // Fire tiles suppress the overlay, so this isolates the base artwork.
    const lit = paint()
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
