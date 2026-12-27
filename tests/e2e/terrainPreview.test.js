import { test, expect } from '@playwright/test'

test('[E99033] renders a continuous terrain preview with distinct sides and hides undisclosed changes', async({ page }, testInfo) => {
  await page.route('**/preview-fixture', route => route.fulfill({ contentType: 'text/html', body: '<canvas width="416" height="416"></canvas>' }))
  await page.route('**/terrainPreview.js', route => route.fulfill({ contentType: 'text/javascript', path: 'src/rendering/terrainPreview.js' }))
  await page.goto('/preview-fixture')
  const result = await page.evaluate(async() => {
    const { drawTerrainPreview, spriteTilt } = await import('/terrainPreview.js')
    const canvas = document.querySelector('canvas')
    const ctx = canvas.getContext('2d')
    const unit = { x: 192, y: 192 }
    const mapGrid = Array.from({ length: 13 }, () => Array.from({ length: 13 }, (_, x) => ({ landLevel: Math.max(-4, Math.min(4, 6 - x)) })))
    const state = { mapGrid }
    function draw() {
      ctx.clearRect(0, 0, 416, 416)
      drawTerrainPreview(ctx, state, unit, 208, 208, 32, 5, 416, 416)
      return canvas.toDataURL()
    }
    state.shadowOfWarEnabled = true
    state.visibilityMap = { 6: { 6: { visible: true, discovered: true } } }
    const hidden = draw()
    mapGrid[6][11].landLevel = 10
    const unchanged = hidden === draw()
    mapGrid[6][11].landLevel = -4
    state.shadowOfWarEnabled = false
    draw()
    const data = ctx.getImageData(0, 0, 416, 416).data
    const pixel = (x, y) => (y * 416 + x) * 4
    let gaps = 0
    for (let i = 0; i < 360; i++) {
      const angle = i * Math.PI / 180
      let hit = false
      for (let r = 124; r <= 196; r++) {
        if (data[pixel(Math.floor(208 + r * Math.cos(angle)), Math.floor(208 + r * Math.sin(angle))) + 3]) hit = true
      }
      if (!hit) gaps++
    }
    ctx.save()
    ctx.translate(208, 208)
    ctx.rotate(spriteTilt(state, unit, 32))
    ctx.fillStyle = '#527899'
    ctx.fillRect(-15, -10, 30, 20)
    ctx.restore()
    return { unchanged, gaps, left: data[pixel(80, 208)], right: data[pixel(399, 208) + 1], inside: data[pixel(208, 208) + 3] }
  })
  await testInfo.attach('terrain preview', { body: await page.locator('canvas').screenshot(), contentType: 'image/png' })
  expect(result).toEqual({ unchanged: true, gaps: 0, left: 255, right: 239, inside: 0 })
})
