import { damageBridges } from './game/bridgeDamage.js'
import { getQuadcopterDirectHitDamage, isAntiAirWeapon } from './game/aircraftTargeting.js'
import { isQuadcopterType } from './production/aircraftProductionRules.js'
import { igniteFromProjectile } from './game/fireSystem.js'
import { getCityBuildings, applyCityDamage } from './game/cityBuildings.js'
// logic.js
import { createImpactVisual, resolveExplosionVisualRadius } from './rendering/vfx/impactVfx.js'
import {
  TILE_SIZE,
  HOWITZER_BUILDING_DAMAGE_MULTIPLIER
} from './config.js'
import { gameState } from './gameState.js'
import { playSound, playPositionalSound } from './sound.js'
import { calculateHitZoneDamageMultiplier } from './game/hitZoneCalculator.js'
import { canPlayCriticalDamageSound, recordCriticalDamageSoundPlayed } from './game/soundCooldownManager.js'
import { updateUnitSpeedModifier, awardExperience } from './utils.js'
import { markBuildingForRepairPause } from './buildings.js'
import { applyDamageToWreck } from './game/unitWreckManager.js'
import { broadcastBuildingDamage } from './network/gameCommandSync.js'
import { gameRandom } from './utils/gameRandom.js'
import { recordDamageValue } from './utils/combatStats.js'
import { recordDamage } from './ai-api/transitionCollector.js'
import { getHarvesterMaxHarvestDensity, getTileDensity } from './game/harvesterEligibility.js'
import { ownerUnitList } from './game/unitOwnerIndex.js'
import { recordUnitHit } from './game/hitRecord.js'

const clearShotProbe = {
  x: 0,
  y: 0,
  tileX: 0,
  tileY: 0,
  owner: null
}
const lineOfSightProbe = { x: 0, y: 0 }
const CLEAR_SHOT_OFFSETS = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 1, y: -1 },
  { x: 1, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: -1 }
]

export const explosions = [] // Global explosion effects for rocket impacts

// --- Helper Functions ---

function isInsideExplosion(distance, radius, damageRingMultipliers) {
  return damageRingMultipliers ? distance <= radius : distance < radius
}

function calculateExplosionDamage(
  baseDamage,
  distance,
  radius,
  constantDamage,
  defaultFalloffScale,
  damageRingMultipliers
) {
  if (damageRingMultipliers) {
    const ringWidth = radius / damageRingMultipliers.length
    const ringIndex = Math.min(
      damageRingMultipliers.length - 1,
      Math.max(0, Math.ceil(distance / ringWidth) - 1)
    )
    return Math.round(baseDamage * damageRingMultipliers[ringIndex])
  }

  if (constantDamage) return baseDamage

  const falloff = 1 - distance / radius
  return Math.round(baseDamage * falloff * defaultFalloffScale)
}

