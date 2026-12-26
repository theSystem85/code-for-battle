import { expect, test } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { writeFile } from 'node:fs/promises'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E13340] desktop naval fire uses shared fade, along-hull art and ordinary water stream', async({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.route('**/__naval-fire-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }))
  await page.goto('/__naval-fire-fixture')
  const result = await page.evaluate(async() => {
    const { prepareFireSprites, getFireSprites } = await import('/src/rendering/fireSprites.js')
    const { renderNavalFireArtwork } = await import('/src/rendering/navalFireArtwork.js')
    const { publishCanvasViewport } = await import('/src/rendering/prepared/canvasViewportRegistry.js')
    await prepareFireSprites()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    publishCanvasViewport(canvas, { logicalWidth: 256, logicalHeight: 256, density: 2 })
    const ctx = canvas.getContext('2d')
    ctx.scale(2, 2)
    document.body.append(canvas)
    const sheet = getFireSprites()
    const draw = ctx.drawImage.bind(ctx)
    const samples = []
    const stroke = ctx.stroke.bind(ctx)
    const strokes = []
    ctx.drawImage = (source, ...args) => {
      if (source === sheet) {
        const transform = ctx.getTransform()
        samples.push({ x: transform.e / 2, y: transform.f / 2, alpha: ctx.globalAlpha })
      }
      return draw(source, ...args)
    }
    ctx.stroke = (...args) => {
      strokes.push(ctx.strokeStyle)
      return stroke(...args)
    }
    const recipient = { id: 'ferry', type: 'vehicleFerry', owner: 'player1', health: 25, maxHealth: 100,
      x: 112, y: 112, direction: 0, navalFireStartedAt: 0 }
    const supplier = { id: 'helper', type: 'supplyShip', owner: 'player1', health: 100,
      x: 112, y: 176, navalFireHose: { targetId: recipient.id, segment: 0 } }
    const index = new Map([['unit:ferry', recipient]])
    const render = (now, visibilityMap) => {
      samples.length = strokes.length = 0
      ctx.clearRect(0, 0, 256, 256)
      renderNavalFireArtwork(ctx, { gameStarted: true, simulationTime: now, shadowOfWarEnabled: Boolean(visibilityMap), visibilityMap },
        [recipient, supplier], { x: 0, y: 0 }, index)
      return { samples: [...samples], strokes: [...strokes], image: canvas.toDataURL() }
    }
    const justLit = render(0)
    const halfway = render(1000)
    const full = render(5000)
    recipient.direction = Math.PI / 2
    const vertical = render(5000)
    const hidden = render(5000, Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({ visible: false }))))
    recipient.navalFireStartedAt = null
    const cleared = render(5000)
    return { justLit, halfway, full, vertical, hidden, cleared }
  })
  expect(result.justLit.samples).toHaveLength(0)
  expect(result.halfway.samples).toHaveLength(2)
  expect(result.halfway.samples[0].alpha).toBeCloseTo(0.425, 3)
  expect(result.full.samples).toHaveLength(4)
  expect(result.full.samples[0].alpha).toBeLessThanOrEqual(0.85)
  expect(result.full.samples[2].x - result.full.samples[0].x).toBeGreaterThan(50)
  expect(result.vertical.samples[2].y - result.vertical.samples[0].y).toBeGreaterThan(50)
  expect(result.full.strokes).toEqual(['#9ddfff'])
  expect(result.hidden.samples).toHaveLength(0)
  expect(result.hidden.strokes).toHaveLength(0)
  expect(result.cleared.samples).toHaveLength(0)
  expect(result.cleared.strokes).toHaveLength(0)
  for (const [name, fixture] of Object.entries({ full: result.full, vertical: result.vertical })) {
    await writeFile(info.outputPath(`naval-${name}.png`), Buffer.from(fixture.image.split(',')[1], 'base64'))
  }
})

