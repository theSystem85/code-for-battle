import { readContactPenaltyUntil } from '../game/passiveContactPenalty.js'
import { getAutomationBehaviorHash } from '../policies/policyStore.js'
import { getPerkStateHash } from '../perks/perkState.js'
/**
 * State Hash System for Deterministic Lockstep
 *
 * Computes deterministic hashes of game state for sync verification.
 * Uses a fast, order-independent hashing approach for arrays/collections.
 */

// Precision for floating point values (quantize to avoid drift)
const POSITION_PRECISION = 100 // 0.01 pixel precision
const DIRECTION_PRECISION = 1000 // 0.001 radian precision

/**
 * Quantize a floating point number to fixed precision
 * @param {number} value - Value to quantize
 * @param {number} precision - Multiplier for precision
 * @returns {number} Quantized integer value
 */
function quantize(value, precision) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 0
  }
  return Math.round(value * precision)
}

/**
 * Simple hash combine function (FNV-1a inspired)
 * @param {number} hash - Current hash value
 * @param {number} value - Value to incorporate
 * @returns {number}
 */
function hashCombine(hash, value) {
  const PRIME = 0x01000193
  hash ^= value & 0xFFFFFFFF
  hash = Math.imul(hash, PRIME) >>> 0
  return hash
}

/**
 * Hash a string
 * @param {string} str - String to hash
 * @returns {number}
 */
function hashString(str) {
  if (!str) return 0
  let hash = 2166136261 // FNV offset basis
  for (let i = 0; i < str.length; i++) {
    hash = hashCombine(hash, str.charCodeAt(i))
  }
  return hash >>> 0
}

/**
 * Hash a unit's deterministic state
 * @param {Object} unit - Unit object
 * @returns {number}
 */
