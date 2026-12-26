import { prepareCityBuildings } from '../../src/game/cityBuildings.js'
/**
 * Unit tests for bullet/projectile system
 *
 * Tests bullet creation, movement, trajectory, collision detection
 * with units and buildings, and explosion radius damage.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import '../setup.js'
import { updateBullets, fireBullet } from '../../src/game/bulletSystem.js'
import {
  checkUnitCollision,
  checkBuildingCollision,
  checkFactoryCollision,
  checkWreckCollision
} from '../../src/game/bulletCollision.js'
import { TILE_SIZE, BULLET_DAMAGES } from '../../src/config.js'

vi.mock('../../src/logic.js', () => ({
  triggerExplosion: vi.fn()
}))

vi.mock('../../src/sound.js', async(importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    playSound: vi.fn(),
    playPositionalSound: vi.fn()
  }
})

vi.mock('../../src/utils.js', () => ({
  awardExperience: vi.fn(),
  updateUnitSpeedModifier: vi.fn(),
  getUnitCost: vi.fn(() => 0)
}))

vi.mock('../../src/game/hitZoneCalculator.js', () => ({
  calculateHitZoneDamageMultiplier: vi.fn(() => ({ multiplier: 1, isRearHit: false }))
}))

vi.mock('../../src/game/soundCooldownManager.js', () => ({
  canPlayCriticalDamageSound: vi.fn(() => false),
  recordCriticalDamageSoundPlayed: vi.fn()
}))

vi.mock('../../src/buildings.js', () => ({
  markBuildingForRepairPause: vi.fn()
}))

vi.mock('../../src/performanceUtils.js', () => ({
  logPerformance: (fn) => fn
}))

vi.mock('../../src/units.js', () => ({
  removeUnitOccupancy: vi.fn()
}))

vi.mock('../../src/game/attackNotifications.js', () => ({
  handleAttackNotification: vi.fn()
}))

vi.mock('../../src/utils/smokeUtils.js', () => ({
  emitSmokeParticles: vi.fn()
}))

vi.mock('../../src/rendering/rocketTankImageRenderer.js', () => ({
  getRocketSpawnPoint: vi.fn(() => ({ x: 10, y: 12 }))
}))

vi.mock('../../src/rendering/apacheImageRenderer.js', () => ({
  getApacheRocketSpawnPoints: vi.fn(() => ({ left: { x: 14, y: 18 } }))
}))

vi.mock('../../src/network/gameCommandSync.js', () => ({
  broadcastBuildingDamage: vi.fn()
}))

vi.mock('../../src/game/unitWreckManager.js', () => ({
  applyDamageToWreck: vi.fn()
}))

vi.mock('../../src/ai/enemyStrategies.js', () => ({
  handleAICrewLossEvent: vi.fn()
}))

vi.mock('../../src/game/tileDecals.js', async(importOriginal) => ({
  ...await importOriginal(),
  setWorldDecal: vi.fn()
}))

vi.mock('../../src/utils/gameRandom.js', () => ({
  gameRandom: vi.fn(() => 0)
}))

import { triggerExplosion } from '../../src/logic.js'
import { playPositionalSound, playSound } from '../../src/sound.js'
import { updateUnitSpeedModifier } from '../../src/utils.js'
import { emitSmokeParticles } from '../../src/utils/smokeUtils.js'
import { getRocketSpawnPoint } from '../../src/rendering/rocketTankImageRenderer.js'
import { getApacheRocketSpawnPoints } from '../../src/rendering/apacheImageRenderer.js'
import { broadcastBuildingDamage } from '../../src/network/gameCommandSync.js'
import { applyDamageToWreck } from '../../src/game/unitWreckManager.js'
import { markBuildingForRepairPause } from '../../src/buildings.js'
import { canPlayCriticalDamageSound, recordCriticalDamageSoundPlayed } from '../../src/game/soundCooldownManager.js'
import { handleAICrewLossEvent } from '../../src/ai/enemyStrategies.js'
import { gameRandom } from '../../src/utils/gameRandom.js'
import { calculateHitZoneDamageMultiplier } from '../../src/game/hitZoneCalculator.js'
import { setWorldDecal } from '../../src/game/tileDecals.js'

// Mock performance.now for consistent timing
vi.stubGlobal('performance', {
  now: vi.fn(() => Date.now())
})

/**
 * Creates a mock bullet
 * @param {Object} options - Bullet options
 * @returns {Object} - Mock bullet
 */
function createMockBullet(options = {}) {
  return {
    id: options.id ?? Date.now(),
    x: options.x ?? 100,
    y: options.y ?? 100,
    vx: options.vx ?? 5,
    vy: options.vy ?? 0,
    speed: options.speed ?? 12,
    baseDamage: options.baseDamage ?? 25,
    active: options.active ?? true,
    shooter: options.shooter ?? { id: 'shooter-1', owner: 'player', type: 'tank_v1' },
    homing: options.homing ?? false,
    target: options.target ?? null,
    targetPosition: options.targetPosition ?? null,
    projectileType: options.projectileType || 'bullet',
    startTime: options.startTime ?? Date.now(),
    explosionRadius: options.explosionRadius ?? undefined,
    ...options
  }
}

/**
 * Creates a mock unit
 * @param {Object} options - Unit options
 * @returns {Object} - Mock unit
 */
function createMockUnit(options = {}) {
  const tileX = options.tileX ?? 5
  const tileY = options.tileY ?? 5

  return {
    id: options.id || `unit-${Date.now()}`,
    type: options.type || 'tank_v1',
    owner: options.owner || 'enemy',
    x: options.x ?? tileX * TILE_SIZE,
    y: options.y ?? tileY * TILE_SIZE,
    tileX,
    tileY,
    health: options.health ?? 100,
    maxHealth: options.maxHealth ?? 100,
    isAirUnit: options.isAirUnit ?? false,
    altitude: options.altitude ?? 0,
    armor: options.armor,
    crew: options.crew,
    speed: options.speed,
    direction: options.direction,
    dodgeChance: options.dodgeChance,
    flightState: options.flightState,
    width: options.width,
    height: options.height,
    ...options
  }
}

/**
 * Creates a mock building
 * @param {Object} options - Building options
 * @returns {Object} - Mock building
 */
function createMockBuilding(options = {}) {
  return {
    id: options.id || `building-${Date.now()}`,
    type: options.type || 'powerPlant',
    owner: options.owner || 'enemy',
    x: options.x ?? 10,
    y: options.y ?? 10,
    width: options.width ?? 2,
    height: options.height ?? 2,
    health: options.health ?? 500,
    maxHealth: options.maxHealth ?? 500
  }
}

/**
 * Creates a mock factory
 * @param {Object} options - Factory options
 * @returns {Object} - Mock factory
 */
function createMockFactory(options = {}) {
  return {
    id: options.id || 'enemy',
    type: options.type || 'constructionYard',
    owner: options.owner || 'enemy',
    x: options.x ?? 15,
    y: options.y ?? 15,
    width: options.width ?? 3,
    height: options.height ?? 3,
    health: options.health ?? 1000,
    maxHealth: options.maxHealth ?? 1000,
    destroyed: options.destroyed ?? false
  }
}

/**
 * Creates a mock wreck
 * @param {Object} options - Wreck options
 * @returns {Object} - Mock wreck
 */
function createMockWreck(options = {}) {
  return {
    id: options.id || `wreck-${Date.now()}`,
    x: options.x ?? 200,
    y: options.y ?? 200,
    health: options.health ?? 50,
    maxHealth: options.maxHealth ?? 100
  }
}

