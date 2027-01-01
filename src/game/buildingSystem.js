import { getSpatialQuadtree } from './spatialQuadtree.js'
import { advanceWallGate, isWallGate } from './wallGate.js'
import { isBuildingActivityEnabled } from './buildingPowerDisconnect.js'
import { relayOwnerAssetNotice } from '../network/ownerNotifications.js'
import { pushNotification } from '../ui/notificationHistory.js'
import { areAllied, recordDiplomacyDamage } from './diplomacy.js'
import { recordUnitHit } from './hitRecord.js'
import { trackCombatProjectile } from './combatManeuvers.js'
import { CAPSTONE_PERK_ID } from '../perks/perkCatalog.js'
import { hasCommandLink, isCommandPerkActive } from '../perks/perkState.js'
import { noteCompletionTargetDestroyed } from '../policies/unitCompletion.js'
// Building System Module - Handles building updates, defensive buildings, and Tesla coils
import { TILE_SIZE, TANK_TURRET_ROT, BUILDING_SELL_DURATION, LARGE_EXPLOSION_VISUAL_RADIUS } from '../config.js'
import { playVisiblePositionalSound } from '../audio/worldSound.js'
import { playSound, playPositionalSound } from '../sound.js'
import { selectedUnits } from '../inputHandler.js'
import { angleDiff, hasLineOfSightToTarget, smoothRotateTowardsAngle, triggerExplosion } from '../logic.js'
import { triggerDistortionEffect } from '../ui/distortionEffect.js'
import { updatePowerSupply, clearBuildingFromMapGrid, buildingData } from '../buildings.js'
import { checkGameEndConditions } from './gameStateManager.js'
import { depotFillRatio } from './ammoProduction/economy.js'
import { updateUnitSpeedModifier } from '../utils.js'
import { updateDangerZoneMaps } from './dangerZoneMap.js'
import { getTurretImageConfig, turretImagesAvailable } from '../rendering/turretImageRenderer.js'
import { logPerformance } from '../performanceUtils.js'
import { gameRandom } from '../utils/gameRandom.js'
import { getSimulationTime } from './time.js'
import { advanceBuildingConstruction } from './buildingConstruction.js'
import { recordBuildingCompleted, recordDestroyed } from '../ai-api/transitionCollector.js'
import { gameState as globalGameState } from '../gameState.js'
import { ROCKET_TURRET_IMAGE_COORDS_SIZE, ROCKET_TURRET_MUZZLE_OFFSETS } from './turretMuzzleConfig.js'
import { spawnDestructionExplosion } from './spriteSheetEffects.js'
import { createImpactVisual } from '../rendering/vfx/impactVfx.js'
import { setBuildingDebrisDecals } from './tileDecals.js'
import { getAircraftAltitudeLift, isAirborneCombatTarget } from './aircraftTargeting.js'
import { teardownDefenceAutomation } from '../policies/defencePolicyEngine.js'
import { defenceTargetById, prepareDefenceWorld } from '../policies/defenceSensors.js'
import { DEFENCE_VETERANCY_TYPES } from './veterancy.js'
import { getEffectiveFireRange } from './unitCombat/fireRange.js'

const defenceCombatWorld = { units: null, now: 0 }
const forwardAim = { x: 0, y: 0, tileX: 0, tileY: 0, health: 1 }
const veteranDefenceTypes = new Set(DEFENCE_VETERANCY_TYPES)

function isBuildingBurning(building, mapGrid) {
  for (let y = building.y; y < building.y + building.height; y++) {
    for (let x = building.x; x < building.x + building.width; x++) {
      if (mapGrid?.[y]?.[x]?.fire) return true
    }
  }
  return false
}


/**
 * Updates all buildings including health checks, destruction, and defensive capabilities
 * @param {Object} gameState - Game state object
 * @param {Array} units - Array of unit objects
 * @param {Array} bullets - Array of bullet objects
 * @param {Array} factories - Array of factory objects
 * @param {Array} mapGrid - 2D array representing the map
 * @param {number} delta - Time delta
 */
