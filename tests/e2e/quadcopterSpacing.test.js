import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E00339] spaced hovering quadcopters are shown and clicked individually at a common rally', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  await page.evaluate(async() => {
    const { createUnit } = await import('/src/units.js')
    const state = window.gameState
    const owner = state.humanPlayer
    for (const [i, type] of ['scoutQuadcopter', 'supplyQuadcopter', 'strikeQuadcopter'].entries()) {
      state.units.push(createUnit({ id: owner, owner }, type, 26, 22, { id: `spacing-${i}` }))
    }
    state.scrollOffset = { x: 16 * 32, y: 16 * 32 }
    state.gamePaused = false
  })

  const read = () => page.evaluate(async() => {
    const { getQuadcopterDisplayCenter } = await import('/src/rendering/quadcopterDisplaySpacing.js')
    const { units, scrollOffset } = window.gameState
    return units.filter(unit => unit.id.startsWith('spacing-')).map(unit => {
      const center = getQuadcopterDisplayCenter(unit)
      return { id: unit.id, x: center.x - scrollOffset.x, y: center.y - scrollOffset.y, tileX: unit.tileX,
        tileY: unit.tileY, battery: unit.quadcopterBattery, selected: unit.selected }
    })
  })

  await expect.poll(async() => {
    const drones = await read()
    return drones.length === 3 && drones.every((item, i) => drones.slice(i + 1)
      .every(other => Math.hypot(item.x - other.x, item.y - other.y) >= 24))
  }).toBe(true)

  for (const drone of await read()) {
    await page.locator('#gameCanvas').click({ position: { x: drone.x, y: drone.y } })
    await expect.poll(async() => (await read()).filter(u => u.selected).map(u => u.id)).toEqual([drone.id])
  }
  expect((await read()).every(u => u.tileX === 26 && u.tileY === 22 && u.battery === 6400)).toBe(true)
})
