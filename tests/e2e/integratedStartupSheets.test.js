import { test, expect } from '@playwright/test'

// TEST-3c842ddac2b9414998bf699c698c59f1
test('[E00053] persisted optional sheets apply before the startup map is generated', async({ page }) => {
  const missingSheets = []
  page.on('response', response => {
    if (response.status() === 404 && response.url().includes('/sprite_sheets/')) {
      missingSheets.push(response.url())
    }
  })
  await page.addInitScript(() => {
    const names = [
      'dtv6_decor_grass', 'dtv6_decor_soil', 'dtv6_decor_sand', 'dtv6_decor_snow', 'dtv6_decor_universal',
      'dtv5_city_temperate_medium', 'dtv6_shore', 'dtv3_ground_detail',
      'unknown_stale_sheet'
    ]
    localStorage.setItem('rts-integrated-spritesheet-mode', 'true')
    localStorage.setItem('rts-integrated-spritesheet-selected-sheets',
      JSON.stringify(names.map(name => `images/map/sprite_sheets/${name}.webp`)))
  })
  await page.goto('/?seed=23&size=96&players=2&tutorial=0')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.renderer?.textureManager)
  const result = await page.evaluate(async() => {
    const { getCityBuildings } = await import('/src/game/cityBuildings.js')
    const manager = window.gameInstance.renderer.textureManager
    return {
      enabled: manager.integratedSpriteSheetMode,
      sheets: manager.integratedSpriteSheets.map(sheet => sheet.sheetPath),
      cities: getCityBuildings(window.gameState.mapGrid).length
    }
  })
  expect(result.enabled).toBe(true)
  expect(result.sheets).toContain('images/map/sprite_sheets/dtv5_city_temperate_medium.webp')
  expect(result.cities).toBeGreaterThan(0)
  expect(missingSheets).toEqual([])
})
