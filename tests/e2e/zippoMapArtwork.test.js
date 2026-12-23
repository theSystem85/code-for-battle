import { Buffer } from 'node:buffer'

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
    const poses = []
    const poseImages = []
    const fixedHullDirection = Math.PI / 2
    for (const turretDirection of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
      ctx.clearRect(0, 0, 96, 96)
      ctx.save()
      ctx.translate(48, 48)
      ctx.scale(3, 3)
      renderer.renderUnitBody(ctx, { ...unit, direction: fixedHullDirection, turretDirection }, 0, 0)
      ctx.restore()
      poses.push(ctx.getImageData(0, 0, 96, 96).data)
      poseImages.push(canvas.toDataURL('image/png'))
    }
    const differences = poses.slice(1).map(pixels => {
      let changed = 0, opaque = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] > 100) opaque++
        const diff = [0, 1, 2, 3].some(offset => pixels[i + offset] !== poses[0][i + offset])
        if (diff) {
          changed++
        }
      }
      return { changed, opaque }
    })
    unit.direction = Math.PI / 2
    unit.turretDirection = 0
    unit.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, unit)
    const wagon = getPreparedSprite('unit:flareTank:wagon')
    const turret = getPreparedSprite('unit:flareTank:turret')
    return { source: sprite.source, dimensions: [sprite.logicalWidth, sprite.logicalHeight], differences, layersReady: Boolean(wagon && turret), poseImages }
  })
  expect(result.dimensions[1]).toBe(32)
  expect(result.dimensions[0]).toBeCloseTo(16.69, 1)
  expect(result.layersReady).toBe(true)
  for (const pose of result.differences) {
    expect(pose.opaque).toBeGreaterThan(100)
    expect(pose.changed).toBeGreaterThan(100)
    // The top artwork may overlap the hull outline; the pure renderer test
    // separately checks that only its transform is changed.
  }
  for (const [index, pose] of result.poseImages.entries()) {
    await testInfo.attach(`zippo-map-c-pose-${index}`, { body: Buffer.from(pose.split(',')[1], 'base64'), contentType: 'image/png' })
  }
  await page.waitForTimeout(300)
  await page.screenshot({ path: testInfo.outputPath('zippo-map-c.png') })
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
