import { relayOwnerAssetNotice } from '../network/ownerNotifications.js'
import { pushNotification, recordOwnTerminalNotification } from '../ui/notificationHistory.js'
import { canShareDiplomacyVictory } from './diplomacy.js'
// Game State Management Module - Handles win/loss conditions, cleanup, and map scrolling
import {
  INERTIA_DECAY,
  INERTIA_STOP_THRESHOLD,
  TILE_SIZE,
  DESKTOP_EDGE_AUTOSCROLL_SPEED,
  DESKTOP_EDGE_AUTOSCROLL_ENABLED,
  ORE_SPREAD_INTERVAL,
  ORE_SPREAD_PROBABILITY,
  ORE_SPREAD_ENABLED,
  WIND_DIRECTION,
  WIND_STRENGTH,
  WIND_SWAY_AMPLITUDE,
  WIND_SWAY_FREQUENCY,
  SMOKE_PARTICLE_GROWTH,
  SMOKE_PARTICLE_FADE_EXPONENT,
  SMOKE_PARTICLE_TURBULENCE
} from '../config.js'
import { noteCompletionTargetDestroyed } from '../policies/unitCompletion.js'
import { unregisterAutomationEntity } from '../policies/policyStore.js'
import { resolveUnitCollisions, removeUnitOccupancy } from '../units.js'
import { explosions } from '../logic.js'
import { isHost } from '../network/gameCommandSync.js'
import { playVisiblePositionalSound } from '../audio/worldSound.js'
import { playSound, playPositionalSound, audioContext } from '../sound.js'
import { clearFactoryFromMapGrid } from '../factories.js'
import { setBuildingDebrisDecals, setWorldDecal } from './tileDecals.js'
import { logPerformance } from '../performanceUtils.js'
import { registerUnitWreck, releaseWreckAssignment } from './unitWreckManager.js'
import { stopApacheRotorSound } from './movementApache.js'
import { removeSmokeParticle } from '../utils/smokeUtils.js'
import {
  getPlayableViewportHeight,
  getPlayableViewportWidth
} from '../utils/layoutMetrics.js'
import { getCanvasLogicalSize } from '../rendering/renderingUtils.js'
import { detonateTankerTruck } from './tankerTruckUtils.js'
import { detonateAmmunitionTruck } from './ammunitionTruckLogic.js'
import { distributeMineLayerPayload } from './mineSystem.js'
import { gameRandom } from '../utils/gameRandom.js'
import { recordDestroyed } from '../ai-api/transitionCollector.js'
import { beginF22CrashSequence } from './movementF22.js'
import { getNavalHullDimensions } from '../utils/navalUtils.js'
import { getSimulationTime } from './time.js'
import { advanceKeyboardCameraVelocity, CAMERA_REFERENCE_FPS } from '../input/keyboardCamera.js'
import { computeCoopCameraFocus, coopFocusToScroll } from '../input/gamepad/coopCamera.js'
import { computeSweepDustRadius, getDustEffectNow } from './mineSweeperBehavior.js'
import { spawnDestructionExplosion } from './spriteSheetEffects.js'
import { markFlareDestruction } from './oilTrails.js'
import {
  beginMapMutationTransaction,
  commitMapMutationTransaction,
  notifyResourceTileMutation
} from '../rendering/prepared/mapMutationNotifier.js'

const MINIMAP_SCROLL_SMOOTHING = 0.2
const MINIMAP_SCROLL_STOP_DISTANCE = 0.75
const DESKTOP_EDGE_AUTOSCROLL_DELAY_MS = 250
const DESKTOP_EDGE_AUTOSCROLL_THRESHOLD_RATIO = 0.05
const DESKTOP_EDGE_AUTOSCROLL_DEFAULT_FRAME_MS = 16
const DESKTOP_EDGE_AUTOSCROLL_MAX_FRAME_MS = 64
const UNIT_DESTRUCTION_FREEZE_DELAY_MS = 2000
const APACHE_DESTRUCTION_TOTAL_ROTATION_RADIANS = (Math.PI * 3) / 2
const APACHE_DESTRUCTION_DEFAULT_ROTOR_SPEED = 0.35

function applyDesktopEdgeAutoScroll(gameState, gameCanvas, maxScrollX, maxScrollY) {
  if (!DESKTOP_EDGE_AUTOSCROLL_ENABLED) {
    return
  }

  if (typeof document !== 'undefined' && document.body?.classList.contains('is-touch')) {
    return
  }

  if (!gameCanvas || typeof gameCanvas.getBoundingClientRect !== 'function') {
    return
  }

  if (gameState.productionRadialMenuOpen) {
    return
  }

  const edgeState = gameState.desktopEdgeScroll
  if (!edgeState || !edgeState.overCanvas) {
    if (edgeState) {
      edgeState.edgeHoverStart = null
      edgeState.lastAutoScrollTime = null
    }
    return
  }

  const rect = gameCanvas.getBoundingClientRect()
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    return
  }

  const localX = edgeState.clientX - rect.left
  const localY = edgeState.clientY - rect.top
  if (localX < 0 || localY < 0 || localX > rect.width || localY > rect.height) {
    edgeState.edgeHoverStart = null
    edgeState.lastAutoScrollTime = null
    return
  }

  const thresholdX = rect.width * DESKTOP_EDGE_AUTOSCROLL_THRESHOLD_RATIO
  const thresholdY = rect.height * DESKTOP_EDGE_AUTOSCROLL_THRESHOLD_RATIO
  if (thresholdX <= 0 || thresholdY <= 0) {
    return
  }

  const distLeft = localX
  const distRight = rect.width - localX
  const distTop = localY
  const distBottom = rect.height - localY
  const leftIntensity = distLeft <= thresholdX ? (thresholdX - distLeft) / thresholdX : 0
  const rightIntensity = distRight <= thresholdX ? (thresholdX - distRight) / thresholdX : 0
  const topIntensity = distTop <= thresholdY ? (thresholdY - distTop) / thresholdY : 0
  const bottomIntensity = distBottom <= thresholdY ? (thresholdY - distBottom) / thresholdY : 0

  const intensityX = rightIntensity > 0 ? rightIntensity : leftIntensity > 0 ? -leftIntensity : 0
  const intensityY = bottomIntensity > 0 ? bottomIntensity : topIntensity > 0 ? -topIntensity : 0
  const edgeActive = intensityX !== 0 || intensityY !== 0
  const now = performance.now()

  if (!edgeActive) {
    edgeState.edgeHoverStart = null
    edgeState.lastAutoScrollTime = null
    return
  }

  if (!edgeState.edgeHoverStart) {
    edgeState.edgeHoverStart = now
  }

  if (now - edgeState.edgeHoverStart < DESKTOP_EDGE_AUTOSCROLL_DELAY_MS) {
    return
  }

  let deltaMs = DESKTOP_EDGE_AUTOSCROLL_DEFAULT_FRAME_MS
  if (typeof edgeState.lastAutoScrollTime === 'number') {
    const elapsed = now - edgeState.lastAutoScrollTime
    if (Number.isFinite(elapsed) && elapsed > 0) {
      deltaMs = Math.min(DESKTOP_EDGE_AUTOSCROLL_MAX_FRAME_MS, elapsed)
    }
  }
  edgeState.lastAutoScrollTime = now

  const scrollDeltaX = intensityX * DESKTOP_EDGE_AUTOSCROLL_SPEED * deltaMs
  const scrollDeltaY = intensityY * DESKTOP_EDGE_AUTOSCROLL_SPEED * deltaMs

  if (scrollDeltaX !== 0 || scrollDeltaY !== 0) {
    gameState.scrollOffset.x = Math.max(0, Math.min(gameState.scrollOffset.x + scrollDeltaX, maxScrollX))
    gameState.scrollOffset.y = Math.max(0, Math.min(gameState.scrollOffset.y + scrollDeltaY, maxScrollY))
  }
}