export const updateBuildings = logPerformance(function updateBuildings(gameState, units, bullets, factories, mapGrid, delta) {
  const now = getSimulationTime(gameState)

  if (gameState.buildings && gameState.buildings.length > 0) {
    for (let i = gameState.buildings.length - 1; i >= 0; i--) {
      const building = gameState.buildings[i]
      if (isWallGate(building)) {
        const nearby = getSpatialQuadtree()?.queryNearbyGround(
          (building.x + building.width / 2) * TILE_SIZE,
          (building.y + building.height / 2) * TILE_SIZE, 6 * TILE_SIZE
        ) || units
        advanceWallGate(building, nearby, now, gameState)
      }

      if (building.health > 0 && !building.isBeingSold && advanceBuildingConstruction(building, now)) {
        if (building.type === 'civilianReceiverStation') updatePowerSupply(gameState.buildings, gameState)
        // Research blueprints already owned must become available when their required facility finishes.
        if ((building.type === 'technologyResearchCenter' || building.type === 'droneFactory' || building.type === 'civilianReceiverStation') && building.owner === gameState.humanPlayer) gameState.pendingButtonUpdate = true
        if (!building.aiApiCompletionRecorded && gameState.gameStarted && !gameState.mapEditMode) {
          recordBuildingCompleted({
            building,
            tick: gameState.frameCount,
            timeSeconds: gameState.gameTime
          })
          building.aiApiCompletionRecorded = true
        }
      }

      // Handle buildings currently being sold
      if (building.isBeingSold) {
        if (building.policyBindings || building.automationIntent) teardownDefenceAutomation(building)
        const progress = (now - building.sellStartTime) / BUILDING_SELL_DURATION
        if (progress >= 1) {
          // Remove building from selected units if it was selected
          if (building.selected) {
            const idx = selectedUnits.findIndex(u => u === building)
            if (idx !== -1) {
              selectedUnits.splice(idx, 1)
            }
          }

          clearBuildingFromMapGrid(building, mapGrid)
          gameState.buildings.splice(i, 1)
          gameState.pendingButtonUpdate = true
          updatePowerSupply(gameState.buildings, gameState)
          updateDangerZoneMaps(gameState)
          checkGameEndConditions(factories, gameState)
          continue
        } else {
          // Skip other updates while selling
          continue
        }
      }

      // Skip destroyed buildings and remove them
      if (building.health <= 0) {
        noteCompletionTargetDestroyed(building, 'building')
        if (building.policyBindings || building.automationIntent) teardownDefenceAutomation(building)
        if (!building.aiApiDestroyedRecorded && gameState.gameStarted && !gameState.mapEditMode) {
          recordDestroyed({
            killerId: building.lastAttacker?.id,
            victimId: building.id,
            victimKind: 'building',
            cause: building.destroyedCause,
            position: {
              x: building.x * TILE_SIZE + (building.width * TILE_SIZE) / 2,
              y: building.y * TILE_SIZE + (building.height * TILE_SIZE) / 2,
              space: 'world'
            },
            tick: gameState.frameCount,
            timeSeconds: gameState.gameTime
          })
          building.aiApiDestroyedRecorded = true
        }
        // Track destroyed buildings for statistics
        if (building.owner === gameState.humanPlayer) {
          gameState.playerBuildingsDestroyed++
          if (gameState.gameStarted && !gameState.mapEditMode) pushNotification(`Own ${building.type} lost`, { ownerEvent: { state: gameState, kind: 'buildingLost', source: building, sourceKind: 'building' } })
        } else if (building.owner !== gameState.humanPlayer) {
          gameState.enemyBuildingsDestroyed++
          if (gameState.gameStarted && !gameState.mapEditMode) relayOwnerAssetNotice(gameState, building, 'assetLost', 'building')
          // Play enemy building destroyed sound when an enemy building is killed
          playSound('enemyBuildingDestroyed', 1.0, 0, true)
        }

        // Remove building from selected units if it was selected
        if (building.selected) {
          const idx = selectedUnits.findIndex(u => u === building)
          if (idx !== -1) {
            selectedUnits.splice(idx, 1)
          }
        }

        // Clear the building from the map grid to unblock tiles for pathfinding
        clearBuildingFromMapGrid(building, mapGrid)

        // Remove the building from the buildings array
        gameState.buildings.splice(i, 1)

        // Trigger UI refresh for production buttons
        gameState.pendingButtonUpdate = true

        // Update power supply after building is destroyed
        updatePowerSupply(gameState.buildings, gameState)
        updateDangerZoneMaps(gameState)

        // Calculate building center for explosion effects
        const buildingCenterX = building.x * TILE_SIZE + (building.width * TILE_SIZE / 2)
        const buildingCenterY = building.y * TILE_SIZE + (building.height * TILE_SIZE / 2)

        setBuildingDebrisDecals(mapGrid, gameState, building)

        playVisiblePositionalSound('buildingCollapse', buildingCenterX, buildingCenterY, 0.55, building.owner)

        if (!building.destructionExplosionSpawned) {
          if (building.type === 'gasStation' || building.type === 'ammunitionFactory' || building.type === 'sulfurSilo' || building.type === 'ammunitionDepot') {
            gameState.explosions.push(createImpactVisual(
              buildingCenterX, buildingCenterY, now, LARGE_EXPLOSION_VISUAL_RADIUS, null, null, 'building'
            ))
          } else {
            spawnDestructionExplosion(gameState, buildingCenterX, buildingCenterY)
          }
          building.destructionExplosionSpawned = true
        }

        if (building.type === 'gasStation' || building.type === 'sulfurSilo') {
          const radius = TILE_SIZE * 4
          triggerExplosion(
            buildingCenterX,
            buildingCenterY,
            95 * 5,
            units,
            factories,
            null,
            now,
            undefined,
            radius,
            false,
            {
              spawnVisual: false,
              soundEvent: false,
              damageRingMultipliers: [1, 0.75, 0.5, 0.25],
              buildingDamageCaps: {
                constructionYard: Math.round(buildingData.constructionYard.health * 0.9)
              },
              factoryDamageCaps: {
                constructionYard: Math.round(buildingData.constructionYard.health * 0.9)
              }
            }
          )
          triggerDistortionEffect(buildingCenterX, buildingCenterY, radius, gameState)
        } else if (building.type === 'ammunitionFactory' || building.type === 'ammunitionDepot') {
          // Ammunition factory/depot explosion with particle scatter scaled by depot fill
          const fillScale = building.type === 'ammunitionDepot' ? Math.max(0.25, depotFillRatio(building)) : 1
          const initialRadius = TILE_SIZE * 2 * fillScale
          // Initial blast
          triggerExplosion(
            buildingCenterX,
            buildingCenterY,
            100 * fillScale,
            units,
            factories,
            null,
            now,
            undefined,
            initialRadius,
            false,
            {
              spawnVisual: false,
              soundEvent: false
            }
          )

          // Create scattering ammunition particles
          const particleCount = Math.max(8, Math.round(40 * fillScale))
          for (let i = 0; i < particleCount; i++) {
            const angle = (Math.PI * 2 * i) / particleCount + (gameRandom() - 0.5) * 0.5
            const speed = 0.5 + gameRandom() * 1.5 // 0.5-2.0 tiles per second
            const lifetime = 5000 // 5 seconds
            const damage = 30 + gameRandom() * 20 // 30-50 damage

            const particle = {
              id: Date.now() + gameRandom(),
              x: buildingCenterX,
              y: buildingCenterY,
              vx: Math.cos(angle) * speed * TILE_SIZE,
              vy: Math.sin(angle) * speed * TILE_SIZE,
              speed: speed * TILE_SIZE,
              baseDamage: damage,
              active: true,
              shooter: null,
              startTime: now,
              expiryTime: now + lifetime,
              projectileType: 'ammoParticle',
              size: 4
            }

            bullets.push(particle)
          }

          playPositionalSound('explosion', buildingCenterX, buildingCenterY, 0.7)
        } else {
          // Apply standard destruction splash damage without spawning duplicate VFX
          triggerExplosion(buildingCenterX, buildingCenterY, 40, units, factories, null, now, undefined, TILE_SIZE * 2, false, {
            spawnVisual: false,
            soundEvent: false
          })
        }

        // Check for game end conditions after a building is destroyed
        checkGameEndConditions(factories, gameState)

        continue
      }
    }
  }

  // Update defensive buildings
  if (gameState.buildings && gameState.buildings.length > 0) {
    updateDefensiveBuildings(gameState.buildings, units, bullets, delta, gameState)
  }
}, false)

