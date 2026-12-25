// IMP-64c22f17a8dc47d9b06e74eb64cee375: render-only regression for the enlarged rescue
// helicopter map artwork. The body and the independent rotor must draw at least 1.30x the
// previous visual size around the shared pivot, while pose values, lift, selection anchoring
// and gameplay state stay untouched. Build button artwork is not part of this path.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/config.js', () => ({
  DETAILED_SELECTION_HUD_ENABLED: true,
  TILE_SIZE: 32,
  HARVESTER_CAPPACITY: 100,
  HARVESTER_UNLOAD_TIME: 1000,
  RECOIL_DISTANCE: 0,
  RECOIL_DURATION: 0,
  MUZZLE_FLASH_DURATION: 0,
  MUZZLE_FLASH_SIZE: 0,
  TANK_FIRE_RANGE: 0,
  ATTACK_TARGET_INDICATOR_SIZE: 0,
  ATTACK_TARGET_BOUNCE_SPEED: 0,
  UNIT_TYPE_COLORS: {},
  PARTY_COLORS: { player1: '#00f', player2: '#FF0000', player: '#00f' },
  TANKER_SUPPLY_CAPACITY: 100,
  UTILITY_SERVICE_INDICATOR_SIZE: 0,
  UTILITY_SERVICE_INDICATOR_BOUNCE_SPEED: 0,
  SERVICE_DISCOVERY_RANGE: 0,
  SERVICE_SERVING_RANGE: 0,
  MINE_DEPLOY_STOP_TIME: 0,
  VIEW_FRUSTUM_MARGIN: 0,
  CURSOR_METERS_PER_TILE: 32,
  BATTLESHIP_FIRE_RANGE: 32 * 36,
  SUBMARINE_TORPEDO_RANGE: 32 * 16,
  MOBILE_CANVAS_PIXEL_RATIO_CAP: 1
}))

vi.mock('../../src/gameState.js', () => ({
  gameState: { buildings: [] }
}))

vi.mock('../../src/inputHandler.js', () => ({ selectedUnits: [] }))

vi.mock('../../src/rendering/tankImageRenderer.js', () => ({ renderTankWithImages: vi.fn(() => false), areTankImagesLoaded: vi.fn(() => false) }))
vi.mock('../../src/rendering/harvesterImageRenderer.js', () => ({ renderHarvesterWithImage: vi.fn(() => false), isHarvesterImageLoaded: vi.fn(() => false) }))
vi.mock('../../src/rendering/rocketTankImageRenderer.js', () => ({ renderRocketTankWithImage: vi.fn(() => false), isRocketTankImageLoaded: vi.fn(() => false) }))
vi.mock('../../src/rendering/howitzerImageRenderer.js', () => ({ renderHowitzerWithImage: vi.fn(() => false), isHowitzerImageLoaded: vi.fn(() => false) }))
vi.mock('../../src/rendering/ambulanceImageRenderer.js', () => ({ renderAmbulanceWithImage: vi.fn(() => false), isAmbulanceImageLoaded: vi.fn(() => false) }))
vi.mock('../../src/rendering/tankerTruckImageRenderer.js', () => ({ renderTankerTruckWithImage: vi.fn(() => false), isTankerTruckImageLoaded: vi.fn(() => false) }))
vi.mock('../../src/rendering/recoveryTankImageRenderer.js', () => ({ renderRecoveryTankWithImage: vi.fn(() => false), isRecoveryTankImageLoaded: vi.fn(() => false) }))
vi.mock('../../src/rendering/ammunitionTruckImageRenderer.js', () => ({ renderAmmunitionTruckWithImage: vi.fn(() => false), isAmmunitionTruckImageLoaded: vi.fn(() => false) }))
vi.mock('../../src/rendering/mineLayerImageRenderer.js', () => ({ renderMineLayerWithImage: vi.fn(() => false), isMineLayerImageLoaded: vi.fn(() => false) }))
vi.mock('../../src/rendering/mineSweeperImageRenderer.js', () => ({ renderMineSweeperWithImage: vi.fn(() => false), isMineSweeperImageLoaded: vi.fn(() => false) }))
vi.mock('../../src/rendering/apacheImageRenderer.js', () => ({ renderApacheWithImage: vi.fn(() => false) }))
vi.mock('../../src/rendering/f22ImageRenderer.js', () => ({ renderF22WithImage: vi.fn(() => false) }))
vi.mock('../../src/rendering/f35ImageRenderer.js', () => ({ renderF35WithImage: vi.fn(() => false) }))
vi.mock('../../src/utils.js', () => ({
  getExperienceProgress: vi.fn(() => 0),
  initializeUnitLeveling: vi.fn(),
  getBuildingIdentifier: vi.fn(building => building.id)
}))