/**
 * Updates map scrolling with inertia
 * @param {Object} gameState - Game state object
 * @param {Array} mapGrid - 2D array representing the map
 */
function gamepadMapScrollSpeed(state) {
  const speed = state && state.gamepadScrollSpeed
  return Number.isFinite(speed) && speed > 0 ? speed : 8
}

export function updateMapScrolling(gameState, mapGrid, deltaMs = 1000 / CAMERA_REFERENCE_FPS) {
  if (!Array.isArray(mapGrid) || mapGrid.length === 0 || !Array.isArray(mapGrid[0]) || mapGrid[0].length === 0) {
    return
  }

  const gameCanvas = typeof document !== 'undefined' ? document.getElementById('gameCanvas') : null
  const viewportWidth = getPlayableViewportWidth(gameCanvas)
  const viewportHeight = getPlayableViewportHeight(gameCanvas)
  const maxScrollX = Math.max(0, mapGrid[0].length * TILE_SIZE - viewportWidth)
  const maxScrollY = Math.max(0, mapGrid.length * TILE_SIZE - viewportHeight)

  const smoothState = gameState.smoothScroll
  const keyScrollActive = gameState.keyScroll.left || gameState.keyScroll.right ||
    gameState.keyScroll.up || gameState.keyScroll.down
  const padScroll = gameState.gamepadScroll
  const padX = padScroll ? padScroll.x : 0
  const padY = padScroll ? padScroll.y : 0
  const padScrollActive = padX !== 0 || padY !== 0
  const seconds = Math.min(100, Math.max(0, Number.isFinite(deltaMs) ? deltaMs : 1000 / CAMERA_REFERENCE_FPS)) / 1000
  const directionX = Number(gameState.keyScroll.left) - Number(gameState.keyScroll.right)
  const directionY = Number(gameState.keyScroll.up) - Number(gameState.keyScroll.down)

  if (smoothState) {
    if (gameState.isRightDragging || keyScrollActive || padScrollActive) {
      smoothState.active = false
    } else {
      smoothState.targetX = Math.max(0, Math.min(smoothState.targetX, maxScrollX))
      smoothState.targetY = Math.max(0, Math.min(smoothState.targetY, maxScrollY))
    }
  }

  if (!gameState.isRightDragging) {
    const smoothingActive = !!(smoothState && smoothState.active)
    if (!smoothingActive) {
      const previousX = gameState.dragVelocity.x
      const previousY = gameState.dragVelocity.y
      const keyboardX = directionX !== 0 || ((gameState.keyboardCameraX || gameState.keyScroll.left || gameState.keyScroll.right) && padX === 0)
      const keyboardY = directionY !== 0 || ((gameState.keyboardCameraY || gameState.keyScroll.up || gameState.keyScroll.down) && padY === 0)
      if (keyboardX) {
        gameState.dragVelocity.x = advanceKeyboardCameraVelocity(previousX, directionX, seconds)
      } else if (padX !== 0) {
        gameState.dragVelocity.x = -padX * gamepadMapScrollSpeed(gameState)
      } else {
        gameState.dragVelocity.x *= INERTIA_DECAY
        if (Math.abs(gameState.dragVelocity.x) < INERTIA_STOP_THRESHOLD) {
          gameState.dragVelocity.x = 0
        }
      }

      if (keyboardY) {
        gameState.dragVelocity.y = advanceKeyboardCameraVelocity(previousY, directionY, seconds)
      } else if (padY !== 0) {
        gameState.dragVelocity.y = -padY * gamepadMapScrollSpeed(gameState)
      } else {
        gameState.dragVelocity.y *= INERTIA_DECAY
        if (Math.abs(gameState.dragVelocity.y) < INERTIA_STOP_THRESHOLD) {
          gameState.dragVelocity.y = 0
        }
      }

      const distanceX = keyboardX ? (previousX + gameState.dragVelocity.x) * 0.5 * seconds * CAMERA_REFERENCE_FPS : gameState.dragVelocity.x
      const distanceY = keyboardY ? (previousY + gameState.dragVelocity.y) * 0.5 * seconds * CAMERA_REFERENCE_FPS : gameState.dragVelocity.y
      gameState.scrollOffset.x = Math.max(0, Math.min(gameState.scrollOffset.x - distanceX, maxScrollX))
      gameState.scrollOffset.y = Math.max(0, Math.min(gameState.scrollOffset.y - distanceY, maxScrollY))
      if (keyboardX && (gameState.scrollOffset.x === 0 && gameState.dragVelocity.x > 0 || gameState.scrollOffset.x === maxScrollX && gameState.dragVelocity.x < 0)) gameState.dragVelocity.x = 0
      if (keyboardY && (gameState.scrollOffset.y === 0 && gameState.dragVelocity.y > 0 || gameState.scrollOffset.y === maxScrollY && gameState.dragVelocity.y < 0)) gameState.dragVelocity.y = 0
      gameState.keyboardCameraX = keyboardX && gameState.dragVelocity.x !== 0
      gameState.keyboardCameraY = keyboardY && gameState.dragVelocity.y !== 0
      if (!keyScrollActive) {
        applyDesktopEdgeAutoScroll(gameState, gameCanvas, maxScrollX, maxScrollY)
      }
    } else {
      gameState.keyboardCameraX = false
      gameState.keyboardCameraY = false
      gameState.dragVelocity.x *= INERTIA_DECAY
      if (Math.abs(gameState.dragVelocity.x) < INERTIA_STOP_THRESHOLD) {
        gameState.dragVelocity.x = 0
      }
      gameState.dragVelocity.y *= INERTIA_DECAY
      if (Math.abs(gameState.dragVelocity.y) < INERTIA_STOP_THRESHOLD) {
        gameState.dragVelocity.y = 0
      }
    }
  } else if (smoothState) {
    smoothState.active = false
  }
  if (gameState.isRightDragging) {
    gameState.keyboardCameraX = false
    gameState.keyboardCameraY = false
  }

  if (!gameState.isRightDragging && smoothState && smoothState.active) {
    const dx = smoothState.targetX - gameState.scrollOffset.x
    const dy = smoothState.targetY - gameState.scrollOffset.y
    const distance = Math.hypot(dx, dy)

    if (distance <= MINIMAP_SCROLL_STOP_DISTANCE) {
      gameState.scrollOffset.x = smoothState.targetX
      gameState.scrollOffset.y = smoothState.targetY
      smoothState.active = false
    } else {
      gameState.scrollOffset.x = Math.max(0, Math.min(gameState.scrollOffset.x + dx * MINIMAP_SCROLL_SMOOTHING, maxScrollX))
      gameState.scrollOffset.y = Math.max(0, Math.min(gameState.scrollOffset.y + dy * MINIMAP_SCROLL_SMOOTHING, maxScrollY))
    }
  } else {
    gameState.scrollOffset.x = Math.max(0, Math.min(gameState.scrollOffset.x, maxScrollX))
    gameState.scrollOffset.y = Math.max(0, Math.min(gameState.scrollOffset.y, maxScrollY))
  }
}

