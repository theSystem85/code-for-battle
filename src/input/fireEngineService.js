// BUG-1e3cb14ffc744804ae0d27478c462790: fire-service hover eligibility and click-only destination selection.

import { FIRE_HOSE_RANGE, TILE_SIZE } from '../config.js'
import { hasBuildingFire } from '../game/fireQueries.js'
import { isCrewlessOffline, isCrewlessUpgrading } from '../game/crewlessRetrofits.js'
import { hasBlockingBuilding } from '../utils/buildingPassability.js'
import { getOilTrailAt } from '../game/oilTrails.js'

function isOwned(owner, player) {
  return owner === player || (player === 'player1' && owner === 'player')
}

export function canDispatchFireEngine(unit, player) {
  return unit?.type === 'fireEngine' && isOwned(unit.owner, player) && unit.health > 0 &&
    !unit.factoryExit && !unit.embarkedOnId && !unit.transportOperation && !unit.transportTransfer &&
    !unit.transportBoardingLocked && !unit.remoteControlActive &&
    !isCrewlessOffline(unit) && !isCrewlessUpgrading(unit) &&
    (!unit.crew || (unit.crew.commander && unit.crew.driver && unit.crew.loader)) &&
    (unit.water ?? 1) > 0 && (unit.maxGas == null || unit.gas > 0)
}

export function getFireServiceBuilding(grid, x, y, player, selectedUnits) {
  // Hover needs no search across the map; the tile holds the building reference.
  const building = grid?.[y]?.[x]?.building
  return building?.health > 0 && isOwned(building.owner, player) &&
    selectedUnits.some(unit => canDispatchFireEngine(unit, player)) && hasBuildingFire(grid, building)
    ? building : null
}

export function getFireServiceTarget(state, grid, x, y, player, selectedUnits) {
  const building = getFireServiceBuilding(grid, x, y, player, selectedUnits)
  if (building) return building
  if (state.shadowOfWarEnabled && !state.visibilityMap?.[y]?.[x]?.visible) return null
  if (!getOilTrailAt(state, x, y) || !selectedUnits.some(unit => canDispatchFireEngine(unit, player))) return null
  return { x, y, width: 1, height: 1, oilTrailTarget: true }
}

export function findFireServiceDestination(grid, building, unit, isReachable, reserved) {
  const originX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const originY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  const fireTiles = []
  for (let y = building.y; y < building.y + building.height; y++) {
    for (let x = building.x; x < building.x + building.width; x++) {
      if (grid[y]?.[x]?.fire || building.oilTrailTarget) fireTiles.push({ x, y })
    }
  }
  const candidates = []
  for (let y = building.y - FIRE_HOSE_RANGE; y < building.y + building.height + FIRE_HOSE_RANGE; y++) {
    for (let x = building.x - FIRE_HOSE_RANGE; x < building.x + building.width + FIRE_HOSE_RANGE; x++) {
      const tile = grid[y]?.[x]
      if (!tile || tile.type === 'water' || tile.type === 'rock' || tile.building && hasBlockingBuilding(tile) ||
        reserved.has(y * grid[0].length + x)) continue
      if (!fireTiles.some(fire => (fire.x - x) ** 2 + (fire.y - y) ** 2 <= FIRE_HOSE_RANGE ** 2)) continue
      candidates.push({ x, y, distance: (x - originX) ** 2 + (y - originY) ** 2 })
    }
  }
  candidates.sort((a, b) => a.distance - b.distance || a.y - b.y || a.x - b.x)
  return candidates.find(tile => (tile.x === originX && tile.y === originY) || isReachable(tile)) || null
}