test.describe('Mobile naval rescue', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  test('[E13341] mobile real game supply ship services a burning ferry and saves the existing fire episode', async({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await prepareRegressionScenario(page, '419&size=64&players=2', null, 60000)
    const data = await page.evaluate(async() => {
      const { createUnit, buildOccupancyMap } = await import('/src/units.js')
      const { notifyTopologyMutation } = await import('/src/rendering/prepared/mapMutationNotifier.js')
      const { registerDecorationLayout } = await import('/src/game/decorationLayoutRegistry.js')
      const { getCanvasLogicalSize } = await import('/src/rendering/renderingUtils.js')
      const { prepareFireSprites, getFireSprites } = await import('/src/rendering/fireSprites.js')
      await prepareFireSprites()
      const { updateNavalFireStatuses, updateLocalNavalFireService, navalFireActiveMask, readNavalFireHose } = await import('/src/game/navalFireStatus.js')
      const { canSupplyShipServe } = await import('/src/game/shipyardServiceLogic.js')
      const gs = window.gameState
      const units = window.gameInstance.units
      const owner = gs.humanPlayer
      registerDecorationLayout(gs.mapGrid, null)
      for (let y = 16; y <= 40; y++) for (let x = 16; x <= 40; x++) {
        gs.mapGrid[y][x].type = 'water'
        delete gs.mapGrid[y][x].tags
      }
      notifyTopologyMutation(gs.mapGrid, { left: 16, top: 16, right: 41, bottom: 41 })
      const ferry = createUnit({ id: owner, owner }, 'vehicleFerry', 22, 22)
      const supply = createUnit({ id: owner, owner }, 'supplyShip', 22, 24)
      ferry.direction = supply.direction = 0
      ferry.health = ferry.maxHealth * 0.25
      units.push(ferry, supply)
      gs.occupancyMap = buildOccupancyMap(units, gs.mapGrid)
      gs.shadowOfWarEnabled = false
      const canvas = document.getElementById('gameCanvas')
      const size = getCanvasLogicalSize(canvas)
      gs.scrollOffset.x = Math.max(0, ferry.x + 16 - size.width / 2)
      gs.scrollOffset.y = Math.max(0, ferry.y + 48 - size.height / 2)
      const initial = ferry.health
      updateNavalFireStatuses(units, gs, 16)
      gs.simulationTime += 4000
      updateNavalFireStatuses(units, gs, 16)
      const mask = navalFireActiveMask(ferry, gs.simulationTime)
      updateLocalNavalFireService(units, gs, 250)
      // Verify the visible game renderer itself, not only the isolated art entry.
      const ctx = canvas.getContext('2d')
      const sheet = getFireSprites()
      const draw = ctx.drawImage
      let visibleAtlasDraws = 0
      ctx.drawImage = function(source, ...args) {
        if (source === sheet) visibleAtlasDraws++
        return draw.call(this, source, ...args)
      }
      try {
        window.gameInstance.gameLoop.renderUpdateSnapshot()
      } finally {
        ctx.drawImage = draw
      }
      const result = { id: ferry.id, supplierId: supply.id, mask, healthLoss: initial - ferry.health, visibleAtlasDraws,
        hose: readNavalFireHose(supply), service: canSupplyShipServe(supply, ferry, []), suppression: ferry.navalFireSuppressionMs }
      const { saveGame } = await import('/src/saveGame.js')
      saveGame('Naval ordinary fire fixture')
      return result
    })
    expect(data.mask).toBe(3)
    expect(data.healthLoss).toBeGreaterThan(0)
    expect(data.visibleAtlasDraws).toBeGreaterThanOrEqual(4)
    expect(data.hose).toMatchObject({ targetId: data.id, segment: 0 })
    expect(data.service).toBe(false)
    expect(data.suppression).toBe(250)
    await page.locator('#gameCanvas').screenshot({ path: info.outputPath('real-burning-ferry-mobile.png') })
    const restored = await page.evaluate(async() => {
      const { loadGame, getSaveGames } = await import('/src/saveGame.js')
      const row = getSaveGames().find(item => item.label === 'Naval ordinary fire fixture')
      if (!row) throw Error('Save fixture missing')
      return await loadGame(row.key)
    })
    expect(restored).not.toBe(false)
    await expect.poll(() => page.evaluate(async id => {
      const { navalFireActiveMask } = await import('/src/game/navalFireStatus.js')
      const gs = window.gameState
      const ferry = window.gameInstance.units.find(unit => unit.id === id)
      return ferry && { mask: navalFireActiveMask(ferry, gs.simulationTime), suppression: ferry.navalFireSuppressionMs }
    }, data.id), { timeout: 30000 }).toEqual({ mask: 3, suppression: 250 })
    const cleared = await page.evaluate(async ids => {
      const gs = window.gameState
      gs.gamePaused = true
      const units = window.gameInstance.units
      const ferry = units.find(unit => unit.id === ids.id)
      const supply = units.find(unit => unit.id === ids.supplierId)
      const { updateLocalNavalFireService } = await import('/src/game/navalFireStatus.js')
      updateLocalNavalFireService([supply, ferry], gs, 1000)
      return ferry.navalFireStartedAt
    }, data)
    expect(cleared).toBeNull()
  })
})
