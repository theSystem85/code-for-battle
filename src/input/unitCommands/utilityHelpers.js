import { TILE_SIZE, SERVICE_SERVING_RANGE } from '../../config.js'
import { findPathForOwner } from '../../units.js'
import { gameState } from '../../gameState.js'
import { serviceUnitDistanceTiles } from '../../utils/serviceUnitDistance.js'

export const UTILITY_QUEUE_MODES = {
  HEAL: 'heal',
  REFUEL: 'refuel',
  REPAIR: 'repair',
  AMMO: 'ammoResupply'
}

export const AMBULANCE_APPROACH_OFFSETS = [
  { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 },
  { x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: -1, y: -1 }
]

export const RECOVERY_APPROACH_OFFSETS = [
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: 0, y: 1 },
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: 1, y: 1 }
]

export function getUnitTilePosition(unit) {
  if (!unit) return null
  if (typeof unit.tileX === 'number' && typeof unit.tileY === 'number') {
    return { x: unit.tileX, y: unit.tileY }
  }
  if (typeof unit.x === 'number' && typeof unit.y === 'number') {
    return {
      x: Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE),
      y: Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
    }
  }
  return null
}

export function computeUtilityApproachPath(serviceUnit, target, mode, mapGrid, startTileOverride = null) {
  if (!serviceUnit || !target || !mapGrid || mapGrid.length === 0) {
    return null
  }

  const startTile = startTileOverride ? { x: startTileOverride.x, y: startTileOverride.y } : getUnitTilePosition(serviceUnit)
  if (!startTile) {
    return null
  }

  const targetTileX = typeof target.tileX === 'number'
    ? target.tileX
    : Math.floor((target.x + TILE_SIZE / 2) / TILE_SIZE)
  const targetTileY = typeof target.tileY === 'number'
    ? target.tileY
    : Math.floor((target.y + TILE_SIZE / 2) / TILE_SIZE)

  if (Number.isNaN(targetTileX) || Number.isNaN(targetTileY)) {
    return null
  }

  const buildResult = (path, destinationTile, moveTarget) => ({
    path,
    destinationTile,
    moveTarget,
    cost: path.length
  })

  const ordinaryService = mode === UTILITY_QUEUE_MODES.HEAL || mode === UTILITY_QUEUE_MODES.REFUEL ||
    (mode === UTILITY_QUEUE_MODES.REPAIR && !target.isWreckTarget)
  if (ordinaryService) {
    const targetX = target.x ?? targetTileX * TILE_SIZE
    const targetY = target.y ?? targetTileY * TILE_SIZE
    const offsets = mode === UTILITY_QUEUE_MODES.REPAIR ? RECOVERY_APPROACH_OFFSETS : AMBULANCE_APPROACH_OFFSETS
    let bestPlan = null
    for (const offset of offsets) {
      const destX = targetTileX + offset.x
      const destY = targetTileY + offset.y
      if (destX < 0 || destY < 0 || destY >= mapGrid.length || destX >= mapGrid[0].length) continue
      // An adjusted or partial path is not a successful service approach.
      // Measure the actual target origin, including sub-tile stopping offsets.
      if (Math.hypot(destX * TILE_SIZE - targetX, destY * TILE_SIZE - targetY) >= SERVICE_SERVING_RANGE * TILE_SIZE) continue
      const destination = { x: destX, y: destY }
      const path = findPathForOwner(startTile, destination, mapGrid, gameState.occupancyMap, serviceUnit.owner, {
        strictDestination: true,
        includeMovableOccupancy: true
      })
      const endpoint = path?.at(-1)
      if (!endpoint || endpoint.x !== destX || endpoint.y !== destY) continue
      const plan = buildResult(path, destination, { ...destination })
      if (!bestPlan || plan.cost < bestPlan.cost) bestPlan = plan
    }
    return bestPlan
  }

  if (mode === UTILITY_QUEUE_MODES.AMMO) {
    const offsets = AMBULANCE_APPROACH_OFFSETS
    let bestPlan = null
    offsets.forEach(offset => {
      const destX = targetTileX + offset.x
      const destY = targetTileY + offset.y
      if (destX < 0 || destY < 0 || destY >= mapGrid.length || destX >= mapGrid[0].length) {
        return
      }
      const path = findPathForOwner(startTile, { x: destX, y: destY }, mapGrid, gameState.occupancyMap, serviceUnit.owner)
      if (path && path.length > 0) {
        const plan = buildResult(path, { x: destX, y: destY }, { x: destX, y: destY })
        if (!bestPlan || plan.cost < bestPlan.cost) bestPlan = plan
      }
    })
    return bestPlan
  }

  if (mode === UTILITY_QUEUE_MODES.REPAIR) {
    if (target.isWreckTarget) {
      const candidatePositions = [
        { x: targetTileX, y: targetTileY },
        { x: targetTileX + 1, y: targetTileY },
        { x: targetTileX - 1, y: targetTileY },
        { x: targetTileX, y: targetTileY + 1 },
        { x: targetTileX, y: targetTileY - 1 }
      ]

      let bestPlan = null
      candidatePositions.forEach(pos => {
        if (pos.x < 0 || pos.y < 0 || pos.y >= mapGrid.length || pos.x >= mapGrid[0].length) {
          return
        }
        const path = findPathForOwner(startTile, pos, mapGrid, gameState.occupancyMap, serviceUnit.owner)
        if (path && path.length > 0) {
          const plan = buildResult(path, { x: pos.x, y: pos.y }, { x: pos.x, y: pos.y })
          if (!bestPlan || plan.cost < bestPlan.cost) {
            bestPlan = plan
          }
        }
      })
      return bestPlan
    }


  }

  return null
}

// Explicit ordinary service requests wait for a moving recipient to finish
// its movement, then find a fresh real approach if the old destination no
// longer reaches it. No change to serving range or automatic service scans.
const retryByProvider = new WeakMap()

export function maintainRequestedServiceApproach(provider, recipient, mode, state) {
  const queue = provider.utilityQueue
  if (queue?.source !== 'user' || !queue.lockedByUser || queue.mode !== mode ||
      queue.currentTargetId !== recipient?.id || queue.currentTargetType !== 'unit') return false

  if (recipient.movement?.isMoving || recipient.path?.length) return true
  if (serviceUnitDistanceTiles(provider, recipient) <= SERVICE_SERVING_RANGE) {
    retryByProvider.delete(provider)
    return false
  }
  // Let an existing movement approach finish rather than churn paths while
  // the recipient or another vehicle is still clearing the way.
  if (provider.path?.length || provider.movement?.isMoving) return true

  const now = state.simulationTime ?? 0
  const retry = retryByProvider.get(provider)
  if (retry?.targetId === recipient.id && now >= retry.at && now - retry.at < 1000) return true

  const plan = computeUtilityApproachPath(provider, recipient, mode, state.mapGrid)
  if (plan?.path.length) {
    provider.path = plan.path.length > 1 ? plan.path.slice(1) : plan.path.slice()
    provider.moveTarget = { ...plan.moveTarget }
    provider.movePatienceResetRequested = true
    retryByProvider.delete(provider)
  } else {
    retryByProvider.set(provider, { targetId: recipient.id, at: now })
  }
  return true
}
