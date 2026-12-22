import { expect, test } from '@playwright/test'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'

test('[E09227] health and supply bars appear on selection and disappear after deselection', async({ page }) => {
  await loadSharedScenario(page, 'E09227', 'bars-damaged')
  const fixture = await page.evaluate(async() => {
    const { UnitRenderer } = await import('/src/rendering/unitRenderer.js')
    const state = window.gameState
    state.gamePaused = true
    const healthy = state.units.find(unit => unit.id === 'bars-healthy')
    const damaged = state.units.find(unit => unit.id === 'bars-damaged')
    state.selectionHudMode = 'modern'
    const renderer = new UnitRenderer()
    const canvas = document.querySelector('#gameCanvas')
    const ctx = canvas.getContext('2d')
    const sample = unit => {
      const calls = []
      const original = renderer.drawHudEdgeBar
      renderer.drawHudEdgeBar = function(context, bounds, edge, ratio, color) {
        calls.push({ edge, ratio, color })
        return original.call(this, context, bounds, edge, ratio, color)
      }
      try {
        renderer.renderUnitOverlay(ctx, unit, state.scrollOffset, canvas.width, canvas.height, true)
      } finally {
        renderer.drawHudEdgeBar = original
      }
      return calls
    }
    window.__unitBarFixture = { sample, healthy, damaged }
    return { healthy: { x: healthy.tileX, y: healthy.tileY }, damaged: { x: damaged.tileX, y: damaged.tileY } }
  })
  const canvas = page.locator('#gameCanvas')
  const box = await canvas.boundingBox()
  const clickTile = async({ x, y }) => {
    const point = await page.evaluate(({ x, y }) => ({ x: x * 32 + 16 - window.gameState.scrollOffset.x, y: y * 32 + 16 - window.gameState.scrollOffset.y }), { x, y })
    await page.mouse.click(box.x + point.x, box.y + point.y)
  }
  const sample = () => page.evaluate(() => {
    const { sample, healthy, damaged } = window.__unitBarFixture
    return { healthy: sample(healthy), damaged: sample(damaged), selected: [Boolean(healthy.selected), Boolean(damaged.selected)] }
  })
  expect(await sample()).toEqual({ healthy: [], damaged: [], selected: [false, false] })
  await clickTile(fixture.damaged)
  let result = await sample()
  expect(result.selected).toEqual([false, true])
  expect(result.healthy).toEqual([])
  expect(result.damaged).toEqual(expect.arrayContaining([{ edge: 'top', ratio: 0.5, color: expect.any(String) }, { edge: 'bottom', ratio: 0.5, color: '#4A90E2' }]))
  await page.keyboard.press('Escape')
  expect(await sample()).toEqual({ healthy: [], damaged: [], selected: [false, false] })
  await clickTile(fixture.healthy)
  result = await sample()
  expect(result.selected).toEqual([true, false])
  expect(result.damaged).toEqual([])
  expect(result.healthy).toEqual(expect.arrayContaining([{ edge: 'top', ratio: 1, color: expect.any(String) }, { edge: 'bottom', ratio: expect.any(Number), color: '#00FFFF' }]))
})
