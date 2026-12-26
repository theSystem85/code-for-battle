import { afterEach, describe, expect, it } from 'vitest'
import { DECORATION_SETTINGS, normalizeDecorationSettings } from '../../src/game/decorationSettings.js'
import { getMissingMigrationVersions, migrateLiveState, migrations } from '../../src/gameStateMigrations.js'

describe('live game-state migrations', () => {
  const migrateStacks = migrations[2]
  const migrateReadyPlacement = migrations[3]
  const migrateDecorations = migrations[4]
  afterEach(() => {
    delete migrations[2]
    delete migrations[3]
  })

  it('[U07349] keeps legacy aircraft at their saved parking position when migrating to schema 11', () => {
    const unit = Object.freeze({ type: 'f22Raptor', x: 64, y: 96, airstripId: 'strip', f22State: 'parked' })
    const save = Object.freeze({ schemaVersion: 10, gameState: {}, units: Object.freeze([unit]) })
    expect(migrateLiveState(save, 10, 11)).toEqual({ schemaVersion: 11, gameState: {}, units: [unit] })
    expect(save.units[0]).not.toHaveProperty('aircraftDelivery')
  })

  it('[U05422] migrates ready-placement state and production history without changing the source', () => {
    const unit = Object.freeze({ id: 'legacy' })
    const original = { gameState: {}, units: [unit], productionQueueState: Object.freeze({ completedBuildings: [] }) }
    const result = migrateReadyPlacement(original)
    expect(result.units[0].productionCompletedAt).toBeNull()
    expect(result.productionQueueState.stackedPlacementActive).toBe(false)
    expect(original.units[0]).toEqual({ id: 'legacy' })
    expect(original.productionQueueState).not.toHaveProperty('stackedPlacementActive')
  })

  it('[U05419] migrates legacy stacks in every production lane without mutating the save', () => {
    const item = Object.freeze({ type: 'tank' })
    const queue = Object.freeze({ unitItems: [item], unitProductionLanes: { air: { unitItems: [item] } } })
    const result = migrateStacks({ gameState: {}, productionQueueState: queue })
    expect(result.productionQueueState.unitItems[0]).toEqual({ type: 'tank', stackPaused: false, suspendedProduction: null })
    expect(result.productionQueueState.unitProductionLanes.air.unitItems[0].stackPaused).toBe(false)
    expect(item).toEqual({ type: 'tank' })
  })

  it('[U05360] applies ordered pure migrations and stamps each target version', () => {
    const original = Object.freeze({ schemaVersion: 1, gameState: Object.freeze({ money: 10 }) })
    migrations[2] = state => ({ ...state, gameState: { ...state.gameState, credits: state.gameState.money } })
    migrations[3] = state => ({ ...state, gameState: { ...state.gameState, money: undefined, migrated: true } })

    const result = migrateLiveState(original, 1, 3)

    expect(result).toEqual({
      schemaVersion: 3,
      gameState: { money: undefined, credits: 10, migrated: true }
    })
    expect(original).toEqual({ schemaVersion: 1, gameState: { money: 10 } })
  })

  it('[U05361] reports a clear error when an ordered migration is missing', () => {
    delete migrations[2]
    migrations[3] = state => ({ ...state })
    expect(() => migrateLiveState({ schemaVersion: 1, gameState: {} }, 1, 3))
      .toThrow('Missing live state migration from version 1 to 2')
    expect(getMissingMigrationVersions(3)).toEqual([2])
  })

  it('[U05362] rejects invalid versions, backwards migration, and invalid migration output', () => {
    expect(() => migrateLiveState({ gameState: {} }, 0, 1)).toThrow('source version')
    expect(() => migrateLiveState({ gameState: {} }, 2, 1)).toThrow('backwards')
    migrations[2] = () => null
    expect(() => migrateLiveState({ schemaVersion: 1, gameState: {} }, 1, 2)).toThrow('invalid state object')
  })

  it('[U05503] fills missing decoration counts on a legacy save without mutating it', () => {
    const gameState = Object.freeze({ money: 4, stoneCount: 40 })
    const original = Object.freeze({ schemaVersion: 3, gameState })
    const result = migrateDecorations(original)
    expect(result).not.toBe(original)
    expect(result.gameState).not.toBe(gameState)
    expect(result.gameState.money).toBe(4)
    expect(result.gameState.stoneCount).toBe(40)
    expect(result.gameState.lakeCount).toBe(DECORATION_SETTINGS.lakeCount.default)
    expect(result.gameState.singleTreeCount).toBe(DECORATION_SETTINGS.singleTreeCount.default)
    expect(result.gameState.decorativeTileCount).toBe(normalizeDecorationSettings(result.gameState).decorativeTileCount)
    expect(gameState).toEqual({ money: 4, stoneCount: 40 })
  })

  it('[U06552] copies air-wing homes onto schema 5 without mutating the save', () => {
    const f22 = Object.freeze({ id: 'f22', type: 'f22Raptor', airstripId: 'strip-1' })
    const carried = Object.freeze({ id: 'f35', type: 'f35', homeCarrierId: 'carrier', airstripId: 'strip-1' })
    const carrier = Object.freeze({ id: 'carrier', type: 'aircraftCarrier' })
    const original = { gameState: { money: 1 }, units: [f22, carried, carrier] }

    const result = migrations[5](original)

    expect(result).not.toBe(original)
    expect(result.units).not.toBe(original.units)
    expect(result.units[0]).toMatchObject({
      homeAirstripId: 'strip-1',
      homeCarrierId: null,
      carrierStrikeActive: false,
      carrierResumeAttack: false,
      airGuardInterceptId: null
    })
    expect(result.units[1].homeAirstripId).toBeNull()
    expect(result.units[1].homeCarrierId).toBe('carrier')
    expect(result.units[2].carrierStrikeTargetIds).toEqual([])
    expect(f22).toEqual({ id: 'f22', type: 'f22Raptor', airstripId: 'strip-1' })
    expect(carrier).toEqual({ id: 'carrier', type: 'aircraftCarrier' })
    expect(original.units[0]).toBe(f22)
  })

  it('[U05363] normalizes legacy version-one saves without changing their nested state', () => {
    const legacy = { gameState: { money: 25 }, units: [] }
    const result = migrateLiveState(legacy, 1, 1)
    expect(result).toEqual({ ...legacy, schemaVersion: 1 })
    expect(result.gameState).toBe(legacy.gameState)
  })

  it('[U07287] migrates schema 8 saves with sandbox automation perks', () => {
    const result = migrateLiveState({ schemaVersion: 8, gameState: { money: 25 } }, 8, 9)
    expect(result.gameState.perks).toEqual({ automationPerkMode: 'allUnlocked', owners: {} })
    expect(result.perks).toEqual(result.gameState.perks)
  })

  it('[U07950] keeps legacy recovery tanks unchanged when migrating to the quadcopter schema', () => {
    const recoveryTank = Object.freeze({ id: 'legacy-recovery', type: 'recoveryTank', x: 64, y: 96 })
    const original = Object.freeze({ schemaVersion: 15, gameState: {}, units: Object.freeze([recoveryTank]) })
    const migrated = migrateLiveState(original, 15, 16)
    expect(migrated).toEqual({ schemaVersion: 16, gameState: {}, units: [recoveryTank] })
    expect(migrated.units[0]).not.toHaveProperty('quadRecoveryCargo')
    expect(original.schemaVersion).toBe(15)
    expect(getMissingMigrationVersions()).not.toContain(16)
  })

  it('[U07951] retains flight and carrier cargo through the crewless retrofit migration', () => {
    const units = Object.freeze([
      Object.freeze({ id: 'carrier', type: 'recoveryTank', quadRecoveryCargo: ['drone'] }),
      Object.freeze({ id: 'drone', type: 'scoutQuadcopter', quadRecoveryCarrierId: 'carrier', quadcopterBattery: 0 })
    ])
    const original = Object.freeze({ schemaVersion: 16, gameState: {}, units })
    const upgraded = migrateLiveState(original, 16, 17)
    expect(upgraded.schemaVersion).toBe(17)
    expect(upgraded.units[0]).toMatchObject({ quadRecoveryCargo: ['drone'], crewlessInstalled: false, crewlessRetrofit: null })
    expect(upgraded.units[1]).toMatchObject({ quadRecoveryCarrierId: 'carrier', quadcopterBattery: 0 })
    expect(original.units[0]).not.toHaveProperty('crewlessInstalled')
    expect(getMissingMigrationVersions()).not.toContain(17)
  })

  it('[U07963] preserves existing quadcopter charge percentage with the extended range', () => {
    const scout = Object.freeze({ type: 'scoutQuadcopter', quadcopterBattery: 1600 })
    const empty = Object.freeze({ type: 'supplyQuadcopter', quadcopterBattery: 0 })
    const other = Object.freeze({ type: 'tank_v1', gas: 10 })
    const save = Object.freeze({ schemaVersion: 17, gameState: {}, units: Object.freeze([scout, empty, other]) })
    const migrated = migrateLiveState(save, 17, 18)
    expect(migrated.units.map(unit => unit.quadcopterBattery)).toEqual([3200, 0, undefined])
    expect(migrated.units[2]).toBe(other)
    expect(save.units[0].quadcopterBattery).toBe(1600)
  })

  it('[U07441] initializes the automatic repair opt-in without touching existing policies', () => {
    const automationSession = Object.freeze({ enabled: ['existing-policy'] })
    const original = Object.freeze({ schemaVersion: 12, gameState: { money: 25 }, automationSession })
    const migrated = migrateLiveState(original, 12, 13)
    expect(migrated.automationSession).toEqual({ enabled: ['existing-policy'], autoRepairOptIn: [] })
    expect(original.automationSession).toBe(automationSession)
  })
})

