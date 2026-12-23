import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

const menu = page => page.locator('[data-map-action-menu="true"]')
async function open(page, point) {
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await expect(menu(page)).toBeVisible()
  await page.mouse.up()
}
async function choose(page, id) {
  const button = menu(page).locator(`[data-id="${id}"]`)
  await expect(button).toBeVisible()
  await page.waitForTimeout(450)
  const box = await button.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

test('[E09620] manual parking and resuming persists in a normal game save', async({ page }) => {
  await prepareRegressionScenario(page, 418, 64)
  const { id, point } = await page.evaluate(() => {
    const r = window.__regression
    const unit = r.unit('scoutQuadcopter', r.human, 22, 22)
    unit.selected = true
    window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, unit)
    window.remoteControlApi.setLongPressDuration(400)
    window.gameState.gamePaused = false
    const rect = document.getElementById('gameCanvas').getBoundingClientRect()
    return { id: unit.id, point: { x: rect.left + 300, y: rect.top + 300 } }
  })
  const state = () => page.evaluate(unitId => {
    const unit = window.gameState.units.find(u => u.id === unitId)
    return unit && { flight: unit.flightState, waiting: unit.quadcopterManualWait, battery: unit.quadcopterBattery,
      tileX: unit.tileX, tileY: unit.tileY }
  }, id)
  await page.evaluate(async() => (await import('/src/replaySystem.js')).startReplayRecording())
  await open(page, point)
  await choose(page, 'quadPark')
  await expect.poll(state).toMatchObject({ flight: 'grounded', waiting: true, tileX: 22, tileY: 22 })
  const parked = await state()
  await page.evaluate(async() => { (await import('/src/saveGame.js')).saveGame('Manual parking checkpoint') })
  await open(page, point)
  await choose(page, 'quadResume')
  await expect.poll(state).toMatchObject({ flight: 'airborne', waiting: false, battery: parked.battery })
  await page.evaluate(async() => {
    const { listReplays, loadReplay, stopReplayRecording } = await import('/src/replaySystem.js')
    stopReplayRecording()
    await loadReplay(listReplays()[0].key)
  })
  await expect.poll(state, { timeout: 20000 }).toMatchObject({ flight: 'airborne', waiting: false, battery: parked.battery })
  await page.evaluate(async() => {
    const { loadGame, getSaveGames } = await import('/src/saveGame.js')
    const key = getSaveGames().find(entry => entry.label === 'Manual parking checkpoint').key
    await loadGame(key)
  })
  await expect.poll(state).toMatchObject({ flight: 'grounded', waiting: true, battery: parked.battery })
})