// Trigger explosion effect and apply area damage
export function triggerExplosion(
  x,
  y,
  baseDamage,
  units,
  factories,
  shooter,
  now,
  _mapGrid,
  radius = TILE_SIZE * 2,
  constantDamage = false,
  options = {},
  visualProjectile = null,
  visualSurface = undefined
) {
  const explosionRadius = radius
  const {
    buildingDamageMultiplier = 1,
    factoryDamageMultiplier = 1,
    buildingDamageCaps = {},
    factoryDamageCaps = {},
    allowAirborneDamage = false,
    allowSubmergedDamage = false,
    unitDamageMultipliers = {},
    damageRingMultipliers: configuredDamageRingMultipliers,
    spawnVisual = true,
    visualOnly = false
  } = options || {}
  const damageRingMultipliers = Array.isArray(configuredDamageRingMultipliers) &&
    configuredDamageRingMultipliers.length > 0
    ? configuredDamageRingMultipliers
    : null

  if (spawnVisual) {
    // Add explosion visual effect
    const visualRadius = resolveExplosionVisualRadius(explosionRadius, shooter, visualProjectile, options)
    explosions.push(createImpactVisual(x, y, now, visualRadius, shooter, visualProjectile, visualSurface))
  }
  // Visual-only impacts (direct-fire rounds without splash) never damage the area around them.
  if (visualOnly) return

  if (options?.soundEvent !== false) {
    playPositionalSound(options?.soundEvent || 'explosion', x, y, 0.5)
  }

  // Apply damage to nearby units
  units.forEach(unit => {
    if (unit.factoryExit || unit.embarkedOnId) return
    if (unit.type === 'submarine' && unit.depthState !== 'surfaced' && !allowSubmergedDamage) return
    const isAirUnit = unit.isAirUnit || unit.type === 'apache' || unit.type === 'f35'
    const airborneStates = ['takeoff', 'airborne', 'landing']
    const isC5Airborne = unit.c5Drop || (unit.type === 'c5Galaxy' && unit.altitude > 0)
    if (isC5Airborne && (!allowAirborneDamage || !isAntiAirWeapon(shooter))) return
    const isAirborne = isC5Airborne || (isAirUnit && airborneStates.includes(unit.flightState))
    const unitCenterX = unit.x + TILE_SIZE / 2
    const unitCenterY = unit.y + TILE_SIZE / 2
    const airborneVisualOffsetY = isAirborne ? (unit.altitude || 0) * 0.4 : 0
    const damageCenterX = unitCenterX
    const damageCenterY = unitCenterY - airborneVisualOffsetY
    const dx = damageCenterX - x
    const dy = damageCenterY - y
    const distance = Math.hypot(dx, dy)

    const rocketHitQuadcopter = isQuadcopterType(unit.type) && visualProjectile?.projectileType === 'rocket' &&
      visualProjectile.target?.id === unit.id && distance <= TILE_SIZE / 2

    // Skip the shooter if this was their own bullet
    if (isInsideExplosion(distance, explosionRadius, damageRingMultipliers)) {
      if (shooter && unit.id === shooter.id) return

      if (isAirborne && !allowAirborneDamage && !rocketHitQuadcopter) {
        return
      }
      let damage = calculateExplosionDamage(
        baseDamage,
        distance,
        explosionRadius,
        constantDamage,
        0.5,
        damageRingMultipliers
      )

      if (!constantDamage && shooter) {
        // Apply hit zone damage multiplier for tanks (simulate explosion hitting from all directions)
        // For explosions, we'll create a mock bullet object at explosion center for calculation
        const mockBullet = { x: x, y: y, shooter: shooter }
        const hitZoneResult = calculateHitZoneDamageMultiplier(mockBullet, unit)
        damage = Math.round(damage * hitZoneResult.multiplier)

        // Play critical damage sound only when player's units are hit from behind (with cooldown)
        if (
          hitZoneResult.isRearHit &&
          unit.owner === gameState.humanPlayer &&
          canPlayCriticalDamageSound(unit, now)
        ) {
          playSound('criticalDamage', 0.7)
          recordCriticalDamageSoundPlayed(unit, now)
        }
      }

      const unitMultiplier = unitDamageMultipliers[unit.type] || 1
      if (unitMultiplier !== 1) {
        damage = Math.round(damage * unitMultiplier)
      }

      // Check for god mode protection
      if (rocketHitQuadcopter) damage = getQuadcopterDirectHitDamage(unit, visualProjectile, damage)
      let actualDamage = damage
      if (window.cheatSystem) {
        actualDamage = window.cheatSystem.preventDamage(unit, damage)
      }

      const previousHealth = unit.health
      unit.health -= actualDamage
      recordDamageValue(shooter, unit, previousHealth - unit.health)
      const damageAmount = Math.max(0, previousHealth - unit.health)
      if (damageAmount > 0 && gameState.gameStarted && !gameState.mapEditMode) {
        recordDamage({
          attackerId: shooter?.id,
          targetId: unit.id,
          targetKind: 'unit',
          amount: damageAmount,
          weapon: 'explosion',
          position: { x: unit.x, y: unit.y, space: 'world' },
          tick: gameState.frameCount,
          timeSeconds: gameState.gameTime
        })
      }

      // Award experience if unit dies from explosion
      if (unit.health <= 0 && shooter && shooter.owner !== unit.owner && unit.type !== 'harvester') {
        // window.logger(`💥 Unit killed by explosion: ${unit.type} (killed by ${shooter.type})`)
        awardExperience(shooter, unit)
      }

      // Update speed modifier based on new health level
      updateUnitSpeedModifier(unit)

      // Track when units are being attacked for AI response
      if (shooter && shooter.owner !== unit.owner) {
        unit.lastDamageTime = now
        unit.lastAttacker = shooter
        recordUnitHit(unit, shooter, false, now)
        // Mark as being attacked if it's an AI unit
        if (unit.owner !== gameState.humanPlayer) {
          unit.isBeingAttacked = true
        }
      }
    }
  })

  if (Array.isArray(gameState.unitWrecks) && gameState.unitWrecks.length > 0) {
    for (let i = gameState.unitWrecks.length - 1; i >= 0; i--) {
      const wreck = gameState.unitWrecks[i]
      if (!wreck || wreck.health <= 0) continue

      const dx = (wreck.x + TILE_SIZE / 2) - x
      const dy = (wreck.y + TILE_SIZE / 2) - y
      const distance = Math.hypot(dx, dy)

      if (isInsideExplosion(distance, explosionRadius, damageRingMultipliers)) {
        const damage = calculateExplosionDamage(
          baseDamage,
          distance,
          explosionRadius,
          constantDamage,
          0.5,
          damageRingMultipliers
        )

        if (damage > 0) {
          applyDamageToWreck(wreck, damage, gameState, { x, y })
        }
      }
    }
  }

  // Apply damage to nearby factories
  factories.forEach(factory => {
    if (factory.destroyed) return

    const factoryMinX = factory.x * TILE_SIZE
    const factoryMinY = factory.y * TILE_SIZE
    const factoryMaxX = (factory.x + factory.width) * TILE_SIZE
    const factoryMaxY = (factory.y + factory.height) * TILE_SIZE

    const closestX = Math.max(factoryMinX, Math.min(x, factoryMaxX))
    const closestY = Math.max(factoryMinY, Math.min(y, factoryMaxY))

    const dx = closestX - x
    const dy = closestY - y
    const distance = Math.hypot(dx, dy)

    if (isInsideExplosion(distance, explosionRadius, damageRingMultipliers)) {
      let damage = calculateExplosionDamage(
        baseDamage,
        distance,
        explosionRadius,
        constantDamage,
        0.3,
        damageRingMultipliers
      )

      if (factoryDamageCaps && factoryDamageCaps[factory.type] !== undefined) {
        damage = Math.min(damage, factoryDamageCaps[factory.type])
      }

      // Check for god mode protection for player factories
      if (window.cheatSystem && factory.id === gameState.humanPlayer) {
        damage = window.cheatSystem.preventDamage(factory, damage)
      }

      // Only apply damage if damage > 0 (god mode protection)
      if (damage > 0) {
        if (factoryDamageMultiplier !== 1) {
          damage = Math.round(damage * factoryDamageMultiplier)
        }
        const previousHealth = factory.health
        factory.health -= damage

        // Ensure health doesn't go below 0
        factory.health = Math.max(0, factory.health)
        recordDamageValue(shooter, factory, previousHealth - factory.health)
        const damageAmount = Math.max(0, previousHealth - factory.health)
        if (damageAmount > 0 && gameState.gameStarted && !gameState.mapEditMode) {
          recordDamage({
            attackerId: shooter?.id,
            targetId: factory.id,
            targetKind: 'factory',
            amount: damageAmount,
            weapon: 'explosion',
            position: {
              x: factory.x * TILE_SIZE + (factory.width * TILE_SIZE) / 2,
              y: factory.y * TILE_SIZE + (factory.height * TILE_SIZE) / 2,
              space: 'world'
            },
            tick: gameState.frameCount,
            timeSeconds: gameState.gameTime
          })
        }

        // Mark factory for repair pause (deferred processing)
        markBuildingForRepairPause(factory)

        // Track when factories are being attacked for repair delay
        // Set lastAttackedTime for ANY attack, including self-attacks
        if (shooter) {
          factory.lastAttackedTime = now
          factory.lastAttacker = shooter
        }
      }
    }
  })

  damageBridges(_mapGrid, gameState, units, x, y, baseDamage, explosionRadius, constantDamage)
  const cityBuildings = getCityBuildings(_mapGrid)
  // Apply damage to nearby buildings
  if (gameState.buildings?.length || cityBuildings.length) {
    const ordinaryCount = gameState.buildings?.length || 0
    for (let index = 0; index < ordinaryCount + cityBuildings.length; index++) {
      const building = index < ordinaryCount ? gameState.buildings[index] : cityBuildings[index - ordinaryCount]
      if (building.type === 'street' || building.health <= 0) continue

      const buildingMinX = building.x * TILE_SIZE
      const buildingMinY = building.y * TILE_SIZE
      const buildingMaxX = (building.x + building.width) * TILE_SIZE
      const buildingMaxY = (building.y + building.height) * TILE_SIZE

      const closestX = Math.max(buildingMinX, Math.min(x, buildingMaxX))
      const closestY = Math.max(buildingMinY, Math.min(y, buildingMaxY))

      const dx = closestX - x
      const dy = closestY - y
      const distance = Math.hypot(dx, dy)

      if (isInsideExplosion(distance, explosionRadius, damageRingMultipliers)) {
        let damage = calculateExplosionDamage(
          baseDamage,
          distance,
          explosionRadius,
          constantDamage,
          0.3,
          damageRingMultipliers
        )

        if (shooter && shooter.type === 'howitzer') {
          damage = Math.round(damage * HOWITZER_BUILDING_DAMAGE_MULTIPLIER)
        }

        if (buildingDamageMultiplier !== 1) {
          damage = Math.round(damage * buildingDamageMultiplier)
        }

        // Apply per-building damage caps when provided
        if (buildingDamageCaps && buildingDamageCaps[building.type] !== undefined) {
          const maxDamage = buildingDamageCaps[building.type]
          damage = Math.min(damage, maxDamage)
        }

        if (building.type === 'city') {
          applyCityDamage(building, damage, _mapGrid, gameState, playPositionalSound)
          igniteFromProjectile(gameState, _mapGrid, building, visualProjectile || { originType: shooter?.type, x, y })
          continue
        }

        // Check for god mode protection for player buildings
        if (window.cheatSystem && building.owner === gameState.humanPlayer) {
          damage = window.cheatSystem.preventDamage(building, damage)
        }

        // Only apply damage if damage > 0 (god mode protection)
        if (damage > 0) {
          const previousHealth = building.health
          building.health -= damage

          // Ensure health doesn't go below 0
          building.health = Math.max(0, building.health)
          igniteFromProjectile(gameState, _mapGrid, building, visualProjectile || { originType: shooter?.type, x, y })
          recordDamageValue(shooter, building, previousHealth - building.health)
          const damageAmount = Math.max(0, previousHealth - building.health)
          if (damageAmount > 0 && gameState.gameStarted && !gameState.mapEditMode) {
            recordDamage({
              attackerId: shooter?.id,
              targetId: building.id,
              targetKind: 'building',
              amount: damageAmount,
              weapon: 'explosion',
              position: {
                x: building.x * TILE_SIZE + (building.width * TILE_SIZE) / 2,
                y: building.y * TILE_SIZE + (building.height * TILE_SIZE) / 2,
                space: 'world'
              },
              tick: gameState.frameCount,
              timeSeconds: gameState.gameTime
            })
          }

          // Broadcast building damage to host in multiplayer
          if (building.id) {
            broadcastBuildingDamage(building.id, damage, building.health)
          }

          // Mark building for repair pause (deferred processing)
          markBuildingForRepairPause(building)

          // Track when buildings are being attacked for repair delay
          // Set lastAttackedTime for ANY attack, including self-attacks
          if (shooter) {
            building.lastAttackedTime = now
            building.lastAttacker = shooter
          }
        }
      }
    }
  }
}