/**
 * Updates defensive buildings like turrets and Tesla coils
 * @param {Array} buildings - Array of building objects
 * @param {Array} units - Array of unit objects
 * @param {Array} bullets - Array of bullet objects
 * @param {number} delta - Time delta
 * @param {Object} gameState - Game state object
 */
function isSubmergedSubmarineTarget(target) {
  return Boolean(target?.factoryExit) || target?.type === 'submarine' && target.depthState !== 'surfaced'
}

const updateDefensiveBuildings = logPerformance(function updateDefensiveBuildings(buildings, units, bullets, delta, gameState) {
  const now = getSimulationTime(gameState)
  defenceCombatWorld.units = units
  defenceCombatWorld.now = now

  // Debug: Count Tesla coils
  const _teslaCoils = buildings.filter(b => b.type === 'teslaCoil' && b.health > 0)

  buildings.forEach(building => {
    if (!isBuildingActivityEnabled(building, gameState)) return
    const veteranBonuses = (building.level || 0) > 0 && veteranDefenceTypes.has(building.type) && isCommandPerkActive(building.owner, CAPSTONE_PERK_ID)
    if (veteranBonuses && building.selfRepair && building.health < building.maxHealth && !isBuildingBurning(building, gameState.mapGrid)) {
      if (!Number.isFinite(building.lastRepairTime)) building.lastRepairTime = now
      if (now - building.lastRepairTime >= 3000) {
        building.health = Math.min(building.maxHealth, building.health + building.maxHealth * 0.01)
        building.lastRepairTime = now
      }
    }
    // Defensive buildings: turrets and tesla coil
    if ((building.type === 'rocketTurret' || building.type.startsWith('turretGun') || building.type === 'teslaCoil' || building.type === 'artilleryTurret') && building.health > 0) {
      if (building.holdFire) {
        return
      }
      const intent = building.automationIntent && hasCommandLink(building.owner) ? building.automationIntent : null
      const automationDominant = intent && (!building.automationManualOverride || building.automationControl === intent.issuerId)
      const action = automationDominant ? intent.action : null
      if (action === 'holdFire') return
      if (action === 'turretLeft' || action === 'turretRight') {
        building.turretDirection = ((building.turretDirection || 0) + (action === 'turretLeft' ? -1 : 1) * TANK_TURRET_ROT + Math.PI * 2) % (Math.PI * 2)
        return
      }
      if ((action === 'fireAtLocked' || action === 'fireForward') && !intent.fireRequested && !(building.currentBurst > 0)) return

      const centerX = (building.x + building.width / 2) * TILE_SIZE
      const centerY = (building.y + building.height / 2) * TILE_SIZE
      // Find closest enemy for all defensive buildings
      const baseMaxRange = building.fireRange * (veteranBonuses ? building.rangeMultiplier || 1 : 1) * TILE_SIZE
      const maxRangeFor = target => getEffectiveFireRange(building, target, gameState.mapGrid, baseMaxRange)
      const minRange = (building.minFireRange || 0) * TILE_SIZE
      let closestEnemy = null
      let closestDistance = Infinity

      if (!Array.isArray(building.forcedAttackQueue)) {
        building.forcedAttackQueue = []
      }

      if (building.forcedAttackTarget) {
        const t = building.forcedAttackTarget
        if (!isSubmergedSubmarineTarget(t) && !areAllied(gameState, building.owner, t.owner) && (t.health === undefined || t.health > 0)) {
          const tx = t.x + (t.width ? t.width * TILE_SIZE / 2 : 0)
          const ty = t.y + (t.height ? t.height * TILE_SIZE / 2 : 0)
          const dist = Math.hypot(tx - centerX, ty - centerY)
          if (dist <= maxRangeFor(t) && dist >= minRange) {
            closestEnemy = t
            closestDistance = dist
          } else {
            building.forcedAttackTarget = null
          }
        } else {
          building.forcedAttackTarget = null
        }
      }

      while (!building.forcedAttackTarget && building.forcedAttackQueue.length > 0) {
        const nextQueuedTarget = building.forcedAttackQueue.shift()
        if (nextQueuedTarget && !isSubmergedSubmarineTarget(nextQueuedTarget) && !areAllied(gameState, building.owner, nextQueuedTarget.owner) && (nextQueuedTarget.health === undefined || nextQueuedTarget.health > 0)) {
          building.forcedAttackTarget = nextQueuedTarget
        }
      }

      if (!closestEnemy && action !== 'aimNearestEnemy' && action !== 'fireAtLocked' && action !== 'fireForward') {
        for (const unit of units) {
          if (!unit.factoryExit && !unit.embarkedOnId && unit.owner !== building.owner && unit.health > 0 && !areAllied(gameState, building.owner, unit.owner)) {
            if (isSubmergedSubmarineTarget(unit)) {
              continue
            }
            // Check if target is an airborne Apache - only certain buildings can target them
            const targetIsAirborneApache = isAirborneCombatTarget(unit)
            const canTargetAir = building.type === 'rocketTurret'

            // Skip airborne Apache if this building can't target air units
            if (targetIsAirborneApache && !canTargetAir) {
              continue
            }

            const unitCenterX = unit.x + TILE_SIZE / 2
            const unitCenterY = unit.y + TILE_SIZE / 2
            const dx = unitCenterX - centerX
            const dy = unitCenterY - centerY
            const distance = Math.hypot(dx, dy)
            if (distance <= maxRangeFor(unit) && distance >= minRange && distance < closestDistance) {
              closestEnemy = unit
              closestDistance = distance
            }
          }
        }
      }

      if (action === 'aimNearestEnemy' || action === 'fireAtLocked') {
        prepareDefenceWorld(defenceCombatWorld)
        const locked = defenceTargetById(intent.targetId)
        closestEnemy = null
        if (locked && locked.health > 0 && locked.owner !== building.owner && !areAllied(gameState, building.owner, locked.owner) && !locked.embarkedOnId && !isSubmergedSubmarineTarget(locked)) {
          const air = isAirborneCombatTarget(locked)
          const distance = Math.hypot(locked.x + TILE_SIZE / 2 - centerX, locked.y + TILE_SIZE / 2 - centerY)
          if ((!air || building.type === 'rocketTurret') && distance >= minRange && distance <= maxRangeFor(locked)) closestEnemy = locked
        }
        if (!closestEnemy) return
      } else if (action === 'fireForward') {
        const distance = baseMaxRange * 0.99
        forwardAim.x = centerX + Math.cos(building.turretDirection || 0) * distance - TILE_SIZE / 2
        forwardAim.y = centerY + Math.sin(building.turretDirection || 0) * distance - TILE_SIZE / 2
        forwardAim.tileX = Math.floor((forwardAim.x + TILE_SIZE / 2) / TILE_SIZE)
        forwardAim.tileY = Math.floor((forwardAim.y + TILE_SIZE / 2) / TILE_SIZE)
        closestEnemy = forwardAim
      }

      // Update turret rotation for gun turrets and rocket turrets (continuous tracking)
      if (
        building.type.startsWith('turretGun') ||
        building.type === 'artilleryTurret' ||
        building.type === 'rocketTurret'
      ) {
        const targetObj = action === 'fireForward' ? null : closestEnemy || building.forcedAttackTarget
        if (targetObj) {
          // Calculate target angle
          const targetX = targetObj.x + (targetObj.width ? targetObj.width * TILE_SIZE / 2 : TILE_SIZE / 2)
          const targetY = targetObj.y + (targetObj.height ? targetObj.height * TILE_SIZE / 2 : TILE_SIZE / 2) - getAircraftAltitudeLift(targetObj)
          const targetAngle = Math.atan2(targetY - centerY, targetX - centerX)

          // Smoothly rotate turret towards target
          const turretRotationSpeed = TANK_TURRET_ROT
          building.turretDirection = smoothRotateTowardsAngle(
            building.turretDirection || 0,
            targetAngle,
            turretRotationSpeed
          )
        }
        // If no enemy, turret keeps its current direction
      }
      if (action === 'aimNearestEnemy') return
      // Tesla Coil special logic
      if (building.type === 'teslaCoil') {
        // Check power level - Tesla coil doesn't work when power is below 0
        const currentPowerSupply = building.owner === gameState.humanPlayer ? gameState.playerPowerSupply : gameState.enemyPowerSupply
        if (currentPowerSupply < 0) {
          // Tesla coil is disabled due to insufficient power
          return
        }

        const teslaTarget = building.teslaTarget && building.teslaTarget.health > 0 ? building.teslaTarget : null

        if (building.teslaState === 'charging') {
          if (now - (building.teslaChargeStartTime || 0) >= 400) {
            building.teslaState = 'firing'
            building.teslaFireStartTime = now
            building.teslaDamageApplied = false
            playPositionalSound('teslacoil_firing', centerX, centerY, 1.0)

            if (teslaTarget) {
              const targetX = teslaTarget.x + TILE_SIZE / 2
              const targetY = teslaTarget.y + TILE_SIZE / 2
              const imgWidth = building.width * TILE_SIZE
              const imgHeight = building.height * TILE_SIZE
              const fromX = building.x * TILE_SIZE + imgWidth * (96 / 192)
              const fromY = building.y * TILE_SIZE + imgHeight * (42 / 192)
              teslaTarget.teslaCoilHit = {
                fromX,
                fromY,
                toX: targetX,
                toY: targetY,
                impactTime: now
              }
            }
          }
          return
        }

        if (building.teslaState === 'firing') {
          if (!building.teslaDamageApplied && now - (building.teslaFireStartTime || 0) >= 200) {
            if (teslaTarget) {
              teslaTarget.teslaDisabledUntil = now + 60000
              teslaTarget.teslaSlowUntil = now + 60000
              teslaTarget.teslaSlowed = true

              let actualDamage = building.damage
              if (window.cheatSystem) {
                actualDamage = window.cheatSystem.preventDamage(teslaTarget, building.damage)
              }

              if (actualDamage > 0) {
                teslaTarget.health -= actualDamage
                recordDiplomacyDamage(gameState, building, teslaTarget, actualDamage)
              }

              if (building.owner !== teslaTarget.owner) {
                teslaTarget.lastDamageTime = now
                recordUnitHit(teslaTarget, building, true, now)
                teslaTarget.lastAttacker = building
                if (teslaTarget.owner === 'enemy') {
                  teslaTarget.isBeingAttacked = true
                }
              }
            }
            building.teslaDamageApplied = true
          }

          if (now - (building.teslaFireStartTime || 0) >= 400) {
            building.teslaState = 'idle'
            building.teslaChargeStartTime = 0
            building.teslaFireStartTime = 0
            building.teslaDamageApplied = false
            building.teslaTarget = null
          }
          return
        }

        const effectiveCooldown = building.fireCooldown / (veteranBonuses ? building.fireRateMultiplier || 1 : 1)
        if ((!building.lastShotTime || now - building.lastShotTime >= effectiveCooldown) && closestEnemy) {
          playPositionalSound('teslacoil_loading', centerX, centerY, 1.0)
          building.teslaState = 'charging'
          building.teslaChargeStartTime = now
          building.teslaFireStartTime = 0
          building.teslaDamageApplied = false
          building.teslaTarget = closestEnemy
          building.lastShotTime = now
          if (automationDominant && action === 'fireAtLocked') intent.fireRequested = false
          building.firingAt = closestEnemy
          building.fireStartTime = now
        }
      }      // Regular turret logic
      else {
        const mapGrid = Array.isArray(gameState.mapGrid) ? gameState.mapGrid : []
        const requiresLineOfSight = building.type.startsWith('turretGun')
        const hasClearLineOfSight = target => (
          !requiresLineOfSight || mapGrid.length === 0 || hasLineOfSightToTarget({ x: centerX, y: centerY }, target, mapGrid)
        )

        // Check power level for rocket turrets - they don't work when power is below 0
        if (building.type === 'rocketTurret') {
          const currentPowerSupply = building.owner === gameState.humanPlayer ? gameState.playerPowerSupply : gameState.enemyPowerSupply
          if (currentPowerSupply < 0) {
            // Rocket turret is disabled due to insufficient power
            return
          }
        }

        // Defensive turrets with ammunition cannot fire when empty
        if (!hasTurretAmmo(building)) {
          if (building.currentBurst > 0) {
            building.currentBurst = 0
          }
          return
        }

        // Check burst fire status first
        if (building.burstFire && building.currentBurst > 0) {
          // Continue burst fire sequence
          if (now - building.lastBurstTime >= building.burstDelay) {
            if (building.currentTargetPosition && closestEnemy) {
              if (hasClearLineOfSight(closestEnemy)) {
                fireTurretProjectile(building, closestEnemy, centerX, centerY, now, bullets, gameState)
              }
              building.currentBurst--
              building.lastBurstTime = now

              if (building.currentBurst <= 0) {
                // Burst sequence complete, set normal cooldown
                building.lastShotTime = now
              }
            }
          }
        } else {
          // Normal firing cooldown check
          const effectiveCooldown = building.fireCooldown / (veteranBonuses ? building.fireRateMultiplier || 1 : 1)
          if (!building.lastShotTime || now - building.lastShotTime >= effectiveCooldown) {
            // We already have closestEnemy from the shared enemy detection code above

            const firingTarget = closestEnemy || building.forcedAttackTarget
            if (firingTarget) {
              if (!hasClearLineOfSight(firingTarget)) {
                return
              }
              // For gun turrets, target angle is already calculated in continuous tracking above
              const targetX = firingTarget.x + (firingTarget.width ? firingTarget.width * TILE_SIZE / 2 : TILE_SIZE / 2)
              const targetY = firingTarget.y + (firingTarget.height ? firingTarget.height * TILE_SIZE / 2 : TILE_SIZE / 2) - getAircraftAltitudeLift(firingTarget)
              const targetDistance = Math.hypot(targetX - centerX, targetY - centerY)

              if (targetDistance < minRange) {
                if (building.forcedAttackTarget === firingTarget) {
                  building.forcedAttackTarget = null
                  if (building.forcedAttackQueue.length > 0) {
                    building.forcedAttackTarget = building.forcedAttackQueue.shift()
                  }
                }
                return
              }

              if (targetDistance > maxRangeFor(firingTarget)) {
                if (building.forcedAttackTarget === firingTarget) {
                  building.forcedAttackTarget = null
                  if (building.forcedAttackQueue.length > 0) {
                    building.forcedAttackTarget = building.forcedAttackQueue.shift()
                  }
                }
                return
              }
              const targetAngle = Math.atan2(targetY - centerY, targetX - centerX)

              // Only fire if turret is aligned with target (within tolerance)
              const angleError = Math.abs(angleDiff(building.turretDirection, targetAngle))
              const aimingTolerance = 0.1 // ~5.7 degrees tolerance

              if (angleError <= aimingTolerance) {
                // Store current target position for projectile calculation
                building.currentTargetPosition = { x: targetX, y: targetY }
                if (building.type === 'artilleryTurret') {
                  if (gameRandom() > 0.25) {
                    const radius = TILE_SIZE * 3
                    const ang = gameRandom() * Math.PI * 2
                    const dist = gameRandom() * radius
                    building.currentTargetPosition.x += Math.cos(ang) * dist
                    building.currentTargetPosition.y += Math.sin(ang) * dist
                  }
                }

                // Fire projectile
                fireTurretProjectile(building, firingTarget, centerX, centerY, now, bullets, gameState)
                if (automationDominant && (action === 'fireAtLocked' || action === 'fireForward')) intent.fireRequested = false

                // Handle burst fire for turret gun v3 and rocket turret
                if (building.burstFire) {
                  building.currentBurst = building.burstCount - 1 // Already fired first shot
                  building.lastBurstTime = now
                } else {
                  // Set cooldown for non-burst weapons
                  building.lastShotTime = now
                }
              }
            }
          }
        }
      }
    }
  })
})