it('[U09869] upgrades legacy Zippos without restoring a lost gunner or spent rounds', () => {
  const legacy = Object.freeze({ type: 'flareTank', crew: { driver: true, commander: true }, canFire: false })
  const state = { gameState: {}, units: [legacy, { ...legacy, crew: { gunner: false }, ammunition: 0 }] }
  const { units } = migrateLiveState(state, 19, 20)
  expect(units[0]).toMatchObject({ crew: { gunner: true }, ammunition: 12, canFire: true })
  expect(units[1]).toMatchObject({ crew: { gunner: false }, ammunition: 0 })
  expect(legacy.crew.gunner).toBeUndefined()
})

it('[U13352] migrates schema 23 civilian holdings without losing original counts or ownership', () => {
  const ledger = Object.freeze({ scope: 'civilianOrbitalHoldingsV1', owner: 'player2', solar: 3, compute: 4, purchaseSequence: 7 })
  const save = Object.freeze({ schemaVersion: 23, gameState: Object.freeze({ civilianOrbitalHoldings: ledger }) })
  expect(migrateLiveState(save, 23, 24)).toEqual({ schemaVersion: 24, gameState: { civilianOrbitalHoldings: { ...ledger, observation: 0, broadband: 0 } } })
  expect(save.gameState.civilianOrbitalHoldings).toBe(ledger)
  expect(migrateLiveState({ schemaVersion: 23, gameState: {} }, 23, 24).gameState.civilianOrbitalHoldings).toBeNull()
})

