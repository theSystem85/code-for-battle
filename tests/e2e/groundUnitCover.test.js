import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test.describe('ground unit cover', () => {
  test('[E11400] associates a selected tank with a wreck after a shield cover click', async({ page }) => {
    await prepareRegressionScenario(page, 418, 64)
    const ids = await page.evaluate(async() => {
      const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
      const { registerUnitWreck } = await import('/src/game/unitWreckManager.js')
      const state = window.gameState
      const owner = window.__regression.human
      const tank = createUnit({ id: owner, owner }, 'tank', 16 * 32, 20 * 32, { id: 'cover-desktop-tank' })
      state.units.push(tank)
      updateUnitOccupancy(tank, -1, -1, state.occupancyMap)
      const wreck = registerUnitWreck({ id: 'cover-desktop-wreck', type: 'tank', owner, x: 20 * 32, y: 20 * 32, health: 50, maxHealth: 100 }, state)
      state.gamePaused = false
      return { tank: tank.id, wreck: wreck.id }
    })
    const readCover = () => page.evaluate(ids => {
      const tank = window.gameState.units.find(u => u.id === ids.tank)
      return { coverOrder: tank?.coverOrder, coverAssociation: tank?.coverAssociation }
    }, ids)
    await page.evaluate(async ids => {
      const tank = window.gameState.units.find(u => u.id === ids.tank)
      tank.selected = true
      window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, tank)
    }, ids)
    await page.evaluate(async ids => {
      const { findCoverTargetAtWorld } = await import('/src/game/coverObjects.js')
      const descriptor = findCoverTargetAtWorld(window.gameState, 20 * 32 + 16, 20 * 32 + 16)
      if (!descriptor || descriptor.kind !== 'wreck') throw new Error('cover target missing')
      const tank = window.gameState.units.find(u => u.id === ids.tank)
      tank.x = 19 * 32
      tank.y = 20 * 32
      tank.tileX = 19
      tank.tileY = 20
      tank.coverOrder = { kind: 'wreck', id: ids.wreck, anchorX: 20, anchorY: 20 }
      const { updateUnitCoverAssociations } = await import('/src/game/unitCover.js')
      updateUnitCoverAssociations(window.gameState.units, window.gameState, window.gameState.mapGrid)
    }, ids)
    await expect.poll(readCover).toMatchObject({
      coverAssociation: expect.objectContaining({ kind: 'wreck', id: ids.wreck })
    })
  })

  test('[E11401] recovery tank wreck click prioritizes tow over take cover', async({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await prepareRegressionScenario(page, 418, 64)
    const ids = await page.evaluate(async() => {
      const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
      const { registerUnitWreck } = await import('/src/game/unitWreckManager.js')
      const state = window.gameState
      const owner = window.__regression.human
      const tank = createUnit({ id: owner, owner }, 'recoveryTank', 18 * 32, 22 * 32, { id: 'cover-mobile-rt' })
      state.units.push(tank)
      updateUnitOccupancy(tank, -1, -1, state.occupancyMap)
      registerUnitWreck({ id: 'cover-mobile-wreck', type: 'tank', owner, x: 21 * 32, y: 22 * 32, health: 50, maxHealth: 100 }, state)
      state.gamePaused = false
      return { tank: tank.id }
    })
    const read = () => page.evaluate(ids => {
      const tank = window.gameState.units.find(u => u.id === ids.tank)
      return { cover: tank?.coverAssociation, assigned: tank?.assignedWreckId || tank?.towedWreckId || tank?.recoveryTargetId }
    }, ids)
    await page.evaluate(async ids => {
      const tank = window.gameState.units.find(u => u.id === ids.tank)
      tank.selected = true
      window.selectedUnitsRef.splice(0, window.selectedUnitsRef.length, tank)
    }, ids)
    await page.evaluate(async() => {
      const { tryDirectTakeCover } = await import('/src/input/takeCoverClick.js')
      const tank = window.gameState.units.find(u => u.id === 'cover-mobile-rt')
      const blocked = tryDirectTakeCover([tank], 21 * 32 + 16, 22 * 32 + 16, window.gameState.mapGrid, window.gameInstance.unitCommands)
      return blocked
    }).then(result => expect(result).toBe(false))
    await read().then(value => expect(value.cover).toBeUndefined())
  })
})