/**
 * Updates ore spreading on the map
 * @param {Object} gameState - Game state object
 * @param {Array} mapGrid - 2D array representing the map
 * @param {Array} factories - Array of factory objects
 */
export const updateOreSpread = logPerformance(function updateOreSpread(gameState, mapGrid, factories = []) {
  const now = Number.isFinite(gameState?.simulationTime) ? getSimulationTime(gameState) : performance.now()

  if (!ORE_SPREAD_ENABLED) {
    return
  }

  if (!Array.isArray(mapGrid) || mapGrid.length === 0 || !Array.isArray(mapGrid[0]) || mapGrid[0].length === 0) {
    return
  }

  if (typeof gameState.lastOreUpdate !== 'number') {
    gameState.lastOreUpdate = 0
  }

  if (now - gameState.lastOreUpdate >= ORE_SPREAD_INTERVAL) {
    const transaction = beginMapMutationTransaction(mapGrid)
    try {
      const occupancyMap = Array.isArray(gameState.occupancyMap) ? gameState.occupancyMap : null
      const buildings = Array.isArray(gameState.buildings) ? gameState.buildings : []
      const factoryList = Array.isArray(factories) ? factories : []
      const height = mapGrid.length
      const width = mapGrid[0].length

      const directions = [
        { x: 1, y: 0 },
        { x: -1, y: 0 },
        { x: 0, y: 1 },
        { x: 0, y: -1 }
      ]

      for (let y = 0; y < height; y++) {
        const row = mapGrid[y]
        if (!Array.isArray(row)) continue
        for (let x = 0; x < width; x++) {
          const tile = row[x]
          if (!tile) continue
          if (tile.ore || tile.seedCrystal) {
            const sourceSeedDensity = Math.max(1, Math.min(5, Number.isFinite(tile.seedCrystalDensity) ? tile.seedCrystalDensity : 1))
            const spreadProb = ORE_SPREAD_PROBABILITY * (tile.seedCrystal ? sourceSeedDensity : 1)
            if (gameRandom() >= spreadProb) {
              continue
            }

            directions.forEach(dir => {
              const nx = x + dir.x
              const ny = y + dir.y
              if (nx < 0 || nx >= width || ny < 0 || ny >= height || !Array.isArray(mapGrid[ny])) return
              if ((occupancyMap?.[ny]?.[nx] || 0) > 0) return

              const hasBuilding = buildings.some(building => {
                const bx = building.x
                const by = building.y
                const bw = building.width || 1
                const bh = building.height || 1
                return nx >= bx && nx < bx + bw && ny >= by && ny < by + bh
              })
              if (hasBuilding) return

              const hasFactory = factoryList.some(factory => {
                return nx >= factory.x && nx < factory.x + factory.width &&
                     ny >= factory.y && ny < factory.y + factory.height
              })
              if (hasFactory) return

              const neighborTile = mapGrid[ny]?.[nx]
              if (!neighborTile) return
              const tileType = neighborTile.type
              if (tileType !== 'land' && tileType !== 'street') return

              if (!neighborTile.ore && !neighborTile.seedCrystal) {
                neighborTile.ore = true
                neighborTile.oreDensity = 1
                notifyResourceTileMutation(mapGrid, nx, ny)
              } else if (neighborTile.ore) {
                const nextDensity = Math.min(5, Math.max(1, Number.isFinite(neighborTile.oreDensity) ? neighborTile.oreDensity : 1) + 1)
                if (nextDensity !== neighborTile.oreDensity) {
                  neighborTile.oreDensity = nextDensity
                  notifyResourceTileMutation(mapGrid, nx, ny)
                }
              }
            })
          }
        }
      }
      gameState.lastOreUpdate = now
    } finally {
      commitMapMutationTransaction(transaction)
    }
  }
}, false)

