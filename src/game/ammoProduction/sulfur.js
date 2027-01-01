// FEAT-e6a3c5c043fb65f9e0bc75478224f3d7 yellow sulfur crystals
import { SILO_CAPACITY_TNT } from './catalog.js'
import { addSulfurToSilos } from './economy.js'
import { notifyResourceTileMutation } from '../../rendering/prepared/mapMutationNotifier.js'

export const SULFUR_TNT_PER_DENSITY = 40

export function isSulfurTile(tile) {
  return Boolean(tile && tile.sulfur && !tile.ore && !tile.seedCrystal)
}

// Map Settings: null means "automatic", which keeps the original generation exactly.
export const SULFUR_SEED_COUNT_MAX = 48
export const SULFUR_DEPOSIT_QUANTITY_MAX = 1000000
export const SULFUR_DEPOSIT_QUANTITY_STEP = 100

export function defaultSulfurSeedCount(width, height) {
  return Math.max(2, Math.floor((width * height) / 900))
}

export function sanitizeSulfurSeedCount(value) {
  if (value === null || value === undefined || value === '') return null
  const parsed = parseInt(value, 10)
  if (!Number.isFinite(parsed)) return null
  return Math.max(0, Math.min(SULFUR_SEED_COUNT_MAX, parsed))
}

export function sanitizeSulfurDepositQuantity(value) {
  if (value === null || value === undefined || value === '') return null
  const parsed = parseInt(value, 10)
  if (!Number.isFinite(parsed)) return null
  const clamped = Math.max(0, Math.min(SULFUR_DEPOSIT_QUANTITY_MAX, parsed))
  return Math.floor(clamped / SULFUR_DEPOSIT_QUANTITY_STEP) * SULFUR_DEPOSIT_QUANTITY_STEP
}

export function generateSulfurFields(mapGrid, rand, options = {}) {
  if (!Array.isArray(mapGrid) || mapGrid.length === 0) return 0
  const height = mapGrid.length
  const width = mapGrid[0].length
  const seedSetting = sanitizeSulfurSeedCount(options.seedCount)
  const quantitySetting = sanitizeSulfurDepositQuantity(options.depositQuantity)
  if (seedSetting === 0 || quantitySetting === 0) return 0
  const clusterCount = seedSetting === null ? defaultSulfurSeedCount(width, height) : seedSetting
  const placedTiles = []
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
        placedTiles.push(tile)
      }
    }
  }
  if (quantitySetting !== null && placedTiles.length > 0) {
    distributeSulfurQuantity(placedTiles, Math.round(quantitySetting / SULFUR_TNT_PER_DENSITY))
  }
  return placedTiles.filter(tile => tile.sulfur).length
}

// Spreads a total density budget over the generated sulfur tiles (density 1..5 each).
function distributeSulfurQuantity(tiles, units) {
  const capacity = tiles.length * 5
  let remaining = Math.max(0, Math.min(capacity, units))
  tiles.forEach(tile => {
    tile.sulfur = false
    tile.sulfurDensity = 0
  })
  // Give every tile one unit first so the deposit keeps its generated footprint.
  for (const tile of tiles) {
    if (remaining <= 0) break
    tile.sulfur = true
    tile.sulfurDensity = 1
    remaining -= 1
  }
  let level = 1
  while (remaining > 0 && level < 5) {
    for (const tile of tiles) {
      if (remaining <= 0) break
      if (!tile.sulfur) continue
      tile.sulfurDensity += 1
      remaining -= 1
    }
    level += 1
  }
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


// Session seed suffix for sulfur map settings. Empty while both are automatic,
// so default sessions keep the original seed string and RNG sequence.
export function sulfurSessionSeedSuffix(state = {}) {
  const seeds = state?.mapSulfurSeedCount
  const quantity = state?.mapSulfurDepositQuantity
  if ((seeds === null || seeds === undefined) && (quantity === null || quantity === undefined)) return ''
  return `:sulfur:${seeds ?? 'auto'}:${quantity ?? 'auto'}`
}