describe('Bullet System', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    globalThis.window.cheatSystem = undefined
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('Bullet Creation', () => {
    it('[U00699] should create bullet with correct properties', () => {
      const bullet = createMockBullet({
        x: 100,
        y: 100,
        speed: 12,
        baseDamage: 25
      })

      expect(bullet.x).toBe(100)
      expect(bullet.y).toBe(100)
      expect(bullet.speed).toBe(12)
      expect(bullet.baseDamage).toBe(25)
      expect(bullet.active).toBe(true)
    })

    it('[U00700] should have shooter reference', () => {
      const shooter = { id: 'tank-1', owner: 'player', type: 'tank_v1' }
      const bullet = createMockBullet({ shooter })

      expect(bullet.shooter).toBe(shooter)
    })

    it('[U00701] should support homing property', () => {
      const bullet = createMockBullet({ homing: true })

      expect(bullet.homing).toBe(true)
    })

    it('[U00702] should support target reference', () => {
      const target = createMockUnit({ owner: 'enemy' })
      const bullet = createMockBullet({ target })

      expect(bullet.target).toBe(target)
    })

    it('[U00703] should support target position', () => {
      const targetPosition = { x: 500, y: 300 }
      const bullet = createMockBullet({ targetPosition })

      expect(bullet.targetPosition.x).toBe(500)
      expect(bullet.targetPosition.y).toBe(300)
    })

    it('[U00704] should support different projectile types', () => {
      const regularBullet = createMockBullet({ projectileType: 'bullet' })
      const rocketBullet = createMockBullet({ projectileType: 'rocket' })
      const artilleryBullet = createMockBullet({ projectileType: 'artillery' })

      expect(regularBullet.projectileType).toBe('bullet')
      expect(rocketBullet.projectileType).toBe('rocket')
      expect(artilleryBullet.projectileType).toBe('artillery')
    })

    it('[U00705] should support explosion radius for rockets', () => {
      const rocket = createMockBullet({
        projectileType: 'rocket',
        explosionRadius: TILE_SIZE * 1.5
      })

      expect(rocket.explosionRadius).toBe(TILE_SIZE * 1.5)
    })
  })

  describe('Air-to-air rocket damage', () => {
    it('[U00706] applies direct F22 rocket damage using the airborne target visual center', () => {
      const target = createMockUnit({
        id: 'apache-1',
        type: 'apache',
        x: 160,
        y: 160,
        health: 40,
        altitude: 80,
        flightState: 'airborne'
      })
      const impactX = target.x + TILE_SIZE / 2
      const impactY = target.y + TILE_SIZE / 2 - (target.altitude * 0.4)
      const bullet = createMockBullet({
        originType: 'apacheRocket',
        projectileType: 'rocket',
        shooter: { id: 'f22-1', owner: 'player', type: 'f22Raptor' },
        targetPosition: { x: impactX, y: impactY },
        apacheTargetId: target.id,
        x: impactX,
        y: impactY,
        vx: 0,
        vy: 0,
        baseDamage: 25,
        creationTime: 900,
        startTime: 900,
        skipCollisionChecks: true,
        f22Rocket: true
      })
      const bullets = [bullet]
      const gameState = {
        simulationTime: 1000,
        frameCount: 0,
        gameStarted: false,
        mapEditMode: false,
        humanPlayer: 'player',
        smokeParticles: []
      }
      const mapGrid = Array.from({ length: 20 }, () => Array.from({ length: 20 }, () => ({ type: 'land' })))

      updateBullets(bullets, [target], [], gameState, mapGrid)

      expect(target.health).toBeLessThan(40)
      expect(bullets).toHaveLength(0)
      expect(playPositionalSound).toHaveBeenCalledWith('explosion', impactX, impactY, 0.7)
    })
  })

  describe('Bullet Movement', () => {
    it('[U00707] should have velocity components', () => {
      const bullet = createMockBullet({ vx: 10, vy: 5 })

      expect(bullet.vx).toBe(10)
      expect(bullet.vy).toBe(5)
    })

    it('[U00708] should update position based on velocity', () => {
      const bullet = createMockBullet({ x: 100, y: 100, vx: 10, vy: 5 })

      // Simulate one frame of movement
      bullet.x += bullet.vx
      bullet.y += bullet.vy

      expect(bullet.x).toBe(110)
      expect(bullet.y).toBe(105)
    })

    it('[U00709] should calculate correct angle for velocity', () => {
      // Bullet moving east (angle = 0)
      const bulletEast = createMockBullet({ vx: 10, vy: 0 })
      const angleEast = Math.atan2(bulletEast.vy, bulletEast.vx)
      expect(angleEast).toBeCloseTo(0)

      // Bullet moving south (angle = PI/2)
      const bulletSouth = createMockBullet({ vx: 0, vy: 10 })
      const angleSouth = Math.atan2(bulletSouth.vy, bulletSouth.vx)
      expect(angleSouth).toBeCloseTo(Math.PI / 2)

      // Bullet moving diagonal (angle = PI/4)
      const bulletDiag = createMockBullet({ vx: 10, vy: 10 })
      const angleDiag = Math.atan2(bulletDiag.vy, bulletDiag.vx)
      expect(angleDiag).toBeCloseTo(Math.PI / 4)
    })

    it('[U00710] should track start time', () => {
      const startTime = 1000
      const bullet = createMockBullet({ startTime })

      expect(bullet.startTime).toBe(1000)
    })
  })

  describe('Unit Collision Detection', () => {
    it('[U00711] should detect collision when bullet hits unit', () => {
      const unit = createMockUnit({ tileX: 5, tileY: 5, owner: 'enemy' })
      const unitCenterX = unit.x + TILE_SIZE / 2
      const unitCenterY = unit.y + TILE_SIZE / 2

      const bullet = createMockBullet({
        x: unitCenterX + 5, // Close to center
        y: unitCenterY
      })

      const collides = checkUnitCollision(bullet, unit)

      expect(collides).toBe(true)
    })

    it('[U00712] should not detect collision when bullet misses unit', () => {
      const unit = createMockUnit({ tileX: 5, tileY: 5, owner: 'enemy' })
      const bullet = createMockBullet({
        x: unit.x + TILE_SIZE * 5, // Far from unit
        y: unit.y
      })

      const collides = checkUnitCollision(bullet, unit)

      expect(collides).toBe(false)
    })

    it('[U00713] should not collide with dead units', () => {
      const unit = createMockUnit({ health: 0, owner: 'enemy' })
      const bullet = createMockBullet({
        x: unit.x + TILE_SIZE / 2,
        y: unit.y + TILE_SIZE / 2
      })

      const collides = checkUnitCollision(bullet, unit)

      expect(collides).toBe(false)
    })

    it('[U00714] should not collide with friendly units', () => {
      const friendlyUnit = createMockUnit({ owner: 'player' })
      const shooter = { id: 'tank-1', owner: 'player', type: 'tank_v1' }
      const bullet = createMockBullet({
        x: friendlyUnit.x + TILE_SIZE / 2,
        y: friendlyUnit.y + TILE_SIZE / 2,
        shooter
      })

      const collides = checkUnitCollision(bullet, friendlyUnit)

      expect(collides).toBe(false)
    })

    it('[U00715] should handle null bullet', () => {
      const unit = createMockUnit()

      const collides = checkUnitCollision(null, unit)

      expect(collides).toBe(false)
    })

    it('[U00716] should handle null unit', () => {
      const bullet = createMockBullet()

      const collides = checkUnitCollision(bullet, null)

      expect(collides).toBe(false)
    })

    it('[U00717] should adjust collision for Apache altitude', () => {
      const apache = createMockUnit({
        type: 'apache',
        isAirUnit: true,
        altitude: TILE_SIZE * 2,
        owner: 'enemy'
      })

      // Bullet at visual position (adjusted for altitude)
      const visualY = apache.y + TILE_SIZE / 2 - (apache.altitude * 0.4)
      const bullet = createMockBullet({
        x: apache.x + TILE_SIZE / 2,
        y: visualY
      })

      const collides = checkUnitCollision(bullet, apache)

      expect(collides).toBe(true)
    })
  })

  describe('Building Collision Detection', () => {
    it('[U07248] lets projectiles pass through built streets', () => {
      const street = createMockBuilding({ type: 'street', x: 10, y: 10, width: 1, height: 1, owner: 'enemy' })
      const bullet = createMockBullet({ x: 10 * TILE_SIZE + 16, y: 10 * TILE_SIZE + 16 })
      expect(checkBuildingCollision(bullet, street)).toBe(false)
    })

    it('[U00718] should detect collision when bullet hits building', () => {
      const building = createMockBuilding({ x: 10, y: 10, width: 2, height: 2, owner: 'enemy' })
      const buildingCenterX = building.x * TILE_SIZE + (building.width * TILE_SIZE) / 2
      const buildingCenterY = building.y * TILE_SIZE + (building.height * TILE_SIZE) / 2

      const bullet = createMockBullet({
        x: buildingCenterX,
        y: buildingCenterY
      })

      const collides = checkBuildingCollision(bullet, building)

      expect(collides).toBe(true)
    })

    it('[U00719] should not detect collision when bullet misses building', () => {
      const building = createMockBuilding({ x: 10, y: 10, owner: 'enemy' })
      const bullet = createMockBullet({
        x: 0, // Far from building
        y: 0
      })

      const collides = checkBuildingCollision(bullet, building)

      expect(collides).toBe(false)
    })

    it('[U00720] should not collide with dead buildings', () => {
      const building = createMockBuilding({ health: 0, owner: 'enemy' })
      const bullet = createMockBullet({
        x: building.x * TILE_SIZE + TILE_SIZE,
        y: building.y * TILE_SIZE + TILE_SIZE
      })

      const collides = checkBuildingCollision(bullet, building)

      expect(collides).toBe(false)
    })

    it('[U00721] should not collide with friendly buildings', () => {
      const friendlyBuilding = createMockBuilding({ owner: 'player' })
      const shooter = { id: 'tank-1', owner: 'player', type: 'tank_v1' }
      const bullet = createMockBullet({
        x: friendlyBuilding.x * TILE_SIZE + TILE_SIZE,
        y: friendlyBuilding.y * TILE_SIZE + TILE_SIZE,
        shooter
      })

      const collides = checkBuildingCollision(bullet, friendlyBuilding)

      expect(collides).toBe(false)
    })

    it('[U00722] should handle building bounds correctly', () => {
      const building = createMockBuilding({ x: 5, y: 5, width: 3, height: 2, owner: 'enemy' })

      // Test edge of building
      const bulletAtEdge = createMockBullet({
        x: building.x * TILE_SIZE + 1,
        y: building.y * TILE_SIZE + 1
      })

      expect(checkBuildingCollision(bulletAtEdge, building)).toBe(true)
    })
  })

  describe('Factory Collision Detection', () => {
    it('[U00723] should detect collision when bullet hits factory', () => {
      const factory = createMockFactory({ x: 15, y: 15, width: 3, height: 3 })
      const factoryCenterX = factory.x * TILE_SIZE + (factory.width * TILE_SIZE) / 2
      const factoryCenterY = factory.y * TILE_SIZE + (factory.height * TILE_SIZE) / 2

      const bullet = createMockBullet({
        x: factoryCenterX,
        y: factoryCenterY
      })

      const collides = checkFactoryCollision(bullet, factory)

      expect(collides).toBe(true)
    })

    it('[U00724] should not detect collision when bullet misses factory', () => {
      const factory = createMockFactory({ x: 15, y: 15 })
      const bullet = createMockBullet({
        x: 0,
        y: 0
      })

      const collides = checkFactoryCollision(bullet, factory)

      expect(collides).toBe(false)
    })

    it('[U00725] should not collide with destroyed factory', () => {
      const factory = createMockFactory({ destroyed: true })
      const bullet = createMockBullet({
        x: factory.x * TILE_SIZE + TILE_SIZE,
        y: factory.y * TILE_SIZE + TILE_SIZE
      })

      const collides = checkFactoryCollision(bullet, factory)

      expect(collides).toBe(false)
    })

    it('[U00726] should not collide with friendly factory', () => {
      const friendlyFactory = createMockFactory({ id: 'player' })
      const shooter = { id: 'tank-1', owner: 'player', type: 'tank_v1' }
      const bullet = createMockBullet({
        x: friendlyFactory.x * TILE_SIZE + TILE_SIZE,
        y: friendlyFactory.y * TILE_SIZE + TILE_SIZE,
        shooter
      })

      const collides = checkFactoryCollision(bullet, friendlyFactory)

      expect(collides).toBe(false)
    })
  })

  describe('Wreck Collision Detection', () => {
    it('[U00727] should detect collision when bullet hits wreck', () => {
      const wreck = createMockWreck({ x: 200, y: 200, health: 50 })
      const bullet = createMockBullet({
        x: wreck.x + TILE_SIZE / 2 + 5,
        y: wreck.y + TILE_SIZE / 2
      })

      const collides = checkWreckCollision(bullet, wreck)

      expect(collides).toBe(true)
    })

    it('[U00728] should not detect collision when bullet misses wreck', () => {
      const wreck = createMockWreck({ x: 200, y: 200 })
      const bullet = createMockBullet({
        x: 0,
        y: 0
      })

      const collides = checkWreckCollision(bullet, wreck)

      expect(collides).toBe(false)
    })

    it('[U00729] should not collide with destroyed wrecks', () => {
      const wreck = createMockWreck({ health: 0 })
      const bullet = createMockBullet({
        x: wreck.x + TILE_SIZE / 2,
        y: wreck.y + TILE_SIZE / 2
      })

      const collides = checkWreckCollision(bullet, wreck)

      expect(collides).toBe(false)
    })

    it('[U00730] should handle null wreck', () => {
      const bullet = createMockBullet()

      const collides = checkWreckCollision(bullet, null)

      expect(collides).toBe(false)
    })
  })

  describe('Damage Calculation', () => {
    it('[U00731] should have different base damages for unit types', () => {
      expect(BULLET_DAMAGES).toBeDefined()
    })

    it('[U00732] should apply base damage', () => {
      const bullet = createMockBullet({ baseDamage: 25 })
      const target = createMockUnit({ health: 100 })

      target.health -= bullet.baseDamage

      expect(target.health).toBe(75)
    })

    it('[U00733] should apply damage multiplier', () => {
      const baseDamage = 20
      const multiplier = 0.8 + Math.random() * 0.4 // 0.8 to 1.2

      const actualDamage = Math.round(baseDamage * multiplier)

      expect(actualDamage).toBeGreaterThanOrEqual(16)
      expect(actualDamage).toBeLessThanOrEqual(24)
    })

    it('[U00734] should calculate rocket damage multiplier for buildings', () => {
      const baseDamage = 20
      const rocketBuildingMultiplier = 2

      const actualDamage = baseDamage * rocketBuildingMultiplier

      expect(actualDamage).toBe(40)
    })

    it('[U00735] should apply armor reduction', () => {
      const baseDamage = 20
      const armor = 2 // 50% damage reduction

      const reducedDamage = Math.max(1, Math.round(baseDamage / armor))

      expect(reducedDamage).toBe(10)
    })

    it('[U00736] should ensure minimum 1 damage with armor', () => {
      const baseDamage = 1
      const armor = 10

      const reducedDamage = Math.max(1, Math.round(baseDamage / armor))

      expect(reducedDamage).toBe(1)
    })
  })

  describe('Explosion Radius', () => {
    it('[U00737] should have explosion radius for rockets', () => {
      const rocket = createMockBullet({
        projectileType: 'rocket',
        explosionRadius: TILE_SIZE * 1.5
      })

      expect(rocket.explosionRadius).toBe(TILE_SIZE * 1.5)
    })

    it('[U00738] should calculate distance from explosion center', () => {
      const explosionX = 200
      const explosionY = 200
      const explosionRadius = TILE_SIZE * 2

      const unit = createMockUnit({ tileX: 6, tileY: 6 })
      const unitCenterX = unit.x + TILE_SIZE / 2
      const unitCenterY = unit.y + TILE_SIZE / 2

      const distance = Math.hypot(unitCenterX - explosionX, unitCenterY - explosionY)
      const withinRadius = distance <= explosionRadius

      expect(typeof withinRadius).toBe('boolean')
    })

    it('[U00739] should apply falloff damage based on distance', () => {
      const baseDamage = 50
      const explosionRadius = 100
      const distance = 50

      // Linear falloff: damage decreases with distance
      const damagePercent = Math.max(0, 1 - distance / explosionRadius)
      const actualDamage = Math.round(baseDamage * damagePercent)

      expect(actualDamage).toBe(25)
    })

    it('[U00740] should deal zero damage outside radius', () => {
      const baseDamage = 50
      const explosionRadius = 100
      const distance = 150 // Outside radius

      const damagePercent = Math.max(0, 1 - distance / explosionRadius)
      const actualDamage = Math.round(baseDamage * damagePercent)

      expect(actualDamage).toBe(0)
    })
  })

  describe('Projectile Types', () => {
    describe('Standard Bullets', () => {
      it('[U00741] should not be homing', () => {
        const bullet = createMockBullet({ projectileType: 'bullet', homing: false })

        expect(bullet.homing).toBe(false)
      })

      it('[U00742] should travel in straight line', () => {
        const bullet = createMockBullet({ x: 100, y: 100, vx: 10, vy: 0 })

        // After 5 frames
        for (let i = 0; i < 5; i++) {
          bullet.x += bullet.vx
          bullet.y += bullet.vy
        }

        expect(bullet.x).toBe(150)
        expect(bullet.y).toBe(100) // No vertical movement
      })
    })

    describe('Homing Rockets', () => {
      it('[U00743] should be homing', () => {
        const rocket = createMockBullet({ projectileType: 'rocket', homing: true })

        expect(rocket.homing).toBe(true)
      })

      it('[U00744] should have target', () => {
        const target = createMockUnit({ owner: 'enemy' })
        const rocket = createMockBullet({
          projectileType: 'rocket',
          homing: true,
          target
        })

        expect(rocket.target).toBe(target)
      })

      it('[U00745] should adjust velocity towards target', () => {
        const target = createMockUnit({ tileX: 10, tileY: 10, owner: 'enemy' })
        const rocket = createMockBullet({
          x: 100,
          y: 100,
          projectileType: 'rocket',
          homing: true,
          target
        })

        const targetCenterX = target.x + TILE_SIZE / 2
        const targetCenterY = target.y + TILE_SIZE / 2

        const dx = targetCenterX - rocket.x
        const dy = targetCenterY - rocket.y
        const distance = Math.hypot(dx, dy)

        if (distance > 10) {
          rocket.vx = (dx / distance) * rocket.speed
          rocket.vy = (dy / distance) * rocket.speed
        }

        // Velocity should point towards target
        const velocityAngle = Math.atan2(rocket.vy, rocket.vx)
        const targetAngle = Math.atan2(dy, dx)

        expect(velocityAngle).toBeCloseTo(targetAngle, 1)
      })
    })

    describe('Ballistic Projectiles', () => {
      it('[U00746] should support ballistic arc', () => {
        const rocket = createMockBullet({
          projectileType: 'rocket',
          arcHeight: 100,
          startX: 100,
          startY: 200
        })

        rocket.ballistic = true
        rocket.arcHeight = 100 // Set arc height for ballistic rockets

        expect(rocket.ballistic).toBe(true)
        expect(rocket.arcHeight).toBe(100)
      })
    })

    describe('Artillery Shells', () => {
      it('[U00747] should support parabolic trajectory', () => {
        const artillery = createMockBullet({
          projectileType: 'artillery',
          startX: 100,
          startY: 100,
          dx: 200,
          dy: 0,
          flightDuration: 2000
        })

        artillery.parabolic = true
        artillery.arcHeight = 150 // Set arc height for parabolic trajectory

        expect(artillery.parabolic).toBe(true)
        expect(artillery.arcHeight).toBe(150)
      })

      it('[U00748] should calculate position along parabolic arc', () => {
        const startX = 100
        const startY = 100
        const dx = 200
        const dy = 0
        const arcHeight = 100
        const progress = 0.5 // Halfway through flight

        const x = startX + dx * progress
        const y = startY + dy * progress - arcHeight * Math.sin(Math.PI * progress)

        expect(x).toBe(200) // Midpoint horizontally
        expect(y).toBeCloseTo(0) // At peak of arc (100 - 100)
      })
    })
  })

  describe('Bullet Lifetime', () => {
    it('[U00749] should track active state', () => {
      const bullet = createMockBullet({ active: true })

      expect(bullet.active).toBe(true)

      bullet.active = false
      expect(bullet.active).toBe(false)
    })

    it('[U00750] should have start time for timeout calculation', () => {
      const startTime = 5000
      const bullet = createMockBullet({ startTime })

      expect(bullet.startTime).toBe(5000)
    })

    it('[U00751] should expire after max flight time', () => {
      const maxFlightTime = 3000
      const startTime = 1000
      const currentTime = 5000

      const flightTime = currentTime - startTime
      const expired = flightTime >= maxFlightTime

      expect(expired).toBe(true)
    })

    it('[U00752] should detect out of bounds bullets', () => {
      const mapWidth = 100 * TILE_SIZE
      const mapHeight = 100 * TILE_SIZE

      const outOfBoundsBullet = createMockBullet({
        x: -200,
        y: 100
      })

      const isOutOfBounds =
        outOfBoundsBullet.x < -100 ||
        outOfBoundsBullet.x > mapWidth + 100 ||
        outOfBoundsBullet.y < -100 ||
        outOfBoundsBullet.y > mapHeight + 100

      expect(isOutOfBounds).toBe(true)
    })
  })

  describe('Trail Effects', () => {
    it('[U00753] should support trail array', () => {
      const rocket = createMockBullet({ projectileType: 'rocket' })
      rocket.trail = []

      rocket.trail.push({ x: 100, y: 100, time: 1000 })
      rocket.trail.push({ x: 110, y: 105, time: 1016 })
      rocket.trail.push({ x: 120, y: 110, time: 1032 })

      expect(rocket.trail.length).toBe(3)
    })

    it('[U00754] should filter old trail points', () => {
      const rocket = createMockBullet({ projectileType: 'rocket' })
      const now = 2000
      const maxTrailAge = 300

      rocket.trail = [
        { x: 100, y: 100, time: 1500 }, // 500ms old - should be removed
        { x: 110, y: 105, time: 1800 }, // 200ms old - should be kept
        { x: 120, y: 110, time: 1900 }  // 100ms old - should be kept
      ]

      rocket.trail = rocket.trail.filter(p => now - p.time < maxTrailAge)

      expect(rocket.trail.length).toBe(2)
    })
  })

  describe('updateBullets', () => {
    const mapGrid = Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => 0))

    function createGameState(overrides = {}) {
      return {
        speedMultiplier: 1,
        humanPlayer: 'player',
        occupancyMap: [],
        unitWrecks: [],
        buildings: [],
        simulationTime: 0,
        ...overrides
      }
    }

    it('[U00755] direct projectiles hit neutral city footprints without adding auto-target buildings', () => {
      const map = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => ({ type: 'land' })))
      const group = { width: 1, height: 1, tagSet: new Set(['city']) }
      const [city] = prepareCityBuildings(map, { width: 8, height: 8, cells: Array.from({ length: 64 }, (_, index) => index === 18 ? { group, anchorX: 2, anchorY: 2 } : null) })
      const state = createGameState({ simulationTime: 1000 })
      const bullets = [createMockBullet({ x: 80, y: 80, vx: 0, vy: 0, baseDamage: 10000, startTime: 999 })]
      updateBullets(bullets, [], [], state, map)
      expect(city.health).toBe(0)
      expect(bullets).toHaveLength(0)
      expect(state.buildings).toHaveLength(0)
      expect(map[2][2].decal.tag).toBe('debris')
    })

    it('[U00756] removes inactive bullets from the array', () => {
      const bullets = [createMockBullet({ active: false })]
      updateBullets(bullets, [], [], createGameState(), mapGrid)
      expect(bullets).toHaveLength(0)
    })

    it('[U00757] sets effective speed based on the game speed multiplier', () => {
      const bullet = createMockBullet({ speed: 10, vx: 0, vy: 0 })
      const bullets = [bullet]
      updateBullets(bullets, [], [], createGameState({ speedMultiplier: 2 }), mapGrid)
      expect(bullet.effectiveSpeed).toBe(10)
    })

    it('[U00758] detonates parabolic projectiles when their flight completes', () => {
      const bullet = createMockBullet({
        parabolic: true,
        startTime: 1,
        flightDuration: 100,
        startX: 10,
        startY: 12,
        dx: 20,
        dy: 30,
        arcHeight: 40,
        targetPosition: { x: 50, y: 60 }
      })
      const bullets = [bullet]

      updateBullets(bullets, [], [], createGameState({ simulationTime: 200 }), mapGrid)

      expect(triggerExplosion).toHaveBeenCalledWith(
        50,
        60,
        bullet.baseDamage,
        [],
        [],
        bullet.shooter,
        200,
        mapGrid,
        bullet.explosionRadius,
        undefined,
        undefined,
        bullet
      )
      expect(setWorldDecal).toHaveBeenCalledWith(mapGrid, expect.any(Object), 50, 60, 'impact')
      expect(bullets).toHaveLength(0)
    })

    it.each(['unit', 'building', 'factory', 'wreck', 'miss'])('[U05406] keeps M2 %s impacts decal-free while preserving normal tank decals and impact flashes', kind => {
      for (const source of [
        { type: 'lightTank' },
        { type: 'tank_v1', originType: 'lightTank' },
        { type: 'tank_v1' }
      ]) {
        vi.clearAllMocks()
        gameRandom.mockReturnValue(0)
        const isM2 = source.type === 'lightTank' || source.originType === 'lightTank'
        const target = kind === 'unit' ? createMockUnit({ tileX: 2, tileY: 2 })
          : kind === 'wreck' ? createMockWreck({ x: 64, y: 64 })
            : kind === 'factory' ? createMockFactory({ x: 2, y: 2, width: 1, height: 1 })
              : createMockBuilding({ x: 2, y: 2, width: 1, height: 1 })
        const state = createGameState({ simulationTime: kind === 'miss' ? 4001 : 100,
          buildings: kind === 'building' ? [target] : [], unitWrecks: kind === 'wreck' ? [target] : [] })
        const bullet = createMockBullet({ x: 80, y: 80, vx: 0, vy: 0, startTime: 1,
          shooter: { id: 'shooter', owner: 'player', type: source.type }, originType: source.originType, noSplash: isM2 })
        const bullets = [bullet]
        updateBullets(bullets, kind === 'unit' ? [target] : [], kind === 'factory' ? [target] : [], state, mapGrid)
        expect(bullets).toHaveLength(0)
        expect(triggerExplosion).toHaveBeenCalledTimes(1)
        expect(setWorldDecal).toHaveBeenCalledTimes(isM2 ? 0 : 1)
        if (kind === 'wreck') expect(applyDamageToWreck).toHaveBeenCalled()
        else if (kind !== 'miss') expect(target.health).toBeLessThan(target.maxHealth)
      }
    })

    it('[U00759] stamps a crater decal when a howitzer shell detonates', () => {
      const bullet = createMockBullet({
        parabolic: true,
        startTime: 1,
        flightDuration: 100,
        startX: 10,
        startY: 12,
        dx: 20,
        dy: 30,
        arcHeight: 40,
        projectileType: 'artillery',
        shooter: { id: 'howitzer-1', owner: 'player', type: 'howitzer' },
        targetPosition: { x: 70, y: 90 }
      })
      const bullets = [bullet]
      const gameState = createGameState({ simulationTime: 200 })

      updateBullets(bullets, [], [], gameState, mapGrid)

      expect(setWorldDecal).toHaveBeenCalledWith(mapGrid, gameState, 70, 90, 'crater')
    })

    it('[U00760] stamps a crater decal when an artillery turret shell detonates', () => {
      const bullet = createMockBullet({
        parabolic: true,
        startTime: 1,
        flightDuration: 100,
        startX: 10,
        startY: 12,
        dx: 20,
        dy: 30,
        arcHeight: 40,
        projectileType: 'artillery',
        shooter: { id: 'artillery-turret-1', owner: 'player', type: 'artilleryTurret' },
        targetPosition: { x: 82, y: 104 }
      })
      const bullets = [bullet]
      const gameState = createGameState({ simulationTime: 200 })

      updateBullets(bullets, [], [], gameState, mapGrid)

      expect(setWorldDecal).toHaveBeenCalledWith(mapGrid, gameState, 82, 104, 'crater')
    })

    it('[U00761] emits smoke and trails during ballistic ascent', () => {
      const bullet = createMockBullet({
        ballistic: true,
        startTime: 1,
        ballisticDuration: 400,
        startX: 80,
        startY: 120,
        arcHeight: 60
      })
      const bullets = [bullet]
      updateBullets(bullets, [], [], createGameState({ simulationTime: 100 }), mapGrid)

      expect(emitSmokeParticles).toHaveBeenCalledWith(expect.any(Object), bullet.x, bullet.y, expect.any(Number), 1)
      expect(bullet.trail.length).toBe(1)
    })

    it('[U00762] retains trail storage and point order while expiring the exact 300 ms boundary', () => {
      const expired = { x: 1, y: 2, time: 700 }
      const retained = { x: 3, y: 4, time: 701 }
      const trail = [expired, retained]
      const bullet = createMockBullet({
        parabolic: true, startTime: 1, flightDuration: 10000,
        startX: 80, startY: 120, dx: 10, dy: 10, arcHeight: 20, trail
      })
      updateBullets([bullet], [], [], createGameState({ simulationTime: 1000 }), mapGrid)
      expect(bullet.trail).toBe(trail)
      expect(trail).toHaveLength(2)
      expect(trail[0]).toBe(retained)
      expect(trail[1].time).toBe(1000)
    })

    it('[U00763] transitions ballistic projectiles into homing mode after ascent', () => {
      const target = createMockUnit({ x: 160, y: 200, tileX: 5, tileY: 6 })
      const bullet = createMockBullet({
        ballistic: true,
        startTime: 1,
        ballisticDuration: 100,
        startX: 100,
        startY: 200,
        arcHeight: 50,
        speed: 0,
        target
      })
      const bullets = [bullet]
      updateBullets(bullets, [target], [], createGameState({ simulationTime: 200 }), mapGrid)

      expect(bullet.ballistic).toBe(false)
      expect(bullet.homing).toBe(true)
      expect(bullet.x).toBe(100)
      expect(bullet.y).toBe(150)
    })

    it('[U00764] explodes homing missiles that time out in flight', () => {
      const bullet = createMockBullet({
        homing: true,
        startTime: 1,
        originType: 'rocketTank',
        target: null
      })
      const bullets = [bullet]
      updateBullets(bullets, [], [], createGameState({ simulationTime: 6001 }), mapGrid)

      expect(triggerExplosion).toHaveBeenCalled()
      expect(bullets).toHaveLength(0)
    })

    it('[U00765] explodes non-homing projectiles when they exceed max flight time', () => {
      const bullet = createMockBullet({
        homing: false,
        startTime: 1,
        targetPosition: { x: 210, y: 190 }
      })
      const bullets = [bullet]
      updateBullets(bullets, [], [], createGameState({ simulationTime: 4001 }), mapGrid)

      expect(triggerExplosion).toHaveBeenCalledWith(
        210,
        190,
        bullet.baseDamage,
        [],
        [],
        bullet.shooter,
        4001,
        mapGrid,
        bullet.explosionRadius,
        undefined,
        undefined,
        bullet
      )
      expect(bullets).toHaveLength(0)
    })

    it('[U00766] expires ammunition particles after their lifetime', () => {
      const bullet = createMockBullet({
        projectileType: 'ammoParticle',
        expiryTime: 1500
      })
      const bullets = [bullet]
      updateBullets(bullets, [], [], createGameState({ simulationTime: 2000 }), mapGrid)
      expect(bullets).toHaveLength(0)
      expect(triggerExplosion).not.toHaveBeenCalled()
    })

    it('[U00767] applies damage and effects on unit collisions', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1200)
      const unit = createMockUnit({ owner: 'enemy', health: 100 })
      const bullet = createMockBullet({
        x: unit.x + TILE_SIZE / 2,
        y: unit.y + TILE_SIZE / 2,
        baseDamage: 50
      })
      const bullets = [bullet]
      updateBullets(bullets, [unit], [], createGameState(), mapGrid)

      expect(unit.health).toBe(60)
      expect(updateUnitSpeedModifier).toHaveBeenCalledWith(unit)
      expect(playPositionalSound).toHaveBeenCalledWith('bulletHit', bullet.x, bullet.y, 0.5)
      expect(triggerExplosion).toHaveBeenCalled()
      nowSpy.mockRestore()
    })

    it('[U00768] applies building damage and broadcasts repairs on impact', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1400)
      const building = createMockBuilding({ owner: 'enemy', health: 200 })
      const bullet = createMockBullet({
        x: building.x * TILE_SIZE + TILE_SIZE,
        y: building.y * TILE_SIZE + TILE_SIZE,
        baseDamage: 20,
        projectileType: 'rocket'
      })
      const bullets = [bullet]
      const gameState = createGameState({ buildings: [building] })

      updateBullets(bullets, [], [], gameState, mapGrid)

      expect(building.health).toBe(168)
      expect(broadcastBuildingDamage).toHaveBeenCalledWith(building.id, 32, 168)
      expect(markBuildingForRepairPause).toHaveBeenCalledWith(building)
      nowSpy.mockRestore()
    })

    it('[U00769] routes bullet damage into wrecks and removes the projectile', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1600)
      const wreck = createMockWreck({ health: 50 })
      const bullet = createMockBullet({
        x: wreck.x + TILE_SIZE / 2,
        y: wreck.y + TILE_SIZE / 2,
        baseDamage: 20
      })
      const bullets = [bullet]
      const gameState = createGameState({ unitWrecks: [wreck] })

      updateBullets(bullets, [], [], gameState, mapGrid)

      expect(applyDamageToWreck).toHaveBeenCalledWith(wreck, 16, gameState, { x: bullet.x, y: bullet.y })
      expect(bullets).toHaveLength(0)
      nowSpy.mockRestore()
    })

    it('[U00770] skips apache collisions from unsupported shooters', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000)
      const apache = createMockUnit({ type: 'apache', owner: 'enemy', altitude: 40 })
      const bullet = createMockBullet({
        x: apache.x + TILE_SIZE / 2,
        y: apache.y + TILE_SIZE / 2 - apache.altitude * 0.4,
        baseDamage: 30,
        shooter: { id: 'tank-1', owner: 'player', type: 'tank_v1' }
      })
      const bullets = [bullet]
      updateBullets(bullets, [apache], [], createGameState(), mapGrid)

      expect(apache.health).toBe(100)
      expect(bullets).toHaveLength(1)
      expect(triggerExplosion).not.toHaveBeenCalled()
      nowSpy.mockRestore()
    })

    it('[U00771] handles apache dodge maneuvers against rocket hits', () => {
      gameRandom.mockReturnValue(0)
      const apache = createMockUnit({
        type: 'apache',
        owner: 'enemy',
        altitude: 40,
        speed: 0.6,
        direction: 0,
        dodgeChance: 0.9
      })
      const bullet = createMockBullet({
        x: apache.x + TILE_SIZE / 2,
        y: apache.y + TILE_SIZE / 2 - apache.altitude * 0.4,
        projectileType: 'rocket',
        shooter: { id: 'rocket-1', owner: 'player', type: 'rocketTank' }
      })
      const bullets = [bullet]

      updateBullets(bullets, [apache], [], createGameState({ simulationTime: 1200 }), mapGrid)

      expect(apache.dodgeVelocity).toBeDefined()
      expect(apache.lastDodgeTime).toBe(1200)
      expect(bullet.ignoredUnitId).toBe(apache.id)
      expect(bullets).toHaveLength(1)
    })

    it('[U00772] plays critical damage audio and records crew losses', () => {
      gameRandom.mockReturnValue(0)
      canPlayCriticalDamageSound.mockReturnValue(true)
      calculateHitZoneDamageMultiplier.mockReturnValue({ multiplier: 1, isRearHit: true })
      const playerUnit = createMockUnit({
        owner: 'player',
        health: 50,
        crew: { driver: true }
      })
      const bullet = createMockBullet({
        x: playerUnit.x + TILE_SIZE / 2,
        y: playerUnit.y + TILE_SIZE / 2,
        baseDamage: 20,
        shooter: { id: 'enemy-1', owner: 'enemy', type: 'tank_v1' }
      })
      const bullets = [bullet]

      updateBullets(bullets, [playerUnit], [], createGameState({ humanPlayer: 'player', simulationTime: 1800 }), mapGrid)

      expect(playSound).toHaveBeenCalledWith('ourDriverIsOut')
      expect(handleAICrewLossEvent).toHaveBeenCalledWith(playerUnit, [playerUnit], expect.any(Object), mapGrid)
      expect(playSound).toHaveBeenCalledWith('criticalDamage', 0.7)
      expect(recordCriticalDamageSoundPlayed).toHaveBeenCalledWith(playerUnit, 1800)
    })

    it.each(['tank', 'tank_v1', 'tank-v2', 'tank-v3', 'tank_v2', 'tank_v3', 'lightTank', 'rocketTank', 'howitzer'])('[U05402] gives an M2 shot one 1% casualty roll against %s', type => {
      for (const roll of [0.009999, 0.01, 0.1]) {
        gameRandom.mockReturnValue(roll)
        const target = createMockUnit({ type, crew: { driver: true, commander: true, gunner: true, loader: true } })
        const bullet = createMockBullet({
          x: target.x + TILE_SIZE / 2, y: target.y + TILE_SIZE / 2,
          vx: 0, vy: 0, baseDamage: 6, noSplash: true,
          shooter: { id: 'm2', owner: 'player', type: 'lightTank' }
        })
        updateBullets([bullet], [target], [], createGameState(), mapGrid)
        expect(target.health).toBeLessThan(100)
        expect(Object.values(target.crew).filter(alive => !alive)).toHaveLength(roll < 0.01 ? 1 : 0)
      }
    })

    it('[U05403] selects only surviving crew for an M2 casualty', () => {
      gameRandom.mockReturnValue(0)
      const target = createMockUnit({ crew: { driver: false, commander: true, gunner: false, loader: true } })
      const bullet = createMockBullet({
        x: target.x + TILE_SIZE / 2, y: target.y + TILE_SIZE / 2,
        vx: 0, vy: 0, baseDamage: 6, noSplash: true,
        shooter: { id: 'm2', owner: 'player', type: 'lightTank' }
      })
      updateBullets([bullet], [target], [], createGameState(), mapGrid)
      expect(target.crew).toEqual({ driver: false, commander: false, gunner: false, loader: true })
    })

    it('[U00773] applies extra explosion damage when rocket turret rockets hit airborne apaches', () => {
      const apache = createMockUnit({
        id: 'apache-air-1',
        type: 'apache',
        owner: 'enemy',
        health: 40,
        maxHealth: 40,
        flightState: 'airborne',
        altitude: 90,
        x: 160,
        y: 160
      })
      const bullet = createMockBullet({
        originType: 'rocketTurret',
        projectileType: 'rocket',
        baseDamage: 18,
        x: apache.x + TILE_SIZE / 2,
        y: apache.y + TILE_SIZE / 2 - apache.altitude * 0.4,
        target: apache,
        targetPosition: {
          x: apache.x + TILE_SIZE / 2,
          y: apache.y + TILE_SIZE / 2 - apache.altitude * 0.4
        },
        creationTime: 0,
        startTime: 0,
        maxFlightTime: 5000,
        explosionRadius: TILE_SIZE * 1.5
      })
      const bullets = [bullet]

      updateBullets(bullets, [apache], [], createGameState({ simulationTime: 2600 }), mapGrid)

      expect(apache.health).toBe(40)
      expect(bullets).toHaveLength(0)
      expect(triggerExplosion).toHaveBeenCalledWith(
        bullet.targetPosition.x,
        bullet.targetPosition.y,
        bullet.baseDamage,
        [apache],
        [],
        bullet.shooter,
        2600,
        mapGrid,
        bullet.explosionRadius || TILE_SIZE * 1.5,
        undefined,
        expect.objectContaining({
          buildingDamageMultiplier: 2,
          factoryDamageMultiplier: 2,
          allowAirborneDamage: true,
          unitDamageMultipliers: { apache: 1.5 }
        }),
        bullet
      )
    })

    it.each([
      ['apache', 90],
      ['f22Raptor', 120],
      ['f35', 110]
    ])('[U00774] detonates rocket turret rockets directly on airborne %s sprites', (type, altitude) => {
      const aircraft = createMockUnit({
        id: `${type}-air-1`,
        type,
        owner: 'enemy',
        flightState: 'airborne',
        altitude,
        x: 160,
        y: 160
      })
      const spriteCenterY = aircraft.y + TILE_SIZE / 2 - altitude * 0.4
      const bullet = createMockBullet({
        originType: 'rocketTurret',
        projectileType: 'rocket',
        homing: true,
        speed: 3,
        x: aircraft.x + TILE_SIZE / 2,
        y: spriteCenterY,
        target: aircraft,
        targetPosition: {
          x: aircraft.x + TILE_SIZE / 2,
          y: aircraft.y + TILE_SIZE / 2
        },
        creationTime: 1000,
        startTime: 1000,
        maxFlightTime: 5000,
        explosionRadius: TILE_SIZE * 1.5
      })

      updateBullets([bullet], [aircraft], [], createGameState({ simulationTime: 1200 }), mapGrid)

      expect(triggerExplosion).toHaveBeenCalledWith(
        aircraft.x + TILE_SIZE / 2,
        spriteCenterY,
        bullet.baseDamage,
        [aircraft],
        [],
        bullet.shooter,
        1200,
        mapGrid,
        bullet.explosionRadius,
        false,
        expect.objectContaining({ allowAirborneDamage: true }),
        bullet
      )
    })

    it('[U00775] explodes rocket tank homing missiles when they reach their target', () => {
      const target = createMockUnit({ owner: 'enemy', x: 160, y: 160 })
      const bullet = createMockBullet({
        originType: 'rocketTank',
        homing: true,
        x: target.x + TILE_SIZE / 2,
        y: target.y + TILE_SIZE / 2,
        target,
        explosionRadius: TILE_SIZE,
        projectileType: 'rocket'
      })
      const bullets = [bullet]

      updateBullets(bullets, [target], [], createGameState({ simulationTime: 2000 }), mapGrid)

      expect(triggerExplosion).toHaveBeenCalledWith(
        bullet.x,
        bullet.y,
        bullet.baseDamage,
        [target],
        [],
        bullet.shooter,
        2000,
        mapGrid,
        bullet.explosionRadius,
        undefined,
        expect.objectContaining({
          buildingDamageMultiplier: 2,
          factoryDamageMultiplier: 2
        }),
        bullet
      )
      expect(bullets).toHaveLength(0)
    })

    it('[U00776] explodes rocket tank homing missiles at target positions when target is gone', () => {
      const bullet = createMockBullet({
        originType: 'rocketTank',
        homing: true,
        x: 100,
        y: 100,
        target: null,
        targetPosition: { x: 104, y: 108 },
        explosionRadius: TILE_SIZE,
        projectileType: 'rocket'
      })
      const bullets = [bullet]

      updateBullets(bullets, [], [], createGameState({ simulationTime: 2200 }), mapGrid)

      expect(triggerExplosion).toHaveBeenCalledWith(
        104,
        108,
        bullet.baseDamage,
        [],
        [],
        bullet.shooter,
        2200,
        mapGrid,
        bullet.explosionRadius || TILE_SIZE,
        undefined,
        expect.objectContaining({
          buildingDamageMultiplier: 2,
          factoryDamageMultiplier: 2
        }),
        bullet
      )
      expect(bullets).toHaveLength(0)
    })

    it('[U07186] ignites vegetation when an Apache rocket reaches a ground impact', () => {
      mapGrid[3][3] = { type: 'woods' }
      const x = 3.5 * TILE_SIZE, y = 3.5 * TILE_SIZE
      const bullet = createMockBullet({
        originType: 'apacheRocket', projectileType: 'rocket', x, y,
        targetPosition: { x, y }, creationTime: 1, startTime: 1,
        shooter: { id: 'apache', owner: 'player', type: 'apache' }
      })
      const state = createGameState({ simulationTime: 2400 })
      gameRandom.mockReturnValue(0)
      updateBullets([bullet], [], [], state, mapGrid)
      expect(mapGrid[3][3].fire).toBeDefined()
      expect(state.fires).toHaveLength(1)
    })

    it('[U00777] applies direct damage when apache rockets hit airborne apaches', () => {
      const airborneApache = createMockUnit({
        id: 'apache-1',
        type: 'apache',
        owner: 'enemy',
        altitude: 40,
        armor: 2,
        health: 40,
        flightState: 'flying'
      })
      const altitudeLift = 40 * 0.4
      const bullet = createMockBullet({
        originType: 'apacheRocket',
        projectileType: 'rocket',
        x: airborneApache.x + TILE_SIZE / 2,
        y: airborneApache.y + TILE_SIZE / 2 - altitudeLift,
        baseDamage: 10,
        shooter: { id: 'player-1', owner: 'player', type: 'apache' },
        apacheTargetId: airborneApache.id,
        targetPosition: { x: airborneApache.x + TILE_SIZE / 2, y: airborneApache.y + TILE_SIZE / 2 - altitudeLift },
        creationTime: 0,
        startTime: 0,
        maxFlightTime: 3000
      })
      const bullets = [bullet]

      updateBullets(bullets, [airborneApache], [], createGameState({ simulationTime: 2400 }), mapGrid)

      expect(airborneApache.health).toBe(35)
      expect(playPositionalSound).toHaveBeenCalledWith('explosion', bullet.x, bullet.y, 0.7)
      expect(triggerExplosion).not.toHaveBeenCalled()
      expect(bullets).toHaveLength(0)
    })


    it('[U00778] indexes homing targets once and observes earlier lethal impacts in the same pass', () => {
      const target = createMockUnit({ id: 'shared-apache-target', type: 'apache', owner: 'enemy', altitude: 40, health: 1, armor: 1, flightState: 'flying' })
      const units = [target]
      const find = vi.spyOn(units, 'find')
      const makeRocket = () => createMockBullet({
        originType: 'apacheRocket', projectileType: 'rocket',
        x: target.x + TILE_SIZE / 2, y: target.y + TILE_SIZE / 2 - 16,
        baseDamage: 10, apacheTargetId: target.id,
        shooter: { id: 'player-apache', owner: 'player', type: 'apache' },
        targetPosition: { x: target.x + TILE_SIZE / 2, y: target.y + TILE_SIZE / 2 - 16 },
        creationTime: 0, startTime: 0, maxFlightTime: 3000
      })
      const second = makeRocket()
      const first = makeRocket()
      updateBullets([second, first], units, [], createGameState({ simulationTime: 2400 }), mapGrid)
      expect(target.health).toBeLessThanOrEqual(0)
      expect(second.apacheTargetId).toBeNull()
      expect(find).not.toHaveBeenCalled()
    })

    it('[U00779] keeps apache rockets on their original trajectory when the target moves', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(2400)
      const airborneApache = createMockUnit({
        id: 'apache-1',
        type: 'apache',
        owner: 'enemy',
        altitude: 40,
        health: 40,
        flightState: 'flying'
      })
      const bullet = createMockBullet({
        originType: 'apacheRocket',
        projectileType: 'rocket',
        x: 100,
        y: 100,
        vx: 5,
        vy: 0,
        speed: 5,
        baseDamage: 10,
        shooter: { id: 'player-1', owner: 'player', type: 'apache' },
        apacheTargetId: airborneApache.id,
        targetPosition: { x: 200, y: 100 },
        startX: 100,
        startY: 100,
        creationTime: 0,
        startTime: 0,
        maxFlightTime: 3000
      })
      const bullets = [bullet]

      airborneApache.x = 400
      airborneApache.y = 260

      updateBullets(bullets, [airborneApache], [], createGameState(), mapGrid)

      expect(bullet.targetPosition).toEqual({ x: 200, y: 100 })
      expect(bullet.y).toBeCloseTo(100, 6)
      expect(bullet.x).toBeGreaterThan(100)
      nowSpy.mockRestore()
    })

    it('[U00780] does not apply direct airborne damage when the apache target moved away from the original impact point', () => {
      const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(2400)
      const airborneApache = createMockUnit({
        id: 'apache-1',
        type: 'apache',
        owner: 'enemy',
        altitude: 40,
        armor: 2,
        health: 40,
        flightState: 'flying',
        x: 320,
        y: 320
      })
      const bullet = createMockBullet({
        originType: 'apacheRocket',
        projectileType: 'rocket',
        x: 200,
        y: 100,
        vx: 0,
        vy: 0,
        speed: 5,
        baseDamage: 10,
        shooter: { id: 'player-1', owner: 'player', type: 'apache' },
        apacheTargetId: airborneApache.id,
        apacheTargetRadius: TILE_SIZE * 0.35,
        targetPosition: { x: 200, y: 100 },
        startX: 100,
        startY: 100,
        creationTime: 0,
        startTime: 0,
        maxFlightTime: 3000
      })
      const bullets = [bullet]

      updateBullets(bullets, [airborneApache], [], createGameState(), mapGrid)

      expect(airborneApache.health).toBe(40)
      expect(triggerExplosion).toHaveBeenCalled()
      expect(bullets).toHaveLength(0)
      nowSpy.mockRestore()
    })
  })

  describe('fireBullet', () => {
    it('[U00781] fires a tank round with the correct stats and velocity', () => {
      const unit = createMockUnit({ type: 'tank_v1', owner: 'player', x: 0, y: 0 })
      const target = createMockUnit({ owner: 'enemy', tileX: 4, tileY: 2 })
      const bullets = []
      const bullet = fireBullet(unit, target, bullets, 1000)

      expect(bullet.baseDamage).toBe(BULLET_DAMAGES.tank_v1)
      expect(bullet.homing).toBe(false)
      expect(bullet.targetPosition).toEqual({
        x: target.x + TILE_SIZE / 2,
        y: target.y + TILE_SIZE / 2
      })
      expect(Math.hypot(bullet.vx, bullet.vy)).toBeCloseTo(bullet.speed, 2)
      expect(playPositionalSound).toHaveBeenCalledWith('shoot', bullet.x, bullet.y, 0.5)
    })

    it('[U00782] creates rocket tank rounds with ballistic homing settings', () => {
      const unit = createMockUnit({ type: 'rocketTank', owner: 'player', x: 80, y: 80 })
      const target = createMockUnit({ owner: 'enemy', tileX: 6, tileY: 6 })
      const bullets = []
      const bullet = fireBullet(unit, target, bullets, 2000)

      expect(getRocketSpawnPoint).toHaveBeenCalled()
      expect(bullet.homing).toBe(true)
      expect(bullet.ballistic).toBe(true)
      expect(bullet.skipCollisionChecks).toBe(true)
      expect(bullet.originType).toBe('rocketTank')
    })

    it('[U00783] creates apache rockets with altitude-adjusted targeting', () => {
      const unit = createMockUnit({ type: 'apache', owner: 'player', x: 100, y: 120 })
      const target = createMockUnit({
        owner: 'enemy',
        tileX: 6,
        tileY: 7,
        type: 'apache',
        altitude: 40
      })
      const bullets = []
      const bullet = fireBullet(unit, target, bullets, 3000)

      expect(getApacheRocketSpawnPoints).toHaveBeenCalled()
      expect(bullet.originType).toBe('apacheRocket')
      expect(bullet.skipCollisionChecks).toBe(true)
      expect(bullet.targetPosition.y).toBeCloseTo(target.y + TILE_SIZE / 2 - target.altitude * 0.4)
    })
  })
})
