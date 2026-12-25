import { expect, test } from '@playwright/test'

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