/**
 * Updates explosion effects
 * @param {Object} gameState - Game state object
 */
export function updateExplosions(gameState) {
  const now = Number.isFinite(gameState?.simulationTime) ? getSimulationTime(gameState) : performance.now()
  const hostAuthority = isHost()

  if (!hostAuthority) {
    if (!Array.isArray(gameState.explosions)) {
      gameState.explosions = []
    }
  }

  const activeExplosions = hostAuthority ? explosions : gameState.explosions

  for (let i = activeExplosions.length - 1; i >= 0; i--) {
    const exp = activeExplosions[i]
    if (!exp || typeof exp.startTime !== 'number' || typeof exp.duration !== 'number') {
      activeExplosions.splice(i, 1)
      continue
    }
    if (!exp.loop && now - exp.startTime > exp.duration) {
      activeExplosions.splice(i, 1)
    }
  }

  if (hostAuthority) {
    // Sprite-sheet explosions are pushed onto gameState.explosions. Until the
    // first host update aliases that array with the logic.js list, those
    // effects would be dropped and never reach the client snapshot.
    if (Array.isArray(gameState.explosions) && gameState.explosions !== explosions) {
      for (let i = 0; i < gameState.explosions.length; i++) {
        const exp = gameState.explosions[i]
        if (exp && !explosions.includes(exp)) {
          explosions.push(exp)
        }
      }
    }
    gameState.explosions = explosions
  }
}

/**
 * Updates smoke particle effects
 * @param {Object} gameState - Game state object
 */
export function updateSmokeParticles(gameState) {
  const now = Number.isFinite(gameState?.simulationTime) ? getSimulationTime(gameState) : performance.now()
  // One shared oscillation per tick creates visible gusts without a trigonometric call per particle.
  const windSway = Math.sin(now * WIND_SWAY_FREQUENCY) * WIND_SWAY_AMPLITUDE
  const windX = (WIND_DIRECTION.x + windSway) * WIND_STRENGTH
  const windY = WIND_DIRECTION.y * WIND_STRENGTH

  for (let i = gameState.smokeParticles.length - 1; i >= 0; i--) {
    const p = gameState.smokeParticles[i]

    // Safety check: remove particles with invalid properties
    if (!p || typeof p.startTime !== 'number' || typeof p.duration !== 'number' || !p.size || p.size <= 0) {
      removeSmokeParticle(gameState, i)
      continue
    }

    const progress = (now - p.startTime) / p.duration
    if (progress >= 1) {
      removeSmokeParticle(gameState, i)
      continue
    } else {
      // Update position with wind effect
      p.x += p.vx + windX
      p.y += p.vy + windY

      // Gradually slow down vertical movement (simulate air resistance)
      p.vy *= 0.997

      // Apply wind drift more gradually over time
      p.vx += windX * 0.5
      p.vy += windY * 0.5

      // Add slight turbulence for realism (reduced)
      p.vx += (gameRandom() - 0.5) * SMOKE_PARTICLE_TURBULENCE
      p.vy += (gameRandom() - 0.5) * SMOKE_PARTICLE_TURBULENCE

      // Fade out alpha and expand size over time (reduced expansion)
      const initialAlpha = Number.isFinite(p.initialAlpha) ? p.initialAlpha : p.alpha
      p.initialAlpha = initialAlpha
      p.alpha = Math.max(0, initialAlpha * Math.pow(1 - progress, SMOKE_PARTICLE_FADE_EXPONENT))

      // Smoke expands as it rises (reduced expansion rate)
      if (!p.originalSize || p.originalSize <= 0) {
        p.originalSize = Math.max(0.1, p.size || 8) // Fallback to a minimum safe size
      }
      p.size = p.originalSize * (1 + progress * (SMOKE_PARTICLE_GROWTH - 1))
    }
  }
}

/**
 * Updates dust particle effects
 * @param {Object} gameState - Game state object
 */
export function updateDustParticles(gameState) {
  // Same clock as generateSweepDust (simulation time). Wall-clock aging made
  // progress negative whenever simulation time led performance.now(), and
  // currentSize = size * (1 + progress * 0.5) became a negative arc radius.
  const now = getDustEffectNow(gameState)

  if (!gameState.dustParticles) return

  for (let i = gameState.dustParticles.length - 1; i >= 0; i--) {
    const p = gameState.dustParticles[i]
    const radius = computeSweepDustRadius(p, now)
    if (!(radius > 0)) {
      gameState.dustParticles.splice(i, 1)
      continue
    }

    if (p.velocity) {
      const vx = Number.isFinite(p.velocity.x) ? p.velocity.x : 0
      const vy = Number.isFinite(p.velocity.y) ? p.velocity.y : 0
      p.x += vx
      p.y += vy
    }

    const age = Math.max(0, now - p.startTime)
    const progress = Math.min(1, age / p.lifetime)
    p.alpha = 1 - progress
    p.currentSize = radius
  }
}

/**
 * Cleans up destroyed units from the game
 * @param {Array} units - Array of unit objects
 * @param {Object} gameState - Game state object
 */
