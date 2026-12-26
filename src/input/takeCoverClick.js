import { gameState } from '../gameState.js'
import { findCoverTargetAtWorld } from '../game/coverObjects.js'
import { canUnitTakeCover, orderTakeCover } from '../game/unitCover.js'

export function tryDirectTakeCover(selectedUnits, worldX, worldY, mapGrid, unitCommands) {
  const descriptor = findCoverTargetAtWorld(gameState, worldX, worldY, mapGrid)
  if (!descriptor) return false
  const owner = gameState.humanPlayer || 'player1'
  const eligible = selectedUnits.filter(unit => {
    if (!canUnitTakeCover(unit) || unit.owner !== owner && !(owner === 'player1' && unit.owner === 'player')) return false
    if (unit.type === 'recoveryTank' && descriptor.kind === 'wreck') return false
    return true
  })
  if (!eligible.length) return false
  const ordered = orderTakeCover(eligible, descriptor, {
    commands: unitCommands,
    mapGrid,
    occupancyMap: gameState.occupancyMap,
    units: gameState.units,
    gameState
  }, owner)
  return ordered.length > 0
}