export function isAdjacentToFactory(unit, factory) {
  const unitTileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const unitTileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)

  for (let y = factory.y - 1; y <= factory.y + factory.height; y++) {
    for (let x = factory.x - 1; x <= factory.x + factory.width; x++) {
      if (unitTileX === x && unitTileY === y) {
        return true
      }
    }
  }
  return false
}

// Checks if a unit is adjacent to a building (similar to isAdjacentToFactory but for any building)
export function isAdjacentToBuilding(unit, building) {
  const unitTileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const unitTileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)

  // Check if unit is adjacent to any tile of the building
  for (let y = building.y - 1; y <= building.y + building.height; y++) {
    for (let x = building.x - 1; x <= building.x + building.width; x++) {
      // Skip tiles that are inside the building
      if (x >= building.x && x < building.x + building.width &&
          y >= building.y && y < building.y + building.height) {
        continue
      }

      // Check if unit is on this adjacent tile
      if (unitTileX === x && unitTileY === y) {
        return true
      }
    }
  }

  return false
}

// Visual feedback when a harvester is unloading at a refinery
export function showUnloadingFeedback(_unit, _refinery) {
  // This function would ideally create a visual effect like a small animation
  // or particle effect showing ore unloading at the refinery
  // For now, we'll just log this activity

  // Add any visual effects here in the future
}

