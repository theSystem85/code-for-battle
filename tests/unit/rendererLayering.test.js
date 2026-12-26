import { renderCityOverhangs } from '../../src/rendering/cityOverhangs.js'
import { selectedUnits } from '../../src/inputHandler.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const createSimpleRendererClass = (methods = {}) => class {
  constructor() {
    Object.assign(this, methods)
  }
}

vi.mock('../../src/rendering/cityOverhangs.js', () => ({ renderCityOverhangs: vi.fn() }))

vi.mock('../../src/rendering/textureManager.js', () => ({
  TextureManager: class {
    constructor() {
      this.loadingStarted = true
      this.preloadAllTextures = vi.fn()
    }
  }
}))

vi.mock('../../src/rendering/mapRenderer.js', () => ({
  MapRenderer: createSimpleRendererClass({
    render: vi.fn(),
    notifySpriteTierPublication: vi.fn()
  })
}))

vi.mock('../../src/rendering/buildingRenderer.js', () => ({
  BuildingRenderer: createSimpleRendererClass({
    setPreparedSpriteRegistry: vi.fn(),
    collectVisibleBuildings: vi.fn((_ctx, entities, _scroll, output) => {
      output.push(...entities)
      return output
    }),
    beginOverhangs: vi.fn(),
    renderOverhangs: vi.fn(),
    renderBases: vi.fn(),
    renderOverlays: vi.fn(),
    renderHudHoverTooltip: vi.fn()
  })
}))

vi.mock('../../src/rendering/unitRenderer.js', () => ({
  UnitRenderer: createSimpleRendererClass({
    collectVisibleUnits: vi.fn((_ctx, entities, _scroll, output) => {
      output.push(...entities)
      return output
    }),
    renderBases: vi.fn(),
    renderC5Canopies: vi.fn(),
    renderOverlays: vi.fn()
  })
}))

vi.mock('../../src/rendering/effectsRenderer.js', () => ({
  EffectsRenderer: createSimpleRendererClass({
    render: vi.fn()
  })
}))

vi.mock('../../src/rendering/movementTargetRenderer.js', () => ({
  MovementTargetRenderer: createSimpleRendererClass({
    refreshLandingSpots: vi.fn(),
    renderLandingSpots: vi.fn(),
    render: vi.fn()
  })
}))

vi.mock('../../src/rendering/retreatTargetRenderer.js', () => ({
  RetreatTargetRenderer: createSimpleRendererClass({
    renderRetreatTargets: vi.fn()
  })
}))

vi.mock('../../src/rendering/guardRenderer.js', () => ({
  GuardRenderer: createSimpleRendererClass({
    render: vi.fn()
  })
}))

vi.mock('../../src/rendering/coverRenderer.js', () => ({
  CoverRenderer: createSimpleRendererClass({
    render: vi.fn()
  })
}))

vi.mock('../../src/rendering/pathPlanningRenderer.js', () => ({
  PathPlanningRenderer: createSimpleRendererClass({
    render: vi.fn()
  })
}))

vi.mock('../../src/rendering/uiRenderer.js', () => ({
  UIRenderer: createSimpleRendererClass({
    renderGameOver: vi.fn(() => false),
    render: vi.fn()
  })
}))

vi.mock('../../src/rendering/minimapRenderer.js', () => ({
  MinimapRenderer: createSimpleRendererClass({
    render: vi.fn()
  })
}))

vi.mock('../../src/ui/harvesterHUD.js', () => ({
  HarvesterHUD: createSimpleRendererClass({
    render: vi.fn()
  })
}))

vi.mock('../../src/rendering/dangerZoneRenderer.js', () => ({
  DangerZoneRenderer: createSimpleRendererClass({
    render: vi.fn()
  })
}))

vi.mock('../../src/rendering/wreckRenderer.js', () => ({
  WreckRenderer: createSimpleRendererClass({
    render: vi.fn()
  })
}))