export function cleanupDestroyedUnits(units, gameState) {
  const simulationNow = getSimulationTime(gameState)
  const now = simulationNow > 0 ? simulationNow : performance.now()

  for (let i = units.length - 1; i >= 0; i--) {
    if (units[i].health <= 0) {
      const unit = units[i]
      const isApache = unit.type === 'apache'

      if (!Number.isFinite(unit.destructionQueuedAt)) {
        unit.destructionQueuedAt = now
        unit.frozenDestructionDirection = Number.isFinite(unit.direction) ? unit.direction : 0
        unit.frozenDestructionTurretDirection = Number.isFinite(unit.turretDirection)
          ? unit.turretDirection
          : (Number.isFinite(unit.direction) ? unit.direction : 0)
        // Keep the Apache visible until the fall reaches the ground.
        if (!isApache && unit.type !== 'rescueHelicopter' && !unit.destructionExplosionSpawned) {
          const unitCenterX = unit.x + TILE_SIZE / 2
          const unitCenterY = unit.y + TILE_SIZE / 2
          playPositionalSound('explosion', unitCenterX, unitCenterY, unit.isNaval ? 0.65 : 0.5)

          if (unit.isNaval) {
            playPositionalSound('shipSinking', unitCenterX, unitCenterY, 0.75)
            const hull = getNavalHullDimensions(unit.type)
            const count = Math.max(1, Math.min(6, Math.ceil(hull.length / (TILE_SIZE * 2))))
            const forwardX = Math.cos(unit.frozenDestructionDirection)
            const forwardY = Math.sin(unit.frozenDestructionDirection)
            for (let explosionIndex = 0; explosionIndex < count; explosionIndex++) {
              const longitudinal = count === 1 ? 0 : (explosionIndex / (count - 1) - 0.5) * hull.length * 0.78
              const side = (explosionIndex % 2 ? 1 : -1) * hull.width * 0.18
              const explosionX = unit.x + TILE_SIZE / 2 + forwardX * longitudinal - forwardY * side
              const explosionY = unit.y + TILE_SIZE / 2 + forwardY * longitudinal + forwardX * side
              spawnDestructionExplosion(gameState, explosionX, explosionY, { scale: 1.1 + hull.length / (TILE_SIZE * 18) })
            }
          } else {
            setWorldDecal(gameState.mapGrid, gameState, unitCenterX, unitCenterY, 'crater')
            spawnDestructionExplosion(gameState, unitCenterX, unitCenterY, { scale: 1.3 })
          }
          unit.destructionExplosionSpawned = true
        }

        if (unit.isNaval && Array.isArray(gameState.shipWakes)) {
          gameState.shipWakes = gameState.shipWakes.filter(wake => wake.sourceUnitId !== unit.id)
        }
      }

      const usesAirDestructionSequence = unit.isAirUnit === true ||
        isApache || unit.type === 'f22Raptor' || unit.type === 'f35'
      const elapsed = now - unit.destructionQueuedAt
      if (isApache) {
        const startAltitude = unit.apacheDestructionInitialAltitude ??= Math.max(0, unit.altitude || 0)
        const baseDirection = unit.apacheDestructionBaseDirection ??= unit.frozenDestructionDirection ?? (unit.direction || 0)
        const rotorStartAngle = unit.apacheDestructionRotorStartAngle ??= unit.rotor?.angle || 0
        const rotorInitialSpeed = unit.apacheDestructionRotorInitialSpeed ??= Math.max(0,
          unit.rotor?.speed ?? (startAltitude > 0 ? APACHE_DESTRUCTION_DEFAULT_ROTOR_SPEED : 0))
        const progress = Math.max(0, Math.min(1, elapsed / UNIT_DESTRUCTION_FREEZE_DELAY_MS))
        const remaining = 1 - progress
        const altitudeFactor = remaining ** 2

        unit.apacheDestructionFallProgress = progress
        unit.apacheDestructionRenderDirection = baseDirection + (APACHE_DESTRUCTION_TOTAL_ROTATION_RADIANS * progress)
        unit.altitude = startAltitude * altitudeFactor
        unit.direction = unit.apacheDestructionRenderDirection
        const rotorAngleProgress = (1 - remaining ** 3) / 3
        const rotor = unit.rotor ??= { angle: 0, speed: 0, targetSpeed: 0 }
        rotor.angle = (rotorStartAngle + (rotorInitialSpeed * UNIT_DESTRUCTION_FREEZE_DELAY_MS * rotorAngleProgress)) % (Math.PI * 2)
        rotor.speed = rotorInitialSpeed * altitudeFactor
        rotor.targetSpeed = 0
        const shadow = unit.shadow ??= { offset: 0, scale: 1 }
        shadow.offset = unit.altitude * 0.18
        shadow.scale = startAltitude > 0 ? 1 - altitudeFactor * 0.35 : 1
      }
      if (usesAirDestructionSequence && elapsed < UNIT_DESTRUCTION_FREEZE_DELAY_MS) {
        unit.vx = 0
        unit.vy = 0
        continue
      }

      if ((unit.type === 'f22Raptor' || unit.type === 'f35') && unit.flightState !== 'grounded' && unit.f22State !== 'crashed') {
        // Crash progress is advanced with the same simulation clock as
        // updateF22FlightState. A wall-clock stamp never reaches the impact.
        const crashTriggered = beginF22CrashSequence(unit, now)
        if (crashTriggered) {
          unit.health = Math.max(1, unit.health)
          continue
        }
      }
      if (!unit.aiApiDestroyedRecorded && gameState.gameStarted && !gameState.mapEditMode) {
        recordDestroyed({
          killerId: unit.lastAttacker?.id,
          victimId: unit.id,
          victimKind: 'unit',
          cause: unit.destroyedCause,
          position: { x: unit.x, y: unit.y, space: 'world' },
          tick: gameState.frameCount,
          timeSeconds: gameState.gameTime
        })
        unit.aiApiDestroyedRecorded = true
      }

      // Release any wreck assignments if a recovery tank is destroyed
      if (unit.type === 'recoveryTank' && Array.isArray(gameState.unitWrecks)) {
        gameState.unitWrecks.forEach(wreck => {
          if (!wreck) return
          if (wreck.assignedTankId === unit.id || wreck.towedBy === unit.id) {
            releaseWreckAssignment(wreck)
          }
        })
      }

      if (unit.type === 'ammunitionTruck' && !unit.c5CargoDestroyed) {
        detonateAmmunitionTruck(unit, units, gameState.factories || [], gameState)
      }

      if (unit.type === 'mineLayer' && !unit.c5CargoDestroyed) {
        distributeMineLayerPayload(unit, units, gameState.buildings)
      }

      // Register a wreck so the destroyed unit leaves recoverable remnants
      if (unit.type !== 'apache' && (unit.type !== 'ammunitionTruck' || unit.c5CargoDestroyed)) {
        if (Number.isFinite(unit.frozenDestructionDirection)) {
          unit.direction = unit.frozenDestructionDirection
        }
        if (Number.isFinite(unit.frozenDestructionTurretDirection)) {
          unit.turretDirection = unit.frozenDestructionTurretDirection
        }
        registerUnitWreck(unit, gameState)
      }

      if (unit.type === 'flareTank' && !unit.c5CargoDestroyed) markFlareDestruction(unit, gameState, gameState.mapGrid)
      if (unit.type === 'tankerTruck' && !unit.c5CargoDestroyed) {
        detonateTankerTruck(unit, units, gameState.factories || [], gameState)
      }

      if (!unit.destructionExplosionSpawned) {
        const unitCenterX = unit.x + TILE_SIZE / 2
        const unitCenterY = unit.y + TILE_SIZE / 2
        setWorldDecal(gameState.mapGrid, gameState, unitCenterX, unitCenterY, 'crater')
        playPositionalSound('explosion', unitCenterX, unitCenterY, 0.5)
        spawnDestructionExplosion(gameState, unitCenterX, unitCenterY, { scale: 1.3 })
        unit.destructionExplosionSpawned = true
      }

      if (unit.owner === gameState.humanPlayer) {
        gameState.playerUnitsDestroyed++
        if (gameState.gameStarted && !gameState.mapEditMode) pushNotification(`Own ${unit.type} lost`, { ownerEvent: { state: gameState, kind: 'unitLost', source: unit, sourceKind: 'unit' } })
      } else {
        gameState.enemyUnitsDestroyed++
        if (gameState.gameStarted && !gameState.mapEditMode) relayOwnerAssetNotice(gameState, unit, 'assetLost', 'unit')
        // Play enemy unit destroyed sound when an enemy unit is killed
        playSound('enemyUnitDestroyed', 1.0, 0, true)
      }

      removeUnitFromGame(unit, i, units, gameState)
    }
  }
}

