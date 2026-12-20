import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E00324] queues selected ground vehicles for retrofit and restores control when an AI Center comes online', async({ page }) => {
  await prepareRegressionScenario(page, 247, 64)
  const fixture = await page.evaluate(() => {
    const { gameState: gs, selectedUnitsRef: selection, __regression: r } = window
    const factory = r.building('droneFactory', r.human, 24, 23)
    factory.constructionFinished = true
    r.building('powerPlant', r.human, 33, 22).constructionFinished = true
    r.building('powerPlant', r.human, 33, 29).constructionFinished = true
    const vehicles = [r.unit('lightTank', r.human, 23, 24), r.unit('lightTank', r.human, 23, 27)]
    for (const unit of vehicles) {
      unit.selected = true
      selection.push(unit)
    }
    gs.gamePaused = false
    return {
      factoryId: factory.id, unitIds: vehicles.map(u => u.id),
      position: { x: (factory.x + 1.5) * 32 - gs.scrollOffset.x, y: (factory.y + 1.5) * 32 - gs.scrollOffset.y }
    }
  })
  const units = () => page.evaluate(unitIds => unitIds.map(id => {
    const unit = window.gameInstance.units.find(u => u.id === id)
    return {
      queued: Boolean(unit.crewlessRetrofit),
      installed: Boolean(unit.crewlessInstalled),
      active: Boolean(unit.crewlessActive),
      progressMs: unit.crewlessRetrofit?.progressMs ?? null,
      moveTarget: unit.moveTarget,
      pathLength: unit.path?.length ?? 0,
      x: unit.x,
      y: unit.y
    }
  }), fixture.unitIds)

  await page.locator('#gameCanvas').click({ position: fixture.position })
  await expect.poll(async() => (await units()).filter(u => u.queued).length).toBe(2)
  await expect.poll(async() => (await units()).filter(u => u.installed).length).toBe(1)
  await expect.poll(units, { timeout: 30000 }).toEqual([expect.objectContaining({ installed: true }), expect.objectContaining({ installed: true })])
  const offline = await units()
  expect(offline.every(u => !u.active)).toBe(true)
  await page.evaluate(async(ids) => {
    const { unitCommandsHandler: commands, gameState: gs, gameInstance: instance } = window
    const units = ids.map(id => instance.units.find(u => u.id === id))
    commands.handleMovementCommand(units, 19 * 32, 30 * 32, gs.mapGrid)
  }, fixture.unitIds)
  const start = await page.evaluate(() => window.gameState.simulationTime)
  await page.waitForFunction(t => window.gameState.simulationTime >= t + 450, start)
  expect(await units()).toEqual(offline)
  await expect(page.getByText('AI Center capacity reached.', { exact: false }).first()).toBeVisible()
  await page.evaluate(() => {
    const r = window.__regression
    const center = r.building('aiCenter', r.human, 29, 22)
    center.constructionFinished = true
  })
  await expect.poll(async() => (await units()).every(u => u.active)).toBe(true)
})