function hashUnit(unit) {
  let hash = 2166136261

  // Hash stable identifier
  hash = hashCombine(hash, hashString(unit.id))
  hash = hashCombine(hash, hashString(unit.type))
  hash = hashCombine(hash, hashString(unit.owner))

  // Hash position (quantized)
  hash = hashCombine(hash, quantize(unit.x, POSITION_PRECISION))
  hash = hashCombine(hash, quantize(unit.y, POSITION_PRECISION))
  hash = hashCombine(hash, quantize(unit.tileX, 1))
  hash = hashCombine(hash, quantize(unit.tileY, 1))

  if (unit.aircraftDelivery) {
    hash = hashCombine(hash, hashString(unit.aircraftDelivery.targetId))
    hash = hashCombine(hash, quantize(unit.aircraftDelivery.next || 0, 1))
  }

  if (unit.factoryExit) {
    hash = hashCombine(hash, hashString(unit.factoryExit.factoryId || ''))
    hash = hashCombine(hash, hashString(unit.factoryExit.phase))
    hash = hashCombine(hash, quantize(unit.factoryExit.elapsed, POSITION_PRECISION))
    hash = hashCombine(hash, quantize(unit.factoryExit.endX, POSITION_PRECISION))
    hash = hashCombine(hash, quantize(unit.factoryExit.endY, POSITION_PRECISION))
  }

  if (unit.type === 'fireEngine') hash = hashCombine(hash, quantize(unit.water || 0, 100))
  if (unit.crewlessRetrofit) {
    hash = hashCombine(hash, hashString(unit.crewlessRetrofit.factoryId))
    hash = hashCombine(hash, hashString(unit.crewlessRetrofit.centerId))
    hash = hashCombine(hash, quantize(unit.crewlessRetrofit.progressMs, 1000))
  }
  if (unit.crewlessInstalled) {
    hash = hashCombine(hash, hashString(unit.crewlessCenterId || ''))
    hash = hashCombine(hash, unit.crewlessActive ? 2 : 1)
  }

  // Hash health
  hash = hashCombine(hash, quantize(unit.health, 1))
  hash = hashCombine(hash, quantize(unit.maxHealth, 1))
  const contactPenaltyUntil = readContactPenaltyUntil(unit)
  if (contactPenaltyUntil !== null) hash = hashCombine(hash, quantize(contactPenaltyUntil, 1))

  // Hash direction (quantized)
  hash = hashCombine(hash, quantize(unit.direction, DIRECTION_PRECISION))
  if (unit.turretDirection !== undefined) {
    hash = hashCombine(hash, quantize(unit.turretDirection, DIRECTION_PRECISION))
  }

  // Hash resources
  if (unit.utilityQueue?.mode) {
    const queue = unit.utilityQueue
    hash = hashCombine(hash, hashString(queue.mode))
    hash = hashCombine(hash, hashString(queue.currentTargetId || ''))
    hash = hashCombine(hash, hashString(queue.currentTargetType || ''))
    hash = hashCombine(hash, hashString(queue.currentTargetAction || ''))
    for (const entry of queue.targets || []) {
      hash = hashCombine(hash, hashString(typeof entry === 'string' ? entry : entry.id))
      hash = hashCombine(hash, hashString(typeof entry === 'string' ? 'unit' : (entry.type || 'unit')))
      hash = hashCombine(hash, hashString(typeof entry === 'string' ? '' : (entry.action || '')))
    }
  }
  if (unit.rescueSupport) {
    const rescue = unit.rescueSupport
    hash = hashCombine(hash, rescue.allotment || 0)
    hash = hashCombine(hash, rescue.auto ? 1 : 0)
    hash = hashCombine(hash, hashString(rescue.phase || ''))
    hash = hashCombine(hash, hashString(rescue.targetId || ''))
    hash = hashCombine(hash, hashString(rescue.hospitalId || ''))
    hash = hashCombine(hash, quantize(rescue.serviceMs, 1000))
    hash = hashCombine(hash, quantize(rescue.nextScanAt, 1000))
    for (const id of rescue.queue || []) hash = hashCombine(hash, hashString(id))
  }
  if (unit.quadcopterBattery !== undefined) {
    hash = hashCombine(hash, quantize(unit.quadcopterBattery, POSITION_PRECISION))
    hash = hashCombine(hash, quantize(unit.quadcopterLandingMs, POSITION_PRECISION))
    hash = hashCombine(hash, hashString(unit.flightState))
    if (unit.quadcopterManualWait === true) hash = hashCombine(hash, 1)
    if (unit.quadcopterWaitAttack) {
      hash = hashCombine(hash, unit.quadcopterWaitAttack.tileX | 0)
      hash = hashCombine(hash, unit.quadcopterWaitAttack.tileY | 0)
      hash = hashCombine(hash, hashString(unit.quadcopterWaitAttack.phase))
    }
    if (unit.quadcopterRechargeOrder) hash = hashCombine(hash, hashString(unit.quadcopterRechargeOrder.siteId))
  }
  if (unit.quadRecoveryOrder) {
    hash = hashCombine(hash, hashString(unit.quadRecoveryOrder.type))
    hash = hashCombine(hash, hashString(unit.quadRecoveryOrder.targetId))
    for (const id of unit.quadRecoveryOrder.nextTargetIds || []) hash = hashCombine(hash, hashString(id))
  }
  for (const id of unit.quadRecoveryCargo || []) hash = hashCombine(hash, hashString(id))
  if (unit.coverAssociation) {
    hash = hashCombine(hash, hashString(unit.coverAssociation.kind))
    hash = hashCombine(hash, hashString(unit.coverAssociation.id))
  }
  if (unit.coverOrder) {
    hash = hashCombine(hash, hashString(unit.coverOrder.kind))
    hash = hashCombine(hash, hashString(unit.coverOrder.id))
  }
  if (unit.coverCompromised) hash = hashCombine(hash, 1)
  if (unit.gas !== undefined) {
    hash = hashCombine(hash, quantize(unit.gas, 1))
    hash = hashCombine(hash, unit.oilLeakActive ? 1 : 0)
    hash = hashCombine(hash, quantize(unit.oilBurningUntil || 0, 1))
    hash = hashCombine(hash, quantize(unit.oilLeakObservedHealth ?? unit.health, 1000))
    if (unit.oilLeakActive) {
      hash = hashCombine(hash, quantize(unit.oilLeakIdleMs || 0, 1000))
      hash = hashCombine(hash, unit.oilLeakSpillIndex || 0)
      hash = hashCombine(hash, unit.oilLeakLastX ?? -1)
      hash = hashCombine(hash, unit.oilLeakLastY ?? -1)
    }
  }
  if (unit.type === 'flareTank') {
    hash = hashCombine(hash, quantize(unit.flareCarpetReadyAt || 0, 1))
    if (unit.flareJet) {
      hash = hashCombine(hash, unit.flareJet.next)
      for (const cell of unit.flareJet.cells) hash = hashCombine(hash, cell.y * 65536 + cell.x)
    }
  }
  if (unit.ammunition !== undefined) {
    hash = hashCombine(hash, quantize(unit.ammunition, 1))
  }
  if (unit.typedAmmo) {
    hash = hashCombine(hash, hashString(JSON.stringify(unit.typedAmmo)))
  }
  if (unit.ammoCargoByType) {
    hash = hashCombine(hash, hashString(JSON.stringify(unit.ammoCargoByType)))
  }
  if (unit.sulfurCarriedTnt !== undefined) {
    hash = hashCombine(hash, quantize(unit.sulfurCarriedTnt || 0, 1))
  }
  if (unit.oreCarried !== undefined) {
    hash = hashCombine(hash, quantize(unit.oreCarried, 1))
  }
  ;['supplyCrew', 'supplyFuel', 'supplyAmmo', 'supplyRepairTools'].forEach(key => {
    if (unit[key] !== undefined) hash = hashCombine(hash, quantize(unit[key], 1))
  })
  ;['remainingWaterMines', 'carrierFuel', 'carrierAmmo'].forEach(key => {
    if (unit[key] !== undefined) hash = hashCombine(hash, quantize(unit[key], 1))
  })
  hash = hashCombine(hash, hashString(unit.depthState || ''))
  hash = hashCombine(hash, quantize(unit.depthTransitionProgress || 0, 1000))
  hash = hashCombine(hash, hashString(unit.embarkedOnId || ''))
  ;(unit.embarkedUnitIds || []).forEach(id => { hash = hashCombine(hash, hashString(id)) })
  ;(unit.pendingLoadUnitIds || []).forEach(id => { hash = hashCombine(hash, hashString(id)) })
  hash = hashCombine(hash, quantize(unit.weight || 0, 100))
  if (unit.c5Mission || unit.dropQueueState || unit.c5Drop || unit.c5Boarding) {
    hash = hashCombine(hash, hashString(JSON.stringify([unit.c5Mission, unit.dropQueueState, unit.c5Drop, unit.c5Boarding])))
  }
  hash = hashCombine(hash, quantize(unit.cargoWeightCapacity || 0, 1))
  hash = hashCombine(hash, hashString(unit.transportOperation?.kind || ''))
  hash = hashCombine(hash, hashString(unit.transportOperation?.phase || ''))
  hash = hashCombine(hash, hashString(unit.transportTransfer?.kind || ''))

  // Hash movement state
  if (unit.path) {
    hash = hashCombine(hash, unit.path.length)
  }
  if (unit.moveTarget) {
    hash = hashCombine(hash, quantize(unit.moveTarget.x, 1))
    hash = hashCombine(hash, quantize(unit.moveTarget.y, 1))
  }

  // Hash target
  if (unit.target && unit.target.id) {
    hash = hashCombine(hash, hashString(unit.target.id))
  }

  // Hash level/experience
  hash = hashCombine(hash, quantize(unit.level || 0, 1))
  hash = hashCombine(hash, quantize(unit.bountyCounter || 0, 1))

  return hash >>> 0
}