export function removeUnitFromGame(unit, index, units, state) {
  globalThis.window?.cheatSystem?.removeUnitFromTracking?.(unit.id)
  if (!unit.occupancyRemoved) removeUnitOccupancy(unit, state.occupancyMap)
  unit.destroyed = true

  if (unit.engineSound) {
    try {
      unit.engineSound.gainNode.gain.cancelScheduledValues(audioContext.currentTime)
      unit.engineSound.source.stop()
    } catch (error) {
      console.error('Error stopping engine sound:', error)
    }
    unit.engineSound = null
  }

  if (unit.type === 'apache' || unit.type === 'f35') stopApacheRotorSound(unit)

  noteCompletionTargetDestroyed(unit, 'unit')
  unregisterAutomationEntity(unit)
  units.splice(index, 1)
}

/**
 * Cleans up destroyed factories from the game
 * @param {Array} factories - Array of factory objects
 * @param {Array} mapGrid - 2D array representing the map
 * @param {Object} gameState - Game state object
 */
export function cleanupDestroyedFactories(factories, mapGrid, gameState) {
  for (let i = factories.length - 1; i >= 0; i--) {
    const factory = factories[i]

    if (factory.destroyed || factory.health <= 0) {
      if (!factory.aiApiDestroyedRecorded && gameState.gameStarted && !gameState.mapEditMode) {
        recordDestroyed({
          killerId: factory.lastAttacker?.id,
          victimId: factory.id,
          victimKind: 'factory',
          cause: factory.destroyedCause,
          position: {
            x: factory.x * TILE_SIZE + (factory.width * TILE_SIZE) / 2,
            y: factory.y * TILE_SIZE + (factory.height * TILE_SIZE) / 2,
            space: 'world'
          },
          tick: gameState.frameCount,
          timeSeconds: gameState.gameTime
        })
        factory.aiApiDestroyedRecorded = true
      }
      // Clear the factory from the map grid to unblock tiles for pathfinding
      setBuildingDebrisDecals(mapGrid, gameState, factory)
      clearFactoryFromMapGrid(factory, mapGrid)

      // Remove the factory from the factories array
      factories.splice(i, 1)

      // Trigger UI refresh for production buttons
      if (gameState) gameState.pendingButtonUpdate = true

      // Calculate explosion position for both sound and visual effects
      const explosionX = (factory.x + factory.width / 2) * TILE_SIZE
      const explosionY = (factory.y + factory.height / 2) * TILE_SIZE

      // Update statistics
      if (factory.id === gameState.humanPlayer || factory.owner === gameState.humanPlayer) {
        gameState.playerBuildingsDestroyed++
        if (gameState.gameStarted && !gameState.mapEditMode) pushNotification('Own building lost', { ownerEvent: { state: gameState, kind: 'buildingLost', source: factory, sourceKind: 'factory' } })
      } else {
        gameState.enemyBuildingsDestroyed++
        if (gameState.gameStarted && !gameState.mapEditMode) relayOwnerAssetNotice(gameState, factory, 'assetLost', 'factory')
        // Play enemy building destroyed sound when an enemy factory is destroyed
        playSound('enemyBuildingDestroyed', 1.0, 0, true)
      }

      playVisiblePositionalSound('buildingCollapse', explosionX, explosionY, 0.55, factory.owner || factory.id)

      // Add one-shot destruction animation at factory center
      spawnDestructionExplosion(gameState, explosionX, explosionY)
    }
  }
}

/**
 * Resolves unit collisions to prevent units from overlapping
 * @param {Array} units - Array of unit objects
 * @param {Array} mapGrid - 2D array representing the map
 */
export const updateUnitCollisions = logPerformance(function updateUnitCollisions(units, mapGrid) {
  resolveUnitCollisions(units, mapGrid)
}, false)

/**
 * Gets the defeat sound for a specific player based on their color
 * @param {string} playerId - The player ID (player1, player2, etc.)
 * @returns {string} - The sound event name for player defeat
 */
function getPlayerDefeatSound(playerId) {
  const playerColorMap = {
    'player1': 'playerGreenDefeated',  // Green
    'player2': 'playerRedDefeated',    // Red
    'player3': 'playerBlueDefeated',   // Blue
    'player4': 'playerYellowDefeated'  // Yellow
  }
  return playerColorMap[playerId] || 'playerRedDefeated' // Default to red
}

