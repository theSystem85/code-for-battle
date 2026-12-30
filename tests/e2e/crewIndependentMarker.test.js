import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E98423] converted harvester identity badge is identical online/offline and follows fog and Zen', async({ page }, info) => {
  await prepareRegressionScenario(page, 418, 64)
  const result = await page.evaluate(async() => {
    const { getGameRenderer } = await import('/src/rendering.js')
    const { setZenMode } = await import('/src/ui/zenMode.js')
    const state = window.gameState
    const r = window.__regression
    const unit = r.unit('harvester', r.human, 24, 24)
    const renderer = getGameRenderer().unitRenderer
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    const ctx = canvas.getContext('2d')
    const scroll = state.scrollOffset
    const x = unit.x - scroll.x - 3
    const y = unit.y - scroll.y - 5
    unit.selected = false
    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      renderer.renderUnitOverlay(ctx, unit, scroll, 512, 512)
      return Array.from(ctx.getImageData(x, y, 13, 13).data)
    }
    setZenMode(false)
    unit.crewlessInstalled = false
    const unconverted = draw()
    unit.crewlessInstalled = true
    unit.crewlessActive = true
    const online = draw()
    unit.crewlessActive = false
    const offline = draw()
    state.shadowOfWarEnabled = true
    unit.owner = r.enemy
    state.visibilityMap = state.mapGrid.map(row => row.map(() => ({ visible: false, discovered: true })))
    const fogHidden = draw()
    state.visibilityMap[24][24].visible = true
    const fogVisible = draw()
    setZenMode(true)
    const zen = draw()
    setZenMode(false)
    unit.owner = r.human
    state.shadowOfWarEnabled = false
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    return { unconverted, online, offline, fogHidden, fogVisible, zen }
  })
  expect(result.unconverted.every(value => value === 0)).toBe(true)
  expect(result.online.some(value => value !== 0)).toBe(true)
  expect(result.offline).toEqual(result.online)
  expect(result.fogHidden.every(value => value === 0)).toBe(true)
  expect(result.fogVisible).toEqual(result.online)
  expect(result.zen.every(value => value === 0)).toBe(true)
  await page.locator('#gameCanvas').screenshot({ path: info.outputPath('crew-independent-harvester.png'), animations: 'disabled' })
})