vi.mock('../../src/game/time.js', () => ({
  getSimulationTime: vi.fn(() => 10000)
}))

import { PreparedSpriteRegistry } from '../../src/rendering/prepared/preparedSpriteRegistry.js'
import {
  disposePreparedSpriteRegistry,
  getPreparedSpriteCacheKey,
  publishPreparedSpriteRegistry
} from '../../src/rendering/prepared/preparedSpritePipeline.js'
import { RESCUE_HELICOPTER_MAP_RENDER_SCALE } from '../../src/rendering/rescueHelicopterVisual.js'
import { UnitRenderer } from '../../src/rendering/unitRenderer.js'

// Same logical footprint as the shipped manifest entries: body 48x48, rotor 42x42.
const BODY = { id: 'aircraft:rescueHelicopter:body', logicalWidth: 48, logicalHeight: 48, backingWidth: 96, backingHeight: 96 }
const ROTOR = { id: 'aircraft:rescueHelicopter:rotor', logicalWidth: 42, logicalHeight: 42, backingWidth: 84, backingHeight: 84 }

function publishRescueSprites() {
  const entries = [BODY, ROTOR]
  const density = 2
  const assetVersion = 'rescue-scale-test'
  const registry = new PreparedSpriteRegistry({ assetGeneration: 1, density, byteBudget: 1024 * 1024 })
  for (const entry of entries) {
    registry.register(
      getPreparedSpriteCacheKey(assetVersion, density, entry.id),
      {
        id: entry.id,
        assetVersion,
        density,
        image: { width: entry.backingWidth, height: entry.backingHeight },
        backingWidth: entry.backingWidth,
        backingHeight: entry.backingHeight,
        logicalWidth: entry.logicalWidth,
        logicalHeight: entry.logicalHeight,
        sourceWidth: 512,
        sourceHeight: 512,
        anchors: { center: { x: entry.logicalWidth / 2, y: entry.logicalHeight / 2 } },
        audit: { prepared: true }
      },
      { decodedBytes: entry.backingWidth * entry.backingHeight * 4 }
    )
  }
  publishPreparedSpriteRegistry({ registry, manifest: { assetVersion, entries }, density })
}

function createRecordingContext() {
  return {
    fillStyle: '',
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    fillRect: vi.fn()
  }
}

function makeRenderer() {
  globalThis.Image = class { set src(_value) {} }
  const renderer = new UnitRenderer()
  // The shared selection HUD and alert overlay are covered by their own suites; here we only
  // need their anchoring arguments.
  vi.spyOn(renderer, 'renderSelection').mockImplementation(() => {})
  vi.spyOn(renderer, 'renderAlertMode').mockImplementation(() => {})
  return renderer
}

const airborneUnit = () => ({
  id: 'rescue-scale-1', type: 'rescueHelicopter', owner: 'player1',
  x: 640, y: 640, health: 40, direction: 0, flightState: 'airborne', altitude: 32
})
const groundedUnit = () => ({
  id: 'rescue-scale-2', type: 'rescueHelicopter', owner: 'player1',
  x: 640, y: 640, health: 40, direction: 0, flightState: 'grounded', altitude: 0
})