/**
 * Checks for game win/loss conditions
 * In multiplayer, defeated human players can continue as spectators
 * @param {Array} factories - Array of factory objects
 * @param {Object} gameState - Game state object
 * @returns {boolean} - True if game should end (for this player)
 */
export function checkGameEndConditions(factories, gameState) {
  if (gameState.gameOver) return true
  if (!gameState.buildings) return false
  // Don't check victory conditions until the game has properly started
  if (!gameState.gameStarted) return false

  const shouldCountBuilding = (building) => {
    if (!building || building.health <= 0) return false
    return building.type !== 'concreteWall'
  }

  const isOwnedByPlayer = (owner, playerId) => {
    if (owner === playerId) return true
    return playerId === 'player1' && owner === 'player'
  }

  // In multiplayer, check if the local player is already a spectator
  const isMultiplayer = gameState.multiplayerSession?.isRemote ||
    (gameState.partyStates && gameState.partyStates.some(p => !p.aiActive))

  // Track if defeat sound was already played to prevent looping
  if (!gameState._defeatSoundPlayed) {
    gameState._defeatSoundPlayed = false
  }

  // Count remaining buildings AND factories for human player (excluding concrete walls)
  const humanPlayerBuildings = gameState.buildings.filter(
    b => isOwnedByPlayer(b.owner, gameState.humanPlayer) && shouldCountBuilding(b)
  )
  const humanPlayerFactories = factories.filter(
    f => (isOwnedByPlayer(f.id, gameState.humanPlayer) || isOwnedByPlayer(f.owner, gameState.humanPlayer)) && shouldCountBuilding(f)
  )
  const totalHumanPlayerBuildings = humanPlayerBuildings.length + humanPlayerFactories.length

  // Check if human player has no buildings left
  if (totalHumanPlayerBuildings === 0 && !gameState.isSpectator) {
    recordOwnTerminalNotification(gameState, 'defeat')
    // In multiplayer, show defeat modal but allow spectator mode
    // Don't set gameOver = true immediately in multiplayer - let the modal handle it
    if (isMultiplayer) {
      // Mark player as defeated but don't end the game globally
      gameState.localPlayerDefeated = true
      gameState.gameResult = 'defeat'
      gameState.gameOverMessage = 'DEFEAT'
      gameState.losses++
      // Play battle lost sound only once
      if (!gameState._defeatSoundPlayed) {
        gameState._defeatSoundPlayed = true
        playSound('battleLost', 1.0, 0, true)
      }
      // Add to defeated players set
      if (!(gameState.defeatedPlayers instanceof Set)) {
        gameState.defeatedPlayers = new Set(gameState.defeatedPlayers || [])
      }
      gameState.defeatedPlayers.add(gameState.humanPlayer)
      return false // Don't end the game globally in multiplayer
    } else {
      // Single player - end the game
      gameState.gameOver = true
      gameState.gameResult = 'defeat'
      gameState.gameOverMessage = 'DEFEAT'
      gameState.losses++
      // Play battle lost sound only once
      if (!gameState._defeatSoundPlayed) {
        gameState._defeatSoundPlayed = true
        playSound('battleLost', 1.0, 0, true)
      }
      return true
    }
  }

  // Count remaining players (including human players in multiplayer)
  const playerCount = gameState.playerCount || 2
  const allPlayers = ['player1', 'player2', 'player3', 'player4'].slice(0, playerCount)
  const otherPlayerIds = allPlayers.filter(p => p !== gameState.humanPlayer)

  const remainingOtherPlayers = []
  const defeatedPlayers = []

  for (const playerId of otherPlayerIds) {
    const playerBuildings = gameState.buildings.filter(
      b => isOwnedByPlayer(b.owner, playerId) && shouldCountBuilding(b)
    )
    const playerFactories = factories.filter(
      f => (isOwnedByPlayer(f.id, playerId) || isOwnedByPlayer(f.owner, playerId)) && shouldCountBuilding(f)
    )
    const totalPlayerBuildings = playerBuildings.length + playerFactories.length

    if (totalPlayerBuildings > 0) {
      remainingOtherPlayers.push(playerId)
    } else {
      // Check if this player was just defeated (not already marked as defeated)
      if (!(gameState.defeatedPlayers instanceof Set)) {
        gameState.defeatedPlayers = new Set(gameState.defeatedPlayers || [])
      }
      if (!gameState.defeatedPlayers.has(playerId)) {
        defeatedPlayers.push(playerId)
        gameState.defeatedPlayers.add(playerId)
      }
    }
  }

  // Play defeat sounds for newly defeated players
  defeatedPlayers.forEach((playerId, index) => {
    setTimeout(() => {
      playSound(getPlayerDefeatSound(playerId), 1.0, 0, true)
    }, index * 500) // Stagger the defeat sounds by 500ms each
  })

  if (gameState.diplomacy?.allianceCount) {
    const survivors = totalHumanPlayerBuildings > 0
      ? [gameState.humanPlayer, ...remainingOtherPlayers]
      : remainingOtherPlayers
    if (canShareDiplomacyVictory(gameState, survivors)) {
      if (!gameState.isSpectator) recordOwnTerminalNotification(gameState, 'victory')
      gameState.diplomacy.winners = survivors
      gameState.gameOver = true
      const localVictory = !gameState.isSpectator
      gameState.gameResult = localVictory ? 'victory' : 'spectator_end'
      gameState.gameOverMessage = localVictory ? 'VICTORY - Your alliance won!' : 'GAME OVER - Alliance victory!'
      if (localVictory) {
        gameState.wins++
        playSound('battleWon', 0.8, 0, true)
      }
      return true
    }
  }

  // Check if human player has eliminated all other players (and is not a spectator)
  if (remainingOtherPlayers.length === 0 && otherPlayerIds.length > 0 && !gameState.isSpectator) {
    recordOwnTerminalNotification(gameState, 'victory')
    gameState.gameOver = true
    gameState.gameResult = 'victory'
    gameState.gameOverMessage = 'VICTORY - All enemy buildings destroyed!'
    gameState.wins++
    // Play battle won sound
    playSound('battleWon', 0.8, 0, true)
    return true
  }

  // In spectator mode, check if the game should end for everyone
  if (gameState.isSpectator) {
    // Count all remaining players
    let totalRemainingPlayers = 0
    for (const playerId of allPlayers) {
      const playerBuildings = gameState.buildings.filter(
        b => isOwnedByPlayer(b.owner, playerId) && shouldCountBuilding(b)
      )
      const playerFactories = factories.filter(
        f => (isOwnedByPlayer(f.id, playerId) || isOwnedByPlayer(f.owner, playerId)) && shouldCountBuilding(f)
      )
      if (playerBuildings.length + playerFactories.length > 0) {
        totalRemainingPlayers++
      }
    }

    // If only one player remains, that player wins
    if (totalRemainingPlayers <= 1) {
      gameState.gameOver = true
      // Find the winner
      const winner = allPlayers.find(playerId => {
        const playerBuildings = gameState.buildings.filter(
          b => isOwnedByPlayer(b.owner, playerId) && shouldCountBuilding(b)
        )
        const playerFactories = factories.filter(
          f => (isOwnedByPlayer(f.id, playerId) || isOwnedByPlayer(f.owner, playerId)) && shouldCountBuilding(f)
        )
        return playerBuildings.length + playerFactories.length > 0
      })
      gameState.gameResult = 'spectator_end'
      gameState.gameOverMessage = winner
        ? `GAME OVER - ${winner.replace('player', 'Player ')} wins!`
        : 'GAME OVER - No survivors!'
      return true
    }
  }

  return false
}