export function findClosestOre(unit, mapGrid, targetedOreTiles = {}) {
  // Add validation to prevent undefined unit errors
  if (!unit) {
    console.error('findClosestOre called with undefined unit')
    return null
  }

  if (!Object.prototype.hasOwnProperty.call(unit, 'x') || !Object.prototype.hasOwnProperty.call(unit, 'y')) {
    console.error('findClosestOre called with unit missing x/y properties:', unit)
    return null
  }

  let closest = null
  let closestDist = Infinity
  const candidates = [] // Store all available ore tiles for better distribution
  const maxHarvestDensity = getHarvesterMaxHarvestDensity(unit)

  // Calculate unit's tile position from its pixel coordinates
  const unitTileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const unitTileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)

  for (let y = 0; y < mapGrid.length; y++) {
    for (let x = 0; x < mapGrid[0].length; x++) {
      if (mapGrid[y][x].ore && !mapGrid[y][x].seedCrystal) {
        const tileDensity = getTileDensity(mapGrid[y][x], false)
        if (tileDensity > maxHarvestDensity) {
          continue
        }
        // Skip this ore tile if it's already targeted by another unit
        const tileKey = `${x},${y}`
        if (targetedOreTiles[tileKey] && targetedOreTiles[tileKey] !== unit.id) {
          continue
        }

        const dx = x - unitTileX
        const dy = y - unitTileY
        const dist = Math.hypot(dx, dy)

        // Store candidate for potential selection
        candidates.push({ x, y, dist })

        if (dist < closestDist) {
          closestDist = dist
          closest = { x, y }
        }
      }
    }
  }

  // If we have multiple nearby candidates, add some randomization to prevent clustering
  if (candidates.length > 1) {
    const closeDistance = closestDist * 1.5 // Allow tiles up to 50% further than closest
    const closeCandidates = candidates.filter(c => c.dist <= closeDistance)

    if (closeCandidates.length > 1) {
      // Add unit ID based selection to ensure different harvesters pick different tiles
      const unitId = unit.id || Math.floor(gameRandom() * 1000) // Fallback to random if no ID
      const unitBasedIndex = unitId % closeCandidates.length
      const selectedCandidate = closeCandidates[unitBasedIndex]

      // Extra safety check
      if (selectedCandidate && selectedCandidate.x !== undefined && selectedCandidate.y !== undefined) {
        return { x: selectedCandidate.x, y: selectedCandidate.y }
      }
    }
  }

  return closest
}

