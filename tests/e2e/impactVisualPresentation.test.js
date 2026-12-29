import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

// A synthetic presentation event exercises the real canvas renderer without
// issuing a gameplay command or creating a projectile.
async function renderAndReadImpact(page, lowEnd) {
  await page.goto('/?seed=11&size=64&players=1&tutorial=0')
  await page.waitForFunction(() => window.gameState?.gameStarted)
  await waitForLoadingScreenHidden(page)
  return page.evaluate(async lowEnd => {
    const { EffectsRenderer } = await import('/src/rendering/effectsRenderer.js')
    const { createImpactVisual } = await import('/src/rendering/vfx/impactVfx.js')
    const renderer = new EffectsRenderer()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 400
    const ctx = canvas.getContext('2d')
    const event = createImpactVisual(200, 200, 0, 40, { type: 'howitzer' }, null, 'ground')
    event.visualSeed = 123
    const state = { simulationTime: 0, lowEnd, explosions: [event] }
    function frame(time) {
      ctx.clearRect(0, 0, 400, 400)
      state.simulationTime = time
      renderer.renderExplosions(ctx, state, { x: 0, y: 0 })
      const data = ctx.getImageData(0, 0, 400, 400).data
      let warm = 0, left = 0, right = 0, visible = 0
      for (let y = 0; y < 400; y++) {
        for (let x = 0; x < 400; x++) {
          const i = (y * 400 + x) * 4
          if (!data[i + 3]) continue
          visible++
          if (data[i] > 220 && data[i + 1] > 110 && data[i + 3] > 90) warm++
          if (Math.abs(y - 200) < 38 && data[i] > 80 && data[i] < 210 && data[i + 3] > 4) {
            if (x < 185) left++
            if (x > 215) right++
          }
        }
      }
      return { warm, left, right, visible }
    }
    function ray(time) {
      frame(time)
      const pixels = ctx.getImageData(200, 200, 100, 1).data
      return Array.from({ length: 100 }, (_, i) => pixels[i * 4 + 3])
    }
    const first = ray(15)
    const second = ray(48)
    const early = frame(100)
    const tail = ray(130).slice(30, 75)
    const dust = frame(500)
    state.explosions = []
    const gone = frame(1600)
    return { first, second, tail, early, dust, gone, slots: renderer.impactVfx.cursor }
  }, lowEnd)
}

function assertImpactPresentation(result, expectedSlots) {
  const peak = ray => ray.indexOf(Math.max(...ray.slice(15)), 15)
  expect(Math.max(...result.first)).toBeGreaterThan(160)
  expect(Math.max(...result.second.slice(15, 30))).toBeLessThan(100)
  expect(peak(result.second)).toBeGreaterThan(peak(result.first) + 15)
  expect(new Set(result.tail).size).toBeGreaterThan(35)
  expect(Math.max(...result.tail.slice(1).map((a, i) => Math.abs(a - result.tail[i])))).toBeLessThan(10)
  expect(result.slots).toBe(expectedSlots)
  expect(result.early.warm).toBeGreaterThan(100)
  expect(result.dust.warm).toBeLessThan(result.early.warm / 4)
  expect(result.dust.left).toBeGreaterThan(5)
  expect(result.dust.right).toBeGreaterThan(5)
  expect(result.gone.visible).toBe(0)
}

test('[E99994] staged impact artwork flashes, reveals spreading dust, and expires', async({ page }) => {
  assertImpactPresentation(await renderAndReadImpact(page, false), 24)
})

test('[E99995] low-detail impact keeps the smooth leading wave and bloom within nine particle slots', async({ page }) => {
  assertImpactPresentation(await renderAndReadImpact(page, true), 9)
})
