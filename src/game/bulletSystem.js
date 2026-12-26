import { areAllied, recordDiplomacyDamage } from './diplomacy.js'
import { igniteApacheImpact, igniteDecorationImpact, igniteFromProjectile } from './fireSystem.js'
import { activateOilTrailEffect, FLARE_TANK_TYPE } from './oilTrails.js'
import { COMBAT_CONFIG } from './unitCombat/combatConfig.js'
import { getCityAtWorld, applyCityDamage } from './cityBuildings.js'
import { gameState } from '../gameState.js'
import { recordMusicAttack } from '../audio/musicDirector.js'
// Bullet System Module - Handles all bullet/projectile updates and collision detection
import { TILE_SIZE, BULLET_DAMAGES, CREW_KILL_CHANCE } from '../config.js'
import { triggerExplosion } from '../logic.js'
import { playVisiblePositionalSound } from '../audio/worldSound.js'
import { playSound, playPositionalSound } from '../sound.js'
import { awardExperience } from '../utils.js'
import {
  checkUnitCollision,
  checkBuildingCollision,
  checkFactoryCollision,
  checkWreckCollision
} from './bulletCollision.js'
import { calculateHitZoneDamageMultiplier } from './hitZoneCalculator.js'
import { applyCoverHitInterception, effectiveCoverArmorDivisor } from './unitCover.js'
import { canPlayCriticalDamageSound, recordCriticalDamageSoundPlayed } from './soundCooldownManager.js'
import { updateUnitSpeedModifier } from '../utils.js'
import { markBuildingForRepairPause } from '../buildings.js'
import { logPerformance } from '../performanceUtils.js'
import { removeUnitOccupancy } from '../units.js'
import { handleAttackNotification } from './attackNotifications.js'
import { emitSmokeParticles } from '../utils/smokeUtils.js'
import { getRocketSpawnPoint } from '../rendering/rocketTankImageRenderer.js'
import { getApacheRocketSpawnPoints } from '../rendering/apacheImageRenderer.js'
import { broadcastBuildingDamage } from '../network/gameCommandSync.js'
import { applyDamageToWreck } from './unitWreckManager.js'
import { handleAICrewLossEvent } from '../ai/enemyStrategies.js'
import { gameRandom } from '../utils/gameRandom.js'
import { recordDamageValue } from '../utils/combatStats.js'
import { recordDamage } from '../ai-api/transitionCollector.js'
import { getSimulationTime } from './time.js'
import { setWorldDecal } from './tileDecals.js'
import { getAircraftAltitudeLift, getQuadcopterDirectHitDamage, isAirborneCombatTarget } from './aircraftTargeting.js'
import { isIndirectShooter, recordUnitHit } from './hitRecord.js'

const APACHE_REMOTE_DAMAGE = 10
const APACHE_TANK_DAMAGE_MULTIPLIER = 1.67
const F22_TANK_DAMAGE_MULTIPLIER = 2.25
const ROCKET_EXPLOSION_OPTIONS = Object.freeze({ buildingDamageMultiplier: 2, factoryDamageMultiplier: 2, allowAirborneDamage: false, unitDamageMultipliers: undefined })
const AIR_ROCKET_EXPLOSION_OPTIONS = Object.freeze({ ...ROCKET_EXPLOSION_OPTIONS, allowAirborneDamage: true })
const TURRET_ROCKET_EXPLOSION_OPTIONS = Object.freeze({ ...AIR_ROCKET_EXPLOSION_OPTIONS, unitDamageMultipliers: Object.freeze({ apache: 1.5 }) })
const apacheTargetIndex = new Map()

function trimRecentTrail(trail, now) {
  let retained = 0
  for (let index = 0; index < trail.length; index++) {
    const point = trail[index]
    if (now - point.time < 300) trail[retained++] = point
  }
  trail.length = retained
}

function shouldSpawnImpactDecal(bullet) {
  return Boolean(
    bullet &&
    bullet.shooter &&
    typeof bullet.shooter === 'object' &&
    typeof bullet.shooter.type === 'string' &&
    bullet.shooter.type !== 'lightTank' &&
    bullet.originType !== 'lightTank' &&
    bullet.projectileType !== 'ammoParticle'
  )
}

function getDecalTagForBullet(bullet) {
  if (bullet?.shooter?.type === 'howitzer' || bullet?.shooter?.type === 'artilleryTurret') {
    return 'crater'
  }

  return 'impact'
}

function spawnImpactDecal(gameState, mapGrid, bullet, x, y) {
  // Existing generic game-impact event can activate an arcade stain effect.
  if (gameState.oilTrails?.length && bullet.projectileType !== 'ammoParticle') {
    activateOilTrailEffect(gameState, mapGrid, Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE))
  }
  if (bullet.originType !== 'apacheRocket') igniteDecorationImpact(gameState, mapGrid, bullet, x, y)
  if (!shouldSpawnImpactDecal(bullet)) return
  setWorldDecal(mapGrid, gameState, x, y, getDecalTagForBullet(bullet))
}

/**
 * Updates all bullets in the game including movement, collision detection, and cleanup
 * @param {Array} bullets - Array of bullet objects
 * @param {Array} units - Array of unit objects
 * @param {Array} factories - Array of factory objects
 * @param {Object} gameState - Game state object
 * @param {Array} mapGrid - 2D array representing the map
 */
// Direct-fire rounds (M2 autocannon) only show a small impact flash; damage comes from the hit itself.
const NO_SPLASH_EXPLOSION_OPTIONS = Object.freeze({ visualOnly: true })

