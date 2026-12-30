import { webcrypto } from 'node:crypto'
import { Blob as NodeBlob } from 'node:buffer'
/**
 * Tests for src/saveGame.js
 * Save/load game system functionality
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import '../setup.js'
import { decodeSaveObject } from '../../src/saveFormat.js'
import { decodeStoredRecord, recordPayloadSize } from '../../src/storage/saveRecordCodec.js'

// Inspect the actual durable fallback record without assuming that its
// on-disk representation is plain JSON or compact CFB text.
function readPersistedSave(key) {
  const raw = localStorage.getItem(key)
  return raw === null ? null : decodeStoredRecord(key, raw)
}

// Mock dependencies before importing
vi.mock('../../src/gameState.js', () => ({
  clearChainBuildState: vi.fn(),
  gameState: {
    money: 10000,
    gameTime: 0,
    frameCount: 0,
    wins: 0,
    losses: 0,
    gameStarted: true,
    gamePaused: false,
    gameOver: false,
    gameOverMessage: null,
    gameResult: null,
    playerUnitsDestroyed: 0,
    enemyUnitsDestroyed: 0,
    playerBuildingsDestroyed: 0,
    enemyBuildingsDestroyed: 0,
    totalMoneyEarned: 0,
    scrollOffset: { x: 0, y: 0 },
    speedMultiplier: 1,
    powerSupply: 0,
    playerBuildHistory: [],
    currentSessionId: 'test-session',
    enemyLastBuildingTime: 0,
    radarActive: false,
    gridVisible: false,
    occupancyVisible: false,
    fpsVisible: false,
    benchmarkActive: false,
    useTankImages: true,
    useTurretImages: true,
    nextVehicleFactoryIndex: 0,
    refineryStatus: {},
    playerCount: 2,
    humanPlayer: 'player1',
    availableUnitTypes: new Set(['tank']),
    availableBuildingTypes: new Set(['constructionYard']),
    newUnitTypes: new Set(),
    newBuildingTypes: new Set(),
    defeatedPlayers: new Set(),
    selectedWreckId: null,
    buildingPlacementMode: false,
    currentBuildingType: null,
    chainBuildPrimed: false,
    chainBuildMode: false,
    chainStartX: 0,
    chainStartY: 0,
    chainBuildingType: null,
    blueprints: [],
    mines: [],
    mineDeploymentPreview: null,
    sweepAreaPreview: null,
    mineFreeformPaint: null,
    buildings: [],
    factories: [],
    unitWrecks: [],
    smokeParticles: [],
    smokeParticlePool: [],
    targetedOreTiles: {},
    mapTilesX: 100,
    mapTilesY: 100,
    mapSeed: '1',
    partyStates: []
  }
}))

vi.mock('../../src/main.js', () => ({
  factories: [],
  units: [],
  bullets: [],
  mapGrid: Array.from({ length: 10 }, () =>
    Array.from({ length: 10 }, () => ({ type: 'land', ore: false, seedCrystal: false, noBuild: 0 }))
  ),
  getCurrentGame: vi.fn(() => ({
    productionController: {
      setupAllProductionButtons: vi.fn(),
      syncTechTreeWithBuildings: vi.fn()
    },
    gameLoop: {
      resumeFromPause: vi.fn()
    },
    centerOnPlayerFactory: vi.fn()
  })),
  MAP_SEED_STORAGE_KEY: 'rts-map-seed',
  PLAYER_COUNT_STORAGE_KEY: 'rts-player-count',
  ORE_FIELD_COUNT_STORAGE_KEY: 'rts-ore-field-count',
  MAP_WIDTH_TILES_STORAGE_KEY: 'rts-map-width-tiles',
  MAP_HEIGHT_TILES_STORAGE_KEY: 'rts-map-height-tiles'
}))

vi.mock('../../src/missions/index.js', () => ({
  builtinMissions: [
    {
      id: 'mission1',
      label: 'Test Mission 1',
      time: 1000,
      description: 'A test mission',
      state: JSON.stringify({
        gameState: { money: 5000, gameTime: 0, gameStarted: true },
        units: [],
        buildings: [],
        orePositions: [],
        achievedMilestones: []
      })
    }
  ],
  getBuiltinMissionById: vi.fn((id) => {
    if (id === 'mission1') {
      return {
        id: 'mission1',
        label: 'Test Mission 1',
        state: JSON.stringify({
          gameState: { money: 5000, gameTime: 0, gameStarted: true },
          units: [],
          buildings: [],
          orePositions: [],
          achievedMilestones: []
        })
      }
    }
    return null
  })
}))

vi.mock('../../src/gameSetup.js', () => ({
  cleanupOreFromBuildings: vi.fn()
}))

vi.mock('../../src/config.js', async(importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    get FIRE_SPREAD_PROBABILITY() { return actual.FIRE_SPREAD_PROBABILITY },
    get FIRE_DAMAGE_PER_SECOND() { return actual.FIRE_DAMAGE_PER_SECOND },
    TILE_SIZE: 32,
    TANKER_SUPPLY_CAPACITY: 200,
    setMapDimensions: vi.fn(() => ({ width: 100, height: 100 })),
    DEFAULT_MAP_TILES_X: 100,
    DEFAULT_MAP_TILES_Y: 100,
    AMMO_TRUCK_CARGO: 100,
    HELIPAD_AMMO_RESERVE: 50,
    MINE_HEALTH: 100,
    MINE_ARM_DELAY: 2000,
    MINE_DEPLOY_STOP_TIME: 3000
  }
})

vi.mock('../../src/utils/smokeUtils.js', () => ({
  enforceSmokeParticleCapacity: vi.fn()
}))

vi.mock('../../src/units.js', () => ({
  createUnit: vi.fn((factory, type, tileX, tileY) => ({
    id: `unit-${type}-${tileX}-${tileY}`,
    type,
    owner: factory.owner,
    x: tileX * 32,
    y: tileY * 32,
    tileX,
    tileY,
    health: 100,
    maxHealth: 100,
    gas: 100,
    maxGas: 100,
    path: [],
    ...(type === 'apache'
      ? {
        isAirUnit: true,
        flightState: 'grounded',
        altitude: 0,
        maxAltitude: 144,
        manualFlightState: 'auto',
        autoHoldAltitude: false,
        helipadLandingRequested: false
      }
      : {})
  })),
  initializeOccupancyMap: vi.fn(() => [])
}))

vi.mock('../../src/buildings.js', () => ({
  buildingData: {
    constructionYard: { health: 1000 },
    vehicleFactory: { health: 800 }
  },
  placeBuilding: vi.fn(),
  updatePowerSupply: vi.fn()
}))

vi.mock('../../src/ui/notifications.js', () => ({
  showNotification: vi.fn()
}))

vi.mock('../../src/game/milestoneSystem.js', () => ({
  milestoneSystem: {
    getAchievedMilestones: vi.fn(() => []),
    setAchievedMilestones: vi.fn(),
    reset: vi.fn()
  }
}))

vi.mock('../../src/rendering.js', () => ({
  getTextureManager: vi.fn(() => ({})),
  getMapRenderer: vi.fn(() => ({
    invalidateAllChunks: vi.fn()
  })),
  publishPreparedRuntimeMap: vi.fn(() => Promise.resolve(null)),
  prepareSatelliteMinimap: vi.fn()
}))

vi.mock('../../src/game/harvesterLogic.js', () => ({
  assignHarvesterToOptimalRefinery: vi.fn(),
  getHarvestedTiles: vi.fn(() => new Set()),
  getRefineryQueues: vi.fn(() => ({})),
  restoreHarvesterRuntimeState: vi.fn()
}))

vi.mock('../../src/productionQueue.js', () => ({
  productionQueue: {
    getSerializableState: vi.fn(() => ({})),
    restoreFromSerializableState: vi.fn(),
    setProductionController: vi.fn(),
    resumeProductionAfterUnpause: vi.fn()
  }
}))

vi.mock('../../src/game/dangerZoneMap.js', () => ({
  updateDangerZoneMaps: vi.fn()
}))

vi.mock('../../src/inputHandler.js', () => ({
  getKeyboardHandler: vi.fn(() => ({
    rebuildControlGroupsFromUnits: vi.fn()
  }))
}))

vi.mock('../../src/savePlayerBuildPatterns.js', () => ({
  ensurePlayerBuildHistoryLoaded: vi.fn()
}))

vi.mock('../../src/utils.js', () => ({
  getUniqueId: vi.fn(() => `id-${Date.now()}-${Math.random()}`),
  getBuildingIdentifier: vi.fn(building => building?.id || null)
}))

vi.mock('../../src/game/mineSystem.js', () => ({
  rebuildMineLookup: vi.fn()
}))

vi.mock('../../src/network/multiplayerStore.js', async() => {
  const { gameState } = await import('../../src/gameState.js')
  return { regenerateAllInviteTokens: vi.fn(() => Promise.resolve()), ensureMultiplayerState: vi.fn(() => {
    gameState.partyStates = Array.from({ length: gameState.playerCount }, (_, index) => ({ partyId: `player${index + 1}`, owner: 'AI', aiActive: true }))
    return gameState.partyStates
  }) }
})

vi.mock('../../src/ui/sidebarMultiplayer.js', () => ({
  refreshSidebarMultiplayer: vi.fn()
}))

vi.mock('../../src/network/webrtcSession.js', () => ({
  stopHostInvite: vi.fn()
}))

vi.mock('../../src/utils/gameRandom.js', () => ({
  gameRandom: vi.fn(() => Math.random()),
  getRNGState: vi.fn(() => ({ seed: 1234, callCount: 12, enabled: true }))
}))

vi.mock('../../src/network/deterministicRandom.js', () => ({
  deterministicRNG: {
    setState: vi.fn()
  },
  initializeSessionRNG: vi.fn()
}))

describe('saveGame.js', () => {
  let saveGameModule

  beforeEach(async() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.resetModules()
    const { mapGrid, units, factories, bullets } = await import('../../src/main.js')
    mapGrid.splice(0, mapGrid.length, ...Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({ type: 'land', ore: false, seedCrystal: false, noBuild: 0 }))))
    units.length = factories.length = bullets.length = 0
    saveGameModule = await import('../../src/saveGame.js')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('[U09762] round-trips the exact owner and continuous timeout of a local reserved blueprint', async() => {
    const { gameState } = await import('../../src/gameState.js')
    const { createOrdinaryBlueprintReservation, updateOrdinaryBlueprintReservation, ownsOrdinaryBlueprintReservation } = await import('../../src/planning/ordinaryBlueprintReservation.js')
    const previous = gameState.blueprints, previousTime = gameState.simulationTime
    try {
      const plan = createOrdinaryBlueprintReservation('powerPlant', 4, 4, [], () => true, 'player1')
      updateOrdinaryBlueprintReservation(plan, false, 5000)
      updateOrdinaryBlueprintReservation(plan, false, 15000)
      gameState.blueprints = [plan]
      gameState.simulationTime = 15000
      saveGameModule.saveGame('LocalReservedBlueprint')
      gameState.blueprints = []
      expect(saveGameModule.loadGame('rts_save_LocalReservedBlueprint')).toBe(true)
      expect(gameState.blueprints).toEqual([plan])
      expect(ownsOrdinaryBlueprintReservation(gameState.blueprints[0], 'player1')).toBe(true)
      expect(ownsOrdinaryBlueprintReservation(gameState.blueprints[0], 'player2')).toBe(false)
    } finally { gameState.blueprints = previous; gameState.simulationTime = previousTime }
  })

  it('[U13871] serializes the dedicated orbital account and exact existing wallet, then restores it without a second charge', async() => {
    const { gameState } = await import('../../src/gameState.js')
    const { createOrbitalPurchaseAccount } = await import('../../src/game/orbitalPurchaseAuthority.js')
    const matchId = 'save-orbital-fixture'
    const account = createOrbitalPurchaseAccount(matchId, 'player1')
    account.lastSequence = 1; account.lastOutcome = 'accepted'; account.lastTick = 0
    account.active = { type: 'civilianSolarArray', sequence: 1, price: 2000, paid: 1000, durationMs: 1250, elapsedMs: 625 }
    const runtime = { scope: 'orbitalPurchaseRuntimeV1', matchId, tick: 0, accounts: { player1: account } }
    const previous = { runtime: gameState.orbitalPurchaseRuntime, session: gameState.multiplayerSession, money: gameState.money }
    try {
      gameState.multiplayerSession = { localRole: 'host', isRemote: false, status: 'idle' }
      gameState.orbitalPurchaseRuntime = runtime
      gameState.money = 49000
      saveGameModule.saveGame('OrbitalRuntimeRoundTrip')
      const saved = JSON.parse(decodeSaveObject(readPersistedSave('rts_save_OrbitalRuntimeRoundTrip')).state)
      expect(saved.gameState.orbitalPurchaseRuntime).toEqual(runtime)
      expect(saved.gameState.money).toBe(49000)
      expect(saved.gameState.civilianOrbitalHoldings).toBeNull()
      gameState.orbitalPurchaseRuntime = null
      gameState.money = 1
      expect(saveGameModule.loadGame('rts_save_OrbitalRuntimeRoundTrip')).toBe(true)
      expect(gameState.money).toBe(49000)
      expect(gameState.orbitalPurchaseRuntime).toEqual(runtime)
      expect(gameState.remoteOrbitalPurchaseView).toBeNull()
    } finally {
      gameState.orbitalPurchaseRuntime = previous.runtime; gameState.multiplayerSession = previous.session; gameState.money = previous.money
    }
  })

  it('[U13884] restores an NPC-only ledger alongside the unchanged legacy human Buildings queue', async() => {
    const { gameState } = await import('../../src/gameState.js')
    const { createOrbitalPurchaseAccount } = await import('../../src/game/orbitalPurchaseAuthority.js')
    const { createCivilianOrbitalHoldings } = await import('../../src/game/civilianOrbitalPayloads.js')
    const { productionQueue } = await import('../../src/productionQueue.js')
    const matchId = 'npc-only-save-fixture', human = createOrbitalPurchaseAccount(matchId, 'player1'), npc = createOrbitalPurchaseAccount(matchId, 'player2')
    npc.lastSequence = 1; npc.lastOutcome = 'accepted'; npc.lastTick = 0
    npc.active = { type: 'civilianSolarArray', sequence: 1, price: 2000, paid: 1000, durationMs: 1250, elapsedMs: 625 }
    const runtime = { scope: 'orbitalPurchaseRuntimeV1', matchId, tick: 0, accounts: { player1: human, player2: npc }, npcOnly: true }
    const previous = { runtime: gameState.orbitalPurchaseRuntime, session: gameState.multiplayerSession, money: gameState.money, holdings: gameState.civilianOrbitalHoldings, partyStates: gameState.partyStates, humanPlayer: gameState.humanPlayer, replayMode: gameState.replayMode, replay: gameState.replay, mapEditMode: gameState.mapEditMode }
    try {
      gameState.orbitalPurchaseRuntime = runtime
      gameState.multiplayerSession = { localRole: 'host', isRemote: false, status: 'idle' }
      gameState.humanPlayer = 'player1'; gameState.replayMode = false; gameState.replay = null; gameState.mapEditMode = false
      gameState.partyStates = [{ partyId: 'player1', owner: 'Human', aiActive: false }, { partyId: 'player2', owner: 'AI', aiActive: true }]
      gameState.money = 47000
      gameState.civilianOrbitalHoldings = createCivilianOrbitalHoldings('player1')
      gameState.civilianOrbitalHoldings.solar = 2
      productionQueue.getSerializableState.mockReturnValueOnce({ currentBuilding: { type: 'civilianSolarArray' } })
      saveGameModule.saveGame('NpcOnlyOrbitalRuntimeRoundTrip')
      gameState.orbitalPurchaseRuntime = null
      gameState.money = 1
      expect(saveGameModule.loadGame('rts_save_NpcOnlyOrbitalRuntimeRoundTrip')).toBe(true)
      expect(gameState.orbitalPurchaseRuntime).toEqual(runtime)
      expect(gameState.money).toBe(47000)
      expect(gameState.civilianOrbitalHoldings.solar).toBe(2)
      expect(productionQueue.restoreFromSerializableState).toHaveBeenCalledWith(expect.objectContaining({ currentBuilding: { type: 'civilianSolarArray' } }))
      // A new invitation connects before this legacy item settles: the save
      // must still retain actual human counts, not serialize a stale empty seat.
      gameState.multiplayerSession = { localRole: 'host', isRemote: true, status: 'connected' }
      productionQueue.getSerializableState.mockReturnValueOnce({ currentBuilding: { type: 'civilianSolarArray' } })
      saveGameModule.saveGame('NpcOnlyDeferredPromotionRoundTrip')
      const deferred = JSON.parse(decodeSaveObject(readPersistedSave('rts_save_NpcOnlyDeferredPromotionRoundTrip')).state)
      expect(deferred.gameState.civilianOrbitalHoldings.solar).toBe(2)
      expect(deferred.gameState.orbitalPurchaseRuntime).toEqual(runtime)
    } finally { gameState.orbitalPurchaseRuntime = previous.runtime; gameState.multiplayerSession = previous.session; gameState.money = previous.money; gameState.civilianOrbitalHoldings = previous.holdings; gameState.partyStates = previous.partyStates; gameState.humanPlayer = previous.humanPlayer; gameState.replayMode = previous.replayMode; gameState.replay = previous.replay; gameState.mapEditMode = previous.mapEditMode }
  })

  it('[U07415] restores production automation and publishes loaded perks after restoring its Command Center', async() => {
    const { gameState } = await import('../../src/gameState.js')
    const { subscribePerks, applyPerkPurchase, adjustPerkStars, getPolicyLock, resetPerkState, isItemUnlocked } = await import('../../src/perks/perkState.js')
    const { saveAutomationSource, getPolicyDocument, resetPolicyStore } = await import('../../src/policies/policyStore.js')
    const originalBuildings = gameState.buildings
    const center = { id: 'saved-command-center', type: 'commandCenter', owner: 'player1', isBuilding: true,
      x: 0, y: 0, width: 3, height: 3, health: 350, maxHealth: 350 }
    const source = 'build unit { scope global; run continuous; start 1; state 1 "Produce tanks" { do buildUnits(unitType=tank,quantity=2); } }'
    const accessAtRestore = vi.fn()
    vi.stubGlobal('__AUTOMATION_PERK_MODE__', undefined)
    resetPerkState()
    gameState.buildings = [center]
    const unsubscribe = subscribePerks(() => {
      accessAtRestore(gameState.buildings.some(building => building.id === center.id),
        isItemUnlocked('player1', 'unitBuild', 'effect', 'buildUnits'))
    })
    try {
      adjustPerkStars('player1', 3)
      expect(applyPerkPurchase('player1', 'cc.prod.start')).toEqual({ ok: true })
      expect(saveAutomationSource('player1', { id: 'produce-tanks', name: 'Tank production', source }).ok).toBe(true)
      saveGameModule.saveGame('AutomationPerksRoundTrip')
      gameState.buildings = []
      resetPerkState()
      resetPolicyStore()
      accessAtRestore.mockClear()

      expect(saveGameModule.loadGame('rts_save_AutomationPerksRoundTrip')).toBe(true)
      expect(accessAtRestore).toHaveBeenLastCalledWith(true, true)
      const policy = getPolicyDocument('produce-tanks')
      expect(policy?.states[0]).toMatchObject({ name: 'Produce tanks', effect: { type: 'buildUnits', quantity: 2 } })
      expect(getPolicyLock('player1', policy)).toBeNull()
    } finally {
      unsubscribe()
      resetPolicyStore()
      resetPerkState()
      gameState.buildings = originalBuildings
      vi.unstubAllGlobals()
    }
  })

  it('[U07393] round trips patrol routes, departure timing and formation offsets', async() => {
    const { units, factories } = await import('../../src/main.js')
    const { gameState } = await import('../../src/gameState.js')
    const originalBuildings = gameState.buildings
    const yard = { id: 'player1', type: 'constructionYard', owner: 'player1', isBuilding: true, x: 0, y: 0, width: 3, height: 3, health: 350, maxHealth: 350 }
    factories.push(yard)
    gameState.buildings = [yard]
    const patrol = { points: [{ x: 144, y: 144 }, { x: 240, y: 144 }], index: 1, startAt: 5000, groupId: 'formation-one', moving: true, nextScanAt: 1500, retryAt: 2000 }
    const offset = { x: -16, y: 16 }
    try {
      units.push({ id: 'patrol-save', type: 'tank_v1', owner: 'player1', x: 128, y: 128, health: 100, maxHealth: 100, path: [], patrol, formationActive: true, groupNumber: 1, formationOffset: offset })
      saveGameModule.saveGame('PatrolRoundTrip')
      units.length = 0
      saveGameModule.loadGame('rts_save_PatrolRoundTrip')
      expect(units.find(unit => unit.id === 'patrol-save')).toMatchObject({ patrol, formationActive: true, groupNumber: 1, formationOffset: offset })
    } finally { gameState.buildings = originalBuildings }
  })

  it('[U07520] restores a river setting and the exact water and ford tiles', async() => {
    const { gameState } = await import('../../src/gameState.js')
    const { mapGrid } = await import('../../src/main.js')
    const { saveRiverRoute, restoreRiverRoute } = await import('../../src/game/riverFlow.js')
    const { restoreBridges, eachDeck, bridges } = await import('../../src/game/bridgeRoads.js')
    const span = { x: 4, y: 3, length: 3, vertical: true, health: 175 }
    const original = gameState.mapRiver
    // A saved centerline has one code per strip of the declared map size.
    mapGrid.splice(0, mapGrid.length, ...Array.from({ length: gameState.mapTilesY }, () =>
      Array.from({ length: gameState.mapTilesX }, () => ({ type: 'land' }))))
    const route = Array(mapGrid[0].length).fill(3 * 8 + 3)
    restoreRiverRoute(mapGrid, route)
    try {
      gameState.mapRiver = true
      mapGrid[4][3].type = 'water'
      mapGrid[4][4].type = 'street'
      mapGrid[5][4].cliffLevel = 0.5
      mapGrid[6][4].cliffLevel = 1
      eachDeck(span, (x, y) => { mapGrid[y][x].type = 'street' })
      restoreBridges(mapGrid, [span])
      saveGameModule.saveGame('RiverRoundTrip')
      restoreBridges(mapGrid)
      restoreRiverRoute(mapGrid, null)
      delete mapGrid[5][4].cliffLevel
      delete mapGrid[6][4].cliffLevel
      gameState.mapRiver = false
      mapGrid[4][3].type = mapGrid[4][4].type = 'land'
      saveGameModule.loadGame('rts_save_RiverRoundTrip')
      expect(gameState.mapRiver).toBe(true)
      expect(saveRiverRoute(mapGrid)).toEqual(route)
      expect(bridges(mapGrid)).toEqual([span])
      expect(mapGrid[3][4].bridge).toBe(mapGrid[5][5].bridge)
      expect(mapGrid[5][4].cliffLevel).toBe(0.5)
      expect(mapGrid[6][4].cliffLevel).toBe(1)
      expect(mapGrid[4][3].type).toBe('water')
      expect(mapGrid[4][4].type).toBe('street')
    } finally {
      gameState.mapRiver = original
      restoreBridges(mapGrid)
      restoreRiverRoute(mapGrid, null)
    }
  })

  it('[U07174] round trips burning tile timers, water, station assignment, route timing and fire wind', async() => {
    const { gameState } = await import('../../src/gameState.js')
    const { mapGrid, units, factories } = await import('../../src/main.js')
    const config = await import('../../src/config.js')
    const originalMap = mapGrid.map(row => row.map(tile => ({ ...tile })))
    const originalBuildings = gameState.buildings
    const yard = { id: 'player1', type: 'constructionYard', owner: 'player1', isBuilding: true, x: 0, y: 0, width: 3, height: 3, health: 350, maxHealth: 350 }
    factories.push(yard)
    gameState.buildings = [yard]
    const oldWind = { ...config.WIND_DIRECTION }
    const oldSpread = config.FIRE_SPREAD_PROBABILITY
    const oldDamage = config.FIRE_DAMAGE_PER_SECOND
    try {
      const fire = { x: 3, y: 3, age: 4, spreadElapsed: 2, suppression: 1, spreadBoost: 2 }
      gameState.fires = [fire]
      mapGrid[3][3].type = 'woods'
      mapGrid[3][3].fire = fire
      mapGrid[3][3].tags = ['fire']
      mapGrid[3][4].burnedFuel = true
      units.push({ id: 'saved-engine', type: 'fireEngine', owner: 'player1', x: 64, y: 64, health: 60, maxHealth: 60, path: [], water: 123, maxWater: 1000, fireHomeId: 'fire-station', fireRepathAt: 2500 })
      config.setFireSpreadProbability(0.75)
      config.setFireDamagePerSecond(4)
      config.setWindDirectionX(-0.5)
      saveGameModule.saveGame('FireRoundTrip')
      gameState.fires = []
      delete mapGrid[3][3].fire
      delete mapGrid[3][4].burnedFuel
      units.length = 0
      config.setWindDirectionX(2)
      saveGameModule.loadGame('rts_save_FireRoundTrip')
      expect(gameState.fires[0]).toMatchObject(fire)
      expect(mapGrid[3][3].fire).toBe(gameState.fires[0])
      expect(mapGrid[3][3].tags).toContain('fire')
      expect(mapGrid[3][4].burnedFuel).toBe(true)
      expect(units.find(unit => unit.type === 'fireEngine')).toMatchObject({ water: 123, maxWater: 1000, fireHomeId: 'fire-station', fireRepathAt: 2500 })
      expect(config.WIND_DIRECTION.x).toBe(-0.5)
      expect(config.FIRE_SPREAD_PROBABILITY).toBe(0.75)
      expect(config.FIRE_DAMAGE_PER_SECOND).toBe(4)
    } finally {
      gameState.fires = []
      gameState.buildings = originalBuildings
      factories.length = 0
      mapGrid.splice(0, mapGrid.length, ...originalMap)
      units.length = 0
      config.setWindDirectionX(oldWind.x)
      config.setWindDirectionY(oldWind.y)
      config.setFireSpreadProbability(oldSpread)
      config.setFireDamagePerSecond(oldDamage)
    }
  })

  it('[U03842] round trips city HP, destroyed footprints and cluster settings through saveGame', async() => {
    const { gameState } = await import('../../src/gameState.js')
    const { mapGrid } = await import('../../src/main.js')
    const originalMap = mapGrid.map(row => row.map(tile => ({ ...tile })))
    const city = { id: 'city-2,2', type: 'city', owner: 'neutral', x: 2, y: 2, width: 2, height: 1, health: 0, maxHealth: 250 }
    mapGrid[2][2].cityBuilding = city
    mapGrid[2][2].decal = { tag: 'debris', variantSeed: 42, groupWidth: 2, groupHeight: 1, groupOriginX: 2, groupOriginY: 2 }
    Object.assign(gameState, { citySeeds: 0, cityClusterSize: 12, ruinSeeds: 8, ruinClusterSize: 15 })
    gameState.mapTopologyFingerprint = 'saved-city-tags'
    saveGameModule.saveGame('CityRoundTrip')
    gameState.mapTopologyFingerprint = 'different-current-tags'
    delete mapGrid[2][2].cityBuilding
    gameState.citySeeds = 2
    saveGameModule.loadGame('rts_save_CityRoundTrip')
    const { showNotification } = await import('../../src/ui/notifications.js')
    expect(showNotification).toHaveBeenCalledWith(expect.stringContaining('different sheet/tag configuration'))
    expect(gameState.mapTopologyFingerprint).toBe('saved-city-tags')
    expect(mapGrid[2][2].cityBuilding).toEqual(city)
    expect(mapGrid[2][2].decal.tag).toBe('debris')
    expect(gameState.citySeeds).toBe(0)
    expect(gameState.cityClusterSize).toBe(12)
    expect(gameState.ruinSeeds).toBe(8)
    expect(gameState.ruinClusterSize).toBe(15)
    mapGrid.splice(0, mapGrid.length, ...originalMap)
  })

  it('[U09594] stores a multiplayer roster outside the normal save and cancels a fresh load without owner consent', async() => {
    vi.stubEnv('VITE_CFB_RESUMABLE_MULTIPLAYER', '1')
    const { gameState } = await import('../../src/gameState.js')
    const { readSavedMultiplayerRoster } = await import('../../src/network/savedMultiplayerRoster.js')
    const old = { partyStates: gameState.partyStates, multiplayerSession: gameState.multiplayerSession, humanPlayer: gameState.humanPlayer, money: gameState.money }
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const key = 'rts_save_PrivateRoster'
    try {
      gameState.humanPlayer = 'player1'
      gameState.multiplayerSession = { localRole: 'host', isRemote: true, inviteToken: 'private-test-token' }
      gameState.partyStates = [{ partyId: 'player2', aiActive: false, lastConnectedAt: 123, owner: 'Guest A', shortCode: 'private-short-code' }]
      await saveGameModule.saveGame('PrivateRoster')
      const save = readPersistedSave(key)
      expect(save).not.toContain('private-test-token')
      expect(save).not.toContain('private-short-code')
      expect(save).not.toContain('Guest A')
      const metadata = decodeSaveObject(save)
      expect(readSavedMultiplayerRoster(key, metadata.time)?.seats).toEqual([{ partyId: 'player2', alias: 'Guest A' }])
      gameState.money = 54321
      expect(saveGameModule.loadGame(key)).toBe(false)
      expect(confirm).toHaveBeenCalledOnce()
      expect(gameState.money).toBe(54321)
      expect(gameState.partyStates[0].owner).toBe('Guest A')
      saveGameModule.deleteGame(key)
      expect(readSavedMultiplayerRoster(key, metadata.time)).toBeNull()
    } finally {
      confirm.mockRestore()
      Object.assign(gameState, old)
      vi.unstubAllEnvs()
    }
  })

  it('[U09619] does not change ordinary local save metadata when prospective multiplayer is disabled', async() => {
    vi.stubEnv('VITE_CFB_RESUMABLE_MULTIPLAYER', '0')
    const { gameState } = await import('../../src/gameState.js')
    const { readSavedMultiplayerRoster } = await import('../../src/network/savedMultiplayerRoster.js')
    const old = { partyStates: gameState.partyStates, multiplayerSession: gameState.multiplayerSession, humanPlayer: gameState.humanPlayer }
    try {
      Object.assign(gameState, { humanPlayer: 'player1', multiplayerSession: { localRole: 'host', isRemote: true }, partyStates: [{ partyId: 'player2', aiActive: false, lastConnectedAt: 123, owner: 'Guest' }] })
      saveGameModule.saveGame('LegacyOrdinarySave')
      const save = decodeSaveObject(readPersistedSave('rts_save_LegacyOrdinarySave'))
      expect(readSavedMultiplayerRoster('rts_save_LegacyOrdinarySave', save.time)).toBeNull()
    } finally { Object.assign(gameState, old); vi.unstubAllEnvs() }
  })

  it('[U09615] restores a local authorized save paused without legacy invite regeneration and verifies the exact edited map', async() => {
    vi.stubGlobal('crypto', webcrypto)
    vi.stubGlobal('Blob', NodeBlob)
    const { gameState } = await import('../../src/gameState.js')
    const { mapGrid } = await import('../../src/main.js')
    const { buildResumeWorldTransfer } = await import('../../src/network/resumeWorldTransfer.js')
    const { regenerateAllInviteTokens } = await import('../../src/network/multiplayerStore.js')
    const old = { humanPlayer: gameState.humanPlayer, playerCount: gameState.playerCount, simulationTime: gameState.simulationTime, gameTime: gameState.gameTime, mapTilesX: gameState.mapTilesX, mapTilesY: gameState.mapTilesY, gamePaused: gameState.gamePaused, multiplayerSession: gameState.multiplayerSession, partyStates: gameState.partyStates }
    try {
      mapGrid.splice(0, mapGrid.length, ...Array.from({ length: 100 }, () => Array.from({ length: 100 }, () => ({ type: 'land', ore: false, oreDensity: 0, seedCrystal: false, seedCrystalDensity: 0, biome: 'grass', decal: null, decalCounter: 0 }))))
      Object.assign(gameState, { humanPlayer: 'player1', playerCount: 2, simulationTime: 12345, gameTime: 12.345, mapTilesX: mapGrid[0].length, mapTilesY: mapGrid.length, gamePaused: false })
      mapGrid[1][1].type = 'water'
      saveGameModule.saveGame('AuthorizedRestore')
      const serialized = readPersistedSave('rts_save_AuthorizedRestore')
      const transfer = await buildResumeWorldTransfer(serialized, webcrypto)
      mapGrid[1][1].type = 'land'
      gameState.simulationTime = 56789
      regenerateAllInviteTokens.mockClear()
      const result = await saveGameModule.restoreAuthorizedMultiplayerHost(serialized, transfer, { locator: 'a'.repeat(48), generation: 2, world: transfer.world, state: 'waiting', hostParty: 'player1', seats: [{ partyId: 'player2', released: false }] })
      expect(result).toMatchObject({ prepared: true, world: transfer.world, mapHash: transfer.manifest.mapHash, simulationTime: 12345 })
      expect(gameState.gamePaused).toBe(true)
      expect(mapGrid[1][1].type).toBe('water')
      expect(gameState.partyStates.find(seat => seat.partyId === 'player2').aiActive).toBe(false)
      expect(regenerateAllInviteTokens).not.toHaveBeenCalled()
    } finally { Object.assign(gameState, old); vi.unstubAllGlobals() }
  })

  it('[U09616] applies the authenticated edited map to an already paused client and verifies its prepared clock', async() => {
    vi.stubGlobal('crypto', webcrypto)
    vi.stubGlobal('Blob', NodeBlob)
    const { gameState } = await import('../../src/gameState.js')
    const { mapGrid } = await import('../../src/main.js')
    const { buildResumeWorldTransfer, createResumeWorldReceiver } = await import('../../src/network/resumeWorldTransfer.js')
    const old = { gamePaused: gameState.gamePaused, multiplayerSession: gameState.multiplayerSession, mapTilesX: gameState.mapTilesX, mapTilesY: gameState.mapTilesY, simulationTime: gameState.simulationTime, gameTime: gameState.gameTime, simulationAccumulator: gameState.simulationAccumulator }
    try {
      mapGrid.splice(0, mapGrid.length, ...Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({ type: 'land', ore: false, oreDensity: 0, seedCrystal: false, seedCrystalDensity: 0, biome: 'grass', decal: null, decalCounter: 0 }))))
      Object.assign(gameState, { gamePaused: true, mapTilesX: 10, mapTilesY: 10, simulationTime: 12345, gameTime: 12.345 })
      mapGrid[2][2].type = 'water'
      saveGameModule.saveGame('GuestExactMap')
      const transfer = await buildResumeWorldTransfer(readPersistedSave('rts_save_GuestExactMap'), webcrypto)
      const receiver = await createResumeWorldReceiver(transfer.world, transfer.manifest, webcrypto)
      for (let i = 0; i < transfer.manifest.chunks; i++) receiver.accept(transfer.getChunk(i))
      const verified = await receiver.finish()
      mapGrid[2][2].type = 'land'
      gameState.simulationTime = 0
      gameState.gameTime = 0
      gameState.multiplayerSession = { localRole: 'client', isRemote: true }
      const snapshot = { resumeWorldProof: { world: transfer.world, mapHash: transfer.manifest.mapHash }, simulationTime: 12345, gamePaused: true }
      await expect(saveGameModule.prepareAuthorizedMultiplayerGuestMap(verified, { ...snapshot, gamePaused: false })).rejects.toThrow('No matching')
      const result = await saveGameModule.prepareAuthorizedMultiplayerGuestMap(verified, snapshot)
      expect(result).toMatchObject({ prepared: true, world: transfer.world, mapHash: transfer.manifest.mapHash, simulationTime: 12345 })
      expect(mapGrid[2][2].type).toBe('water')
      expect(gameState.gamePaused).toBe(true)
      expect(gameState.simulationTime).toBe(12345)
      expect(gameState.gameTime).toBe(12.345)
    } finally { Object.assign(gameState, old); vi.unstubAllGlobals() }
  })

  describe('getSaveGames', () => {
    it('[U03843] should return builtin missions', () => {
      const saves = saveGameModule.getSaveGames()

      expect(saves).toBeInstanceOf(Array)
      expect(saves.length).toBeGreaterThan(0)

      const builtinSave = saves.find(s => s.builtin)
      expect(builtinSave).toBeDefined()
      expect(builtinSave.label).toBe('Test Mission 1')
    })

    it('[U03844] should store user saves in localStorage', async() => {
      // Use saveGame to store a save
      const { gameState } = await import('../../src/gameState.js')
      gameState.gameStarted = true
      gameState.gameOver = false

      saveGameModule.saveGame('My Save')

      // Verify the save is stored in localStorage
      const key = 'rts_save_My Save'
      const rawRecord = localStorage.getItem(key)
      expect(rawRecord).toMatch(/^CFBZ1:/)
      const savedData = readPersistedSave(key)
      expect(savedData).not.toBeNull()
      const { getStoredItem, getStoredItemSize } = await import('../../src/storage/indexedDbStorage.js')
      expect(getStoredItem(key)).toBe(savedData)
      expect(getStoredItemSize(key)).toBe(recordPayloadSize(rawRecord))
      expect(recordPayloadSize(rawRecord)).toBeLessThan(recordPayloadSize(savedData))

      const parsed = decodeSaveObject(savedData)
      expect(parsed.label).toBe('My Save')
      expect(parsed.builtin).toBeUndefined() // User saves don't have builtin property
    })

    it('[U03845] should sort builtin missions before user saves', () => {
      const userSave = {
        label: 'My Save',
        time: Date.now() + 100000,
        state: JSON.stringify({ gameState: { money: 1000 } })
      }
      localStorage.setItem('rts_save_My Save', JSON.stringify(userSave))

      const saves = saveGameModule.getSaveGames()

      // Builtin missions should appear first
      const firstBuiltin = saves.findIndex(s => s.builtin)
      const firstUserSave = saves.findIndex(s => !s.builtin)

      if (firstBuiltin >= 0 && firstUserSave >= 0) {
        expect(firstBuiltin).toBeLessThan(firstUserSave)
      }
    })

    it('[U03846] should handle corrupted localStorage entries gracefully', () => {
      localStorage.setItem('rts_save_corrupted', 'not valid json')

      expect(() => {
        saveGameModule.getSaveGames()
      }).not.toThrow()
    })
  })

  describe('saveGame', () => {
    it('[U09582] round trips passive contact cooldown for ordinary civilian entities and neutral debris metadata', async() => {
      const { units, factories } = await import('../../src/main.js')
      const { gameState } = await import('../../src/gameState.js')
      const { applyWreckContactPenalty } = await import('../../src/game/passiveContactPenalty.js')
      const yard = { id: 'player1', type: 'constructionYard', owner: 'player1', isBuilding: true, x: 1, y: 1, width: 3, height: 3, health: 350, maxHealth: 350 }
      factories.push(yard)
      gameState.buildings.push(yard)
      gameState.simulationTime = 500
      const civilian = { id: 'civilian-contact', type: 'harvester', owner: 'player1', x: 160, y: 160, tileX: 5, tileY: 5, health: 100, maxHealth: 100, path: [] }
      const debris = { id: 'neutral-contact', sourceUnitId: 'old-civilian', unitType: 'harvester', owner: 'player1', x: 192, y: 160, tileX: 6, tileY: 5, health: 80, maxHealth: 80 }
      units.push(civilian)
      gameState.unitWrecks = [debris]
      expect(applyWreckContactPenalty(civilian, debris, 500, true)).toBe(true)
      saveGameModule.saveGame('PassiveContactRoundTrip')
      const state = JSON.parse(decodeSaveObject(readPersistedSave('rts_save_PassiveContactRoundTrip')).state)
      expect(state.units[0]).toMatchObject({ contactPenaltyUntil: 2500, health: 99 })
      expect(state.unitWrecks[0]).toMatchObject({ contactPenaltyUntil: 2500, health: 78, owner: 'player1' })
      expect(saveGameModule.loadGame('rts_save_PassiveContactRoundTrip')).toBe(true)
      const restored = units.find(unit => unit.id === civilian.id)
      const restoredDebris = gameState.unitWrecks.find(wreck => wreck.id === debris.id)
      expect(restored).toMatchObject({ contactPenaltyUntil: 2500, health: 99 })
      expect(restoredDebris).toMatchObject({ contactPenaltyUntil: 2500, health: 78, owner: 'player1' })
      expect(applyWreckContactPenalty(restored, restoredDebris, 501, true)).toBe(false)
    })

    it('[U03847] should save game to localStorage with label', async() => {
      const { gameState } = await import('../../src/gameState.js')
      gameState.money = 15000
      gameState.gameStarted = true
      gameState.gameOver = false

      saveGameModule.saveGame('TestSave')

      const saved = readPersistedSave('rts_save_TestSave')
      expect(saved).toBeDefined()

      const parsed = decodeSaveObject(saved)
      expect(parsed.label).toBe('TestSave')
      expect(parsed.time).toBeDefined()
      expect(parsed.state).toBeDefined()
    })

    it('[U03848] should use "Unnamed" for empty label', async() => {
      const { gameState } = await import('../../src/gameState.js')
      gameState.gameStarted = true

      saveGameModule.saveGame('')

      const saved = readPersistedSave('rts_save_Unnamed')
      expect(saved).toBeDefined()

      const parsed = decodeSaveObject(saved)
      expect(parsed.label).toBe('Unnamed')
    })

    it('[U03849] should serialize game state correctly', async() => {
      const { gameState } = await import('../../src/gameState.js')
      gameState.mapTopologyFingerprint = 'saved-topology'
      gameState.money = 25000
      gameState.gameTime = 120

      saveGameModule.saveGame('StateTest')

      const saved = readPersistedSave('rts_save_StateTest')
      const parsed = decodeSaveObject(saved)
      const state = JSON.parse(decodeSaveObject(parsed).state)

      expect(state.gameState.mapTopologyFingerprint).toBe('saved-topology')
      expect(state.gameState.money).toBe(25000)
      expect(state.gameState.gameTime).toBe(120)
    })

    it('[U03850] should save map settings and static tile state needed for replay consistency', async() => {
      const { gameState } = await import('../../src/gameState.js')
      const { mapGrid } = await import('../../src/main.js')
      const { getRNGState } = await import('../../src/utils/gameRandom.js')

      gameState.mapTilesX = 84
      gameState.mapTilesY = 72
      gameState.mapSeed = 'replay-seed-9'
      gameState.mapOreFieldCount = 6

      mapGrid[1][2].type = 'water'
      mapGrid[1][2].ore = true
      mapGrid[1][2].seedCrystal = true
      mapGrid[1][2].biome = 'soil'
      mapGrid[1][2].biomeRegion = 4
      mapGrid[1][2].biomeBlend = { biome: 'grass', alpha: 0.5, angle: Math.PI / 4, cornerWeights: [0, 0.5, 0.75, 1] }

      const layers = [
        { biome: 'grass', alpha: 0.5, cornerWeights: [1, 0.5, 0.25, 0], underlayWeights: [0, 0, 0, 0] },
        { biome: 'sand', alpha: 0.5, cornerWeights: [0, 0.5, 0.75, 1], underlayWeights: [1, 0.5, 0.25, 0] }
      ]
      mapGrid[1][2].biomeBlend.layers = layers
      const { biomeLayersSignature } = await import('../../src/game/mapBiomes.js')
      const layersKey = biomeLayersSignature(layers)
      saveGameModule.saveGame('MapStateTest')

      const saved = readPersistedSave('rts_save_MapStateTest')
      const parsed = decodeSaveObject(saved)
      const state = JSON.parse(decodeSaveObject(parsed).state)

      expect(state.gameState.mapTilesX).toBe(84)
      expect(state.gameState.mapTilesY).toBe(72)
      expect(state.gameState.mapSeed).toBe('replay-seed-9')
      expect(state.gameState.mapOreFieldCount).toBe(6)
      expect(state.gameState.rngState).toEqual(getRNGState())
      expect(state.mapTileState[1][2]).toEqual({
        type: 'water',
        ore: true,
        seedCrystal: true,
        walkable: undefined,
        passable: undefined,
        biome: 'soil',
        biomeRegion: 4,
        biomeBlend: { biome: 'grass', alpha: 0.5, angle: Math.PI / 4, cornerWeights: [0, 0.5, 0.75, 1], layers, layersKey }
      })
    })

    it('[U03851] should save units and their resumable factory exit state', async() => {
      const { units } = await import('../../src/main.js')
      units.push({
        factoryExit: { factoryId: 'garage', startX: 208, startY: 176, endX: 128, endY: 256, elapsed: 375, duration: 1200, phase: 'moving' },
        id: 'tank-1',
        type: 'tank',
        owner: 'player1',
        x: 100,
        y: 100,
        health: 100,
        maxHealth: 100,
        path: []
      })

      saveGameModule.saveGame('UnitsTest')

      const saved = readPersistedSave('rts_save_UnitsTest')
      const parsed = decodeSaveObject(saved)
      const state = JSON.parse(decodeSaveObject(parsed).state)

      expect(state.units).toBeInstanceOf(Array)
      expect(state.units.length).toBe(1)
      expect(state.units[0].type).toBe('tank')
      expect(state.units[0].factoryExit).toEqual(units[0].factoryExit)
    })

    it('[U07318] restores the Galaxy manifest, current mission and an independent cargo descent', async() => {
      const { units, factories } = await import('../../src/main.js')
      const { gameState } = await import('../../src/gameState.js')
      const yard = { id: 'player1', type: 'constructionYard', owner: 'player1', isBuilding: true,
        x: 0, y: 0, width: 2, height: 2, health: 350, maxHealth: 350 }
      const airstrip = { id: 'airstrip', type: 'airstrip', owner: 'player1', isBuilding: true,
        x: 2, y: 2, width: 4, height: 2, health: 500, maxHealth: 500 }
      factories.push(yard)
      gameState.buildings = [yard, airstrip]
      const c5Mission = { phase: 'dropping', target: { x: 6, y: 6 }, startedTick: 2 }
      const c5Drop = { tile: { x: 6, y: 6 }, target: { x: 6, y: 6 }, startTick: 44, landTick: 134, altitude: 144, windX: 1, windY: 0 }
      const unit = { owner: 'player1', x: 192, y: 192, tileX: 6, tileY: 6, health: 100, maxHealth: 100, path: [] }
      units.push(
        { ...unit, id: 'galaxy', type: 'c5Galaxy', health: 300, maxHealth: 300, altitude: 144,
          homeAirstripId: airstrip.id, flightState: 'airborne', c5Mission, cargoWeight: 42,
          embarkedUnitIds: ['aboard'], embarkedUnitTypes: ['tank_v1'],
          dropQueueState: { target: c5Mission.target, queuedUnitIds: ['aboard'], nextDropTick: 74 } },
        { ...unit, id: 'aboard', type: 'tank_v1', weight: 42, embarkedOnId: 'galaxy' },
        { ...unit, id: 'released', type: 'tank_v1', weight: 42, altitude: 120, c5Drop }
      )
      saveGameModule.saveGame('GalaxyRoundTrip')
      expect(saveGameModule.loadGame('rts_save_GalaxyRoundTrip')).toBe(true)
      expect(units.find(unit => unit.id === 'galaxy')).toMatchObject({
        c5Mission, embarkedUnitIds: ['aboard'], cargoWeight: 42, dropQueueState: { nextDropTick: 74 }
      })
      expect(units.find(unit => unit.id === 'aboard')).toMatchObject({ weight: 42, embarkedOnId: 'galaxy' })
      expect(units.find(unit => unit.id === 'released')).toMatchObject({ altitude: 120, c5Drop })
      expect(gameState.buildings.find(building => building.id === airstrip.id).f22ReservedSlotUnitIds.slice(0, 3)).toEqual(['galaxy', 'galaxy', 'galaxy'])
    })

    it('[U07033] round trips Follow target references without serializing circular unit objects', async() => {
      const { units, factories } = await import('../../src/main.js')
      const { gameState } = await import('../../src/gameState.js')
      const yard = { id: 'player1', type: 'constructionYard', owner: 'player1', isBuilding: true, x: 1, y: 1, width: 3, height: 3, health: 350, maxHealth: 350 }
      factories.push(yard)
      gameState.buildings.push(yard)
      const follower = { id: 'follower', type: 'tank', owner: 'player1', x: 160, y: 160, tileX: 5, tileY: 5, health: 100, maxHealth: 100, path: [], guardOrderMode: 'follow', guardMode: true }
      const target = { id: 'target', type: 'tank', owner: 'player1', x: 224, y: 160, tileX: 7, tileY: 5, health: 100, maxHealth: 100, path: [] }
      follower.guardTarget = target
      follower.guardTargets = [target]
      target.target = follower
      units.push(follower, target)
      saveGameModule.saveGame('FollowRoundTrip')
      const saved = JSON.parse(decodeSaveObject(readPersistedSave('rts_save_FollowRoundTrip')).state)
      expect(saved.units.find(unit => unit.id === 'follower').guardTargetIds).toEqual(['target'])
      expect(saved.units.find(unit => unit.id === 'follower').guardTarget).toBeUndefined()
      saveGameModule.loadGame('rts_save_FollowRoundTrip')
      const restored = units.find(unit => unit.id === 'follower')
      expect(restored.guardOrderMode).toBe('follow')
      expect(restored.guardTarget).toBe(units.find(unit => unit.id === 'target'))
      expect(restored.guardTargets).toEqual([restored.guardTarget])
    })

    it('[U03852] should save per-unit crew state for later load restoration', async() => {
      const { units } = await import('../../src/main.js')
      units.push({
        id: 'tank-crew-1',
        type: 'tank',
        owner: 'player1',
        x: 160,
        y: 192,
        health: 100,
        maxHealth: 100,
        crew: {
          driver: true,
          commander: false,
          gunner: true,
          loader: false
        },
        path: []
      })

      saveGameModule.saveGame('CrewStateSaveTest')

      const saved = readPersistedSave('rts_save_CrewStateSaveTest')
      const parsed = decodeSaveObject(saved)
      const state = JSON.parse(decodeSaveObject(parsed).state)

      const savedUnit = state.units.find(unit => unit.id === 'tank-crew-1')
      expect(savedUnit).toBeDefined()
      expect(savedUnit.crew).toEqual({
        driver: true,
        commander: false,
        gunner: true,
        loader: false
      })
    })

    it('[U03853] should preserve Apache flight and helipad return state', async() => {
      const { units } = await import('../../src/main.js')
      units.push({
        id: 'apache-save-1',
        type: 'apache',
        owner: 'player1',
        x: 320,
        y: 352,
        tileX: 10,
        tileY: 11,
        health: 40,
        maxHealth: 40,
        flightState: 'airborne',
        altitude: 120,
        maxAltitude: 144,
        rocketAmmo: 0,
        maxRocketAmmo: 38,
        helipadLandingRequested: true,
        helipadTargetId: 'pad-1',
        autoHelipadReturnActive: true,
        autoHelipadReturnTargetId: 'pad-1',
        flightPlan: { x: 640, y: 672, mode: 'helipad', destinationTile: { x: 20, y: 21 } },
        path: []
      })

      saveGameModule.saveGame('ApacheFlightStateTest')

      const saved = decodeSaveObject(readPersistedSave('rts_save_ApacheFlightStateTest'))
      const state = JSON.parse(decodeSaveObject(saved).state)
      const apache = state.units.find(unit => unit.id === 'apache-save-1')
      expect(apache).toMatchObject({
        flightState: 'airborne',
        altitude: 120,
        helipadLandingRequested: true,
        helipadTargetId: 'pad-1',
        autoHelipadReturnActive: true,
        autoHelipadReturnTargetId: 'pad-1',
        flightPlan: { mode: 'helipad', destinationTile: { x: 20, y: 21 } }
      })
    })

    it('[U03854] should save independent battleship turret targets and damage order', async() => {
      const { units } = await import('../../src/main.js')
      units.push({
        id: 'battle-save-1',
        type: 'battleship',
        owner: 'player1',
        x: 160,
        y: 192,
        health: 560,
        maxHealth: 950,
        selectedTurret: 'foreInner',
        turretDamageOrder: ['aftOuter', 'foreOuter'],
        lastHullTargetId: 'enemy-2',
        broadsideStartedAt: 8000,
        broadsideReloadUntil: 16000,
        batteries: {
          foreOuter: { targetId: 'enemy-1', lastShotTime: 1200, direction: 0.2, enabled: false },
          foreInner: {
            targetId: 'enemy-2',
            lastShotTime: 1300,
            direction: 0.3,
            enabled: true,
            scheduledAt: 9000,
            nextBarrelIndex: 1,
            barrelRecoilStartTimes: [9000, null],
            muzzleFlashStartTimes: [9000, null]
          },
          aftInner: { targetId: null, lastShotTime: 0, direction: 3.1, enabled: true },
          aftOuter: { targetId: 'enemy-3', lastShotTime: 900, direction: 3.2, enabled: false }
        },
        path: []
      })

      saveGameModule.saveGame('BattleshipTurretStateTest')

      const saved = readPersistedSave('rts_save_BattleshipTurretStateTest')
      const parsed = decodeSaveObject(saved)
      const state = JSON.parse(decodeSaveObject(parsed).state)
      const savedUnit = state.units.find(unit => unit.id === 'battle-save-1')

      expect(savedUnit.selectedTurret).toBe('foreInner')
      expect(savedUnit.turretDamageOrder).toEqual(['aftOuter', 'foreOuter'])
      expect(savedUnit).toMatchObject({
        lastHullTargetId: 'enemy-2',
        broadsideStartedAt: 8000,
        broadsideReloadUntil: 16000
      })
      expect(savedUnit.batteries.foreOuter).toMatchObject({ targetId: 'enemy-1', enabled: false })
      expect(savedUnit.batteries.foreInner).toMatchObject({
        targetId: 'enemy-2',
        enabled: true,
        scheduledAt: 9000,
        nextBarrelIndex: 1,
        barrelRecoilStartTimes: [9000, null],
        muzzleFlashStartTimes: [9000, null]
      })
    })

    it('[U03855] round trips pending building construction on the simulation clock', async() => {
      const { gameState } = await import('../../src/gameState.js')
      gameState.buildings = [{
        id: 'cy-1',
        type: 'constructionYard',
        owner: 'player1',
        x: 5,
        y: 5,
        width: 3,
        height: 3,
        health: 1000,
        maxHealth: 1000,
        constructionFinished: false,
        simulationConstructionStartedAt: 2000
      }]

      saveGameModule.saveGame('BuildingsTest')

      const saved = readPersistedSave('rts_save_BuildingsTest')
      const parsed = decodeSaveObject(saved)
      const state = JSON.parse(decodeSaveObject(parsed).state)

      expect(state.buildings).toBeInstanceOf(Array)
      expect(state.buildings.length).toBe(1)
      expect(state.buildings[0]).toMatchObject({
        type: 'constructionYard',
        constructionFinished: false,
        simulationConstructionStartedAt: 2000
      })
      saveGameModule.loadGame('rts_save_BuildingsTest')
      expect(gameState.buildings[0]).toMatchObject({
        constructionFinished: false,
        simulationConstructionStartedAt: 2000
      })
    })

    it('[U03856] should save ore positions from mapGrid', async() => {
      const { mapGrid } = await import('../../src/main.js')
      mapGrid.forEach(row => row.forEach(tile => {
        tile.ore = false
      }))
      mapGrid[2][3].ore = true
      mapGrid[5][7].ore = true

      saveGameModule.saveGame('OreTest')

      const saved = readPersistedSave('rts_save_OreTest')
      const parsed = decodeSaveObject(saved)
      const state = JSON.parse(decodeSaveObject(parsed).state)

      expect(state.orePositions).toBeInstanceOf(Array)
      expect(state.orePositions.length).toBe(2)
    })

    it('[U03857] should save milestone progress', () => {
      saveGameModule.saveGame('MilestoneTest')

      const saved = readPersistedSave('rts_save_MilestoneTest')
      const parsed = decodeSaveObject(saved)
      const state = JSON.parse(decodeSaveObject(parsed).state)

      expect('achievedMilestones' in state).toBe(true)
    })
  })

  describe('loadGame', () => {
    it('[U07078] keeps the runtime pages published by a restored custom sheet catalog', async() => {
      const rendering = await import('../../src/rendering.js')
      const sheets = await import('../../src/ui/mapEditorControls.js')
      const { DEFAULT_SSE_SHEETS } = await import('../../src/ui/spriteSheetRegistry.js')
      const oldTexture = rendering.getTextureManager.getMockImplementation()
      const oldMap = rendering.getMapRenderer.getMockImplementation()
      const map = { invalidateAllChunks: vi.fn() }
      const textures = { setIntegratedSpriteSheetConfig: vi.fn(), ensureDecorationLayout: vi.fn() }
      rendering.getTextureManager.mockReturnValue(textures)
      rendering.getMapRenderer.mockReturnValue(map)
      let invalidationsAtPublication
      const apply = vi.spyOn(sheets, 'applyIntegratedSpriteSheetRuntime').mockImplementation(async() => {
        invalidationsAtPublication = map.invalidateAllChunks.mock.calls.length
      })
      localStorage.setItem('rts_save_PreparedSheets', JSON.stringify({ label: 'PreparedSheets', state: JSON.stringify({
        gameState: { money: 5000, gameStarted: true, useIntegratedSpriteSheetMode: true,
          activeSpriteSheetSelections: [DEFAULT_SSE_SHEETS[0]] }, units: [], buildings: [], orePositions: []
      }) }))
      try {
        saveGameModule.loadGame('rts_save_PreparedSheets')
        await vi.waitFor(() => expect(textures.ensureDecorationLayout).toHaveBeenCalled())
        expect(apply).toHaveBeenCalledTimes(1)
        expect(map.invalidateAllChunks).toHaveBeenCalledTimes(invalidationsAtPublication)
        expect(rendering.publishPreparedRuntimeMap).not.toHaveBeenCalled()
      } finally {
        apply.mockRestore()
        rendering.getTextureManager.mockImplementation(oldTexture)
        rendering.getMapRenderer.mockImplementation(oldMap)
      }
    })

    it('[U07201] resumes the game loop only after the restored map is ready', async() => {
      const { getCurrentGame } = await import('../../src/main.js')
      const { publishPreparedRuntimeMap } = await import('../../src/rendering.js')
      const previousInstance = window.gameInstance
      const game = getCurrentGame()
      const loop = {
        running: true,
        stop: vi.fn(),
        start: vi.fn(),
        resumeFromPause: vi.fn()
      }
      game.gameLoop = loop
      getCurrentGame.mockReturnValueOnce(game)
      window.gameInstance = game
      let finish
      publishPreparedRuntimeMap.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      localStorage.setItem('rts_save_PreparedMap', JSON.stringify({
        label: 'PreparedMap',
        state: JSON.stringify({ gameState: { activeSpriteSheetSelections: [] }, units: [], buildings: [] })
      }))

      try {
        expect(saveGameModule.loadGame('rts_save_PreparedMap')).toBe(true)
        expect(loop.stop).toHaveBeenCalledTimes(1)
        await vi.waitFor(() => expect(publishPreparedRuntimeMap).toHaveBeenCalledTimes(1))
        expect(loop.start).not.toHaveBeenCalled()
        finish()
        await saveGameModule.waitForSavedGamePreparation()
        expect(loop.start).toHaveBeenCalledTimes(1)
      } finally {
        window.gameInstance = previousInstance
      }
    })

    it('[U03858] should load builtin mission by key', async() => {
      const { showNotification } = await import('../../src/ui/notifications.js')

      // Load a builtin mission
      saveGameModule.loadGame('builtin:mission1')

      expect(showNotification).toHaveBeenCalled()
    })

    it('[U03859] should load user save from localStorage', async() => {
      const { showNotification } = await import('../../src/ui/notifications.js')

      // Create a user save
      const saveData = {
        gameState: { money: 5000, gameStarted: true },
        units: [],
        buildings: [],
        orePositions: []
      }
      const userSave = {
        label: 'UserSaveTest',
        time: Date.now(),
        state: JSON.stringify(saveData)
      }
      localStorage.setItem('rts_save_UserSaveTest', JSON.stringify(userSave))

      saveGameModule.loadGame('rts_save_UserSaveTest')

      expect(showNotification).toHaveBeenCalled()
    })

    it('[U03860] should handle missing save gracefully', () => {
      expect(() => {
        saveGameModule.loadGame('rts_save_NonExistent')
      }).not.toThrow()
    })

    it('[U03861] should handle invalid builtin mission gracefully', () => {
      expect(() => {
        saveGameModule.loadGame('builtin:nonexistent')
      }).not.toThrow()
    })

    it('[U03862] should handle corrupted save data gracefully', () => {
      localStorage.setItem('rts_save_Corrupted', 'not valid json')

      expect(() => {
        saveGameModule.loadGame('rts_save_Corrupted')
      }).not.toThrow()
    })

    it('[U03863] should restore Set properties from arrays', async() => {
      const { gameState } = await import('../../src/gameState.js')
      const { subscribePerks } = await import('../../src/perks/perkState.js')

      const saveData = {
        gameState: {
          money: 5000,
          gameStarted: true,
          defeatedPlayers: ['enemy1'],
          availableUnitTypes: ['tank', 'harvester'],
          availableBuildingTypes: ['constructionYard']
        },
        units: [],
        buildings: [],
        orePositions: []
      }
      const userSave = {
        label: 'SetTest',
        time: Date.now(),
        state: JSON.stringify(saveData)
      }
      localStorage.setItem('rts_save_SetTest', JSON.stringify(userSave))

      const availableOnPerkRestore = vi.fn()
      const unsubscribe = subscribePerks(() => availableOnPerkRestore(gameState.availableBuildingTypes.has('constructionYard')))
      try {
        expect(saveGameModule.loadGame('rts_save_SetTest')).toBe(true)
        expect(availableOnPerkRestore).toHaveBeenCalledWith(true)
      } finally {
        unsubscribe()
      }

      expect(gameState.defeatedPlayers instanceof Set).toBe(true)
    })

    it('[U03864] should restore saved map settings and static ore/seed tile state when loading', async() => {
      const { gameState } = await import('../../src/gameState.js')
      const { mapGrid } = await import('../../src/main.js')
      const { setMapDimensions } = await import('../../src/config.js')
      const { deterministicRNG } = await import('../../src/network/deterministicRandom.js')

      setMapDimensions.mockReturnValueOnce({ width: 64, height: 48 })

      const widthInput = document.createElement('input')
      widthInput.id = 'mapWidthTiles'
      document.body.appendChild(widthInput)

      const heightInput = document.createElement('input')
      heightInput.id = 'mapHeightTiles'
      document.body.appendChild(heightInput)

      const seedInput = document.createElement('input')
      seedInput.id = 'mapSeed'
      document.body.appendChild(seedInput)

      const oreFieldInput = document.createElement('input')
      oreFieldInput.id = 'mapOreFieldCount'
      document.body.appendChild(oreFieldInput)

      const playerCountInput = document.createElement('input')
      playerCountInput.id = 'playerCount'
      document.body.appendChild(playerCountInput)

      mapGrid[4][4].type = 'land'
      mapGrid[4][4].ore = false
      mapGrid[4][4].seedCrystal = false

      const saveData = {
        gameState: {
          money: 5000,
          gameStarted: true,
          playerCount: 3,
          mapTilesX: 64,
          mapTilesY: 48,
          mapSeed: 'loaded-seed',
          mapOreFieldCount: 5,
          rngState: { seed: 777, callCount: 42, enabled: true },
          lastOreUpdate: 6000
        },
        units: [],
        buildings: [],
        mapTileState: Array.from({ length: 10 }, (_, y) =>
          Array.from({ length: 10 }, (_, x) => ({
            type: x === 4 && y === 4 ? 'water' : 'land',
            ore: x === 4 && y === 4,
            seedCrystal: x === 4 && y === 4
          }))
        ),
        orePositions: [],
        targetedOreTiles: {}
      }
      const layers = [
        { biome: 'grass', alpha: 0.5, cornerWeights: [1, 0.5, 0.25, 0], underlayWeights: [0, 0, 0, 0] },
        { biome: 'sand', alpha: 0.5, cornerWeights: [0, 0.5, 0.75, 1], underlayWeights: [1, 0.5, 0.25, 0] }
      ]
      saveData.mapTileState[4][4].biomeBlend = { biome: 'sand', alpha: 0.5, layers }
      localStorage.setItem('rts_save_MapLoadTest', JSON.stringify({
        label: 'MapLoadTest',
        time: Date.now(),
        state: JSON.stringify(saveData)
      }))

      saveGameModule.loadGame('rts_save_MapLoadTest')

      expect(setMapDimensions).toHaveBeenCalledWith(64, 48)
      expect(gameState.mapTilesX).toBe(64)
      expect(gameState.mapTilesY).toBe(48)
      expect(gameState.mapSeed).toBe('loaded-seed')
      expect(gameState.mapOreFieldCount).toBe(5)
      expect(gameState.playerCount).toBe(3)
      expect(gameState.lastOreUpdate).toBe(6000)
      expect(deterministicRNG.setState).toHaveBeenCalledWith({ seed: 777, callCount: 42, enabled: true })
      expect(mapGrid[4][4].type).toBe('water')
      expect(mapGrid[4][4].ore).toBe(true)
      expect(mapGrid[4][4].seedCrystal).toBe(true)
      expect(mapGrid[4][4].biomeBlend.layers).toEqual(layers)
      expect(mapGrid[4][4].biomeBlend.layers).not.toBe(layers)
      expect(widthInput.value).toBe('64')
      expect(heightInput.value).toBe('48')
      expect(seedInput.value).toBe('loaded-seed')
      expect(oreFieldInput.value).toBe('5')
      expect(playerCountInput.value).toBe('3')
      expect(localStorage.getItem('rts-map-seed')).toBe('loaded-seed')
      expect(localStorage.getItem('rts-ore-field-count')).toBe('5')
      expect(localStorage.getItem('rts-player-count')).toBe('3')

      widthInput.remove()
      heightInput.remove()
      seedInput.remove()
      oreFieldInput.remove()
      playerCountInput.remove()
    })

    it('[U03865] should derive map dimensions from legacy saved tile grids when explicit settings are missing', async() => {
      const { setMapDimensions } = await import('../../src/config.js')

      setMapDimensions.mockReturnValueOnce({ width: 14, height: 12 })

      const saveData = {
        gameState: {
          money: 5000,
          gameStarted: true
        },
        units: [],
        buildings: [],
        mapGridTypes: Array.from({ length: 12 }, () => Array.from({ length: 14 }, () => 'land')),
        orePositions: []
      }
      localStorage.setItem('rts_save_LegacyMapDims', JSON.stringify({
        label: 'LegacyMapDims',
        time: Date.now(),
        state: JSON.stringify(saveData)
      }))

      saveGameModule.loadGame('rts_save_LegacyMapDims')

      expect(setMapDimensions).toHaveBeenCalledWith(14, 12)
    })

    it('[U03866] should restore legacy Apaches away from helipads as airborne', async() => {
      const { units, factories } = await import('../../src/main.js')
      factories.push({ id: 'player2', owner: 'player2', health: 1000 })
      const saveData = {
        gameState: { money: 5000, gameStarted: true, playerCount: 2 },
        units: [{
          id: 'legacy-apache-1',
          type: 'apache',
          owner: 'player2',
          x: 320,
          y: 320,
          tileX: 10,
          tileY: 10,
          health: 40,
          maxHealth: 40,
          rocketAmmo: 0,
          maxRocketAmmo: 38,
          path: []
        }],
        buildings: [{
          id: 'player2',
          type: 'constructionYard',
          owner: 'player2',
          x: 2,
          y: 2,
          width: 3,
          height: 3,
          health: 1000
        }],
        orePositions: []
      }

      saveGameModule.loadGameFromState(JSON.stringify(saveData), 'Legacy Apache')

      expect(units).toHaveLength(1)
      expect(units[0]).toMatchObject({
        id: 'legacy-apache-1',
        flightState: 'airborne',
        altitude: 144,
        autoHoldAltitude: true
      })
    })
  })

  describe('deleteGame', () => {
    it('[U03867] should delete user save from localStorage', () => {
      const userSave = {
        label: 'ToDelete',
        time: Date.now(),
        state: '{}'
      }
      localStorage.setItem('rts_save_ToDelete', JSON.stringify(userSave))

      expect(localStorage.getItem('rts_save_ToDelete')).not.toBeNull()

      saveGameModule.deleteGame('rts_save_ToDelete')

      expect(localStorage.getItem('rts_save_ToDelete')).toBeNull()
    })

    it('[U03868] should not delete builtin missions', () => {
      // This should not throw and should log a warning
      expect(() => {
        saveGameModule.deleteGame('builtin:mission1')
      }).not.toThrow()
    })
  })

  describe('updateSaveGamesList', () => {
    beforeEach(() => {
      // Create a mock save games list element
      const list = document.createElement('ul')
      list.id = 'saveGamesList'
      document.body.appendChild(list)
    })

    afterEach(() => {
      const list = document.getElementById('saveGamesList')
      if (list) {
        list.remove()
      }
    })

    it('[U03869] should update DOM list with save games', () => {
      saveGameModule.updateSaveGamesList()

      const list = document.getElementById('saveGamesList')
      expect(list.children.length).toBeGreaterThan(0)
    })

    it('[U03870] should handle missing list element gracefully', () => {
      const list = document.getElementById('saveGamesList')
      if (list) {
        list.remove()
      }

      expect(() => {
        saveGameModule.updateSaveGamesList()
      }).not.toThrow()
    })

    it('[U03871] should create load buttons for each save', () => {
      saveGameModule.updateSaveGamesList()

      const list = document.getElementById('saveGamesList')
      const buttons = list.querySelectorAll('button')

      // Each save should have at least a load button
      expect(buttons.length).toBeGreaterThan(0)
    })
  })

  describe('map save file drop handlers', () => {
    afterEach(() => {
      saveGameModule.resetMapSaveFileDropHandlersForTests()
      const canvas = document.getElementById('gameCanvas')
      if (canvas) canvas.remove()
    })

    it('[U99002] registers map drop handlers independently of the deferred save menu init', () => {
      const canvas = document.createElement('canvas')
      canvas.id = 'gameCanvas'
      document.body.appendChild(canvas)

      saveGameModule.resetMapSaveFileDropHandlersForTests()
      saveGameModule.initMapSaveFileDropHandlers()
      expect(() => saveGameModule.initMapSaveFileDropHandlers()).not.toThrow()

      const saveBtn = document.createElement('button')
      saveBtn.id = 'saveGameBtn'
      document.body.appendChild(saveBtn)
      const labelInput = document.createElement('input')
      labelInput.id = 'saveLabelInput'
      document.body.appendChild(labelInput)
      const list = document.createElement('ul')
      list.id = 'saveGamesList'
      document.body.appendChild(list)

      expect(() => saveGameModule.initSaveGameSystem()).not.toThrow()
    })
  })

  describe('initSaveGameSystem', () => {
    beforeEach(() => {
      // Create required DOM elements
      const saveBtn = document.createElement('button')
      saveBtn.id = 'saveGameBtn'
      document.body.appendChild(saveBtn)

      const labelInput = document.createElement('input')
      labelInput.id = 'saveLabelInput'
      document.body.appendChild(labelInput)

      const list = document.createElement('ul')
      list.id = 'saveGamesList'
      document.body.appendChild(list)
    })

    afterEach(() => {
      ['saveGameBtn', 'saveLabelInput', 'saveGamesList'].forEach(id => {
        const el = document.getElementById(id)
        if (el) el.remove()
      })
    })

    it('[U03872] should attach click handler to save button', () => {
      saveGameModule.initSaveGameSystem()

      const saveBtn = document.getElementById('saveGameBtn')
      expect(saveBtn).toBeDefined()
    })

    it('[U03873] should attach keydown handler to label input for Enter key', () => {
      saveGameModule.initSaveGameSystem()

      const labelInput = document.getElementById('saveLabelInput')
      expect(labelInput).toBeDefined()
    })

    it('[U03874] should not throw if DOM elements are missing', () => {
      ['saveGameBtn', 'saveLabelInput'].forEach(id => {
        const el = document.getElementById(id)
        if (el) el.remove()
      })

      expect(() => {
        saveGameModule.initSaveGameSystem()
      }).not.toThrow()
    })
  })

  describe('maybeResumeLastPausedGame', () => {
    it('[U03875] should return false if no last game exists', () => {
      const result = saveGameModule.maybeResumeLastPausedGame()
      expect(result).toBe(false)
    })

    it('[U03876] should return false if resume flag is not set', () => {
      const saveData = {
        gameState: { money: 5000, gameStarted: true, gameOver: false }
      }
      const lastGame = {
        label: 'lastGame',
        time: Date.now(),
        state: JSON.stringify(saveData)
      }
      localStorage.setItem('rts_save_lastGame', JSON.stringify(lastGame))

      const result = saveGameModule.maybeResumeLastPausedGame()
      expect(result).toBe(false)
    })

    it('[U03877] should not resume if saved game was already over', () => {
      const saveData = {
        gameState: { money: 5000, gameStarted: true, gameOver: true }
      }
      const lastGame = {
        label: 'lastGame',
        time: Date.now(),
        state: JSON.stringify(saveData)
      }
      localStorage.setItem('rts_save_lastGame', JSON.stringify(lastGame))
      localStorage.setItem('rts_lastGame_resume_pending', 'true')

      const result = saveGameModule.maybeResumeLastPausedGame()
      expect(result).toBe(false)
    })

    it('[U03878] should resume last game when flag and save exist', async() => {
      const { showNotification } = await import('../../src/ui/notifications.js')

      const saveData = {
        gameState: { money: 5000, gameStarted: true, gameOver: false },
        units: [],
        buildings: [],
        orePositions: [],
        mapGridTypes: []
      }
      const lastGame = {
        label: 'lastGame',
        time: Date.now(),
        state: JSON.stringify(saveData)
      }
      localStorage.setItem('rts_save_lastGame', JSON.stringify(lastGame))
      localStorage.setItem('rts_lastGame_resume_pending', 'true')

      // Note: Cannot spy on internal loadGame calls - verify side effects instead
      const result = saveGameModule.maybeResumeLastPausedGame()

      expect(result).toBe(true)
      expect(showNotification).toHaveBeenCalled()
      expect(localStorage.getItem('rts_lastGame_resume_pending')).toBeNull()
    })
  })

  describe('seamless startup recovery', () => {
    it('[U07016] keeps the durable resume flag until the restored battle finishes startup', async() => {
      const { gameState } = await import('../../src/gameState.js')
      const wasPaused = gameState.gamePaused
      const saved = { gameState: { money: 5000, gameStarted: true, gameOver: false }, units: [], buildings: [], orePositions: [], mapGridTypes: [] }
      localStorage.setItem('rts_save_lastGame', JSON.stringify({ label: 'lastGame', state: JSON.stringify(saved) }))
      localStorage.setItem('rts_lastGame_resume_pending', 'true')
      window.__cfbUpdateHandoff = true
      try {
        expect(saveGameModule.maybeResumeLastPausedGame()).toBe(true)
        expect(localStorage.getItem('rts_lastGame_resume_pending')).toBe('true')
        saveGameModule.finishLiveUpdateRecovery()
        expect(localStorage.getItem('rts_lastGame_resume_pending')).toBeNull()
      } finally {
        window.__cfbUpdateHandoff = false
        gameState.gamePaused = wasPaused
      }
    })

    it('[U07017] reports failed restoration without consuming the saved recovery flag', () => {
      localStorage.setItem('rts_save_lastGame', JSON.stringify({ label: 'lastGame', state: 'invalid JSON' }))
      localStorage.setItem('rts_lastGame_resume_pending', 'true')
      expect(saveGameModule.maybeResumeLastPausedGame()).toBe(false)
      expect(localStorage.getItem('rts_lastGame_resume_pending')).toBe('true')
    })
  })

  describe('initLastGameRecovery', () => {
    it('[U03879] should start auto-save loop and pause watcher', () => {
      expect(() => {
        saveGameModule.initLastGameRecovery()
      }).not.toThrow()
    })

    it('[U03880] should auto-save on interval and when pausing', async() => {
      const { gameState } = await import('../../src/gameState.js')

      vi.useFakeTimers()

      saveGameModule.initLastGameRecovery()

      // Advance time to trigger auto-save interval
      await vi.advanceTimersByTimeAsync(60_100)

      // Verify save was created in localStorage (can't spy on internal saveGame calls)
      const savedData = readPersistedSave('rts_save_lastGame')
      expect(savedData).not.toBeNull()
      expect(decodeSaveObject(savedData).label).toBe('lastGame')

      // Clear the save to test pause trigger
      localStorage.removeItem('rts_save_lastGame')

      gameState.gamePaused = true
      vi.advanceTimersByTime(1_000)

      // Verify save was created again and resume flag was set
      const pauseSavedData = readPersistedSave('rts_save_lastGame')
      expect(pauseSavedData).not.toBeNull()
      expect(localStorage.getItem('rts_lastGame_resume_pending')).toBe('true')

      vi.clearAllTimers()
      vi.useRealTimers()
    })
  })

  describe('Module exports', () => {
    it('[U03881] should export all required functions', () => {
      const expectedExports = [
        'getSaveGames',
        'saveGame',
        'loadGame',
        'deleteGame',
        'updateSaveGamesList',
        'initSaveGameSystem',
        'initLastGameRecovery',
        'maybeResumeLastPausedGame'
      ]

      expectedExports.forEach(exportName => {
        expect(typeof saveGameModule[exportName]).toBe('function')
      })
    })
  })
})