vi.mock('../../src/rendering/mineRenderer.js', () => ({
  renderMineIndicators: vi.fn(),
  renderMineDeploymentPreview: vi.fn(),
  renderSweepAreaPreview: vi.fn(),
  renderFreeformSweepPreview: vi.fn()
}))

vi.mock('../../src/rendering/webglRenderer.js', () => ({
  GameWebGLRenderer: class {
    constructor() {
      this.rendersWaterSot = true
      this.render = vi.fn(() => true)
      this.setContext = vi.fn()
      this.setMapRenderer = vi.fn()
    }
  }
}))

vi.mock('../../src/rendering/tankImageRenderer.js', () => ({ preloadTankImages: vi.fn() }))
vi.mock('../../src/rendering/harvesterImageRenderer.js', () => ({ preloadHarvesterImage: vi.fn() }))
vi.mock('../../src/rendering/rocketTankImageRenderer.js', () => ({ preloadRocketTankImage: vi.fn() }))
vi.mock('../../src/rendering/ambulanceImageRenderer.js', () => ({ preloadAmbulanceImage: vi.fn() }))
vi.mock('../../src/rendering/tankerTruckImageRenderer.js', () => ({ preloadTankerTruckImage: vi.fn() }))
vi.mock('../../src/rendering/recoveryTankImageRenderer.js', () => ({ preloadRecoveryTankImage: vi.fn() }))
vi.mock('../../src/rendering/ammunitionTruckImageRenderer.js', () => ({ preloadAmmunitionTruckImage: vi.fn() }))
vi.mock('../../src/rendering/mineLayerImageRenderer.js', () => ({ preloadMineLayerImage: vi.fn() }))
vi.mock('../../src/rendering/mineSweeperImageRenderer.js', () => ({ preloadMineSweeperImage: vi.fn() }))
vi.mock('../../src/rendering/howitzerImageRenderer.js', () => ({ preloadHowitzerImage: vi.fn() }))
vi.mock('../../src/inputHandler.js', () => ({ selectedUnits: [] }))