export const updateBullets = logPerformance(function updateBullets(bullets, units, factories, gameState, mapGrid) {
  const now = getSimulationTime(gameState)
  let targetIndexBuilt = false

  bullets.forEach(bullet => {
    bullet.effectiveSpeed = bullet.speed
  })

  for (let i = bullets.length - 1; i >= 0; i--) {
    const bullet = bullets[i]
    if (!bullet.active) {
      bullets.splice(i, 1)
      continue
    }

    // Initialize start time if not set
    if (!bullet.startTime) {
      bullet.startTime = now
    }

    const rocketExplosionOptions = bullet.noSplash
      ? NO_SPLASH_EXPLOSION_OPTIONS
      : bullet.projectileType === 'rocket'
        ? (bullet.originType === 'rocketTurret' ? TURRET_ROCKET_EXPLOSION_OPTIONS :
          (bullet.originType === 'rocketTank' ? AIR_ROCKET_EXPLOSION_OPTIONS : ROCKET_EXPLOSION_OPTIONS))
        : undefined

    let apacheTargetUnit = null
    if (bullet.originType === 'apacheRocket' && bullet.apacheTargetId && Array.isArray(units)) {
      if (!targetIndexBuilt) {
        apacheTargetIndex.clear()
        for (let index = 0; index < units.length; index++) {
          const unit = units[index]
          if (unit && unit.health > 0 && !apacheTargetIndex.has(unit.id)) apacheTargetIndex.set(unit.id, unit)
        }
        targetIndexBuilt = true
      }
      const match = apacheTargetIndex.get(bullet.apacheTargetId)
      if (match?.health > 0) {
        apacheTargetUnit = match
      } else {
        bullet.apacheTargetId = null
      }
    }

    // Ballistic projectile handling: rocket goes straight up then switches to homing
    let skipStandardMotion = false
    if (bullet.parabolic) {
      const t = (now - bullet.startTime) / bullet.flightDuration
      if (t >= 1) {
        spawnImpactDecal(gameState, mapGrid, bullet, bullet.targetPosition.x, bullet.targetPosition.y)
        triggerExplosion(
          bullet.targetPosition.x,
          bullet.targetPosition.y,
          bullet.baseDamage,
          units,
          factories,
          bullet.shooter,
          now,
          mapGrid,
          bullet.explosionRadius,
          undefined,
          rocketExplosionOptions,
          bullet
        )
        const impactSound = bullet.projectileType === 'artillery' || bullet.shooter?.type === 'howitzer' || bullet.shooter?.type === 'artilleryTurret'
          ? 'explosionArtillery'
          : 'explosion'
        playVisiblePositionalSound(impactSound, bullet.targetPosition.x, bullet.targetPosition.y, 0.7, bullet.shooter?.owner)
        bullets.splice(i,1)
        continue
      } else {
        bullet.x = bullet.startX + bullet.dx * t
        bullet.y = bullet.startY + bullet.dy * t - bullet.arcHeight * Math.sin(Math.PI * t)
        bullet.trail = bullet.trail || []
        bullet.trail.push({ x: bullet.x, y: bullet.y, time: now })
        trimRecentTrail(bullet.trail, now)
        skipStandardMotion = true
      }
    }

    if (bullet.ballistic) {
      const progress = (now - bullet.startTime) / bullet.ballisticDuration

      if (progress >= 1) {
        // Switch to homing phase from the peak position
        bullet.ballistic = false
        bullet.homing = true
        bullet.startTime = now
        bullet.x = bullet.startX
        bullet.y = bullet.startY - bullet.arcHeight

        // Initialize velocity toward target immediately for smooth homing transition
        let targetX, targetY
        if (bullet.target && bullet.target.health > 0) {
          if (typeof bullet.target.width === 'number' && typeof bullet.target.height === 'number') {
            // Building target
            targetX = (bullet.target.x * TILE_SIZE) + (bullet.target.width * TILE_SIZE) / 2
            targetY = (bullet.target.y * TILE_SIZE) + (bullet.target.height * TILE_SIZE) / 2
          } else {
            // Unit target
            targetX = bullet.target.x + TILE_SIZE / 2
            targetY = bullet.target.y + TILE_SIZE / 2
            targetY -= getAircraftAltitudeLift(bullet.target)
          }
        } else if (bullet.targetPosition) {
          targetX = bullet.targetPosition.x
          targetY = bullet.targetPosition.y
        }

        if (targetX !== undefined && targetY !== undefined) {
          const dx = targetX - bullet.x
          const dy = targetY - bullet.y
          const distance = Math.hypot(dx, dy)
          if (distance > 5) {
            bullet.vx = (dx / distance) * bullet.effectiveSpeed
            bullet.vy = (dy / distance) * bullet.effectiveSpeed
          }
        }
      } else {
        // Vertical ascent
        const eased = Math.sin((progress * Math.PI) / 2)
        bullet.x = bullet.startX
        bullet.y = bullet.startY - bullet.arcHeight * eased

        // Smoke trail during ascent
        if (!bullet.lastTrail || now - bullet.lastTrail > 60) {
          emitSmokeParticles(gameState, bullet.x, bullet.y, now, 1)
          bullet.lastTrail = now
        }
        bullet.trail = bullet.trail || []
        bullet.trail.push({ x: bullet.x, y: bullet.y, time: now })
        skipStandardMotion = true
      }
    }

    if (!skipStandardMotion) {
      if (bullet.originType === 'apacheRocket' && apacheTargetUnit) {
        const footprintWidth = (apacheTargetUnit.width || 1) * TILE_SIZE
        const footprintHeight = (apacheTargetUnit.height || 1) * TILE_SIZE
        bullet.apacheTargetRadius = Math.max(
          TILE_SIZE * 0.35,
          Math.max(footprintWidth, footprintHeight) / 2
        )
      }

      // Handle homing projectiles
      if (bullet.homing) {
        if (now - bullet.startTime > 5000) { // Max flight time for homing missiles
        // Explode at the bullet's current position upon timeout
          if (bullet.originType === 'apacheRocket') {
          // Apache rockets create multiple explosions around the target area even on timeout
            const targetCenter = bullet.targetPosition || { x: bullet.x, y: bullet.y }
            const explosionRadius = TILE_SIZE * 1.5 // 3 tile diameter = 1.5 tile radius
            const numExplosions = 8 // Number of explosion points

            for (let i = 0; i < numExplosions; i++) {
            // Random angle and distance within the explosion radius
              const angle = gameRandom() * Math.PI * 2
              const distance = gameRandom() * explosionRadius

              const explosionX = targetCenter.x + Math.cos(angle) * distance
              const explosionY = targetCenter.y + Math.sin(angle) * distance

              // Create surface damage explosion (smaller radius, proximity-based damage)
              spawnImpactDecal(gameState, mapGrid, bullet, explosionX, explosionY)
              triggerExplosion(
                explosionX,
                explosionY,
                bullet.baseDamage * 0.3,
                units,
                factories,
                bullet.shooter,
                now,
                mapGrid,
                TILE_SIZE * 0.8,
                false,
                rocketExplosionOptions,
                bullet
              )
            }

            // Play explosion sound once for the rocket impact
            playPositionalSound('explosion', bullet.x, bullet.y, 0.7)
          } else {
            spawnImpactDecal(gameState, mapGrid, bullet, bullet.x, bullet.y)
            triggerExplosion(
              bullet.x,
              bullet.y,
              bullet.baseDamage,
              units,
              factories,
              bullet.shooter,
              now,
              mapGrid,
              bullet.explosionRadius,
              undefined,
              rocketExplosionOptions,
              bullet
            )
          }
          bullets.splice(i, 1)
          continue
        }

        // Update homing logic
        // Handle both real targets (with health) and position-based targets (remote control mode)
        const hasRealTarget = bullet.target && (bullet.target.health > 0 || bullet.target.health === undefined)
        if (hasRealTarget) {
          let targetCenterX_pixels
          let targetCenterY_pixels

          // Check if the target is a building/factory by presence of width/height properties
          // Buildings have tile-based x, y and width, height in tiles.
          if (typeof bullet.target.width === 'number' && typeof bullet.target.height === 'number') {
            targetCenterX_pixels = (bullet.target.x * TILE_SIZE) + (bullet.target.width * TILE_SIZE) / 2
            targetCenterY_pixels = (bullet.target.y * TILE_SIZE) + (bullet.target.height * TILE_SIZE) / 2
          } else {
          // Target is either a unit or a position object (remote control mode).
          // Assume x, y are pixel coordinates. For units, center them; for position objects, use as-is.
            targetCenterX_pixels = bullet.target.x + (typeof bullet.target.width === 'undefined' ? TILE_SIZE / 2 : 0)
            targetCenterY_pixels = bullet.target.y + (typeof bullet.target.height === 'undefined' ? TILE_SIZE / 2 : 0)

            targetCenterY_pixels -= getAircraftAltitudeLift(bullet.target)
          }

          const dx = targetCenterX_pixels - bullet.x
          const dy = targetCenterY_pixels - bullet.y
          const distance = Math.hypot(dx, dy)

          if (distance > 10) { // Only adjust if not too close
            bullet.vx = (dx / distance) * bullet.effectiveSpeed
            bullet.vy = (dy / distance) * bullet.effectiveSpeed
          } else if (bullet.originType === 'rocketTank') {
            // Rocket tank rockets explode when close enough to target (distance <= 10)
            // This handles the case where rockets have skipCollisionChecks: true
            spawnImpactDecal(gameState, mapGrid, bullet, bullet.x, bullet.y)
            triggerExplosion(
              bullet.x,
              bullet.y,
              bullet.baseDamage,
              units,
              factories,
              bullet.shooter,
              now,
              mapGrid,
              bullet.explosionRadius || TILE_SIZE,
              undefined,
              rocketExplosionOptions,
              bullet
            )
            playPositionalSound('explosion', bullet.x, bullet.y, 0.5)
            bullets.splice(i, 1)
            continue
          }
        // If distance <= 10, velocity is not updated by this homing logic step.
        // The bullet continues with its current velocity. Collision detection should handle impact.
        } else if (bullet.originType === 'rocketTank' && bullet.targetPosition) {
          // For rocket tank rockets without a valid target, fall back to targeting the targetPosition
          // This handles cases where the target was destroyed but we want rockets to still home to the location
          const dx = bullet.targetPosition.x - bullet.x
          const dy = bullet.targetPosition.y - bullet.y
          const distance = Math.hypot(dx, dy)

          if (distance > 10) {
            bullet.vx = (dx / distance) * bullet.effectiveSpeed
            bullet.vy = (dy / distance) * bullet.effectiveSpeed
          } else {
            // Explode at target position when close enough
            spawnImpactDecal(gameState, mapGrid, bullet, bullet.targetPosition.x, bullet.targetPosition.y)
            triggerExplosion(
              bullet.targetPosition.x,
              bullet.targetPosition.y,
              bullet.baseDamage,
              units,
              factories,
              bullet.shooter,
              now,
              mapGrid,
              bullet.explosionRadius || TILE_SIZE,
              undefined,
              rocketExplosionOptions,
              bullet
            )
            playPositionalSound('explosion', bullet.x, bullet.y, 0.5)
            bullets.splice(i, 1)
            continue
          }
        }
      // If target is null or dead and no fallback targetPosition, bullet continues on current trajectory until timeout.
      } else {
      // Handle non-homing projectiles - check if they've traveled too far or too long
      // Non-homing projectile flight limits
        const timeLimit = 3000 // 3 seconds max flight time
        const distanceFromTarget = bullet.targetPosition ?
          Math.hypot(bullet.x - bullet.targetPosition.x, bullet.y - bullet.targetPosition.y) : 0

        // Explode if bullet has been flying too long or is close enough to its original target destination (for non-homing)
        // For non-homing, targetPosition is the intended destination.
        // Direct-fire no-splash rounds fly slightly past their aim point so they can still hit by collision.
        const reachedAimPoint = bullet.noSplash && Number.isFinite(bullet.maxTravel)
          ? Math.hypot(bullet.x - bullet.startX, bullet.y - bullet.startY) >= bullet.maxTravel
          : (bullet.targetPosition && distanceFromTarget < 15 && !bullet.homing && bullet.originType !== 'apacheRocket' && bullet.originType !== 'f35Bomb')
        if (now - bullet.startTime > timeLimit || reachedAimPoint) {
        // Explode at the bullet's current position or original target if non-homing and close
          const explosionX = !bullet.homing && bullet.targetPosition ? bullet.targetPosition.x : bullet.x
          const explosionY = !bullet.homing && bullet.targetPosition ? bullet.targetPosition.y : bullet.y
          if (bullet.originType === 'apacheRocket') {
            // Apache rockets explode immediately when reaching target, not on timeout
            // This should not happen, but just in case
            spawnImpactDecal(gameState, mapGrid, bullet, bullet.x, bullet.y)
            triggerExplosion(
              bullet.x,
              bullet.y,
              bullet.originType === 'f35Bomb' ? bullet.baseDamage * 1.8 : bullet.baseDamage * 0.9,
              units,
              factories,
              bullet.shooter,
              now,
              mapGrid,
              bullet.originType === 'f35Bomb' ? TILE_SIZE * 2.5 : TILE_SIZE * 2,
              false,
              rocketExplosionOptions,
              bullet
            )
            playPositionalSound(bullet.originType === 'f35Bomb' ? 'f35BombImpact' : 'explosion', bullet.x, bullet.y, 0.7)
          } else {
            spawnImpactDecal(gameState, mapGrid, bullet, explosionX, explosionY)
            triggerExplosion(
              explosionX,
              explosionY,
              bullet.baseDamage,
              units,
              factories,
              bullet.shooter,
              now,
              mapGrid,
              bullet.explosionRadius,
              undefined,
              rocketExplosionOptions,
              bullet
            )
          }
          bullets.splice(i, 1)
          continue
        }
      }

      // Handle ammunition particles - they expire after lifetime
      if (bullet.projectileType === 'ammoParticle' && bullet.expiryTime && now >= bullet.expiryTime) {
        bullets.splice(i, 1)
        continue
      }

      // Update bullet position
      if ((bullet.originType === 'apacheRocket' || bullet.originType === 'f35Bomb') && typeof bullet.startX !== 'number') {
        bullet.startX = bullet.x
        bullet.startY = bullet.y
      }

      bullet.x += bullet.vx || 0
      bullet.y += bullet.vy || 0

      if (bullet.originType === 'apacheRocket' && bullet.targetPosition) {
        const startX = bullet.startX
        const startY = bullet.startY
        const totalDx = bullet.targetPosition.x - startX
        const totalDy = bullet.targetPosition.y - startY
        const totalDistanceSq = totalDx * totalDx + totalDy * totalDy

        if (totalDistanceSq > 0) {
          const traveledDx = bullet.x - startX
          const traveledDy = bullet.y - startY
          const progress = (traveledDx * totalDx + traveledDy * totalDy) / totalDistanceSq
          const clampedProgress = Math.max(0, Math.min(progress, 1))
          const projectedX = startX + totalDx * clampedProgress
          const projectedY = startY + totalDy * clampedProgress
          bullet.x = projectedX
          bullet.y = projectedY
        }
      }

      // Check if Apache rocket has reached its target position or exceeded max flight time
      if (bullet.originType === 'apacheRocket' && bullet.targetPosition) {
        const distanceToTarget = Math.hypot(bullet.x - bullet.targetPosition.x, bullet.y - bullet.targetPosition.y)
        const flightTime = now - (bullet.creationTime || bullet.startTime || now)
        const maxFlightTime = bullet.maxFlightTime || 3000

        const proximityThreshold = bullet.apacheTargetRadius || TILE_SIZE * 0.3

        if (distanceToTarget <= proximityThreshold || flightTime >= maxFlightTime) {
          // Apache rockets create 1 explosion at their current position
          // Base damage 10 * 0.9 multiplier * 1.67 tank multiplier ~= 15 damage per rocket
          // 8 rockets * 15 ~= 120 damage (tough tanks now survive a full volley)
          if (!targetIsAirborneImpact(apacheTargetUnit)) igniteApacheImpact(gameState, mapGrid, bullet)
          const baseDamage = bullet.baseDamage * 0.9

          const explosionX = bullet.x
          const explosionY = bullet.y

          const targetIsAirborneApache =
            isAirborneCombatTarget(apacheTargetUnit)

          const airborneTargetStillNearImpact = targetIsAirborneApache && apacheTargetUnit && (() => {
            const targetCenterX = apacheTargetUnit.x + TILE_SIZE / 2
            const targetAltitudeLift = apacheTargetUnit.altitude ? apacheTargetUnit.altitude * 0.4 : 0
            const targetCenterY = apacheTargetUnit.y + TILE_SIZE / 2 - targetAltitudeLift
            const airborneDistanceToImpact = Math.hypot(explosionX - targetCenterX, explosionY - targetCenterY)
            return airborneDistanceToImpact <= proximityThreshold
          })()

          if (airborneTargetStillNearImpact && bullet.originType !== 'f35Bomb') {
            let directDamage = getQuadcopterDirectHitDamage(apacheTargetUnit, bullet, Math.round(baseDamage))

            if (window.cheatSystem) {
              directDamage = window.cheatSystem.preventDamage(apacheTargetUnit, directDamage)
            }

            if (directDamage > 0) {
              const adjustedDamage = apacheTargetUnit.armor
                ? Math.max(1, Math.round(directDamage / apacheTargetUnit.armor))
                : directDamage

              apacheTargetUnit.health -= adjustedDamage
              recordDiplomacyDamage(gameState, bullet.shooter, apacheTargetUnit, adjustedDamage)
              updateUnitSpeedModifier(apacheTargetUnit)
              if (gameState.gameStarted && !gameState.mapEditMode) {
                recordDamage({
                  attackerId: bullet.shooter?.id,
                  targetId: apacheTargetUnit.id,
                  targetKind: 'unit',
                  amount: adjustedDamage,
                  weapon: bullet.originType || bullet.projectileType,
                  position: { x: apacheTargetUnit.x, y: apacheTargetUnit.y, space: 'world' },
                  tick: gameState.frameCount,
                  timeSeconds: gameState.gameTime
                })
              }

              if (bullet.shooter && bullet.shooter.owner !== apacheTargetUnit.owner) {
                apacheTargetUnit.lastDamageTime = now
                apacheTargetUnit.lastAttacker = bullet.shooter
                recordUnitHit(apacheTargetUnit, bullet.shooter, true, now)
                if (apacheTargetUnit.owner !== gameState.humanPlayer) {
                  apacheTargetUnit.isBeingAttacked = true
                }
                handleAttackNotification(apacheTargetUnit, bullet.shooter, now)

                if (apacheTargetUnit.health <= 0 && bullet.shooter.type !== 'harvester') {
                  awardExperience(bullet.shooter, apacheTargetUnit)
                }
              }
            }

            playPositionalSound('explosion', bullet.x, bullet.y, 0.7)
            spawnImpactDecal(gameState, mapGrid, bullet, bullet.x, bullet.y)
            bullets.splice(i, 1)
            continue
          }

          // Apply tank damage multiplier for direct unit hits
          let damageMultiplier = 1.0
          const tankDamageMultiplier = bullet.f22Rocket ? F22_TANK_DAMAGE_MULTIPLIER : APACHE_TANK_DAMAGE_MULTIPLIER
          if (apacheTargetUnit && ['tank', 'tank_v1', 'tank-v2', 'tank-v3', 'lightTank'].includes(apacheTargetUnit.type)) {
            damageMultiplier = tankDamageMultiplier
          } else if (bullet.shooter && units) {
            // Check if explosion will hit any tanks
            const explosionRadius = TILE_SIZE * 2
            const hasTankNearby = units.some(u => {
              if (u.factoryExit || u.health <= 0 || (u.owner === bullet.shooter.owner || areAllied(gameState, u.owner, bullet.shooter.owner))) return false
              const tankTypes = ['tank', 'tank_v1', 'tank-v2', 'tank-v3', 'lightTank']
              if (!tankTypes.includes(u.type)) return false
              const explosionOriginX = bullet.x
              const explosionOriginY = bullet.y
              const dist = Math.hypot(u.x + TILE_SIZE / 2 - explosionOriginX, u.y + TILE_SIZE / 2 - explosionOriginY)
              return dist <= explosionRadius
            })
            if (hasTankNearby) {
              damageMultiplier = tankDamageMultiplier // Boost damage for tank targets
            }
          }

          const isF35Bomb = bullet.originType === 'f35Bomb'
          spawnImpactDecal(gameState, mapGrid, bullet, explosionX, explosionY)
          triggerExplosion(
            explosionX,
            explosionY,
            (isF35Bomb ? baseDamage * 1.9 : baseDamage) * damageMultiplier,
            units,
            factories,
            bullet.shooter,
            now,
            mapGrid,
            isF35Bomb ? TILE_SIZE * 2.5 : TILE_SIZE * 2,
            false,
            {
              ...rocketExplosionOptions,
              unitDamageMultipliers: {
                tankerTruck: 3,
                ammunitionTruck: 3
              }
            }
          )

          playPositionalSound(isF35Bomb ? 'f35BombImpact' : 'explosion', explosionX, explosionY, 0.7)

          bullets.splice(i, 1)
          continue
        }
      }

      // Check if rocket turret or rocket tank rocket has reached its target
      if ((bullet.originType === 'rocketTurret' || bullet.originType === 'rocketTank') && bullet.targetPosition) {
        const flightTime = now - (bullet.creationTime || bullet.startTime || now)
        const maxFlightTime = bullet.maxFlightTime || 5000

        // For homing rockets, check distance to current target position (target may have moved)
        let targetX = bullet.targetPosition.x
        let targetY = bullet.targetPosition.y

        // Update target position for homing rockets following live targets
        if (bullet.homing && bullet.target && bullet.target.health > 0) {
          if (typeof bullet.target.width === 'number' && typeof bullet.target.height === 'number') {
            // Building target
            targetX = (bullet.target.x * TILE_SIZE) + (bullet.target.width * TILE_SIZE) / 2
            targetY = (bullet.target.y * TILE_SIZE) + (bullet.target.height * TILE_SIZE) / 2
          } else {
            // Unit target
            targetX = bullet.target.x + TILE_SIZE / 2
            targetY = bullet.target.y + TILE_SIZE / 2
            targetY -= getAircraftAltitudeLift(bullet.target)
          }
        }

        const distanceToTarget = Math.hypot(bullet.x - targetX, bullet.y - targetY)
        const proximityThreshold = TILE_SIZE * 0.5 // Explode when within half a tile of target

        if (distanceToTarget <= proximityThreshold || flightTime >= maxFlightTime) {
          // Rocket has reached target or timed out - explode at target location
          const explosionX = distanceToTarget <= proximityThreshold ? targetX : bullet.x
          const explosionY = distanceToTarget <= proximityThreshold ? targetY : bullet.y

          spawnImpactDecal(gameState, mapGrid, bullet, explosionX, explosionY)
          triggerExplosion(
            explosionX,
            explosionY,
            bullet.baseDamage,
            units,
            factories,
            bullet.shooter,
            now,
            mapGrid,
            bullet.explosionRadius || TILE_SIZE * 1.5,
            false,
            rocketExplosionOptions,
            bullet
          )

          playPositionalSound('explosion', explosionX, explosionY, 0.7)
          bullets.splice(i, 1)
          continue


        }
      }


      if (bullet.originType === 'f35Bomb') {
        const flightTime = now - (bullet.creationTime || bullet.startTime || now)
        const maxFlightTime = bullet.maxFlightTime || 1600
        const gravity = bullet.gravity || 0.11
        const drag = bullet.drag || 0.992
        bullet.vx = (bullet.vx || 0) * drag
        bullet.vy = ((bullet.vy || 0) * drag) + gravity

        const targetY = bullet.targetPosition?.y ?? bullet.y
        const hitGround = bullet.y >= targetY
        if (hitGround || flightTime >= maxFlightTime) {
          const explosionX = bullet.x
          const explosionY = hitGround ? targetY : bullet.y
          const baseDamage = bullet.baseDamage * 1.8
          spawnImpactDecal(gameState, mapGrid, bullet, explosionX, explosionY)
          triggerExplosion(
            explosionX,
            explosionY,
            baseDamage,
            units,
            factories,
            bullet.shooter,
            now,
            mapGrid,
            TILE_SIZE * 2.5,
            false,
            rocketExplosionOptions,
            bullet
          )
          playPositionalSound('f35BombImpact', explosionX, explosionY, 0.7)
          bullets.splice(i, 1)
          continue
        }
      }

      // Persist smoke trail for rockets (skip smoke for Apache rockets)
      if ((bullet.homing || bullet.ballistic) && bullet.originType !== 'apacheRocket') {
        if (!bullet.lastTrail || now - bullet.lastTrail > 60) {
          emitSmokeParticles(gameState, bullet.x, bullet.y, now, 1)
          bullet.lastTrail = now
        }
        bullet.trail = bullet.trail || []
        bullet.trail.push({ x: bullet.x, y: bullet.y, time: now })
        trimRecentTrail(bullet.trail, now)
      }

      // Add trails for Apache rockets (but no smoke)
      if (bullet.originType === 'apacheRocket') {
        bullet.trail = bullet.trail || []
        bullet.trail.push({ x: bullet.x, y: bullet.y, time: now })
        trimRecentTrail(bullet.trail, now)
      }

      // Check for unit collisions
      if (!bullet.skipCollisionChecks && bullet.active && units && units.length > 0) {
        for (const unit of units) {
          if (bullet.ignoredUnitId === unit.id && bullet.ignoreUntil && now < bullet.ignoreUntil) {
            continue
          }
          if (unit.health > 0 && checkUnitCollision(bullet, unit)) {
            if ((unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35') && unit.flightState !== 'grounded') {
              const shooterType = bullet.shooter?.type || ''
              const allowedShooters = ['rocketTank', 'rocketTurret', 'apache', 'f22Raptor']
              if (!allowedShooters.includes(shooterType)) {
                continue
              }
            }
            if (unit.type === 'apache' && bullet.projectileType === 'rocket') {
              const dodgeChance = typeof unit.dodgeChance === 'number' ? unit.dodgeChance : 0.6
              const canAttemptDodge = !unit.lastDodgeTime || now - unit.lastDodgeTime > 400
              if (canAttemptDodge && gameRandom() < dodgeChance) {
                const lateralSign = gameRandom() < 0.5 ? -1 : 1
                const dodgeAngle = (unit.direction || 0) + lateralSign * Math.PI / 2
                const dodgeDistance = TILE_SIZE * 0.6
                const offsetX = Math.cos(dodgeAngle) * dodgeDistance
                const offsetY = Math.sin(dodgeAngle) * dodgeDistance
                unit.x += offsetX
                unit.y += offsetY
                const maxX = mapGrid[0].length * TILE_SIZE - TILE_SIZE
                const maxY = mapGrid.length * TILE_SIZE - TILE_SIZE
                unit.x = Math.max(0, Math.min(unit.x, maxX))
                unit.y = Math.max(0, Math.min(unit.y, maxY))
                unit.tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
                unit.tileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
                unit.dodgeVelocity = {
                  vx: Math.cos(dodgeAngle) * (unit.speed || 0.5) * TILE_SIZE * 4,
                  vy: Math.sin(dodgeAngle) * (unit.speed || 0.5) * TILE_SIZE * 4,
                  endTime: now + 400
                }
                unit.lastDodgeTime = now
                if (unit.flightState === 'grounded') {
                  unit.flightState = 'takeoff'
                }
                bullet.ignoredUnitId = unit.id
                bullet.ignoreUntil = now + 250
                continue
              }
            }
            // Calculate hit zone damage multiplier for tanks
            const hitZoneResult = calculateHitZoneDamageMultiplier(bullet, unit)

            // Apply damage with some randomization and hit zone multiplier
            let damageMultiplier = 0.8 + gameRandom() * 0.4

            // Rocket tank projectiles are balanced against tanks
            const isTankTarget = unit.type && ['tank_v1', 'tank', 'tank-v2', 'tank-v3', 'lightTank', 'rocketTank', 'howitzer'].includes(unit.type)
            if (bullet.originType === 'rocketTank' && isTankTarget) {
              // Ensure one rocket makes exactly 23% damage on a normal tank (100 HP)
              // 23% of 100 = 23 damage. Base damage is 120.
              // We use a fixed multiplier to ensure the exact damage value for front hits.
              damageMultiplier = 0.1
            }

            let actualDamage = getQuadcopterDirectHitDamage(unit, bullet, Math.round(bullet.baseDamage * damageMultiplier * hitZoneResult.multiplier))
            actualDamage = applyCoverHitInterception(unit, actualDamage, bullet, gameState, mapGrid)

            // Check for god mode protection
            if (window.cheatSystem) {
              actualDamage = window.cheatSystem.preventDamage(unit, actualDamage)
            }

            // Only apply damage if actualDamage > 0 (god mode protection) and not an Apache rocket
            if (actualDamage > 0 && bullet.originType !== 'apacheRocket' && bullet.originType !== 'f35Bomb') {
              const previousHealth = unit.health
              // Apply damage reduction from armor if the unit has armor
              const coverArmor = effectiveCoverArmorDivisor(unit)
              if (unit.armor) {
                unit.health -= Math.max(1, Math.round(actualDamage / (unit.armor * coverArmor)))
              } else {
                unit.health -= actualDamage
              }
              recordDamageValue(bullet.shooter, unit, previousHealth - unit.health)
              const damageAmount = Math.max(0, previousHealth - unit.health)
              if (damageAmount > 0 && gameState.gameStarted && !gameState.mapEditMode) {
                recordDamage({
                  attackerId: bullet.shooter?.id,
                  targetId: unit.id,
                  targetKind: 'unit',
                  amount: damageAmount,
                  weapon: bullet.originType || bullet.projectileType,
                  position: { x: unit.x, y: unit.y, space: 'world' },
                  tick: gameState.frameCount,
                  timeSeconds: gameState.gameTime
                })
              }

              // window.logger(`💥 Unit hit: ${unit.type} took ${actualDamage} damage, health: ${unit.health}/${unit.maxHealth}`)

              // Update speed modifier based on new health level
              updateUnitSpeedModifier(unit)
              let crewLossOccurred = false
              if (unit.crew) {
                const isM2Hit = (bullet.originType || bullet.shooter?.type) === 'lightTank'
                const members = Object.keys(unit.crew)
                // A single 1% roll for the entire shot, independent of crew size.
                const m2Casualty = isM2Hit && gameRandom() < COMBAT_CONFIG.LIGHT_TANK_PROJECTILE.CREW_KILL_CHANCE
                  ? members.filter(member => unit.crew[member]) : null
                const casualty = m2Casualty?.length ? m2Casualty[Math.floor(gameRandom() * m2Casualty.length)] : null
                const crewKillChance = unit.type === 'destroyer' ? 0.05 : CREW_KILL_CHANCE
                for (const member of members) {
                  if (unit.crew[member] && (isM2Hit ? member === casualty : gameRandom() < crewKillChance)) {
                    unit.crew[member] = false
                    crewLossOccurred = true
                    // Only play sound for human player units
                    if (unit.owner === gameState.humanPlayer) {
                      playSound('our' + member.charAt(0).toUpperCase() + member.slice(1) + 'IsOut')
                    }
                  }
                }
                if (crewLossOccurred) {
                  handleAICrewLossEvent(unit, units, gameState, mapGrid)
                }
              }
            }

            // Play critical damage sound for rear hits on player's units only (with cooldown)
            if (
              hitZoneResult.isRearHit &&
            unit.owner === gameState.humanPlayer &&
            canPlayCriticalDamageSound(unit, now)
            ) {
              playSound('criticalDamage', 0.7)
              recordCriticalDamageSoundPlayed(unit, now)
            }

            // Track when units are being attacked for AI response
            if (bullet.shooter && bullet.shooter.owner !== unit.owner) {
              unit.lastDamageTime = now
              unit.lastAttacker = bullet.shooter
              recordUnitHit(unit, bullet.shooter, !isIndirectShooter(bullet.shooter), now)
              // Mark as being attacked if it's an enemy unit
              if (unit.owner === 'enemy') {
                unit.isBeingAttacked = true
              }

              // Handle attack notifications for player units/buildings
              handleAttackNotification(unit, bullet.shooter, now)
            }

            // Play hit sound (skip for Apache rockets since they have explosion sound)
            if (bullet.originType !== 'apacheRocket' && bullet.originType !== 'f35Bomb') {
              playPositionalSound('bulletHit', bullet.x, bullet.y, 0.5)
            }

            // Handle unit destruction (only for non-Apache rockets)
            if (unit.health <= 0 && bullet.originType !== 'apacheRocket' && bullet.originType !== 'f35Bomb') {
              playPositionalSound('explosion', bullet.x, bullet.y, 0.5)
              unit.health = 0
              if (!unit.occupancyRemoved) {
                removeUnitOccupancy(unit, gameState.occupancyMap)
                unit.occupancyRemoved = true
              }

              // Award experience to the shooter for killing ANY unit or building (except harvesters cannot receive XP)
              if (bullet.shooter && bullet.shooter.owner !== unit.owner && bullet.shooter.type !== 'harvester') {
                awardExperience(bullet.shooter, unit)
              }
              // Play unit lost sound if player unit dies
              if (unit.owner === gameState.humanPlayer) {
                playSound('unitLost', 1.0, 0, true)
              }
            }

            // If bullet has a target position, explode there; otherwise explode at hit location
            // ALWAYS explode at the bullet's current position for accurate impact
            if (bullet.originType === 'apacheRocket') {
              // Apache rockets explode immediately when reaching target, not on collision
              // This should not happen since they have skipCollisionChecks: true
            } else {
              spawnImpactDecal(gameState, mapGrid, bullet, bullet.x, bullet.y)
              triggerExplosion(
                bullet.x,
                bullet.y,
                bullet.baseDamage,
                units,
                factories,
                bullet.shooter,
                now,
                mapGrid,
                bullet.explosionRadius,
                undefined,
                rocketExplosionOptions,
                bullet,
                'unit'
              )
            }
            bullets.splice(i, 1)
            continue
          }
        }
      }

      if (!bullet.skipCollisionChecks && bullet.active && Array.isArray(gameState.unitWrecks) && gameState.unitWrecks.length > 0) {
        let wreckHit = false
        for (let j = gameState.unitWrecks.length - 1; j >= 0; j--) {
          const wreck = gameState.unitWrecks[j]
          if (bullet.shooter?.coverAssociation?.kind === 'wreck' && wreck.id === bullet.shooter.coverAssociation.id &&
            ['lightTank', 'tank', 'tank_v1', 'tank-v2', 'tank-v3', FLARE_TANK_TYPE].includes(bullet.shooter.type)) {
            continue
          }
          if (checkWreckCollision(bullet, wreck)) {
            const damageMultiplier = 0.8 + gameRandom() * 0.4
            const actualDamage = Math.round(bullet.baseDamage * damageMultiplier)
            if (actualDamage > 0 && bullet.originType !== 'apacheRocket' && bullet.originType !== 'f35Bomb') {
              applyDamageToWreck(wreck, actualDamage, gameState, { x: bullet.x, y: bullet.y })
            }

            // Play hit sound (skip for Apache rockets since they have explosion sound)
            if (bullet.originType !== 'apacheRocket' && bullet.originType !== 'f35Bomb') {
              playPositionalSound('bulletHit', bullet.x, bullet.y, 0.5)
            }
            if (bullet.originType === 'apacheRocket') {
              // Apache rockets explode immediately when reaching target, not on collision
              // This should not happen since they have skipCollisionChecks: true
            } else {
              spawnImpactDecal(gameState, mapGrid, bullet, bullet.x, bullet.y)
              triggerExplosion(
                bullet.x,
                bullet.y,
                bullet.baseDamage,
                units,
                factories,
                bullet.shooter,
                now,
                mapGrid,
                bullet.explosionRadius,
                undefined,
                rocketExplosionOptions,
                bullet,
                'unit'
              )
            }
            bullets.splice(i, 1)
            wreckHit = true
            break
          }
        }

        if (wreckHit) {
          continue
        }
      }

      // City collision probes use the same structure bounds and impact path.
      if (!bullet.skipCollisionChecks && bullet.active) {
        const city = getCityAtWorld(mapGrid, bullet.x, bullet.y)
        if (city && checkBuildingCollision(bullet, city)) {
          const damage = Math.round(bullet.baseDamage * (0.8 + gameRandom() * 0.4) * (bullet.projectileType === 'rocket' ? 2 : 1))
          applyCityDamage(city, damage, mapGrid, gameState, playPositionalSound)
          igniteFromProjectile(gameState, mapGrid, city, bullet)
          triggerExplosion(bullet.x, bullet.y, bullet.baseDamage, units, factories, bullet.shooter, now, mapGrid, bullet.explosionRadius, undefined, rocketExplosionOptions)
          bullets.splice(i, 1)
          bullet.active = false
        }
        if (!bullet.active) continue
      }

      // Check for collisions with buildings
      if (!bullet.skipCollisionChecks && bullet.active && gameState.buildings && gameState.buildings.length > 0) {
        for (const building of gameState.buildings) {
          if (checkBuildingCollision(bullet, building)) {
          // Apply damage with some randomization
            const damageMultiplier = 0.8 + gameRandom() * 0.4
            let actualDamage = Math.round(bullet.baseDamage * damageMultiplier)

            if (bullet.projectileType === 'rocket') {
              actualDamage = Math.round(actualDamage * 2)
            }

            // Check for god mode protection for player buildings
            if (window.cheatSystem && building.owner === gameState.humanPlayer) {
              actualDamage = window.cheatSystem.preventDamage(building, actualDamage)
            }

            // Only apply damage if actualDamage > 0 (god mode protection).
            if (actualDamage > 0 && (bullet.originType !== 'apacheRocket' || bullet.originType === 'f35Bomb')) {
              const previousHealth = building.health
              building.health -= actualDamage

              // Ensure health doesn't go below 0
              building.health = Math.max(0, building.health)
              igniteFromProjectile(gameState, mapGrid, building, bullet)
              recordDamageValue(bullet.shooter, building, previousHealth - building.health)
              const damageAmount = Math.max(0, previousHealth - building.health)
              if (damageAmount > 0 && gameState.gameStarted && !gameState.mapEditMode) {
                recordDamage({
                  attackerId: bullet.shooter?.id,
                  targetId: building.id,
                  targetKind: 'building',
                  amount: damageAmount,
                  weapon: bullet.originType || bullet.projectileType,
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
                broadcastBuildingDamage(building.id, actualDamage, building.health)
              }

              // Mark building for repair pause (deferred processing)
              markBuildingForRepairPause(building)

              // Track when buildings are being attacked for repair delay
              // Set lastAttackedTime for ANY attack, including self-attacks
              if (bullet.shooter) {
                building.lastAttackedTime = now
                building.lastAttacker = bullet.shooter

                // Handle attack notifications for player buildings
                if (bullet.shooter.owner !== building.owner) {
                  handleAttackNotification(building, bullet.shooter, now)
                }
              }
            }

            // Play hit sound (skip for Apache rockets since they have explosion sound)
            if (bullet.originType !== 'apacheRocket' && bullet.originType !== 'f35Bomb') {
              playPositionalSound('bulletHit', bullet.x, bullet.y, 0.5)
            }

            // Handle building destruction
            if (building.health <= 0 && (bullet.originType !== 'apacheRocket' || bullet.originType === 'f35Bomb')) {
              playPositionalSound('explosion', bullet.x, bullet.y, 0.5)
              building.health = 0
              // Award experience to the shooter for destroying ANY building (except harvesters cannot receive XP)
              if (bullet.shooter && bullet.shooter.owner !== building.owner && bullet.shooter.type !== 'harvester') {
                awardExperience(bullet.shooter, building)
              }
            }

            // Explode at target position or bullet location
            // ALWAYS explode at the bullet's current position for accurate impact
            if (bullet.originType === 'apacheRocket') {
              // Apache rockets explode immediately when reaching target, not on collision
              // This should not happen since they have skipCollisionChecks: true
            } else {
              spawnImpactDecal(gameState, mapGrid, bullet, bullet.x, bullet.y)
              triggerExplosion(
                bullet.x,
                bullet.y,
                bullet.baseDamage,
                units,
                factories,
                bullet.shooter,
                now,
                mapGrid,
                bullet.explosionRadius,
                undefined,
                rocketExplosionOptions,
                bullet,
                'building'
              )
            }
            bullets.splice(i, 1)
            break
          }
        }
      }

      // Check for collisions with factories
      if (!bullet.skipCollisionChecks && bullet.active && factories && factories.length > 0) {
        for (const factory of factories) {
          if (checkFactoryCollision(bullet, factory)) {
          // Apply damage with some randomization
            const damageMultiplier = 0.8 + gameRandom() * 0.4
            let actualDamage = Math.round(bullet.baseDamage * damageMultiplier)

            if (bullet.projectileType === 'rocket') {
              actualDamage = Math.round(actualDamage * 2)
            }

            // Check for god mode protection for player factories
            if (window.cheatSystem && factory.id === gameState.humanPlayer) {
              actualDamage = window.cheatSystem.preventDamage(factory, actualDamage)
            }

            // Only apply damage if actualDamage > 0 (god mode protection) and not an Apache rocket
            if (actualDamage > 0 && bullet.originType !== 'apacheRocket' && bullet.originType !== 'f35Bomb') {
              const previousHealth = factory.health
              factory.health -= actualDamage

              // Ensure health doesn't go below 0
              factory.health = Math.max(0, factory.health)
              recordDamageValue(bullet.shooter, factory, previousHealth - factory.health)
              const damageAmount = Math.max(0, previousHealth - factory.health)
              if (damageAmount > 0 && gameState.gameStarted && !gameState.mapEditMode) {
                recordDamage({
                  attackerId: bullet.shooter?.id,
                  targetId: factory.id,
                  targetKind: 'factory',
                  amount: damageAmount,
                  weapon: bullet.originType || bullet.projectileType,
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
              if (bullet.shooter) {
                factory.lastAttackedTime = now
                factory.lastAttacker = bullet.shooter

                // Handle attack notifications for player factories
                if (bullet.shooter.owner !== factory.owner) {
                  handleAttackNotification(factory, bullet.shooter, now)
                }
              }
            }

            // Play hit sound (skip for Apache rockets since they have explosion sound)
            if (bullet.originType !== 'apacheRocket' && bullet.originType !== 'f35Bomb') {
              playPositionalSound('bulletHit', bullet.x, bullet.y, 0.5)
            }

            // Handle factory destruction (only for non-Apache rockets)
            if (factory.health <= 0 && bullet.originType !== 'apacheRocket' && bullet.originType !== 'f35Bomb') {
              playPositionalSound('explosion', bullet.x, bullet.y, 0.7)
              factory.health = 0
              factory.destroyed = true
            }

            // Explode at target position or bullet location
            // ALWAYS explode at the bullet's current position for accurate impact
            if (bullet.originType === 'apacheRocket') {
              // Apache rockets explode immediately when reaching target, not on collision
              // This should not happen since they have skipCollisionChecks: true
            } else {
              spawnImpactDecal(gameState, mapGrid, bullet, bullet.x, bullet.y)
              triggerExplosion(
                bullet.x,
                bullet.y,
                bullet.baseDamage,
                units,
                factories,
                bullet.shooter,
                now,
                mapGrid,
                bullet.explosionRadius,
                undefined,
                rocketExplosionOptions,
                bullet,
                'building'
              )
            }
            bullets.splice(i, 1)
            break
          }
        }
      }

      // Remove bullets that go off-screen
      if (bullet.active && (bullet.x < -100 || bullet.x > (mapGrid[0].length * TILE_SIZE) + 100 ||
        bullet.y < -100 || bullet.y > (mapGrid.length * TILE_SIZE) + 100)) {
        bullets.splice(i, 1)
      }
    }
  }
}, false)

/**
 * Creates and fires a bullet from a unit
 * @param {Object} unit - The unit firing the bullet
 * @param {Object} target - The target being fired at
 * @param {Array} bullets - Array to add the bullet to
 * @param {number} now - Current timestamp
 */
export function fireBullet(unit, target, bullets, now) {
  const unitCenterX = unit.x + TILE_SIZE / 2
  const unitCenterY = unit.y + TILE_SIZE / 2

  let targetCenterX, targetCenterY
  if (target.tileX !== undefined) {
    targetCenterX = target.x + TILE_SIZE / 2
    targetCenterY = target.y + TILE_SIZE / 2
    targetCenterY -= getAircraftAltitudeLift(target)
  } else {
    targetCenterX = target.x * TILE_SIZE + (target.width * TILE_SIZE) / 2
    targetCenterY = target.y * TILE_SIZE + (target.height * TILE_SIZE) / 2
  }

  // Create bullet based on unit type
  let bullet = null

  if (unit.type === 'tank' || unit.type === 'tank_v1') {
    bullet = {
      id: Date.now() + gameRandom(),
      x: unitCenterX,
      y: unitCenterY,
      speed: 12,
      baseDamage: BULLET_DAMAGES.tank_v1,
      active: true,
      shooter: unit,
      homing: false,
      target
    }
  } else if (unit.type === 'tank-v2') {
    bullet = {
      id: Date.now() + gameRandom(),
      x: unitCenterX,
      y: unitCenterY,
      speed: 12,
      baseDamage: BULLET_DAMAGES.tank_v2,
      active: true,
      shooter: unit,
      homing: false,
      target
    }
  } else if (unit.type === 'lightTank') {
    bullet = {
      id: Date.now() + gameRandom(),
      x: unitCenterX,
      y: unitCenterY,
      speed: 16,
      baseDamage: BULLET_DAMAGES.lightTank,
      active: true,
      shooter: unit,
      homing: false,
      noSplash: true,
      explosionRadius: TILE_SIZE * 0.35,
      target
    }
  } else if (unit.type === 'tank-v3') {
    bullet = {
      id: Date.now() + gameRandom(),
      x: unitCenterX,
      y: unitCenterY,
      speed: 14,
      baseDamage: BULLET_DAMAGES.tank_v3,
      active: true,
      shooter: unit,
      homing: false,
      target
    }
  } else if (unit.type === 'rocketTank') {
    const spawn = getRocketSpawnPoint(unit, unitCenterX, unitCenterY)
    const dx = targetCenterX - spawn.x
    const dy = targetCenterY - spawn.y
    const distance = Math.hypot(dx, dy)
    const speed = 6
    const flightDuration = distance / speed

    bullet = {
      id: Date.now() + gameRandom(),
      x: spawn.x,
      y: spawn.y,
      speed,
      baseDamage: BULLET_DAMAGES.rocketTank,
      active: true,
      shooter: unit,
      homing: true,
      target,
      ballistic: true,
      startX: spawn.x,
      startY: spawn.y,
      targetX: targetCenterX,
      targetY: targetCenterY,
      dx,
      dy,
      distance,
      flightDuration,
      ballisticDuration: flightDuration / 2,
      arcHeight: Math.max(50, distance * 0.3),
      targetPosition: { x: targetCenterX, y: targetCenterY },
      projectileType: 'rocket',
      originType: 'rocketTank',
      // Skip collision checks so rockets fly over units/wrecks/buildings to hit their target
      skipCollisionChecks: true,
      maxFlightTime: 5000,
      creationTime: now
    }
  } else if (unit.type === 'apache') {
    const spawnPoints = getApacheRocketSpawnPoints(unit, unitCenterX, unitCenterY)
    const spawn = unit.customRocketSpawn || spawnPoints.left || { x: unitCenterX, y: unitCenterY }
    const dx = targetCenterX - spawn.x
    const dy = targetCenterY - spawn.y
    const distance = Math.hypot(dx, dy) || 1
    const speed = 5

    bullet = {
      id: Date.now() + gameRandom(),
      x: spawn.x,
      y: spawn.y,
      speed,
      baseDamage: APACHE_REMOTE_DAMAGE,
      active: true,
      shooter: unit,
      homing: false,
      target: null,
      targetPosition: { x: targetCenterX, y: targetCenterY },
      explosionRadius: TILE_SIZE * 2,
      skipCollisionChecks: true,
      maxFlightTime: 3000,
      creationTime: now,
      startX: spawn.x,
      startY: spawn.y,
      projectileType: 'rocket',
      originType: 'apacheRocket'
    }

    bullet.vx = (dx / distance) * speed
    bullet.vy = (dy / distance) * speed
  }

  if (bullet) {
    // Set target position for explosion
    bullet.targetPosition = { x: targetCenterX, y: targetCenterY }

    // Set start time for all bullets
    bullet.startTime = now

    // Calculate bullet direction for non-homing non-ballistic projectiles
    if (!bullet.homing && !bullet.ballistic) {
      const angle = Math.atan2(targetCenterY - unitCenterY, targetCenterX - unitCenterX)
      bullet.vx = bullet.speed * Math.cos(angle)
      bullet.vy = bullet.speed * Math.sin(angle)
    }

    recordMusicAttack(unit, target, gameState)
    bullets.push(bullet)
    playPositionalSound('shoot', bullet.x, bullet.y, 0.5)
    unit.lastShotTime = now
    return bullet
  }
  return null
}

function targetIsAirborneImpact(target) {
  return isAirborneCombatTarget(target)
}