/**
 * Helper function to fire a projectile from a turret
 * @param {Object} building - The building firing the projectile
 * @param {Object} target - The target being fired at
 * @param {number} centerX - X coordinate of building center
 * @param {number} centerY - Y coordinate of building center
 * @param {number} now - Current timestamp
 * @param {Array} bullets - Array to add the bullet to
 */
function hasTurretAmmo(building) {
  return typeof building.maxAmmo !== 'number' || (building.ammo ?? 0) > 0
}

function spendTurretAmmo(building, amount = 1) {
  if (typeof building.maxAmmo !== 'number') {
    return true
  }
  if ((building.ammo ?? 0) <= 0) {
    return false
  }
  building.ammo = Math.max(0, (building.ammo ?? 0) - amount)
  return true
}

function fireTurretProjectile(building, target, centerX, centerY, now, bullets, gameState) {
  // Bail early if target is missing and we need it
  if (!target && !building.currentTargetPosition) {
    return
  }

  // Apply targeting spread for more realistic shooting
  function applyTargetingSpread(shooterX, shooterY, targetX, targetY, projectileType) {
    // Skip spread for rockets to maintain their precision
    if (projectileType === 'rocket') {
      return { x: targetX, y: targetY }
    }

    const baseAngle = Math.atan2(targetY - shooterY, targetX - shooterX)
    const distance = Math.hypot(targetX - shooterX, targetY - shooterY)

    // Allow up to ~2 degrees of deviation
    const maxAngleOffset = 0.035
    const angleOffset = (gameRandom() * 2 - 1) * maxAngleOffset
    const finalAngle = baseAngle + angleOffset

    return {
      x: shooterX + Math.cos(finalAngle) * distance,
      y: shooterY + Math.sin(finalAngle) * distance
    }
  }

  // Determine bullet spawn position
  let spawnX = centerX + Math.cos(building.turretDirection) * (TILE_SIZE * 0.75)
  let spawnY = centerY + Math.sin(building.turretDirection) * (TILE_SIZE * 0.75)

  // Rocket turret launch points are defined in image-space coordinates and
  // mapped to the 2x2-tile rendered building footprint.
  if (building.type === 'rocketTurret') {
    const idx = building.nextSpawnIndex || 0
    const pt = ROCKET_TURRET_MUZZLE_OFFSETS[idx % ROCKET_TURRET_MUZZLE_OFFSETS.length]
    const buildingWidth = building.width * TILE_SIZE
    const buildingHeight = building.height * TILE_SIZE
    const buildingScreenX = building.x * TILE_SIZE
    const buildingScreenY = building.y * TILE_SIZE
    const scaleX = buildingWidth / ROCKET_TURRET_IMAGE_COORDS_SIZE
    const scaleY = buildingHeight / ROCKET_TURRET_IMAGE_COORDS_SIZE

    // Spawn position represents the rocket sprite center.
    spawnX = buildingScreenX + pt.x * scaleX
    spawnY = buildingScreenY + pt.y * scaleY
    building.muzzleFlashIndex = idx
    building.nextSpawnIndex = (idx + 1) % ROCKET_TURRET_MUZZLE_OFFSETS.length
  }
  // Use image-based spawn points if available
  if (gameState.useTurretImages && turretImagesAvailable(building.type)) {
    const cfg = getTurretImageConfig(building.type)
    const points = cfg && (cfg.muzzleFlashOffsets || (cfg.muzzleFlashOffset ? [cfg.muzzleFlashOffset] : null))
    if (points && points.length > 0) {
      const idx = building.nextSpawnIndex || 0
      const pt = points[idx % points.length]
      const coordinateSize = cfg.coordinateSize || 64
      const scale = TILE_SIZE / coordinateSize
      const localX = (pt.x - coordinateSize / 2) * scale
      const localY = (pt.y - coordinateSize / 2) * scale
      const rotationOffset = cfg.rotationOffset !== undefined ? cfg.rotationOffset : Math.PI / 2
      const rot = (building.turretDirection || 0) + rotationOffset
      const cos = Math.cos(rot)
      const sin = Math.sin(rot)
      const offsetX = localX * cos - localY * sin
      const offsetY = localX * sin + localY * cos
      spawnX = centerX + offsetX
      spawnY = centerY + offsetY
      building.muzzleFlashIndex = idx
      building.nextSpawnIndex = (idx + 1) % points.length
    }
  } else if (building.type !== 'rocketTurret') {
    building.muzzleFlashIndex = 0
  }

  if (!spendTurretAmmo(building, 1)) {
    return
  }

  // Create a bullet object with all required properties
  const projectile = {
    id: Date.now() + gameRandom(),
    x: spawnX,
    y: spawnY,
    speed: building.projectileSpeed,
    baseDamage: building.damage,
    active: true,
    shooter: building,
    startTime: now
  }

  if (building.type === 'rocketTurret') {
    // Rocket projectile - homing but also store target position for explosion
    projectile.homing = true
    projectile.target = target
    projectile.projectileType = 'rocket'
    projectile.originType = 'rocketTurret'
    // Skip collision checks so rockets fly over units/wrecks/buildings to hit their target
    projectile.skipCollisionChecks = true
    projectile.maxFlightTime = 5000 // 5 seconds max flight time
    projectile.creationTime = now

    // Store target position for explosion even if homing
    if (building.currentTargetPosition) {
      projectile.targetPosition = {
        x: building.currentTargetPosition.x,
        y: building.currentTargetPosition.y
      }
    } else if (target) {
      // Fallback to current target position if target exists
      projectile.targetPosition = {
        x: target.x + TILE_SIZE / 2,
        y: target.y + TILE_SIZE / 2 - getAircraftAltitudeLift(target)
      }
    } else {
      // No valid target position, don't fire
      return
    }

    // Play rocket sound
    playPositionalSound('shoot_rocket', centerX, centerY, 0.5)
  } else if (building.type === 'artilleryTurret') {
    projectile.parabolic = true
    const targetPos = building.currentTargetPosition || { x: target.x + TILE_SIZE / 2, y: target.y + TILE_SIZE / 2 }
    projectile.startX = projectile.x
    projectile.startY = projectile.y
    projectile.targetX = targetPos.x
    projectile.targetY = targetPos.y
    projectile.dx = targetPos.x - projectile.x
    projectile.dy = targetPos.y - projectile.y
    projectile.distance = Math.hypot(projectile.dx, projectile.dy)
    projectile.flightDuration = projectile.distance / projectile.speed
    projectile.arcHeight = projectile.distance * 0.5
    projectile.targetPosition = { x: targetPos.x, y: targetPos.y }
    projectile.explosionRadius = TILE_SIZE * 3
    playVisiblePositionalSound('shootHowitzer', centerX, centerY, 0.5, building.owner)
  } else {
    // Standard bullet - calculate trajectory and store target position with spread
    projectile.homing = false

    // Apply targeting spread for more realistic turret shooting
    let targetX, targetY
    if (building.currentTargetPosition) {
      const spreadTarget = applyTargetingSpread(
        centerX,
        centerY,
        building.currentTargetPosition.x,
        building.currentTargetPosition.y,
        building.projectileType
      )
      targetX = spreadTarget.x
      targetY = spreadTarget.y
    } else if (target) {
      // Fallback to current target position with spread if target exists
      const baseTargetX = target.x + TILE_SIZE / 2
      const baseTargetY = target.y + TILE_SIZE / 2
      const spreadTarget = applyTargetingSpread(
        centerX,
        centerY,
        baseTargetX,
        baseTargetY,
        building.projectileType
      )
      targetX = spreadTarget.x
      targetY = spreadTarget.y
    } else {
      // No valid target position, don't fire
      return
    }

    // Calculate velocity towards the spread target position
    const angle = Math.atan2(targetY - projectile.y, targetX - projectile.x)
    projectile.vx = Math.cos(angle) * building.projectileSpeed
    projectile.vy = Math.sin(angle) * building.projectileSpeed

    // Store the spread target position for explosion on arrival
    projectile.targetPosition = { x: targetX, y: targetY }

    // Play appropriate sound based on turret type
    if (building.type === 'turretGunV3') {
      playPositionalSound('shoot_heavy', centerX, centerY, 0.5)
    } else {
      playPositionalSound('shoot', centerX, centerY)
    }
  }

  trackCombatProjectile(projectile, target)
  bullets.push(projectile)

  // Trigger recoil and muzzle flash animations for turrets
  building.recoilStartTime = now
  building.muzzleFlashStartTime = now
  const gunConfig = getTurretImageConfig(building.type)
  if (gunConfig?.barrelMounts) {
    if (!building.barrelShotTimes) building.barrelShotTimes = new Array(gunConfig.barrelMounts.length).fill(null)
    building.barrelShotTimes[building.muzzleFlashIndex || 0] = now
  }

  // Don't update lastShotTime here - it's handled in the main firing logic
}

/**
 * Updates Tesla Coil effects on units
 * @param {Array} units - Array of unit objects
 */
export function updateTeslaCoilEffects(units, state = globalGameState) {
  const now = getSimulationTime(state)
  for (const unit of units) {
    if (unit.teslaDisabledUntil && now < unit.teslaDisabledUntil) {
      unit.canFire = false
      unit.baseSpeedModifier = 0.2 // 80% slow from Tesla
      updateUnitSpeedModifier(unit) // Combine with health modifier
    } else if (unit.teslaDisabledUntil && now >= unit.teslaDisabledUntil) {
      unit.canFire = true
      unit.baseSpeedModifier = 1.0 // Remove Tesla slow effect
      updateUnitSpeedModifier(unit) // Recalculate with health modifier
      unit.teslaDisabledUntil = null
      unit.teslaSlowUntil = null
      unit.teslaSlowed = false
    }
  }
}
