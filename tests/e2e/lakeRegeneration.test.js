import { test, expect } from '@playwright/test'

// BUG-9a60c2ef2e3d447abdd37df6f28f9dd6
test('[E00312] a newly enabled center lake has visible water after same-size regeneration', async({ page }, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem('rts-map-center-lake', 'false')
    localStorage.setItem('rts-map-water-percent', '0')
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false }))
  })
  await page.goto('/?seed=301&size=120&players=4&oreFields=8')
  const ready = () => page.waitForFunction(() => window.gameInstance?.gameLoop?.running && document.getElementById('loadingScreen')?.getAttribute('aria-busy') === 'false')
  await ready()
  const toggle = page.locator('#mapCenterLakeCheckbox')
  await expect(toggle).not.toBeChecked()
  await toggle.evaluate(input => input.click())
  await page.locator('#mapSettingsApplyBtn').evaluate(button => button.click())
  await page.waitForFunction(() => window.gameState.mapCenterLake && window.gameState.mapGrid[60].slice(50, 70).some(tile => tile.type === 'water'))
  await ready()
  const clip = await page.evaluate(async() => {
    const { TILE_SIZE } = await import('/src/config.js')
    const state = window.gameState
    const rect = document.getElementById('gameCanvas').getBoundingClientRect()
    // Sample open water away from roads, banks and their antialiased edges.
    for (let y = 53; y <= 67; y++) for (let x = 53; x <= 67; x++) {
      if (!state.mapGrid.slice(y - 2, y + 3).every(row => row.slice(x - 2, x + 3).every(tile => tile.type === 'water'))) continue
      state.scrollOffset.x = (x + 0.5) * TILE_SIZE - 320
      state.scrollOffset.y = (y + 0.5) * TILE_SIZE - 240
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return { x: rect.x + 288, y: rect.y + 208, width: 64, height: 64 }
    }
    throw new Error('No open lake patch')
  })
  const pixels = await page.screenshot({ clip, scale: 'css' })
  await testInfo.attach('lake-patch', { body: pixels, contentType: 'image/png' })
  const sample = await page.evaluate(async data => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(image, 0, 0)
    const rgba = ctx.getImageData(0, 0, 64, 64).data
    let water = 0
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 2] > 28 && rgba[i + 1] > rgba[i] + 5) water++
    }
    return { backend: window.gameState.renderStats.gpuTerrain.backend, fraction: water / 4096 }
  }, pixels.toString('base64'))
  console.log('Lake sample', sample)
  expect(sample.fraction).toBeGreaterThan(0.9)
})