/**
 * Hash a building's deterministic state
 * @param {Object} building - Building object
 * @returns {number}
 */
function hashBuilding(building) {
  let hash = 2166136261

  // Hash stable identifier
  hash = hashCombine(hash, hashString(building.id))
  hash = hashCombine(hash, hashString(building.type))
  hash = hashCombine(hash, hashString(building.owner))

  // Hash position
  hash = hashCombine(hash, quantize(building.x, 1))
  hash = hashCombine(hash, quantize(building.y, 1))

  if (building.type === 'droneFactory' && building.rallyPoint) {
    hash = hashCombine(hash, quantize(building.rallyPoint.x, 1))
    hash = hashCombine(hash, quantize(building.rallyPoint.y, 1))
  }

  if (Number.isFinite(building.gateLowered)) hash = hashCombine(hash, quantize(building.gateLowered, 1000))

  // Hash health
  hash = hashCombine(hash, quantize(building.health, 1))
  hash = hashCombine(hash, quantize(building.maxHealth, 1))

  // Hash construction state
  hash = hashCombine(hash, building.constructionFinished ? 1 : 0)
  if (building.constructionProgress !== undefined) {
    hash = hashCombine(hash, quantize(building.constructionProgress, 100))
  }

  // Hash sell state
  hash = hashCombine(hash, building.isBeingSold ? 1 : 0)

  if (building.type === 'airstrip') {
    for (const id of building.f22OccupiedSlotUnitIds || []) hash = hashCombine(hash, hashString(id || ''))
    for (const id of building.f22ReservedSlotUnitIds || []) hash = hashCombine(hash, hashString(id || ''))
  }

  // Hash turret direction if applicable
  if (building.turretDirection !== undefined) {
    hash = hashCombine(hash, quantize(building.turretDirection, DIRECTION_PRECISION))
  }

  // Hash ammunition
  if (building.ammo !== undefined) {
    hash = hashCombine(hash, quantize(building.ammo, 1))
  }
  if (building.sulfurTnt !== undefined) {
    hash = hashCombine(hash, quantize(building.sulfurTnt || 0, 1))
  }
  if (building.ammoStore) {
    hash = hashCombine(hash, hashString(JSON.stringify(building.ammoStore)))
  }
  if (building.typedAmmo) {
    hash = hashCombine(hash, hashString(JSON.stringify(building.typedAmmo)))
  }

  return hash >>> 0
}

