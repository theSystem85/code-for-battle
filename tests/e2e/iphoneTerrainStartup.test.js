import { test, expect, devices } from '@playwright/test'

const { viewport, deviceScaleFactor, userAgent, isMobile, hasTouch } = devices['iPhone 14 Pro Max']
test.use({ viewport, deviceScaleFactor, userAgent, isMobile, hasTouch })

test('[E00316] restores grass, sand transitions and both crystals on the first prepared page after interrupted downloads', async({ page }) => {
  await page.route('**/terrain-fixture', route => route.fulfill({
    contentType: 'text/html',
    body: '<meta name="viewport" content="width=device-width, initial-scale=1"><canvas id="gameCanvas"></canvas>'
  }))
  const attempts = new Map()
  await page.route(/(meadow|crystals_q90_1024x1024\.final)\.webp(\?.*)?$/, route => {
    // Offline retention fetches a separate copy without decoding it.
    if (route.request().resourceType() !== 'image') return route.continue()
    const url = route.request().url()
    attempts.set(url, (attempts.get(url) || 0) + 1)
    return attempts.get(url) === 1 ? route.abort() : route.continue()
  })
  await page.goto('/terrain-fixture')
  const result = await page.evaluate(async() => {
    const { MapRenderer } = await import('/src/rendering/mapRenderer.js')
    const { TextureManager } = await import('/src/rendering/textureManager.js')
    const { createTerrainByteBudget } = await import('/src/rendering/prepared/terrainCacheState.js')
    const manager = new TextureManager()
    const renderer = new MapRenderer(manager)
    await Promise.all([renderer.organicTerrain.readiness, manager.preloadAllTextures()])
    const grid = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => ({ type: 'land', biome: 'grass' })))
    grid[0][0].biomeBlend = { biome: 'sand', alpha: 0.5, cornerWeights: [1, 0, 0, 1] }
    grid[0][1].ore = true
    grid[0][2].seedCrystal = true
    const budget = createTerrainByteBudget({ residentBytes: 16777216, stagingBytes: 8388608 })
    await renderer.organicTerrain.prepareRasterCaches(32, undefined, budget)
    const pages = await renderer.prepareStaticTerrain(grid, { budget, density: 2 })
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    const ctx = canvas.getContext('2d')
    ctx.drawImage(pages.pages.get('0,0').preparedRaster.image, 4, 4, 1024, 1024, 0, 0, 512, 512)
    const sample = x => ctx.getImageData(x, 16, 1, 1).data[0]
    const pixels = x => ctx.getImageData(x, 0, 32, 32).data
    renderer.drawCrystalGlow = () => {}
    const before = [pixels(32), pixels(64)]
    renderer.drawResourceOverlays(ctx, grid, 0, 0, 16, 16, 0, 0, true)
    const crystals = ['ore', 'seedCrystal'].map((type, i) => {
      const after = pixels((i + 1) * 32)
      return !!renderer.getResourceSprite(type, i + 1, 0, 1)?.image && after.some((value, j) => value !== before[i][j])
    })
    pages.close()
    return { bytes: manager.defaultCrystalSheetImage.naturalWidth * manager.defaultCrystalSheetImage.naturalHeight * 4, sand: sample(1), grass: sample(30), crystals }
  })
  expect([...attempts.values()]).toEqual([2, 2])
  expect(result.bytes).toBeLessThan(600000)
  expect(result.grass).toBeGreaterThan(0)
  expect(result.sand).toBeGreaterThan(result.grass + 40)
  expect(result.crystals).toEqual([true, true])
})

test('[E00317] first bridge deck survives a refused bake and restored span identities', async({ page }) => {
  await page.route('**/bridge-fixture', route => route.fulfill({ contentType: 'text/html', body: '<canvas width="256" height="128"></canvas>' }))
  let attempts = 0
  await page.route('**/river-bridge.webp', route => ++attempts === 1 ? route.abort() : route.continue())
  await page.goto('/bridge-fixture')
  const results = await page.evaluate(async() => {
    const { prepareBridges, renderBridges } = await import('/src/rendering/bridgeRenderer.js')
    const { restoreBridges } = await import('/src/game/bridgeRoads.js')
    const ctx = document.querySelector('canvas').getContext('2d')
    const grid = Array.from({ length: 4 }, () => Array.from({ length: 8 }, () => ({ type: 'street' })))
    const records = [{ x: 1, y: 1, vertical: false, health: 100, length: 5 }]
    restoreBridges(grid, records)
    const draw = () => {
      ctx.clearRect(0, 0, 256, 128)
      renderBridges(ctx, grid, { x: 0, y: 0 }, 0, 0, 8, 4)
      return ctx.getImageData(80, 48, 64, 32).data.filter((value, i) => i % 4 === 3 && value > 128).length
    }
    const original = window.HTMLCanvasElement.prototype.getContext
    try {
      window.HTMLCanvasElement.prototype.getContext = () => null
      await prepareBridges(grid, 2)
    } finally {
      window.HTMLCanvasElement.prototype.getContext = original
    }
    const first = draw()
    await prepareBridges(grid, 2)
    restoreBridges(grid, records)
    return [first, draw()]
  })
  expect(attempts).toBeGreaterThan(1)
  for (const opaque of results) expect(opaque).toBeGreaterThan(1500)
})
