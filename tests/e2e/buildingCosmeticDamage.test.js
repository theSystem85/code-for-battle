import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

const viewports = [
  { label: 'desktop', width: 1280, height: 720 },
  { label: 'phone', width: 390, height: 844 }
]

for (const viewport of viewports) {
  test(`[E09931] ${viewport.label} map shows damaged building art and 3x3 rubble decals`, async({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.goto('/?seed=1419')
    await page.waitForFunction(() => Boolean(
      window.gameState?.gameStarted && window.gameInstance?.renderer?.buildingRenderer
    ), undefined, { timeout: 120_000 })
    await waitForLoadingScreenHidden(page)
    await page.waitForFunction(async() => {
      const { getPreparedBuildingLayer, getPreparedSpriteState } = await import('/src/rendering/prepared/preparedSpritePipeline.js')
      if (!getPreparedSpriteState().ready) return false
      return Boolean(getPreparedBuildingLayer('powerPlant', 'base')?.image)
        && Boolean(getPreparedBuildingLayer('powerPlant', 'damaged')?.image)
        && Boolean(getPreparedBuildingLayer('civilianReceiverStation', 'base')?.image)
        && Boolean(getPreparedBuildingLayer('civilianReceiverStation', 'damaged')?.image)
    }, undefined, { timeout: 120_000 })

    const sample = await page.evaluate(async() => {
      const { isBuildingHeavilyDamagedForCosmetics } = await import('/src/rendering/buildingCosmeticDamage.js')
      const { getPreparedBuildingLayer } = await import('/src/rendering/prepared/preparedSpritePipeline.js')
      const { setBuildingDebrisDecals } = await import('/src/game/tileDecals.js')
      const { BuildingRenderer } = await import('/src/rendering/buildingRenderer.js')

      const intact = getPreparedBuildingLayer('powerPlant', 'base')
      const damaged = getPreparedBuildingLayer('powerPlant', 'damaged')
      const grid = Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => ({ type: 'land' })))
      setBuildingDebrisDecals(grid, window.gameState, { id: 'rub-test-1', x: 1, y: 1, width: 3, height: 3 })
      const seeds = new Set([1, 2, 3].flatMap(y => [1, 2, 3].map(x => grid[y][x].decal?.variantSeed)))

      const manager = window.gameInstance.renderer.textureManager
      await manager.preloadDefaultCombatDecalSheet?.()
      const rubbleTile = manager.selectGroupedTileVariant('debris', {
        width: 3,
        height: 3,
        offsetX: 1,
        offsetY: 1,
        seed: grid[2][2].decal.variantSeed,
        includeDefaultDecals: true,
        requiredAllTags: ['building_rubble']
      })

      const building = {
        type: 'powerPlant',
        x: 1,
        y: 1,
        width: 3,
        height: 3,
        health: 10,
        maxHealth: 100,
        constructionFinished: true,
        owner: 'player1'
      }
      const healthy = { ...building, health: 40 }
      const canvas = document.createElement('canvas')
      canvas.width = 128
      canvas.height = 128
      const ctx = canvas.getContext('2d')
      const renderer = new BuildingRenderer()
      renderer.setPreparedSpriteRegistry(window.gameInstance.renderer.buildingRenderer.preparedSpriteRegistry)
      renderer.renderBuildingBase(ctx, healthy, grid, { x: 0, y: 0 })
      const intactPixels = ctx.getImageData(0, 0, 128, 128).data
      ctx.clearRect(0, 0, 128, 128)
      renderer.renderBuildingBase(ctx, building, grid, { x: 0, y: 0 })
      const damagedPixels = ctx.getImageData(0, 0, 128, 128).data
      const pixelDelta = intactPixels.reduce((n, v, i) => n + (v !== damagedPixels[i]), 0)

      ctx.clearRect(0, 0, 128, 128)
      renderer.renderBuildingBase(ctx, { ...healthy, type: 'civilianReceiverStation' }, grid, { x: 0, y: 0 })
      const receiverIntactPixels = ctx.getImageData(0, 0, 128, 128).data
      ctx.clearRect(0, 0, 128, 128)
      renderer.renderBuildingBase(ctx, { ...building, type: 'civilianReceiverStation' }, grid, { x: 0, y: 0 })
      const receiverDamagedPixels = ctx.getImageData(0, 0, 128, 128).data
      const receiverPixelDelta = receiverIntactPixels.reduce((n, v, i) => n + (v !== receiverDamagedPixels[i]), 0)

      const rubbleGroups = (manager.defaultCombatDecalGroupedTagCatalog?.debris || [])
        .filter(group => group.width === 3 && group.height === 3)
        .filter(group => Object.values(group.tilesByOffset).some(tile => tile.tags?.includes('building_rubble')))

      return {
        hasDamagedLayer: Boolean(damaged?.image),
        hasIntactLayer: Boolean(intact?.image),
        thresholdIntact: !isBuildingHeavilyDamagedForCosmetics(healthy),
        thresholdDamaged: isBuildingHeavilyDamagedForCosmetics(building),
        stableSeeds: seeds.size === 1,
        rubbleTile: Boolean(rubbleTile?.rect),
        rubbleVariantCount: rubbleGroups.length,
        pixelDelta,
        receiverPixelDelta
      }
    })

    expect(sample.hasIntactLayer).toBe(true)
    expect(sample.hasDamagedLayer).toBe(true)
    expect(sample.thresholdIntact).toBe(true)
    expect(sample.thresholdDamaged).toBe(true)
    expect(sample.stableSeeds).toBe(true)
    expect(sample.rubbleTile).toBe(true)
    expect(sample.rubbleVariantCount).toBe(5)
    expect(sample.pixelDelta).toBeGreaterThan(0)
    expect(sample.receiverPixelDelta).toBeGreaterThan(0)
  })
}
