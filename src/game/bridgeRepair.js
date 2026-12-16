import { TILE_SIZE } from '../config.js'
import { findPath } from '../units.js'
import { BRIDGE_HP, repairableBridgeAt } from './bridgeRoads.js'
import { repairBridge } from './bridgeDamage.js'

const ready = tank => tank.type === 'recoveryTank' && tank.health > 0 && !tank.factoryExit &&
  !tank.transportOperation && !tank.transportTransfer && !tank.embarkedOnId &&
  !tank.towedUnit && !tank.towedWreck && (!tank.crew || tank.crew.loader)

export function orderBridgeRepair(tanks, state, span) {
  if (!span || span.health >= BRIDGE_HP) return false
  const grid = state.mapGrid
  // Prefer a reachable approach on the current bank. With a broken span,
  // the opposite approach may be reachable only via another crossing.
  for (const tank of tanks) {
    if (!ready(tank) || (tank.recoveryTask && tank.recoveryTask.mode !== 'bridge')) continue
    const start = { x: tank.tileX, y: tank.tileY }
    const ends = []
    for (const along of [-1, span.length]) for (const lane of [0, 1]) {
      const x = span.x + (span.vertical ? lane : along)
      const y = span.y + (span.vertical ? along : lane)
      const tile = grid[y]?.[x]
      if (!tile || tile.type === 'water' || tile.type === 'rock' || tile.seedCrystal || tile.building) continue
      ends.push({ x, y, distance: Math.hypot(start.x - x, start.y - y) })
    }
    ends.sort((a, b) => a.distance - b.distance)
    for (const { x, y, distance } of ends) {
      const path = distance === 0 ? [start] : findPath(start, { x, y }, grid, state.occupancyMap)
      if (path?.at(-1)?.x !== x || path.at(-1).y !== y) continue
      tank.path = path.slice(1)
      tank.moveTarget = distance ? { x, y } : null
      tank.target = tank.attackTarget = tank.guardTarget = tank.repairTarget = tank.repairTargetUnit = null
      tank.guardMode = tank.alertMode = false
      tank.utilityQueue = null
      tank.recoveryTask = { mode: 'bridge', x: span.x, y: span.y, bankX: x, bankY: y }
      tank.recoveryProgress = 0
      return tank
    }
  }
  return false
}

export function updateBridgeRepair(tank, state, units, delta) {
  const task = tank.recoveryTask
  const span = repairableBridgeAt(state.mapGrid, task.x, task.y)
  const finish = () => {
    tank.recoveryTask = null
    tank.recoveryProgress = 0
  }
  if (!span || !ready(tank) || state.mapGrid[task.bankY]?.[task.bankX]?.type === 'water') return finish()
  if (Math.hypot(tank.x / TILE_SIZE - task.bankX, tank.y / TILE_SIZE - task.bankY) > .85) {
    if (!tank.moveTarget && !tank.path?.length) finish()
    return
  }
  task.state = 'repairing'
  tank.path = []
  tank.moveTarget = null
  repairBridge(state.mapGrid, state, span, delta * BRIDGE_HP / 12000, units)
  tank.recoveryProgress = span.health / BRIDGE_HP
  if (span.health >= BRIDGE_HP) finish()
}
