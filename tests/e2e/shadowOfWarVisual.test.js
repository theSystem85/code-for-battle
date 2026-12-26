import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

const PHONE_SCROLL = { x: 512, y: 512 }

async function waitForFrames(page, count = 4) {
  await page.evaluate(amount => new Promise(resolve => {
    let remaining = amount
    const step = () => {
      remaining -= 1
      if (remaining <= 0) resolve()
      else requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }), count)
}

async function configureFogVisualScenario(page) {
  await page.evaluate(async() => {
    const { createUnit } = await import('/src/units.js')
    const { initializeShadowOfWar, updateShadowOfWar } = await import('/src/game/shadowOfWar.js')
    const state = window.gameState
    const owner = window.__regression.human
    state.shadowOfWarEnabled = true
    state.gamePaused = true
    initializeShadowOfWar(state, state.mapGrid)

    const scout = createUnit({ id: owner, owner }, 'scoutQuadcopter', 20, 20, { id: 'fog-visual-scout' })
    scout.flightState = 'airborne'
    window.gameInstance.units = window.gameInstance.units.filter(unit => unit.owner !== owner)
    window.gameInstance.units.push(scout)
    updateShadowOfWar(state, window.gameInstance.units, state.mapGrid)

    for (let y = 8; y < 40; y++) {
      for (let x = 8; x < 40; x++) {
        state.visibilityMap[y][x] = {
          discovered: true,
          visible: x >= 8 && x <= 18 && y >= 8 && y <= 18
        }
      }
    }

    const enemy = createUnit({ id: 'enemy1', owner: 'enemy1' }, 'tank_v1', 40, 40, { id: 'fog-hidden-enemy' })
    window.gameInstance.units.push(enemy)

    state.scrollOffset.x = 512
    state.scrollOffset.y = 512
    window.__fogVisualProbe = {
      hiddenEnemyTile: { x: enemy.tileX, y: enemy.tileY },
      hiddenEnemyVisible: state.visibilityMap?.[enemy.tileY]?.[enemy.tileX]?.visible === true
    }
  })
}

async function readOverlayColumn(page, tileX, tileY0, tileY1) {
  return page.evaluate(async({ tileX, tileY0, tileY1 }) => {
    const { buildShadowOfWarOverlayPixels, FOG_OVERLAY_SUPERSAMPLE } = await import('/src/rendering/shadowOfWarOverlay.js')
    const baked = buildShadowOfWarOverlayPixels(window.gameState.visibilityMap)
    const { width, pixels } = baked
    const px = tileX * FOG_OVERLAY_SUPERSAMPLE + Math.floor(FOG_OVERLAY_SUPERSAMPLE / 2)
    const alphas = []
    for (let tileY = tileY0; tileY <= tileY1; tileY++) {
      const py = tileY * FOG_OVERLAY_SUPERSAMPLE + Math.floor(FOG_OVERLAY_SUPERSAMPLE / 2)
      alphas.push(pixels[(py * width + px) * 4 + 3])
    }
    let increasing = 0
    for (let i = 1; i < alphas.length; i++) {
      if (alphas[i] >= alphas[i - 1] - 6) increasing++
    }
    return {
      alphas,
      monotonicScore: alphas.length > 1 ? increasing / (alphas.length - 1) : 0,
      average: alphas.reduce((sum, value) => sum + value, 0) / Math.max(1, alphas.length)
    }
  }, { tileX, tileY0, tileY1 })
}

async function readFogInteriorVariance(page) {
  return page.evaluate(async() => {
    const { buildShadowOfWarOverlayPixels, FOG_OVERLAY_SUPERSAMPLE } = await import('/src/rendering/shadowOfWarOverlay.js')
    const baked = buildShadowOfWarOverlayPixels(window.gameState.visibilityMap)
    const { width, pixels } = baked
    const samples = []
    const map = window.gameState.visibilityMap
    const isInteriorFogTile = (tileX, tileY) => {
      const cell = map[tileY]?.[tileX]
      if (!cell?.discovered || cell.visible) return false
      return [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => {
        const neighbor = map[tileY + dy]?.[tileX + dx]
        return neighbor?.discovered && !neighbor.visible
      })
    }
    for (let tileY = 1; tileY < map.length - 1; tileY++) {
      for (let tileX = 1; tileX < map[0].length - 1; tileX++) {
        if (!isInteriorFogTile(tileX, tileY)) continue
        const px = tileX * FOG_OVERLAY_SUPERSAMPLE + 1
        const py = tileY * FOG_OVERLAY_SUPERSAMPLE + 1
        samples.push(pixels[(py * width + px) * 4 + 3])
      }
    }
    const avg = samples.reduce((sum, value) => sum + value, 0) / Math.max(1, samples.length)
    const variance = samples.reduce((sum, value) => sum + (value - avg) ** 2, 0) / Math.max(1, samples.length)
    return { avg, variance, count: samples.length }
  })
}

async function openFogGame(page, viewport, startupTimeout = 60000) {
  await page.setViewportSize(viewport)
  await prepareRegressionScenario(page, 418, 64, startupTimeout)
  await configureFogVisualScenario(page)
  await waitForFrames(page, 6)
}

test.describe('shadow of war visual overlay', () => {
  test.describe.configure({ mode: 'serial' })
  test('[E13115] desktop viewport shows smooth fog edges without explored-area raster seams', async({ page }, testInfo) => {
    test.setTimeout(120000)
    await openFogGame(page, { width: 1280, height: 844 })
    const probe = await page.evaluate(() => window.__fogVisualProbe)
    expect(probe.hiddenEnemyVisible).toBe(false)

    const gradient = await readOverlayColumn(page, 24, 8, 36)
    expect(gradient.monotonicScore).toBeGreaterThan(0.55)

    const fogInterior = await readFogInteriorVariance(page)
    expect(fogInterior.count).toBeGreaterThan(50)
    expect(fogInterior.variance).toBeLessThan(25)
    expect(fogInterior.avg).toBeGreaterThan(120)

    const shotPath = testInfo.outputPath('shadow-of-war-desktop.png')
    await page.locator('#gameCanvas').screenshot({ path: shotPath, animations: 'disabled' })
    await page.locator('#gameCanvas').screenshot({
      path: '/opt/cursor/artifacts/shadow-of-war-desktop.png',
      animations: 'disabled'
    })
  })

  test('[E13116] portrait phone viewport matches smooth fog presentation', async({ page }, testInfo) => {
    test.setTimeout(120000)
    await openFogGame(page, { width: 390, height: 844 }, 90000)
    await page.evaluate(scroll => {
      window.gameState.scrollOffset.x = scroll.x
      window.gameState.scrollOffset.y = scroll.y
    }, PHONE_SCROLL)

    const gradient = await readOverlayColumn(page, 24, 10, 34)
    expect(gradient.monotonicScore).toBeGreaterThan(0.5)

    const fogInterior = await readFogInteriorVariance(page)
    expect(fogInterior.count).toBeGreaterThan(50)
    expect(fogInterior.variance).toBeLessThan(25)

    const shotPath = testInfo.outputPath('shadow-of-war-phone.png')
    await page.locator('#gameCanvas').screenshot({ path: shotPath, animations: 'disabled' })
    await page.locator('#gameCanvas').screenshot({
      path: '/opt/cursor/artifacts/shadow-of-war-phone.png',
      animations: 'disabled'
    })
  })
})