/**
 * Hash a bullet's deterministic state
 * @param {Object} bullet - Bullet object
 * @returns {number}
 */
function hashBullet(bullet) {
  let hash = 2166136261

  hash = hashCombine(hash, hashString(bullet.id?.toString() || ''))
  hash = hashCombine(hash, hashString(bullet.type || ''))
  hash = hashCombine(hash, hashString(bullet.owner || ''))

  // Hash position (quantized)
  hash = hashCombine(hash, quantize(bullet.x, POSITION_PRECISION))
  hash = hashCombine(hash, quantize(bullet.y, POSITION_PRECISION))

  // Hash target
  hash = hashCombine(hash, quantize(bullet.targetX, POSITION_PRECISION))
  hash = hashCombine(hash, quantize(bullet.targetY, POSITION_PRECISION))

  // Hash damage
  hash = hashCombine(hash, quantize(bullet.damage, 1))

  return hash >>> 0
}

/**
 * Hash a mine's deterministic state
 * @param {Object} mine - Mine object
 * @returns {number}
 */
function hashMine(mine) {
  let hash = 2166136261

  hash = hashCombine(hash, hashString(mine.id?.toString() || ''))
  hash = hashCombine(hash, hashString(mine.owner || ''))
  hash = hashCombine(hash, quantize(mine.tileX ?? mine.x, 1))
  hash = hashCombine(hash, quantize(mine.tileY ?? mine.y, 1))
  hash = hashCombine(hash, quantize(mine.health || 0, 1))
  hash = hashCombine(hash, mine.active || mine.armed ? 1 : 0)

  return hash >>> 0
}

/**
 * Hash an array of objects using order-independent XOR
 * This ensures the hash is the same regardless of array order
 * @param {Array} array - Array of objects
 * @param {function} hashFn - Function to hash each object
 * @returns {number}
 */
function hashArrayUnordered(array, hashFn) {
  if (!array || array.length === 0) return 0

  // XOR all individual hashes (order-independent)
  let result = 0
  for (const item of array) {
    result ^= hashFn(item)
  }

  // Include length in hash
  result = hashCombine(result, array.length)

  return result >>> 0
}

/**
 * Hash an array of objects in order (for ordered collections)
 * @param {Array} array - Array of objects
 * @param {function} hashFn - Function to hash each object
 * @returns {number}
 */