/**
 * Updates game time
 * @param {Object} gameState - Game state object
 * @param {number} delta - Time delta in milliseconds
 */
export function updateGameTime(gameState, delta) {
  gameState.gameTime += delta / 1000
}

/**
 * Handles right-click deselection
 * @param {Object} gameState - Game state object
 * @param {Array} units - Array of unit objects
 */
export function handleRightClickDeselect(gameState, units) {
  if (gameState.rightClick && !gameState.isRightDragging) {
    units.forEach(unit => { unit.selected = false })
    gameState.rightClick = false // reset flag after processing
  }
}

/**
 * Keeps the camera centered on a followed unit if set.
 * Automatically clears follow mode when the unit is deselected or destroyed.
 * @param {Object} gameState - Game state object
 * @param {Array} units - Array of unit objects
 * @param {Array} mapGrid - 2D array representing the map
 */
function localPartyUnit(unit, owner) {
  return Boolean(unit) && (unit.owner === owner || (owner === 'player1' && unit.owner === 'player'))
}

function firstSelectedLocalUnit(units, owner) {
  if (!units) return null
  for (let i = 0; i < units.length; i++) {
    const unit = units[i]
    if (!unit || !unit.selected || unit.health <= 0 || unit.isBuilding) continue
    if (localPartyUnit(unit, owner)) return unit
  }
  return null
}

function manualCameraActive(state) {
  const keys = state.keyScroll
  const pad = state.gamepadScroll
  return Boolean(
    state.isRightDragging ||
    (keys && (keys.left || keys.right || keys.up || keys.down)) ||
    (pad && (pad.x !== 0 || pad.y !== 0))
  )
}

function applyCoopCamera(state, units, mapGrid) {
  const owner = state.humanPlayer || 'player1'
  const slot = state.coopRemoteByOwner && state.coopRemoteByOwner[owner]
  const p2 = slot && slot.unit && slot.unit.health > 0 && slot.unit.id === slot.unitId ? slot.unit : null
  if (!p2 || !mapGrid || !mapGrid.length || !mapGrid[0]) return false
  if (manualCameraActive(state)) {
    state.coopCameraHold = true
    return true
  }
  const p1 = firstSelectedLocalUnit(units, owner)
  if (!p1 || p1 === p2) return false
  const canvas = typeof document !== 'undefined' ? document.getElementById('gameCanvas') : null
  if (!canvas) return false
  const { width: viewportWidth, height: viewportHeight } = getCanvasLogicalSize(canvas)
  if (!viewportWidth || !viewportHeight) return false
  const focus = computeCoopCameraFocus({
    p1: { x: p1.x + TILE_SIZE / 2, y: p1.y + TILE_SIZE / 2 },
    p2: { x: p2.x + TILE_SIZE / 2, y: p2.y + TILE_SIZE / 2 },
    viewportWidth,
    viewportHeight,
    previousMode: state.coopCameraMode === 'both' ? 'both' : 'p1'
  })
  state.coopCameraMode = focus.mode
  state.coopCameraHold = false
  const maxScrollX = Math.max(0, mapGrid[0].length * TILE_SIZE - viewportWidth)
  const maxScrollY = Math.max(0, mapGrid.length * TILE_SIZE - viewportHeight)
  const target = coopFocusToScroll(focus.focusX, focus.focusY, viewportWidth, viewportHeight, maxScrollX, maxScrollY)
  if (state.smoothScroll) {
    state.smoothScroll.targetX = target.x
    state.smoothScroll.targetY = target.y
    state.smoothScroll.active = true
  }
  state.dragVelocity.x = 0
  state.dragVelocity.y = 0
  return true
}

export function updateCameraFollow(gameState, units, mapGrid) {
  if (applyCoopCamera(gameState, units, mapGrid)) return
  if (!gameState.cameraFollowUnitId) return

  const followUnit = units.find(u => u.id === gameState.cameraFollowUnitId)
  if (!followUnit || !followUnit.selected) {
    gameState.cameraFollowUnitId = null
    return
  }

  const gameCanvas = document.getElementById('gameCanvas')
  if (!gameCanvas) return
  const { width: logicalWidth, height: logicalHeight } = getCanvasLogicalSize(gameCanvas)

  const maxScrollX = mapGrid[0].length * TILE_SIZE - logicalWidth
  const maxScrollY = mapGrid.length * TILE_SIZE - logicalHeight

  gameState.scrollOffset.x = Math.max(0, Math.min(followUnit.x - logicalWidth / 2, maxScrollX))
  gameState.scrollOffset.y = Math.max(0, Math.min(followUnit.y - logicalHeight / 2, maxScrollY))
  gameState.dragVelocity = { x: 0, y: 0 }
  gameState.keyboardCameraX = false
  gameState.keyboardCameraY = false
}