export function findAdjacentTile(factory, mapGrid) {
  if (!factory || !mapGrid) {
    window.logger.warn('findAdjacentTile called with invalid parameters:', { factory, mapGrid: !!mapGrid })
    return null
  }

  for (let y = factory.y - 1; y <= factory.y + factory.height; y++) {
    for (let x = factory.x - 1; x <= factory.x + factory.width; x++) {
      if (x < 0 || y < 0 || x >= mapGrid[0].length || y >= mapGrid.length) continue
      if (!mapGrid[y][x].building) {
        return { x, y }
      }
    }
  }
  return null
}

function isTargetBuildingTile(target, tileX, tileY) {
  if (!target || target.tileX !== undefined) return false

  const targetWidth = target.width || 1
  const targetHeight = target.height || 1

  return (
    tileX >= target.x && tileX < target.x + targetWidth &&
    tileY >= target.y && tileY < target.y + targetHeight
  )
}

function isLineObstructedByBuilding(shooterCenter, target, mapGrid) {
  if (!target) return false
  if (!mapGrid || mapGrid.length === 0) return false

  const startTileX = Math.floor(shooterCenter.x / TILE_SIZE)
  const startTileY = Math.floor(shooterCenter.y / TILE_SIZE)
  const targetTileX = target.tileX !== undefined
    ? (Number.isFinite(target.tileX) ? target.tileX : Math.floor((target.x + TILE_SIZE / 2) / TILE_SIZE))
    : target.x + Math.floor((target.width || 1) / 2)
  const targetTileY = target.tileY !== undefined
    ? target.tileY
    : (target.tileX !== undefined ? Math.floor((target.y + TILE_SIZE / 2) / TILE_SIZE) : target.y + Math.floor((target.height || 1) / 2))

  if (!Number.isInteger(startTileX) || !Number.isInteger(startTileY) || !Number.isInteger(targetTileX) || !Number.isInteger(targetTileY)) return true

  let x0 = startTileX
  let y0 = startTileY
  const x1 = targetTileX
  const y1 = targetTileY

  const dx = Math.abs(x1 - x0)
  const sx = x0 < x1 ? 1 : -1
  const dy = -Math.abs(y1 - y0)
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy

  while (true) {
    if (!(x0 === startTileX && y0 === startTileY) && !(x0 === x1 && y0 === y1)) {
      if (mapGrid[y0] && mapGrid[y0][x0] && mapGrid[y0][x0].building && !isTargetBuildingTile(target, x0, y0)) {
        return true
      }
    }

    if (x0 === x1 && y0 === y1) break

    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      x0 += sx
    }
    if (e2 <= dx) {
      err += dx
      y0 += sy
    }
  }

  return false
}