export function hashArrayOrdered(array, hashFn) {
  if (!array || array.length === 0) return 0

  let hash = 2166136261
  for (const item of array) {
    hash = hashCombine(hash, hashFn(item))
  }
  hash = hashCombine(hash, array.length)

  return hash >>> 0
}

/**
 * Hash the map grid state (just ore positions and types)
 * @param {Array} mapGrid - 2D map grid
 * @returns {number}
 */
export function hashMapGrid(mapGrid) {
  if (!mapGrid || mapGrid.length === 0) return 0

  let hash = 2166136261

  // Only hash ore positions to reduce computation
  // Terrain is immutable after generation
  for (let y = 0; y < mapGrid.length; y++) {
    for (let x = 0; x < mapGrid[y].length; x++) {
      const tile = mapGrid[y][x]
      if (tile.ore) {
        hash = hashCombine(hash, x)
        hash = hashCombine(hash, y)
        hash = hashCombine(hash, tile.seedCrystal ? 1 : 0)
        hash = hashCombine(hash, quantize(tile.oreDensity || 0, 1))
        hash = hashCombine(hash, quantize(tile.seedCrystalDensity || 0, 1))
      }
      if (tile.sulfur) {
        hash = hashCombine(hash, x)
        hash = hashCombine(hash, y)
        hash = hashCombine(hash, quantize(tile.sulfurDensity || 0, 1))
      }
    }
  }

  return hash >>> 0
}

/**
 * Compute a deterministic hash of the entire game state
 * @param {Object} gameState - Game state object
 * @param {number} tick - Current simulation tick
 * @returns {string} Hex string hash
 */
export function computeStateHash(gameState, tick) {
  let hash = 2166136261

  hash = hashCombine(hash, getAutomationBehaviorHash())
  hash = hashCombine(hash, getPerkStateHash())

  // Include tick number
  hash = hashCombine(hash, tick)

  // Hash units (unordered - units can be in any order in array)
  const unitsHash = hashArrayUnordered(gameState.units || [], hashUnit)
  hash = hashCombine(hash, unitsHash)

  // Neutral contact debris uses the same optional cooldown. Preserve the hash
  // of older states without any marked wreck; order-independent for marked ones.
  let debrisContactHash = 0
  let markedDebris = 0
  for (const wreck of gameState.unitWrecks || []) {
    const until = readContactPenaltyUntil(wreck)
    if (until === null) continue
    let debrisHash = hashString(wreck.id?.toString() || '')
    debrisHash = hashCombine(debrisHash, quantize(wreck.health, 1))
    debrisHash = hashCombine(debrisHash, quantize(wreck.maxHealth, 1))
    debrisHash = hashCombine(debrisHash, quantize(until, 1))
    debrisContactHash ^= debrisHash
    markedDebris++
  }
  if (markedDebris) hash = hashCombine(hash, hashCombine(debrisContactHash, markedDebris))

  // Hash buildings (unordered)
  const buildingsHash = hashArrayUnordered(gameState.buildings || [], hashBuilding)
  hash = hashCombine(hash, buildingsHash)

  // Hash bullets (unordered)
  const bulletsHash = hashArrayUnordered(gameState.bullets || [], hashBullet)
  hash = hashCombine(hash, bulletsHash)

  // Hash mines (unordered)
  const minesHash = hashArrayUnordered(gameState.mines || [], hashMine)
  hash = hashCombine(hash, minesHash)
  const waterMinesHash = hashArrayUnordered(gameState.waterMines || [], hashMine)
  hash = hashCombine(hash, waterMinesHash)
  const depthChargesHash = hashArrayUnordered(gameState.depthCharges || [], charge => {
    let chargeHash = hashString(charge.id?.toString() || '')
    chargeHash = hashCombine(chargeHash, quantize(charge.x, POSITION_PRECISION))
    chargeHash = hashCombine(chargeHash, quantize(charge.y, POSITION_PRECISION))
    chargeHash = hashCombine(chargeHash, quantize(charge.detonateAt, 1))
    return chargeHash
  })
  hash = hashCombine(hash, depthChargesHash)

  // Hash party states (money, power)
  if (gameState.partyStates) {
    for (const party of gameState.partyStates) {
      hash = hashCombine(hash, hashString(party.partyId))
      hash = hashCombine(hash, quantize(party.money || 0, 1))
    }
  }

  for (const fire of gameState.fires || []) {
    hash = hashCombine(hash, fire.x)
    hash = hashCombine(hash, fire.y)
    hash = hashCombine(hash, quantize(fire.age, 1000))
    hash = hashCombine(hash, quantize(fire.spreadElapsed, 1000))
    hash = hashCombine(hash, quantize(fire.suppression, 1000))
    hash = hashCombine(hash, fire.spreadBoost || 0)
  }

  // Ordered records affect oldest-marker eviction in the bounded arcade effect.
  for (const trail of gameState.oilTrails || []) {
    hash = hashCombine(hash, trail.x)
    hash = hashCombine(hash, trail.y)
    hash = hashCombine(hash, quantize(trail.expiresAt, 1))
    hash = hashCombine(hash, quantize(trail.litAt ?? -1, 1))
    hash = hashCombine(hash, quantize(trail.suppression || 0, 1000))
    hash = hashCombine(hash, trail.kind === 'carpet' ? 1 : 0)
  }

  // Hash global money
  hash = hashCombine(hash, quantize(gameState.money || 0, 1))
  if (gameState.ammoEconomy) {
    hash = hashCombine(hash, hashString(JSON.stringify(gameState.ammoEconomy)))
  }

  // Hash map ore state (expensive, do periodically)
  // const mapHash = hashMapGrid(gameState.mapGrid)
  // hash = hashCombine(hash, mapHash)

  // Convert to hex string for easy comparison
  const finalHash = hash >>> 0
  return finalHash.toString(16).padStart(8, '0')
}

