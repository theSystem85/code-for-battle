// FEAT-e6a3c5c043fb65f9e0bc75478224f3d7 yellow sulfur crystals
import { SILO_CAPACITY_TNT } from './catalog.js'
import { addSulfurToSilos } from './economy.js'
import { notifyResourceTileMutation } from '../../rendering/prepared/mapMutationNotifier.js'

export const SULFUR_TNT_PER_DENSITY = 40

export function isSulfurTile(tile) {
  return Boolean(tile && tile.sulfur && !tile.ore && !tile.seedCrystal)
}

export function generateSulfurFields(mapGrid, rand) {
  if (!Array.isArray(mapGrid) || mapGrid.length === 0) return 0
  const height = mapGrid.length
  const width = mapGrid[0].length
  const clusterCount = Math.max(2, Math.floor((width * height) / 900))
  let placed = 0
  for (let cluster = 0; cluster < clusterCount; cluster++) {
    const cx = 4 + Math.floor(rand() * Math.max(1, width - 8))
    const cy = 4 + Math.floor(rand() * Math.max(1, height - 8))
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = cx + dx
        const y = cy + dy
        const tile = mapGrid[y]?.[x]
        if (!tile || tile.type !== 'land' || tile.ore || tile.seedCrystal || tile.sulfur) continue
        if (Math.hypot(dx, dy) > 2.2) continue
        tile.sulfur = true
        tile.sulfurDensity = 1 + Math.floor(rand() * 3)
        placed += 1
      }
    }
  }
  return placed
}

export function harvestSulfurTile(tile) {
  if (!isSulfurTile(tile)) return 0
  const density = Math.max(1, Math.min(5, Math.floor(tile.sulfurDensity || 1)))
  const gained = density * SULFUR_TNT_PER_DENSITY
  if (density <= 1) {
    tile.sulfur = false
    tile.sulfurDensity = 0
  } else {
    tile.sulfurDensity = density - 1
  }
  return gained
}

export function updateSulfurHarvesters(units, buildings, mapGrid) {
  for (const harvester of units || []) {
    if (harvester.type !== 'harvester' || harvester.health <= 0) continue
    if (harvester.oreCarried > 0 || harvester.harvesting || harvester.unloadingAtRefinery) continue
    let hasSilo = false
    for (const building of buildings || []) {
      if (building.type === 'sulfurSilo' && building.owner === harvester.owner && building.health > 0) {
        hasSilo = true
        break
      }
    }
    if (!hasSilo) continue
    if ((harvester.sulfurCarriedTnt || 0) > 0) {
      const silo = nearestSilo(harvester, buildings)
      if (!silo) continue
      const dist = Math.hypot((harvester.tileX || 0) - silo.x, (harvester.tileY || 0) - silo.y)
      if (dist <= 3) {
        const stored = addSulfurToSilos(buildings, harvester.owner, harvester.sulfurCarriedTnt)
        harvester.sulfurCarriedTnt = Math.max(0, (harvester.sulfurCarriedTnt || 0) - stored)
      }
      continue
    }
    const tileX = harvester.tileX
    const tileY = harvester.tileY
    const tile = mapGrid?.[tileY]?.[tileX]
    if (isSulfurTile(tile) && !(harvester.movement && harvester.movement.isMoving)) {
      harvester.sulfurCarriedTnt = (harvester.sulfurCarriedTnt || 0) + harvestSulfurTile(tile)
      notifyResourceTileMutation(mapGrid, tileX, tileY)
    }
  }
}

function nearestSilo(unit, buildings) {
  let best = null
  let bestDist = Infinity
  for (const silo of buildings || []) {
    if (silo.type !== 'sulfurSilo' || silo.owner !== unit.owner || silo.health <= 0) continue
    const dist = Math.hypot((unit.tileX || 0) - silo.x, (unit.tileY || 0) - silo.y)
    if (dist < bestDist) {
      best = silo
      bestDist = dist
    }
  }
  return best
}

export function siloIsFilled(building) {
  return Boolean(building && building.type === 'sulfurSilo' && (building.sulfurTnt || 0) >= (building.siloCapacityTnt || SILO_CAPACITY_TNT))
}