// Prevent friendly fire by ensuring clear line-of-sight.
// Returns true if no friendly unit (other than shooter and target) is in the bullet's path.
export function hasClearShot(shooter, target, units, mapGrid, ignoredUnit = shooter) {
  const shooterCenterX = shooter.x + TILE_SIZE / 2
  const shooterCenterY = shooter.y + TILE_SIZE / 2
  const targetCenterX = target.tileX !== undefined
    ? target.x + TILE_SIZE / 2
    : target.x * TILE_SIZE + (target.width * TILE_SIZE) / 2
  const targetCenterY = target.tileX !== undefined
    ? target.y + TILE_SIZE / 2
    : target.y * TILE_SIZE + (target.height * TILE_SIZE) / 2
  const dx = targetCenterX - shooterCenterX
  const dy = targetCenterY - shooterCenterY
  const segmentLengthSq = dx * dx + dy * dy
  // Threshold distance that counts as being "in the way"
  const threshold = TILE_SIZE / 2.5
  const thresholdSq = threshold * threshold
  const minX = Math.min(shooterCenterX, targetCenterX) - threshold
  const maxX = Math.max(shooterCenterX, targetCenterX) + threshold
  const minY = Math.min(shooterCenterY, targetCenterY) - threshold
  const maxY = Math.max(shooterCenterY, targetCenterY) + threshold

  lineOfSightProbe.x = shooterCenterX
  lineOfSightProbe.y = shooterCenterY
  if (isLineObstructedByBuilding(lineOfSightProbe, target, mapGrid)) {
    return false
  }

  const indexedFriendlies = ownerUnitList(shooter.owner)
  const candidates = indexedFriendlies || units
  for (let index = 0; index < candidates.length; index++) {
    const other = candidates[index]
    // Only check for friendly units that are not the shooter or the intended target.
    if (!other || other.factoryExit || other === ignoredUnit || other === target) continue
    if (!indexedFriendlies && other.owner !== shooter.owner) continue
    const otherCenterX = other.x + TILE_SIZE / 2
    const otherCenterY = other.y + TILE_SIZE / 2
    if (otherCenterX < minX || otherCenterX > maxX || otherCenterY < minY || otherCenterY > maxY) {
      continue
    }
    const px = otherCenterX - shooterCenterX
    const py = otherCenterY - shooterCenterY
    const t = segmentLengthSq > 0 ? (px * dx + py * dy) / segmentLengthSq : 0
    if (t < 0 || t > 1) continue
    const closestX = shooterCenterX + t * dx
    const closestY = shooterCenterY + t * dy
    const distX = otherCenterX - closestX
    const distY = otherCenterY - closestY
    if (distX * distX + distY * distY < thresholdSq) {
      return false
    }
  }
  return true
}