describe('rescue helicopter map artwork scale', () => {
  beforeEach(() => {
    globalThis.window = globalThis.window || {}
    globalThis.window.logger = globalThis.window.logger || (() => {})
  })

  afterEach(() => {
    disposePreparedSpriteRegistry()
    vi.restoreAllMocks()
  })

  it('[U09924] exports a render-only map scale of at least 1.30', () => {
    expect(RESCUE_HELICOPTER_MAP_RENDER_SCALE).toBeGreaterThanOrEqual(1.3)
    expect(Number.isFinite(RESCUE_HELICOPTER_MAP_RENDER_SCALE)).toBe(true)
  })

  it('[U09925] draws the airborne body and rotor at least 1.30x larger around the shared pivot', () => {
    publishRescueSprites()
    const renderer = makeRenderer()
    const ctx = createRecordingContext()
    const unit = airborneUnit()
    const snapshot = JSON.parse(JSON.stringify(unit))

    renderer.renderRescueHelicopter(ctx, unit, 100, 100)

    // The real drawPreparedSpriteCentered scales by logicalWidth * scale / backingWidth.
    const scaleCalls = ctx.scale.mock.calls
    expect(scaleCalls).toHaveLength(2)
    const [bodyScale, rotorScale] = scaleCalls
    const drawnBodyWidth = bodyScale[0] * BODY.backingWidth
    const drawnRotorWidth = rotorScale[0] * ROTOR.backingWidth
    // Previous airborne visual size was the 48px logical body at pose scale 1.
    expect(drawnBodyWidth).toBeGreaterThanOrEqual(BODY.logicalWidth * 1.3)
    expect(drawnBodyWidth).toBeCloseTo(BODY.logicalWidth * RESCUE_HELICOPTER_MAP_RENDER_SCALE)
    // The independent rotor scales with exactly the same factor as the body.
    expect(rotorScale[0]).toBe(bodyScale[0])
    expect(rotorScale[1]).toBe(bodyScale[1])
    expect(drawnRotorWidth).toBeCloseTo(ROTOR.logicalWidth * RESCUE_HELICOPTER_MAP_RENDER_SCALE)

    // The rotor pivot offset and rotor mount offset grow proportionally with the body.
    const translates = ctx.translate.mock.calls
    expect(translates[0]).toEqual([100, 100 - 32 * 0.4]) // lift stays 12.8px, unchanged
    expect(translates[2][1]).toBeCloseTo(0.02 * BODY.logicalHeight * RESCUE_HELICOPTER_MAP_RENDER_SCALE)
    expect(translates[3]).toEqual([0, 0.01 * ROTOR.logicalHeight * RESCUE_HELICOPTER_MAP_RENDER_SCALE])
    // Heading rotation and the selection anchor keep their previous values.
    expect(ctx.rotate.mock.calls[0][0]).toBeCloseTo(-Math.PI / 2)
    expect(renderer.renderSelection).toHaveBeenLastCalledWith(ctx, unit, 100, 100 - 32 * 0.4)
    // Render-only: the logical unit is never modified.
    expect(unit).toEqual(snapshot)
  })

  it('[U09926] keeps the grounded shrink and scales both layers by the same constant', () => {
    publishRescueSprites()
    const renderer = makeRenderer()
    const ctx = createRecordingContext()
    const unit = groundedUnit()

    renderer.renderRescueHelicopter(ctx, unit, 100, 100)

    const [bodyScale, rotorScale] = ctx.scale.mock.calls
    const groundedPoseScale = 0.8
    const drawnBodyWidth = bodyScale[0] * BODY.backingWidth
    // Previous grounded visual size was 48 * 0.8 = 38.4px.
    expect(drawnBodyWidth).toBeGreaterThanOrEqual(BODY.logicalWidth * groundedPoseScale * 1.3)
    expect(drawnBodyWidth).toBeCloseTo(BODY.logicalWidth * groundedPoseScale * RESCUE_HELICOPTER_MAP_RENDER_SCALE)
    expect(rotorScale[0]).toBe(bodyScale[0])
    // Grounded lift stays zero; the body keeps the unit center.
    expect(ctx.translate.mock.calls[0]).toEqual([100, 100])
  })

  it('[U09927] scales the neutral fallback and keeps the selected allotment chip aligned below the body', () => {
    // No prepared registry: the renderer falls back to the neutral local rectangle.
    const renderer = makeRenderer()
    const ctx = createRecordingContext()
    const unit = groundedUnit()
    unit.selected = true
    unit.rescueSupport = { allotment: 1 }

    renderer.renderRescueHelicopter(ctx, unit, 100, 100)

    expect(ctx.fillRect).toHaveBeenCalledWith(
      -8 * RESCUE_HELICOPTER_MAP_RENDER_SCALE, -14 * RESCUE_HELICOPTER_MAP_RENDER_SCALE,
      16 * RESCUE_HELICOPTER_MAP_RENDER_SCALE, 28 * RESCUE_HELICOPTER_MAP_RENDER_SCALE
    )
    // The chip keeps its previous relative offset (18px at scale 1) under the enlarged body.
    expect(ctx.fillRect).toHaveBeenLastCalledWith(100 - 8, 100 + 18 * RESCUE_HELICOPTER_MAP_RENDER_SCALE, 16, 3)
    expect(ctx.scale).not.toHaveBeenCalled()
  })
})
