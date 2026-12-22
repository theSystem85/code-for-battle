import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

// FEAT-5e893f15b54d43b887931d1ac1d9e955
test('[E09230] ordinary civilian contact and neutral debris health stay bounded through the shared save and replay starting state', async({ page }) => {
  await loadSharedScenario(page, 'E09230', 'contact-opposing-a')
  const saved = JSON.parse(JSON.parse(gunzipSync(readFileSync(new URL('../fixtures/dev-scenarios/E09230.json.gz', import.meta.url))).toString()).state)
  const original = [...saved.units, ...saved.unitWrecks].map(({ id, x, y, tileX, tileY }) => ({ id, x, y, tileX, tileY }))
  const result = await page.evaluate(async(original) => {
    const { updateUnitPosition, initializeUnitMovement } = await import('/src/game/unifiedMovement.js')
    const { rebuildSpatialQuadtree } = await import('/src/game/spatialQuadtree.js')
    const { saveGame, loadGame, waitForSavedGamePreparation } = await import('/src/saveGame.js')
    const { getStoredItem } = await import('/src/storage/indexedDbStorage.js')
    const { decodeSaveObject } = await import('/src/saveFormat.js')
    const { createGameStateSnapshot } = await import('/src/network/stateSync.js')
    const { startReplayRecording, stopReplayRecording, listReplays, loadReplay } = await import('/src/replaySystem.js')
    const gs = window.gameState
    const game = window.gameInstance
    game.gameLoop.stop()
    gs.gamePaused = true
    const unit = id => gs.units.find(u => u.id === id)
    const wreck = () => gs.unitWrecks.find(w => w.id === 'contact-debris-former-wreck')
    // Normal loading can advance a few idle simulation frames before the test
    // pauses. Restore the exact input positions from the already-loaded save.
    for (const pos of original) {
      const entity = unit(pos.id) || gs.unitWrecks.find(w => w.id === pos.id)
      Object.assign(entity, pos)
    }
    const { buildOccupancyMap } = await import('/src/units.js')
    gs.occupancyMap = buildOccupancyMap(gs.units, gs.mapGrid)
    const getValues = () => ({
      opposing: [unit('contact-opposing-a').health, unit('contact-opposing-b').health],
      friendly: [unit('contact-friendly-a').health, unit('contact-friendly-b').health],
      debris: [unit('contact-debris-a').health, wreck().health, wreck().owner]
    })
    const step = (id, timestamp) => {
      const mover = unit(id)
      const target = { x: mover.tileX + 3, y: mover.tileY }
      mover.path = [target]
      mover.moveTarget = target
      mover.direction = 0
      initializeUnitMovement(mover)
      mover.movement.velocity.x = 1
      mover.movement.velocity.y = 0
      mover.movement.targetVelocity.x = 1
      mover.movement.targetVelocity.y = 0
      mover.movement.isMoving = true
      rebuildSpatialQuadtree(gs.units)
      gs.simulationTime = timestamp
      updateUnitPosition(mover, gs.mapGrid, gs.occupancyMap, timestamp, gs.units, gs)
      mover.path = []
      mover.moveTarget = null
    }
    const before = getValues()
    for (const id of ['contact-opposing-a', 'contact-friendly-a', 'contact-debris-a']) step(id, 1000)
    const after = getValues()
    for (const id of ['contact-opposing-a', 'contact-friendly-a', 'contact-debris-a']) step(id, 1016)
    const repeated = getValues()
    const activeCooldowns = [unit('contact-opposing-a').contactPenaltyUntil, unit('contact-opposing-b').contactPenaltyUntil,
      unit('contact-debris-a').contactPenaltyUntil, wreck().contactPenaltyUntil]
    saveGame('Civilian contact roundtrip')
    const saved = decodeSaveObject(getStoredItem('rts_save_Civilian contact roundtrip'))
    const savedState = JSON.parse(saved.state)
    const snapshot = createGameStateSnapshot()
    startReplayRecording()
    stopReplayRecording()
    const replay = listReplays()[0]
    if (!replay) throw Error('Replay baseline not recorded')
    const replayState = JSON.parse(JSON.parse(getStoredItem(replay.key)).baselineState)
    if (!loadGame('rts_save_Civilian contact roundtrip')) throw Error('Normal save could not be restored')
    await waitForSavedGamePreparation()
    game.gameLoop.stop()
    gs.gamePaused = true
    const restored = getValues()
    const restoredCooldowns = [unit('contact-opposing-a').contactPenaltyUntil, unit('contact-opposing-b').contactPenaltyUntil,
      unit('contact-debris-a').contactPenaltyUntil, wreck().contactPenaltyUntil]
    await loadReplay(replay.key)
    game.gameLoop.stop()
    gs.gamePaused = true
    const replayRestored = getValues()
    const replayCooldowns = [unit('contact-opposing-a').contactPenaltyUntil, wreck().contactPenaltyUntil]
    return { before, after, repeated, restored, replayRestored, replayCooldowns, activeCooldowns, restoredCooldowns,
      savedUnit: savedState.units.find(u => u.id === 'contact-opposing-a').contactPenaltyUntil,
      savedWreck: savedState.unitWrecks.find(w => w.id === 'contact-debris-former-wreck').contactPenaltyUntil,
      snapshotUnit: snapshot.units.find(u => u.id === 'contact-opposing-a').contactPenaltyUntil,
      snapshotWreck: snapshot.unitWrecks.find(w => w.id === 'contact-debris-former-wreck').contactPenaltyUntil,
      replayUnit: replayState.units.find(u => u.id === 'contact-opposing-a').contactPenaltyUntil,
      replayWreck: replayState.unitWrecks.find(w => w.id === 'contact-debris-former-wreck').contactPenaltyUntil }
  }, original)
  await waitForLoadingScreenHidden(page)

  expect(result.before).toEqual({ opposing: [150, 60], friendly: [150, 60], debris: [150, 60, 'player1'] })
  expect(result.after).toEqual({ opposing: [149, 58], friendly: [150, 60], debris: [149, 58, 'player1'] })
  expect(result.repeated).toEqual(result.after)
  expect(result.restored).toEqual(result.after)
  expect(result.replayRestored).toEqual(result.after)
  expect(result.replayCooldowns).toEqual([3000, 3000])
  expect(result.activeCooldowns).toEqual([3000, 3000, 3000, 3000])
  expect(result.restoredCooldowns).toEqual(result.activeCooldowns)
  expect([result.savedUnit, result.savedWreck, result.snapshotUnit, result.snapshotWreck, result.replayUnit, result.replayWreck]).toEqual([3000, 3000, 3000, 3000, 3000, 3000])
})