it('[U13870] upgrades schema 24 without fabricating a dedicated orbital runtime or changing legacy holdings', () => {
  const ledger = Object.freeze({ scope: 'civilianOrbitalHoldingsV1', owner: 'player2', solar: 2, compute: 1, observation: 0, broadband: 0 })
  const save = Object.freeze({ schemaVersion: 24, gameState: Object.freeze({ civilianOrbitalHoldings: ledger, money: 1000 }) })
  expect(migrateLiveState(save, 24, 25)).toEqual({ schemaVersion: 25, gameState: { civilianOrbitalHoldings: ledger, money: 1000, orbitalPurchaseRuntime: null } })
  expect(save.gameState).not.toHaveProperty('orbitalPurchaseRuntime')
})


it('[U13886] preserves registered schema25 shared accounts and legacy holdings when migrating to NPC-only-aware schema26', () => {
  const runtime = { scope: 'orbitalPurchaseRuntimeV1', matchId: 'old-shared', tick: 2, accounts: { player1: { counts: { solar: 1 } }, player2: { counts: { solar: 2 } } } }
  const old = { schemaVersion: 25, gameState: { orbitalPurchaseRuntime: runtime, money: 48000, civilianOrbitalHoldings: null } }
  const migrated = migrateLiveState(old, 25, 26)
  expect(migrated.schemaVersion).toBe(26)
  expect(migrated.gameState.orbitalPurchaseRuntime).toEqual(runtime)
  expect(migrated.gameState.orbitalPurchaseRuntime).not.toHaveProperty('npcOnly')
  expect(migrated.gameState.money).toBe(48000)
  expect(() => migrateLiveState({ schemaVersion: 26, gameState: { orbitalPurchaseRuntime: { ...runtime, npcOnly: true } } }, 26, 25)).toThrow(/backwards/)
})
