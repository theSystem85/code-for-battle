import { test, expect } from '@playwright/test'

// Real Chromium raster coverage, using only the ordinary terrain renderer.
test('[E11280] cached terrain pages remain opaque at fractional scroll and density after rebuild', async({ page }) => {
  await page.goto('/?seed=4&tutorial=0')
  const result = await page.evaluate(async() => {
    const { MapRenderer } = await import('/src/rendering/mapRenderer.js')
    const { TextureManager } = await import('/src/rendering/textureManager.js')
    const { assignMapBiomes } = await import('/src/game/mapBiomes.js')
    const manager = new TextureManager()
    await new Promise(resolve => manager.preloadAllTextures(resolve))
    const renderer = new MapRenderer(manager)
    await renderer.organicTerrain.readiness
    const grid = Array.from({ length: 32 }, (_, y) => Array.from({ length: 32 }, (_, x) => ({ type: Math.abs(x - y) < 2 ? 'street' : 'land' })))
    assignMapBiomes(grid, 9123, { activeSpriteSheetBiomeTag: 'mixed', mapBiomeRegionCount: 16,
      mapBiomeWeights: { grass: 50, soil: 25, sand: 25, snow: 0 }, mapSnowOnPlateaus: false })
    renderer.ensureCacheValidity(grid, true)
    const opts = { skipWaterBase: true, skipWaterSot: true }
    function bake() {
      const chunks = []
      for (let cy = 0; cy < 2; cy++) for (let cx = 0; cx < 2; cx++) {
        const chunk = renderer.getOrCreateChunk(cx, cy, cx * 16, cy * 16, cx * 16 + 16, cy * 16 + 16)
        renderer.updateChunkCache(chunk, grid, true, null, opts)
        chunks.push(chunk)
      }
      return chunks
    }
    const results = []
    function sample(chunks, rebuilt) {
      for (const density of [1, 1.5, 2, 2.5, 3]) for (const shift of [0, 0.125, 0.5, 0.875]) {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = Math.ceil(128 * density)
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.scale(density, density); ctx.imageSmoothingEnabled = false
        const sx = 448 + shift, sy = 448 + (1 - shift)
        for (const chunk of chunks) renderer.drawChunkRaster(ctx, chunk, chunk.offsetX - sx, chunk.offsetY - sy)
        const bytes = ctx.getImageData(0, 0, canvas.width, canvas.height).data
        let transparent = 0, minAlpha = 255
        for (let i = 3; i < bytes.length; i += 4) { minAlpha = Math.min(minAlpha, bytes[i]); if (bytes[i] !== 255) transparent++ }
        results.push({ density, shift, rebuilt, transparent, minAlpha })
      }
    }
    sample(bake(), false)
    renderer.markTileDirty(15, 15)
    sample(bake(), true)
    return results
  })
  expect(result).toHaveLength(40)
  expect(result.filter(item => item.transparent !== 0), JSON.stringify(result)).toEqual([])
})