describe('Renderer airborne layering', () => {
  it('[U06211] forwards the unchanged sprite publication from the texture manager to the map renderer', () => {
    const renderer = new Renderer()
    const publication = Object.freeze({ spriteId: 'images/map/sprite_sheets/terrain.webp', tier: 2, revision: 1 })
    renderer.textureManager.onSpriteTierPublication(publication)
    expect(renderer.mapRenderer.notifySpriteTierPublication).toHaveBeenCalledWith(publication)
  })

  let Renderer

  beforeEach(async() => {
    vi.clearAllMocks()
    selectedUnits.length = 0
    ;({ Renderer } = await import('../../src/rendering/renderer.js'))
  })

  it('[U03713] partitions airborne and carrier-deck units into the top render layer', () => {
    const renderer = new Renderer()
    const exitingTank = { id: 'exiting', type: 'tank_v1', x: 0, y: 0, factoryExit: { elapsed: 800, duration: 1200, phase: 'moving' } }
    const groundedTank = { id: 'ground-1', type: 'tank_v1', x: 0, y: 0, flightState: 'grounded' }
    const airborneApache = { id: 'air-1', type: 'apache', x: 0, y: 0, flightState: 'airborne', isAirUnit: true }
    const parkedApache = { id: 'air-2', type: 'apache', x: 0, y: 0, flightState: 'grounded', isAirUnit: true }
    const parkedCarrierF22 = {
      id: 'deck-1',
      type: 'f22Raptor',
      x: 0,
      y: 0,
      flightState: 'grounded',
      isAirUnit: true,
      carrierId: 'carrier-1',
      carrierOperation: { state: 'parked', carrierId: 'carrier-1' }
    }

    const result = renderer.partitionUnitsByRenderLayer([exitingTank, groundedTank, airborneApache, parkedApache, parkedCarrierF22])

    expect(result.exitingUnits).toEqual([exitingTank])
    expect(result.groundedUnits.map(unit => unit.id)).toEqual(['ground-1', 'air-2'])
    expect(result.airborneUnits.map(unit => unit.id)).toEqual(['air-1', 'deck-1'])
  })

  it('[U07450] draws parachuting cargo before the Galaxy so the aircraft stays on top', () => {
    const renderer = new Renderer()
    const cargo = { id: 'cargo', type: 'tank_v1', c5Drop: { tile: { x: 1, y: 1 } } }
    const galaxy = { id: 'galaxy', type: 'c5Galaxy', flightState: 'airborne', altitude: 100 }
    const result = renderer.partitionUnitsByRenderLayer([galaxy, cargo])
    expect(result.descendingUnits.map(unit => unit.id)).toEqual(['cargo'])
    expect(result.airborneUnits.map(unit => unit.id)).toEqual(['galaxy'])

    const order = []
    renderer.unitRenderer.renderBases.mockImplementation((_ctx, entities) => {
      order.push(entities.map(entity => entity.id).join(',') || 'none')
    })
    renderer.unitRenderer.renderC5Canopies.mockImplementation((_ctx, entities) => {
      order.push(`canopies:${entities.map(entity => entity.id).join(',')}`)
    })
    const gameCtx = {
      canvas: { width: 200, height: 200 },
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      drawImage: vi.fn(),
      globalAlpha: 1,
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 8 }))
    }
    renderer.renderGame(gameCtx, { width: 200, height: 200 }, [[{ type: 'land' }]], [], [galaxy, cargo], [], [], { x: 0, y: 0 }, false, { x: 0, y: 0 }, { x: 0, y: 0 }, { unitWrecks: [] })
    expect(order.indexOf('cargo')).toBeLessThan(order.indexOf('canopies:cargo'))
    expect(order.indexOf('canopies:cargo')).toBeLessThan(order.indexOf('galaxy'))
  })

  it('[U03714] reuses frame lists and only builds the shared ID index when a target needs it', () => {
    const renderer = new Renderer()
    const first = renderer.partitionUnitsByRenderLayer([{ id: 'one', type: 'tank_v1' }])
    const groundedIdentity = first.groundedUnits
    const second = renderer.partitionUnitsByRenderLayer([{ id: 'two', type: 'tank_v1' }])

    expect(second.groundedUnits).toBe(groundedIdentity)
    expect(second.groundedUnits.map(unit => unit.id)).toEqual(['two'])
    expect(renderer.prepareFrameEntityIndex([], [], [], [], {})).toBeNull()

    const target = { id: 'target', type: 'tank_v1' }
    const tanker = { id: 'tanker', type: 'tankerTruck', refuelTarget: { id: target.id } }
    const index = renderer.prepareFrameEntityIndex([tanker, target], [], [], [], {})

    expect(index).toBe(renderer.frameEntityIndex)
    expect(index.get('unit:target')).toBe(target)

    selectedUnits.push({ id: 'recovery', type: 'recoveryTank', selected: true, towedUnit: target })
    expect(renderer.prepareFrameEntityIndex([target], [], [], [], {}).get('utilityPosition:unit:target')).toBe(1)
  })

  it('[U03715] renders airborne units after grounded units and building overlays', () => {
    const renderer = new Renderer()
    const callOrder = []
    const exitingTank = { id: 'exiting', type: 'tank_v1', x: 0, y: 0, factoryExit: { elapsed: 800, duration: 1200, phase: 'moving' } }
    const groundedTank = { id: 'ground-1', type: 'tank_v1', x: 0, y: 0, flightState: 'grounded' }
    const airborneApache = { id: 'air-1', type: 'apache', x: 64, y: 64, flightState: 'airborne', isAirUnit: true }
    const carrier = { id: 'carrier-1', type: 'aircraftCarrier', x: 96, y: 96, flightState: 'grounded' }
    const parkedCarrierF22 = {
      id: 'deck-1',
      type: 'f22Raptor',
      x: 96,
      y: 96,
      flightState: 'grounded',
      isAirUnit: true,
      carrierId: carrier.id,
      carrierOperation: { state: 'parked', carrierId: carrier.id }
    }
    const gameCtx = {
      canvas: { width: 800, height: 600 },
      getTransform: vi.fn(() => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })),
      drawImage: vi.fn(() => callOrder.push('shadow-composite')),
      globalAlpha: 1,
      save: vi.fn(() => callOrder.push('ctx.save')),
      restore: vi.fn(() => callOrder.push('ctx.restore')),
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 10 }))
    }

    renderer.textureManager.integratedSpriteSheetMode = true
    renderCityOverhangs.mockImplementation(() => callOrder.push('city-visuals'))
    renderer.mapRenderer.render.mockImplementation(() => callOrder.push('map'))
    renderer.buildingRenderer.renderOverhangs.mockImplementation(() => callOrder.push('raised-buildings'))
    renderer.buildingRenderer.renderBases.mockImplementation((_ctx, entities) => {
      callOrder.push(`building-bases:${entities.length}`)
    })
    renderer.movementTargetRenderer.refreshLandingSpots.mockImplementation(() => callOrder.push('landing-refresh'))
    renderer.movementTargetRenderer.renderLandingSpots.mockImplementation(() => callOrder.push('land-markers'))
    renderer.movementTargetRenderer.render.mockImplementation(() => callOrder.push('deck-markers-and-movement'))
    renderer.wreckRenderer.render.mockImplementation(() => callOrder.push('wrecks'))
    renderer.unitRenderer.renderUnitShadow = vi.fn((_ctx, unit) => callOrder.push(`shadow:${unit.id}`))
    renderer.unitRenderer.renderBases.mockImplementation((_ctx, entities) => {
      callOrder.push(`unit-bases:${entities.map(entity => entity.id).join(',') || 'none'}`)
    })
    renderer.effectsRenderer.render.mockImplementation(() => callOrder.push('effects'))
    renderer.harvesterHUD.render.mockImplementation(() => callOrder.push('harvester-hud'))
    renderer.buildingRenderer.renderOverlays.mockImplementation((_ctx, entities) => {
      callOrder.push(`building-overlays:${entities.length}`)
    })
    renderer.unitRenderer.renderOverlays.mockImplementation((_ctx, entities) => {
      callOrder.push(`unit-overlays:${entities.map(entity => entity.id).join(',') || 'none'}`)
    })
    renderer.buildingRenderer.renderHudHoverTooltip.mockImplementation(() => callOrder.push('building-tooltip'))
    renderer.uiRenderer.render.mockImplementation(() => callOrder.push('ui'))

    renderer.renderGame(
      gameCtx,
      { width: 800, height: 600 },
      [[{ type: 'land' }]],
      [{ id: 'factory-1', type: 'constructionYard', x: 0, y: 0, width: 2, height: 2 }],
      [exitingTank, groundedTank, airborneApache, parkedCarrierF22, carrier],
      [],
      [{ id: 'building-1', type: 'powerPlant', x: 2, y: 2, width: 2, height: 2 }],
      { x: 0, y: 0 },
      false,
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { entityImageOpacityLevel: 0, unitWrecks: [] }
    )

    expect(renderer.unitRenderer.renderOverlays.mock.calls).toHaveLength(3)
    for (const [, , , index] of renderer.unitRenderer.renderOverlays.mock.calls) {
      expect(index).toBe(renderer.frameEntityIndex)
    }
    expect(callOrder.indexOf('shadow:exiting')).toBeLessThan(callOrder.indexOf('building-bases:1'))
    expect(gameCtx.drawImage).toHaveBeenCalledWith(renderer.unitShadowLayer, 0, 0, 800, 600)
    expect(callOrder.indexOf('shadow-composite')).toBeLessThan(callOrder.indexOf('unit-bases:exiting'))
    expect(callOrder.indexOf('shadow:ground-1')).toBeLessThan(callOrder.indexOf('unit-bases:exiting'))
    expect(callOrder.indexOf('unit-bases:exiting')).toBeLessThan(callOrder.indexOf('building-bases:1'))
    expect(callOrder).not.toContain('unit-overlays:exiting')
    expect(callOrder.indexOf('unit-bases:ground-1,carrier-1')).toBeLessThan(callOrder.indexOf('raised-buildings'))
    expect(callOrder.indexOf('raised-buildings')).toBeLessThan(callOrder.indexOf('city-visuals'))
    expect(callOrder.indexOf('building-bases:1')).toBeLessThan(callOrder.indexOf('land-markers'))
    expect(callOrder.indexOf('landing-refresh')).toBeLessThan(callOrder.indexOf('land-markers'))
    expect(callOrder.indexOf('land-markers')).toBeLessThan(callOrder.indexOf('unit-bases:ground-1,carrier-1'))
    expect(callOrder.indexOf('unit-bases:ground-1,carrier-1')).toBeLessThan(callOrder.indexOf('deck-markers-and-movement'))
    expect(callOrder.indexOf('deck-markers-and-movement')).toBeLessThan(callOrder.indexOf('unit-bases:air-1,deck-1'))
    expect(callOrder).toContain('unit-bases:ground-1,carrier-1')
    expect(callOrder).toContain('unit-bases:air-1,deck-1')
    expect(callOrder).toContain('unit-overlays:ground-1,carrier-1')
    expect(callOrder).toContain('unit-overlays:air-1,deck-1')

    expect(callOrder.indexOf('unit-bases:ground-1,carrier-1')).toBeLessThan(callOrder.indexOf('city-visuals'))
    expect(callOrder.indexOf('city-visuals')).toBeLessThan(callOrder.indexOf('unit-overlays:ground-1,carrier-1'))
    expect(callOrder.indexOf('unit-bases:ground-1,carrier-1')).toBeLessThan(callOrder.indexOf('building-overlays:1'))
    expect(callOrder.indexOf('building-overlays:1')).toBeLessThan(callOrder.indexOf('unit-bases:air-1,deck-1'))
    expect(callOrder.indexOf('unit-overlays:ground-1,carrier-1')).toBeLessThan(callOrder.indexOf('unit-bases:air-1,deck-1'))
    expect(callOrder.indexOf('unit-bases:air-1,deck-1')).toBeLessThan(callOrder.indexOf('unit-overlays:air-1,deck-1'))
  })

  it('[U03716] keeps GPU procedural water active in water-only mode when custom sheets have no water tags', () => {
    const renderer = new Renderer()
    const gameCtx = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      globalAlpha: 1,
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 10 }))
    }
    const gpuContext = {
      viewport: vi.fn(),
      clearColor: vi.fn(),
      clear: vi.fn(),
      COLOR_BUFFER_BIT: 1
    }
    const gameCanvas = { width: 800, height: 600 }
    const gpuCanvas = { width: 800, height: 600 }
    const mapGrid = [[{ type: 'water' }, { type: 'land' }]]
    const gameState = { useIntegratedSpriteSheetMode: true, unitWrecks: [] }

    renderer.textureManager.integratedTagBuckets = {}
    renderer.mapRenderer.render.mockClear()

    renderer.renderGame(
      gameCtx,
      gameCanvas,
      mapGrid,
      [],
      [],
      [],
      [],
      { x: 0, y: 0 },
      false,
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      gameState,
      gpuContext,
      gpuCanvas
    )

    expect(renderer.gpuRenderer.render).toHaveBeenCalledWith(mapGrid, { x: 0, y: 0 }, gpuCanvas, { waterOnly: true })
    expect(renderer.mapRenderer.render).toHaveBeenCalledWith(
      gameCtx,
      mapGrid,
      { x: 0, y: 0 },
      gameCanvas,
      expect.objectContaining({ useIntegratedSpriteSheetMode: true, unitWrecks: [] }),
      null,
      { units: [], gpuStaticGround: false, skipBaseLayer: false, skipWaterSot: true, skipWaterBase: true, gpuRenderedResources: false, separateWaterLayer: false, gpuRenderedStreetTerrain: false }
    )
  })

  it.each([false, true])('[U03717] isolates default ground and procedural water with custom checkbox %s and no selected sheets', (customCheckbox) => {
    const renderer = new Renderer()
    renderer.textureManager.integratedSpriteSheetMode = false
    const gameCtx = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      globalAlpha: 1,
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 10 }))
    }
    const gpuContext = {
      viewport: vi.fn(),
      clearColor: vi.fn(),
      clear: vi.fn(),
      COLOR_BUFFER_BIT: 1
    }
    const gameCanvas = { width: 800, height: 600 }
    const gpuCanvas = { width: 800, height: 600 }
    const mapGrid = [[{ type: 'street' }, { type: 'water' }]]
    const gameState = { useIntegratedSpriteSheetMode: customCheckbox, unitWrecks: [] }

    renderer.textureManager.defaultStreetTagBuckets = {
      street: [{ image: { id: 'default-street-atlas' }, rect: { x: 0, y: 0, width: 64, height: 64 } }]
    }
    renderer.mapRenderer.render.mockClear()

    renderer.renderGame(
      gameCtx,
      gameCanvas,
      mapGrid,
      [],
      [],
      [],
      [],
      { x: 0, y: 0 },
      false,
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      gameState,
      gpuContext,
      gpuCanvas
    )

    expect(renderer.gpuRenderer.render).toHaveBeenCalledWith(mapGrid, { x: 0, y: 0 }, gpuCanvas, { waterOnly: true })
    expect(renderer.mapRenderer.render).toHaveBeenCalledWith(
      gameCtx,
      mapGrid,
      { x: 0, y: 0 },
      gameCanvas,
      expect.objectContaining({ useIntegratedSpriteSheetMode: customCheckbox, unitWrecks: [] }),
      null,
      { units: [], gpuStaticGround: false, skipBaseLayer: false, skipWaterSot: true, skipWaterBase: true, gpuRenderedResources: false, separateWaterLayer: false, gpuRenderedStreetTerrain: false }
    )
    expect(gameState.renderStats.gpuTerrain).toEqual(expect.objectContaining({
      waterOnly: true,
      streetAtlas: false
    }))
  })

  it('[U03718] does not use legacy GPU terrain when integrated custom water tiles are available', () => {
    const renderer = new Renderer()
    const gameCtx = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      globalAlpha: 1,
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 10 }))
    }
    const gpuContext = {
      viewport: vi.fn(),
      clearColor: vi.fn(),
      clear: vi.fn(),
      COLOR_BUFFER_BIT: 1
    }
    const gameCanvas = { width: 800, height: 600 }
    const gpuCanvas = { width: 800, height: 600 }
    const mapGrid = [[{ type: 'water' }, { type: 'land' }]]
    const gameState = { useIntegratedSpriteSheetMode: true, unitWrecks: [] }

    renderer.textureManager.integratedSpriteSheetMode = true
    renderer.textureManager.integratedTagBuckets = { water: [{ rect: { x: 0, y: 0, width: 64, height: 64 } }] }
    renderer.mapRenderer.render.mockClear()

    renderer.renderGame(
      gameCtx,
      gameCanvas,
      mapGrid,
      [],
      [],
      [],
      [],
      { x: 0, y: 0 },
      false,
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      gameState,
      gpuContext,
      gpuCanvas
    )

    expect(renderer.gpuRenderer).toBeNull()
    expect(renderer.mapRenderer.render).toHaveBeenCalledWith(
      gameCtx,
      mapGrid,
      { x: 0, y: 0 },
      gameCanvas,
      expect.objectContaining({ useIntegratedSpriteSheetMode: true, unitWrecks: [] }),
      null,
      { units: [], gpuStaticGround: false, skipBaseLayer: false, skipWaterSot: false, skipWaterBase: false, gpuRenderedResources: false, separateWaterLayer: false, gpuRenderedStreetTerrain: false }
    )
    expect(gpuContext.clear).toHaveBeenCalledWith(gpuContext.COLOR_BUFFER_BIT)
  })
})
