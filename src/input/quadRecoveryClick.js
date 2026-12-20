import { TILE_SIZE } from '../config.js'
import { gameState } from '../gameState.js'
import { canDeliverQuadcopters, canPickUpQuadcopter } from '../game/quadcopterRecovery.js'
import { dispatchMapAction } from '../ui/mapActions/mapActionDispatch.js'
import { unitContainsPoint } from './unitHitTest.js'

export function tryDirectQuadcopterRecovery(selected, units, x, y, mapGrid) {
  const tanks = selected.filter(unit => unit.type === 'recoveryTank')
  if (!tanks.length) return false
  const buildings = gameState.buildings || []
  const tileX = Math.floor(x / TILE_SIZE)
  const tileY = Math.floor(y / TILE_SIZE)
  const destination = mapGrid[tileY]?.[tileX]?.building
  const drone = units.find(unit => tanks.some(tank => canPickUpQuadcopter(tank, unit)) && unitContainsPoint(unit, x, y))
  const deliver = destination && tanks.some(tank => canDeliverQuadcopters(tank, destination))
  if (!deliver && !drone) return false
  return dispatchMapAction({
    action: deliver ? 'deliverQuadcopters' : 'recoverQuadcopter',
    x, y, targetId: (deliver ? destination : drone).id, entityIds: tanks.map(tank => tank.id)
  }, { mapGrid, units, buildings, occupancyMap: gameState.occupancyMap })
}
