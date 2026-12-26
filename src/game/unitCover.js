import { TILE_SIZE } from '../config.js'
import { gameRandom } from '../utils/gameRandom.js'
import { isGroundUnit } from '../utils/groundUnit.js'
import { applyDamageToWreck } from './unitWreckManager.js'
import { applyCityDamage } from './cityBuildings.js'
import {
  findCoverTargetAtTile,
  isCoverObjectCompromised
} from './coverObjects.js'
import { FLARE_TANK_TYPE } from './oilTrails.js'
import { getCityAtWorld } from './cityBuildings.js'
import { createReplayUnitReferences, recordReplayCommand } from '../replaySystem.js'

export const COVER_HIT_INTERCEPT_CHANCE = 0.33
export const COVER_WRECK_ARMOR_MULTIPLIER = 1.2

const TURRET_OVER_COVER_TYPES = new Set([
  'lightTank',
  'tank',
  'tank_v1',
  'tank-v2',
  'tank-v3',
  FLARE_TANK_TYPE
])

const SUPPORT_GROUND_EXCLUDE = new Set(['harvester'])

export function canUnitTakeCover(unit) {
  return Boolean(unit && isGroundUnit(unit) && unit.health > 0 && !unit.factoryExit &&
    !unit.embarkedOnId && !unit.transportOperation && !unit.transportTransfer && !unit.transportBoardingLocked &&
    !SUPPORT_GROUND_EXCLUDE.has(unit.type))
}

export function unitCenterTile(unit) {
  return {
    x: Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE),
    y: Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  }
}

function chebyshevTiles(ax, ay, bx, by) {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by))
}

function footprintCells(descriptor) {
  const w = descriptor.footprintWidth || 1
  const h = descriptor.footprintHeight || 1
  const cells = []
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) cells.push({ x: descriptor.anchorX + dx, y: descriptor.anchorY + dy })
  }
  return cells
}

function tileIsCoverFootprint(descriptor, tileX, tileY) {
  return footprintCells(descriptor).some(cell => cell.x === tileX && cell.y === tileY)
}

export function isUnitInCoverContact(unit, descriptor, mapGrid) {
  if (!unit || !descriptor || !mapGrid) return false
  const { x: ux, y: uy } = unitCenterTile(unit)
  if (descriptor.kind === 'wreck') {
    return chebyshevTiles(ux, uy, descriptor.anchorX, descriptor.anchorY) <= 1 &&
      !tileIsCoverFootprint(descriptor, ux, uy)
  }
  const footprint = footprintCells(descriptor)
  return footprint.some(cell => chebyshevTiles(ux, uy, cell.x, cell.y) === 1 &&
    !tileIsCoverFootprint(descriptor, ux, uy))
}

function passableApproachTile(mapGrid, occupancyMap, owner, tileX, tileY, descriptor) {
  const tile = mapGrid?.[tileY]?.[tileX]
  if (!tile || tile.type === 'water' || tile.type === 'rock' || tile.building || tile.seedCrystal) return false
  if (tileIsCoverFootprint(descriptor, tileX, tileY)) return false
  const occ = occupancyMap?.[tileY]?.[tileX]
  if (occ?.fixed > 0) return false
  return true
}

export function pickCoverApproachTile(unit, descriptor, mapGrid, occupancyMap) {
  const footprint = footprintCells(descriptor)
  let best = null
  let bestDistance = Infinity
  const { x: ux, y: uy } = unitCenterTile(unit)
  for (const cell of footprint) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue
        const tx = cell.x + dx
        const ty = cell.y + dy
        if (!passableApproachTile(mapGrid, occupancyMap, unit.owner, tx, ty, descriptor)) continue
        const distance = Math.hypot(tx - ux, ty - uy)
        if (distance < bestDistance) {
          bestDistance = distance
          best = { x: (tx + 0.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE, tileX: tx, tileY: ty }
        }
      }
    }
  }
  return best
}

function serializeDescriptor(descriptor) {
  if (!descriptor) return null
  return {
    kind: descriptor.kind,
    id: descriptor.id,
    anchorX: descriptor.anchorX,
    anchorY: descriptor.anchorY,
    footprintWidth: descriptor.footprintWidth,
    footprintHeight: descriptor.footprintHeight
  }
}

export function resolveCoverDescriptor(gameState, stored, mapGrid) {
  if (!stored?.kind || !stored.id) return null
  if (stored.kind === 'wreck') {
    const wreck = (gameState.unitWrecks || []).find(entry => entry.id === stored.id)
    return wreck ? { ...stored, wreck } : null
  }
  if (stored.kind === 'cityEdge') {
    const building = getCityAtWorld(mapGrid, (stored.anchorX + 0.5) * TILE_SIZE, (stored.anchorY + 0.5) * TILE_SIZE) ||
      findCoverTargetAtTile(gameState, stored.anchorX, stored.anchorY, mapGrid)?.building
    return building ? { ...stored, building } : null
  }
  if (stored.kind === 'decoration') {
    const live = findCoverTargetAtTile(gameState, stored.anchorX, stored.anchorY, mapGrid)
    return live?.kind === 'decoration' ? live : null
  }
  return null
}

