import { expect, test } from '@playwright/test'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'

test('[E09860] selected Zippo map art is prepared, rotated correctly and visible in the shared game scenario', async({ page }, testInfo) => {
  await loadSharedScenario(page, 'E09591', 'flare-scenario-marker')
  const result = await page.evaluate(async() => {
    const { getPreparedSprite } = await import('/src/rendering/prepared/preparedSpritePipeline.js')
    const { UnitRenderer } = await import('/src/rendering/unitRenderer.js')
    const sprite = getPreparedSprite('unit:flareTank:base')
    const gs = window.gameState
    gs.gamePaused = true
    gs.shadowOfWarEnabled = false
    const unit = gs.units.find(u => u.id === 'flare-scenario-marker')
    const renderer = new UnitRenderer()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 96
    const ctx = canvas.getContext('2d')
    const marks = []
    for (const direction of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
      ctx.clearRect(0, 0, 96, 96)
      ctx.save()
      ctx.translate(48, 48)
      ctx.scale(3, 3)
      renderer.renderUnitBody(ctx, { ...unit, direction }, 0, 0)
      ctx.restore()
      const pixels = ctx.getImageData(0, 0, 96, 96).data
      let x = 0, y = 0, n = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 120 && pixels[i] > pixels[i + 1] * 1.4 && pixels[i + 1] > pixels[i + 2] * 1.8 && pixels[i + 3] > 215) {
          x += i / 4 % 96 - 48
          y += Math.floor(i / 4 / 96) - 48
          n++
        }
      }
      marks.push({ n, forward: (x * Math.cos(direction) + y * Math.sin(direction)) / n })
    }
    unit.direction = Math.PI / 2
    unit.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, unit)
    return { source: sprite.source, dimensions: [sprite.logicalWidth, sprite.logicalHeight], marks }
  })
  expect(result.dimensions[1]).toBe(32)
  expect(result.dimensions[0]).toBeCloseTo(22.37, 1)
  for (const mark of result.marks) {
    expect(mark.n).toBeGreaterThan(30)
    expect(mark.forward).toBeGreaterThan(10)
  }
  await page.waitForTimeout(300)
  await page.screenshot({ path: testInfo.outputPath('zippo-map-b.png') })
  await page.locator('#productionTabs [data-tab="units"]').click()
  const button = page.locator('[data-unit-type="flareTank"]')
  await button.scrollIntoViewIfNeeded()
  await expect(button).toBeVisible()
  const image = button.locator('img')
  await expect.poll(() => image.evaluate(img => ({
    loaded: img.complete && img.naturalWidth === 256 && img.naturalHeight === 256,
    path: new URL(img.currentSrc).pathname
  }))).toEqual({ loaded: true, path: '/images/sidebar/flare_tank.webp' })
  await button.screenshot({ path: testInfo.outputPath('zippo-button-b.png') })
})
