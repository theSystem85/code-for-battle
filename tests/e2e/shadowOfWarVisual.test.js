import { expect, test } from '@playwright/test'
import sharp from 'sharp'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

async function runVisualFog(browser, testInfo, width, dpr) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: dpr,
    isMobile: width === 390, hasTouch: width === 390, storageState: 'tests/e2e/headlessMutedStorageState.json' })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await prepareRegressionScenario(page, 418, 64, 90000)
    // Neutral fixture: this synthetic visibility state is supplied directly.
    // No scouting logic, combat units, target selection or simulation updates.
    await page.evaluate(async width => {
      const state = window.gameState
      state.gamePaused = true
      state.shadowOfWarEnabled = true
      state.gridVisible = false
      state.occupancyVisible = false
      const { getGameRenderer } = await import('/src/rendering.js')
      const unitRenderer = getGameRenderer().unitRenderer
      state.visibilityMap = state.mapGrid.map((row, y) => row.map((_cell, x) => {
        const distance = Math.hypot(x - 24, y - 25)
        return { discovered: distance < 13, visible: distance < 6 }
      }))
      state.scrollOffset.x = 16 * 32
      state.scrollOffset.y = 16 * 32
      state.dragVelocity = { x: 0, y: 0 }
      const enemy = window.__regression.enemy
      // Ordinary unarmed service vehicles exercise the unchanged render gate.
      const visibleService = window.__regression.unit('tankerTruck', enemy, 23, 24)
      const hiddenService = window.__regression.unit('tankerTruck', enemy, 25, 32)
      const unknownService = window.__regression.unit('tankerTruck', enemy, 17, 39)
      const ctx = document.querySelector('#gameCanvas').getContext('2d')
      const visible = unitRenderer.collectVisibleUnits(ctx, [visibleService, hiddenService, unknownService], state.scrollOffset, [])
      window.__fogVisualProbe = {
        visibleUnit: visible.includes(visibleService), hiddenUnit: visible.includes(hiddenService), unknownUnit: visible.includes(unknownService),
        hiddenBuilding: getGameRenderer().buildingRenderer.shouldRenderBuilding({ owner: enemy, type: 'powerPlant', x: 17, y: 39, width: 2, height: 2, health: 100 }, state.scrollOffset, width, 844)
      }
      window.setInterval(() => document.querySelector('.skip-video-btn')?.click(), 300)
      // A deliberately bright neutral late-world mark inside an unknown cell
      // proves the final seal covers presentation artifacts as well as terrain.
      const effects = getGameRenderer().effectsRenderer
      const drawEffects = effects.render
      effects.render = function(ctx, ...args) {
        drawEffects.call(this, ctx, ...args)
        const scroll = args.at(-1)
        ctx.save()
        ctx.fillStyle = '#ff00ff'
        ctx.fillRect(19 * 32 + 12 - scroll.x, 38 * 32 + 12 - scroll.y, 8, 8)
        ctx.restore()
      }
      window.gameInstance.gameLoop.renderUpdateSnapshot()
    }, width)
    await page.waitForFunction(() => window.__fogVisualProbe)
    const probe = await page.evaluate(() => window.__fogVisualProbe)
    expect(probe).toEqual({ visibleUnit: true, hiddenUnit: false, unknownUnit: false, hiddenBuilding: false })
    // Still full game map, with a circular/diagonal visibility contour. Take
    // both actual camera captures; no static recreation of the screenshot.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const capture = async(name, worldX, worldY) => {
      const canvas = page.locator('#gameCanvas')
      const rect = await canvas.boundingBox()
      const scroll = await page.evaluate(() => ({ ...window.gameState.scrollOffset }))
      const actual = await canvas.evaluate((el, point) => {
        const box = el.getBoundingClientRect()
        const x = Math.floor((point.worldX - point.scroll.x) * el.width / box.width)
        const y = Math.floor((point.worldY - point.scroll.y) * el.height / box.height)
        return Array.from(el.getContext('2d').getImageData(x - 2, y - 2, 5, 5).data)
      }, { worldX, worldY, scroll })
      for (let i = 0; i < actual.length; i += 4) expect(actual.slice(i, i + 4)).toEqual([17, 17, 17, 255])
      const screenshot = await canvas.screenshot({ path: testInfo.outputPath(name), animations: 'disabled' })
      const { data, info } = await sharp(screenshot).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      const px = Math.floor((worldX - scroll.x) * info.width / rect.width)
      const py = Math.floor((worldY - scroll.y) * info.height / rect.height)
      expect(px).toBeGreaterThan(3)
      expect(py).toBeGreaterThan(3)
      expect(px).toBeLessThan(info.width - 3)
      expect(py).toBeLessThan(info.height - 3)
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const i = ((py + dy) * info.width + px + dx) * info.channels
          // The portrait bottom control tint can darken the final screen PNG
          // by one luma level. The underlying real canvas was proven exact
          // RGBA above; never accept brighter or colour-varying scene pixels.
          const rgb = Array.from(data.subarray(i, i + 3))
          expect(rgb.every(channel => channel === rgb[0] && channel >= 16 && channel <= 17)).toBe(true)
        }
      }
    }
    // Real composited map PNG, not merely the cached mask. This uncharted
    // world patch remains exactly opaque in both camera positions.
    await capture('fog-map.png', 19 * 32 + 16, 38 * 32 + 16)
    await page.evaluate(() => { window.gameState.scrollOffset.x += 47.375; window.gameState.scrollOffset.y += 53.625; window.gameInstance.gameLoop.renderUpdateSnapshot() })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await capture('fog-map-scroll.png', 19 * 32 + 16, 38 * 32 + 16)

    const measured = await page.evaluate(async() => {
      const { ShadowOfWarOverlayRenderer, buildShadowOfWarOverlayPixels } = await import('/src/rendering/shadowOfWarOverlay.js')
      const { getMapRenderer } = await import('/src/rendering.js')
      // The world painter is deliberately content-neutral. Compare two very
      // different underlying colours: every uncharted output pixel must be
      // identical, including scaled/fractional edge pixels. This measures the
      // real Canvas composition, not only the cached alpha array.
      const map = Array.from({ length: 12 }, (_, y) => Array.from({ length: 20 }, (_, x) => ({
        discovered: x < 12 + Math.floor(y / 3), visible: x < 4 + Math.floor(y / 4)
      })))
      const bake = buildShadowOfWarOverlayPixels(map)
      const alphaValues = new Set()
      let bakedLeak = 0
      for (let y = 0; y < bake.height; y++) {
        for (let x = 0; x < bake.width; x++) {
          const alpha = bake.pixels[(y * bake.width + x) * 4 + 3]
          alphaValues.add(alpha)
          if (!map[Math.floor(y / bake.superSample)][Math.floor(x / bake.superSample)].discovered && alpha !== 255) bakedLeak++
        }
      }
      const sampleTileAlpha = (tileX, tileY) => {
        const px = tileX * bake.superSample + (bake.superSample >> 1)
        const py = tileY * bake.superSample + (bake.superSample >> 1)
        return bake.pixels[(py * bake.width + px) * 4 + 3]
      }
      // Interior plateaus: observed 0%, explored-hidden ~50%, uncharted 100%.
      const observedAlpha = sampleTileAlpha(1, 1)
      const exploredHiddenAlpha = sampleTileAlpha(10, 8)
      const unchartedAlpha = sampleTileAlpha(19, 11)
      const results = []
      // Native DPR and the same effective device transforms at 112.5% zoom.
      for (const ratio of [1, 1.5, 2, 1.125, 1.6875, 2.25]) {
        const renderer = new ShadowOfWarOverlayRenderer()
        for (const scroll of [{ x: 0, y: 0 }, { x: 3.375, y: 7.625 }]) {
          const make = color => {
            const canvas = document.createElement('canvas')
            canvas.width = Math.floor(600 * ratio)
            canvas.height = Math.floor(320 * ratio)
            const ctx = canvas.getContext('2d', { willReadFrequently: true })
            ctx.scale(ratio, ratio)
            ctx.fillStyle = color
            ctx.fillRect(0, 0, 600, 320)
            renderer.drawViewport(ctx, scroll, 0, 0, 20, 12, map)
            return { canvas, ctx, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data }
          }
          const a = make('#ff0011'), b = make('#00ee44')
          let tested = 0, leak = 0
          for (let y = 0; y < a.canvas.height; y++) {
            const ty = Math.floor(((y + 0.5) / ratio + scroll.y) / 32)
            for (let x = 0; x < a.canvas.width; x++) {
              const tx = Math.floor(((x + 0.5) / ratio + scroll.x) / 32)
              if (map[ty]?.[tx]?.discovered !== false) continue
              const k = (y * a.canvas.width + x) * 4
              tested++
              if (a.data[k] !== 17 || a.data[k + 1] !== 17 || a.data[k + 2] !== 17 ||
                  a.data[k] !== b.data[k] || a.data[k + 1] !== b.data[k + 1] || a.data[k + 2] !== b.data[k + 2]) leak++
            }
          }
          // Uniform explored fog has no tile-boundary raster, even with the
          // optional real map grid switched on; visible grid remains clipped.
          const flat = make('#a0a0a0')
          const sample = (x, y, data) => data[(Math.floor(y * ratio) * flat.canvas.width + Math.floor(x * ratio)) * 4]
          // Tile 8/9 straddle in the explored-hidden interior, far from the
          // visible and uncharted contour at row 5.
          const sy = 5 * 32 + 16 - scroll.y
          const xs = [8 * 32 + 12, 8 * 32 + 31, 9 * 32, 9 * 32 + 1, 9 * 32 + 13].map(x => x - scroll.x)
          const before = xs.map(x => sample(x, sy, flat.data))
          getMapRenderer().renderGrid(flat.ctx, 0, 0, 20, 12, scroll, { shadowOfWarEnabled: true, gridVisible: true, visibilityMap: map })
          const after = xs.map(x => sample(x, sy, flat.ctx.getImageData(0, 0, flat.canvas.width, flat.canvas.height).data))
          results.push({ ratio, tested, leak, before, after, bakes: renderer.bakeCount })
        }
      }
      return {
        results, bakedLeak, alphaLevels: alphaValues.size, fullyClear: alphaValues.has(0), fullyOpaque: alphaValues.has(255),
        observedAlpha, exploredHiddenAlpha, unchartedAlpha
      }
    })
    expect(measured.bakedLeak).toBe(0)
    expect(measured.fullyClear).toBe(true)
    expect(measured.fullyOpaque).toBe(true)
    expect(measured.alphaLevels).toBeGreaterThan(20)
    expect(measured.observedAlpha).toBeLessThan(8)
    expect(measured.exploredHiddenAlpha).toBeGreaterThan(120)
    expect(measured.exploredHiddenAlpha).toBeLessThan(136)
    expect(measured.unchartedAlpha).toBe(255)
    expect(measured.exploredHiddenAlpha - measured.observedAlpha).toBeGreaterThan(110)
    for (const result of measured.results) {
      expect(result.tested).toBeGreaterThan(1000)
      expect(result.leak, `uncharted leak at DPR ${result.ratio}`).toBe(0)
      expect(Math.max(...result.before) - Math.min(...result.before)).toBeLessThanOrEqual(1)
      expect(result.after).toEqual(result.before)
      expect(result.bakes).toBe(1)
    }
    await testInfo.attach('fog-pixel-metrics', { body: JSON.stringify(measured, null, 2), contentType: 'application/json' })
    expect(errors).toEqual([])
  } finally { await context.close() }
}

test('[E13500] desktop map has smooth conservative fog and no hidden raster or disclosures', async({ browser }, testInfo) => {
  test.setTimeout(120000)
  await runVisualFog(browser, testInfo, 1280, 1.5)
})

test('[E13501] portrait phone map has smooth conservative fog at fractional scrolling and DPR', async({ browser }, testInfo) => {
  test.setTimeout(120000)
  await runVisualFog(browser, testInfo, 390, 2)
})