export function clearUnitCoverState(unit) {
  if (!unit) return
  delete unit.coverAssociation
  delete unit.coverOrder
  unit.coverCompromised = false
}

export function orderTakeCover(units, descriptor, context, owner, recordReplay = true) {
  const stateRef = context.gameState || { unitWrecks: context.unitWrecks, mapGrid: context.mapGrid }
  const liveDescriptor = descriptor?.wreck ? descriptor :
    resolveCoverDescriptor(stateRef, serializeDescriptor(descriptor), context.mapGrid) || descriptor
  if (!liveDescriptor || isCoverObjectCompromised(liveDescriptor, context.mapGrid)) return []
  const ordered = []
  const assigned = new Set()
  for (const unit of units) {
    if (!canUnitTakeCover(unit)) continue
    const approach = pickCoverApproachTile(unit, liveDescriptor, context.mapGrid, context.occupancyMap)
    if (!approach) continue
    const key = `${approach.tileX},${approach.tileY}`
    if (assigned.has(key)) continue
    assigned.add(key)
    delete unit.coverAssociation
    unit.coverCompromised = false
    unit.coverOrder = serializeDescriptor(liveDescriptor)
    context.commands.handleMovementCommand([unit], approach.x, approach.y, context.mapGrid)
    ordered.push(unit.id)
  }
  if (ordered.length && recordReplay) {
    recordReplayCommand({
      type: 'unit_command',
      owner,
      command: 'take_cover',
      unitIds: ordered,
      unitRefs: createReplayUnitReferences(ordered),
      coverTarget: serializeDescriptor(descriptor)
    }, { source: 'human' })
  }
  return ordered
}

export function updateUnitCoverAssociations(units, gameStateRef, mapGrid) {
  if (!Array.isArray(units)) return
  for (const unit of units) {
    if (!unit.coverAssociation && !unit.coverOrder) continue
    const activeStored = unit.coverAssociation || unit.coverOrder
    const descriptor = resolveCoverDescriptor(gameStateRef, activeStored, mapGrid)
    if (!descriptor || isCoverObjectCompromised(descriptor, mapGrid)) {
      clearUnitCoverState(unit)
      continue
    }
    if (isUnitInCoverContact(unit, descriptor, mapGrid)) {
      unit.coverAssociation = serializeDescriptor(descriptor)
      delete unit.coverOrder
      unit.coverCompromised = isCoverObjectCompromised(descriptor, mapGrid)
      continue
    }
    if (unit.coverAssociation && !isUnitInCoverContact(unit, descriptor, mapGrid)) {
      clearUnitCoverState(unit)
    }
  }
}

export function unitHasActiveCover(unit) {
  return Boolean(unit?.coverAssociation)
}

export function coupledWreckForUnit(unit, gameStateRef) {
  if (!unit?.coverAssociation || unit.coverAssociation.kind !== 'wreck') return null
  return (gameStateRef.unitWrecks || []).find(wreck => wreck.id === unit.coverAssociation.id) || null
}

export function canShootOverCoupledCover(shooter) {
  return Boolean(shooter && unitHasActiveCover(shooter) && shooter.coverAssociation?.kind === 'wreck' &&
    TURRET_OVER_COVER_TYPES.has(shooter.type))
}

export function applyCoverHitInterception(unit, actualDamage, bullet, gameStateRef, mapGrid) {
  if (!unitHasActiveCover(unit) || actualDamage <= 0) return actualDamage
  const descriptor = resolveCoverDescriptor(gameStateRef, unit.coverAssociation, mapGrid)
  if (!descriptor || !isUnitInCoverContact(unit, descriptor, mapGrid) || isCoverObjectCompromised(descriptor, mapGrid)) {
    clearUnitCoverState(unit)
    return actualDamage
  }
  if (gameRandom() >= COVER_HIT_INTERCEPT_CHANCE) return actualDamage
  if (descriptor.kind === 'wreck' && descriptor.wreck) {
    applyDamageToWreck(descriptor.wreck, actualDamage, gameStateRef, { x: bullet?.x, y: bullet?.y })
  } else if (descriptor.kind === 'cityEdge' && descriptor.building) {
    applyCityDamage(descriptor.building, actualDamage, mapGrid, gameStateRef)
  }
  unit.coverCompromised = isCoverObjectCompromised(descriptor, mapGrid)
  return 0
}

export function effectiveCoverArmorDivisor(unit) {
  if (!unitHasActiveCover(unit) || unit.coverAssociation.kind !== 'wreck') return 1
  return COVER_WRECK_ARMOR_MULTIPLIER
}