export function hasLineOfSightToTarget(shooterCenter, target, mapGrid) {
  return !isLineObstructedByBuilding(shooterCenter, target, mapGrid)
}

// Add this new function to find a position with a clear line of sight
export function findPositionWithClearShot(unit, target, units, mapGrid) {
  const unitTileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const unitTileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)

  // Adjacent tiles, including diagonals, checked at radius 1 then 2.

  // Use the global occupancy map
  const occupancyMap = gameState.occupancyMap

  // Reused probe so a blocked shot does not clone the unit and its path.
  const testUnit = clearShotProbe
  testUnit.owner = unit.owner

  let bestPosition = null
  let bestDistance = Infinity

  for (let radius = 1; radius <= 2; radius++) {
    for (const dir of CLEAR_SHOT_OFFSETS) {
      const testX = unitTileX + dir.x * radius
      const testY = unitTileY + dir.y * radius

      // Check if tile is valid and passable
      if (testX >= 0 && testX < mapGrid[0].length &&
          testY >= 0 && testY < mapGrid.length &&
          !mapGrid[testY][testX].building &&
          mapGrid[testY][testX].type !== 'water') {

        // Check if tile is not occupied using the occupancy map
        if (!occupancyMap[testY][testX]) {
          // Position test unit at this tile to check line of sight
          testUnit.x = testX * TILE_SIZE
          testUnit.y = testY * TILE_SIZE
          testUnit.tileX = testX
          testUnit.tileY = testY

          // Check if there's a clear shot from this position
          if (hasClearShot(testUnit, target, units, mapGrid, unit)) {
            // Calculate distance to current position to find the nearest valid spot
            const distance = Math.hypot(testX - unitTileX, testY - unitTileY)
            if (distance < bestDistance) {
              bestDistance = distance
              bestPosition = { x: testX, y: testY }
            }
          }
        }
      }
    }
  }

  // If we found a position with clear shot, move to it
  if (bestPosition) {
    unit.path = [bestPosition]
    unit.findingClearShot = false
    return true
  }

  // If no clear shot position found nearby, reset the flag
  unit.findingClearShot = false
  return false
}

// Helper function to calculate the smallest difference between two angles
export function angleDiff(angle1, angle2) {
  const diff = Math.abs((angle1 - angle2 + Math.PI) % (2 * Math.PI) - Math.PI)
  return diff
}

// Helper function to smoothly rotate from current angle to target angle
export function smoothRotateTowardsAngle(currentAngle, targetAngle, rotationSpeed) {
  // Normalize angles to be between -PI and PI
  currentAngle = normalizeAngle(currentAngle)
  targetAngle = normalizeAngle(targetAngle)

  // Find the shortest rotation direction
  let angleDiff = targetAngle - currentAngle

  // Ensure we rotate in the shortest direction
  if (angleDiff > Math.PI) angleDiff -= 2 * Math.PI
  if (angleDiff < -Math.PI) angleDiff += 2 * Math.PI

  // Apply rotation speed
  let nextAngle
  if (Math.abs(angleDiff) < rotationSpeed) {
    nextAngle = targetAngle // If very close, snap to target angle
  } else if (angleDiff > 0) {
    nextAngle = currentAngle + rotationSpeed
  } else {
    nextAngle = currentAngle - rotationSpeed
  }
  // Ensure the returned angle is also normalized
  return normalizeAngle(nextAngle)
}

// Helper function to normalize angle between -PI and PI
export function normalizeAngle(angle) {
  const twoPi = 2 * Math.PI
  // Use a more robust modulo operation
  angle = ((angle % twoPi) + twoPi) % twoPi
  // Bring into range -PI to PI
  if (angle > Math.PI) {
    angle -= twoPi
  }
  return angle
}