/**
 * Compare two state hashes
 * @param {string} hash1 - First hash
 * @param {string} hash2 - Second hash
 * @returns {boolean} True if hashes match
 */
export function compareHashes(hash1, hash2) {
  return hash1 === hash2
}

/**
 * Compute a quick hash for a subset of state (for more frequent checks)
 * @param {Object} gameState - Game state
 * @param {number} tick - Current tick
 * @returns {string} Quick hash
 */
export function computeQuickHash(gameState, tick) {
  let hash = 2166136261

  hash = hashCombine(hash, tick)

  // Just count entities and total health
  const units = gameState.units || []
  const buildings = gameState.buildings || []

  hash = hashCombine(hash, units.length)
  hash = hashCombine(hash, buildings.length)

  let totalUnitHealth = 0
  for (const unit of units) {
    totalUnitHealth += unit.health || 0
  }
  hash = hashCombine(hash, quantize(totalUnitHealth, 1))

  let totalBuildingHealth = 0
  for (const building of buildings) {
    totalBuildingHealth += building.health || 0
  }
  hash = hashCombine(hash, quantize(totalBuildingHealth, 1))

  hash = hashCombine(hash, quantize(gameState.money || 0, 1))

  return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * Create a detailed hash report for debugging desyncs
 * @param {Object} gameState - Game state
 * @param {number} tick - Current tick
 * @returns {Object} Detailed hash breakdown
 */
export function createHashReport(gameState, tick) {
  return {
    tick,
    unitCount: (gameState.units || []).length,
    buildingCount: (gameState.buildings || []).length,
    bulletCount: (gameState.bullets || []).length,
    mineCount: (gameState.mines || []).length,
    waterMineCount: (gameState.waterMines || []).length,
    money: gameState.money,
    unitsHash: hashArrayUnordered(gameState.units || [], hashUnit).toString(16),
    buildingsHash: hashArrayUnordered(gameState.buildings || [], hashBuilding).toString(16),
    bulletsHash: hashArrayUnordered(gameState.bullets || [], hashBullet).toString(16),
    minesHash: hashArrayUnordered(gameState.mines || [], hashMine).toString(16),
    waterMinesHash: hashArrayUnordered(gameState.waterMines || [], hashMine).toString(16),
    fullHash: computeStateHash(gameState, tick)
  }
}
