import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E99891] the real repair request immediately displays its badge during the pending cooldown', async({ page }) => {
  await prepareRegressionScenario(page, 821, 64, 90000)
  const result = await page.evaluate(async() => {
    const { createBuilding, placeBuilding, updateBuildingsAwaitingRepair } = await import('/src/buildings.js')
    const { buildingRepairHandler } = await import('/src/buildingRepairHandler.js')
    const gs = window.gameState
    const renderer = window.gameInstance.renderer.buildingRenderer
    const owner = window.__regression.human
    const plant = Object.assign(createBuilding('hospital', 24, 24), { owner, constructionFinished: true })
    gs.buildings.push(plant)
    placeBuilding(plant, gs.mapGrid, gs.occupancyMap, { recordTransition: false })
    plant.health = plant.maxHealth * 0.5
    gs.money = 100000
    gs.simulationTime = 5000
    plant.lastAttackedTime = 4000
    gs.buildingsAwaitingRepair = []
    gs.buildingsUnderRepair = []
    await Promise.all([renderer.repairBadgeImage.decode(), renderer.powerBadgeImage.decode()])
    const drawing = document.createElement('canvas')
    drawing.width = drawing.height = 256
    const ctx = drawing.getContext('2d')
    const calls = []
    const draw = ctx.drawImage.bind(ctx)
    ctx.drawImage = (image, ...args) => {
      if (image === renderer.repairBadgeImage || image === renderer.powerBadgeImage) {
        calls.push({ kind: image === renderer.repairBadgeImage ? 'repair' : 'power', box: args })
      }
      draw(image, ...args)
    }
    const sample = () => {
      calls.length = 0
      renderer.renderBuildingBase(ctx, plant, gs.mapGrid, { x: plant.x * 32, y: plant.y * 32 })
      return calls.map(call => ({ ...call }))
    }
    const before = sample()
    gs.repairMode = true
    const canvas = document.getElementById('gameCanvas')
    const rect = canvas.getBoundingClientRect()
    buildingRepairHandler({ clientX: rect.left + (plant.x + 0.5) * 32 - gs.scrollOffset.x, clientY: rect.top + (plant.y + 0.5) * 32 - gs.scrollOffset.y }, gs, canvas, gs.mapGrid, gs.units, gs.factories, null, null)
    gs.repairMode = false
    const health = plant.health
    const queued = gs.buildingsAwaitingRepair.some(item => item.building === plant)
    const immediate = sample()
    updateBuildingsAwaitingRepair(gs, 6000)
    const cooldown = gs.buildingsAwaitingRepair.find(item => item.building === plant)?.remainingCooldown
    const waiting = sample()
    const unchanged = plant.health === health && gs.buildingsUnderRepair.length === 0
    plant.powerDisconnected = true
    const paired = sample()
    plant.powerDisconnected = false
    updateBuildingsAwaitingRepair(gs, 14000)
    const active = gs.buildingsUnderRepair.some(item => item.building === plant)
    const after = sample()
    gs.buildingsUnderRepair = []
    gs.buildingsAwaitingRepair = []
    const cleared = sample()
    return { before, queued, immediate, cooldown, waiting, unchanged, paired, active, after, cleared }
  })
  expect(result.before).toEqual([])
  expect(result.queued).toBe(true)
  expect(result.immediate.map(x => x.kind)).toEqual(['repair'])
  expect(result.cooldown).toBe(8)
  expect(result.waiting.map(x => x.kind)).toEqual(['repair'])
  expect(result.unchanged).toBe(true)
  expect(result.paired.map(x => x.kind)).toEqual(['repair', 'power'])
  expect(result.paired[0].box[0] + result.paired[0].box[2]).toBeLessThan(result.paired[1].box[0])
  expect(result.active).toBe(true)
  expect(result.after.map(x => x.kind)).toEqual(['repair'])
  expect(result.cleared).toEqual([])
})
