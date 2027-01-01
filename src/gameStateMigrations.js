import { QUADCOPTER_BATTERY_DISTANCE } from './game/quadcopterBattery.js'
import { isQuadcopterType } from './production/aircraftProductionRules.js'
import { readCrewlessRetrofitState } from './game/crewlessRetrofitState.js'
import { normalizeDecorationSettings } from './game/decorationSettings.js'
import { GAME_STATE_SCHEMA_VERSION } from './gameStateSchema.js'
import { isNavalUnitType } from './utils/navalUtils.js'

// Add one pure function under the version it produces whenever the serialized
// live/save state shape changes. Version 1 is the original, unmigrated shape.
export const migrations = Object.create(null)

// Old queues have no manually suspended stacks; preserve their lane pause state.
migrations[2] = state => {
  const migrateQueue = queue => {
    if (!queue) return queue
    const result = { ...queue }
    for (const key of ['unitItems', 'buildingItems']) {
      if (Array.isArray(queue[key])) {
        result[key] = queue[key].map(item => ({ ...item, stackPaused: false, suspendedProduction: null }))
      }
    }
    if (queue.unitProductionLanes) {
      result.unitProductionLanes = Object.fromEntries(Object.entries(queue.unitProductionLanes)
        .map(([key, lane]) => [key, migrateQueue(lane)]))
    }
    return result
  }
  return { ...state, productionQueueState: migrateQueue(state.productionQueueState) }
}

migrations[3] = state => ({
  ...state,
  units: Array.isArray(state.units)
    ? state.units.map(unit => ({ ...unit, productionCompletedAt: unit.productionCompletedAt ?? null }))
    : state.units,
  productionQueueState: state.productionQueueState
    ? { ...state.productionQueueState, stackedPlacementActive: false }
    : state.productionQueueState
})

migrations[4] = state => ({
  ...state,
  gameState: {
    ...state.gameState,
    ...normalizeDecorationSettings(state.gameState)
  }
})

const AIR_WING_TYPES = new Set(['f22Raptor', 'f35', 'apache'])

migrations[5] = state => ({
  ...state,
  units: Array.isArray(state.units)
    ? state.units.map(unit => {
      if (!unit || typeof unit !== 'object') return unit
      if (unit.type === 'aircraftCarrier') {
        return {
          ...unit,
          carrierStrikeTargetIds: Array.isArray(unit.carrierStrikeTargetIds) ? [...unit.carrierStrikeTargetIds] : []
        }
      }
      if (!AIR_WING_TYPES.has(unit.type)) return unit
      return {
        ...unit,
        homeCarrierId: unit.homeCarrierId ?? null,
        homeAirstripId: unit.homeAirstripId ?? (unit.homeCarrierId ? null : (unit.airstripId || null)),
        carrierStrikeActive: unit.carrierStrikeActive ?? false,
        carrierResumeAttack: unit.carrierResumeAttack ?? false,
        carrierResumeAttackTargetId: unit.carrierResumeAttackTargetId ?? null,
        airGuardInterceptId: unit.airGuardInterceptId ?? null
      }
    })
    : state.units
})

migrations[6] = state => ({
  ...state,
  units: Array.isArray(state.units)
    ? state.units.map(unit => unit && typeof unit === 'object'
      ? { ...unit, guardOrderMode: unit.guardOrderMode ?? null, guardTargetIds: unit.guardTargetIds ?? [] }
      : unit)
    : state.units
})

migrations[7] = state => ({
  ...state,
  fires: Array.isArray(state.fires) ? state.fires.map(fire => ({ ...fire })) : [],
  gameState: { ...state.gameState, fires: Array.isArray(state.gameState?.fires) ? state.gameState.fires.map(fire => ({ ...fire })) : [] },
  units: Array.isArray(state.units) ? state.units.map(unit => unit?.type === 'fireEngine' ? { ...unit, water: unit.water ?? 1000, maxWater: unit.maxWater ?? 1000 } : unit) : state.units
})

function assertSchemaVersion(version, label) {
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new TypeError(`Live state migration ${label} must be a positive integer; received ${String(version)}`)
  }
}

function validateState(state, expectedVersion) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new TypeError(`Live state migration to version ${expectedVersion} returned an invalid state object`)
  }
  if (!state.gameState || typeof state.gameState !== 'object' || Array.isArray(state.gameState)) {
    throw new TypeError(`Live state migration to version ${expectedVersion} returned state without a valid gameState`)
  }
}

export function getMissingMigrationVersions(toVersion = GAME_STATE_SCHEMA_VERSION) {
  assertSchemaVersion(toVersion, 'target version')
  const missing = []
  for (let version = 2; version <= toVersion; version += 1) {
    if (typeof migrations[version] !== 'function') missing.push(version)
  }
  return missing
}

migrations[9] = state => {
  const perks = state.perks || state.gameState?.perks || { automationPerkMode: 'allUnlocked', owners: {} }
  return { ...state, perks, automationPerkMode: perks.automationPerkMode, gameState: { ...state.gameState, perks } }
}

migrations[10] = state => ({
  ...state,
  units: Array.isArray(state.units) ? state.units.map(unit => unit?.type === 'c5Galaxy' ? {
    ...unit,
    embarkedUnitIds: unit.embarkedUnitIds || [],
    embarkedUnitTypes: unit.embarkedUnitTypes || [],
    pendingLoadUnitIds: unit.pendingLoadUnitIds || [],
    dropQueueState: unit.dropQueueState || null,
    flightState: unit.flightState || 'grounded',
    altitude: unit.altitude || 0
  } : unit) : state.units
})

// Missing spread boosts and burned-fuel flags retain their default values.
migrations[8] = state => ({ ...state })

// Legacy aircraft already spawned at their destination and have no factory delivery to resume.
migrations[11] = state => ({ ...state })

// Old saves have no patrol order. Preserve their existing movement and queues.
migrations[12] = state => ({ ...state, units: Array.isArray(state.units) ? state.units.map(unit => ({ ...unit, patrol: unit.patrol || null })) : state.units })

// Earlier saves have no stance selection or automatic building repair opt-in.
migrations[13] = state => ({
  ...state,
  units: Array.isArray(state.units) ? state.units.map(unit => ({ combatStance: null, stanceTargetId: null, ...unit })) : state.units,
  ...(state.automationSession && { automationSession: { autoRepairOptIn: [], ...state.automationSession } })
})

migrations[14] = state => ({ ...state, mapRiver: state.mapRiver ?? false })

// Unmarked tiles in existing maps remain flat or impassable as before.
migrations[15] = state => ({ ...state })

// Earlier saves have no quadcopter flights or carried quadcopters.
migrations[16] = state => ({ ...state })

// Older units retain their crew and receive no outstanding retrofit reservation.
migrations[17] = state => ({
  ...state,
  units: Array.isArray(state.units) ? state.units.map(unit => ({ ...unit, ...readCrewlessRetrofitState(unit) })) : state.units
})

// Keep the remaining charge percentage of existing quadcopters.
migrations[18] = state => ({
  ...state,
  units: Array.isArray(state.units) ? state.units.map(unit =>
    isQuadcopterType(unit?.type) && Number.isFinite(unit.quadcopterBattery)
      ? { ...unit, quadcopterBattery: Math.min(QUADCOPTER_BATTERY_DISTANCE, Math.max(0, unit.quadcopterBattery * 2)) }
      : unit) : state.units
})

// Previous worlds have no rescue helicopter service state.
migrations[19] = state => ({ ...state })

// Older Zippos were utility vehicles without ammunition or pending jets.
migrations[20] = state => ({
  ...state,
  units: Array.isArray(state.units) ? state.units.map(unit => unit.type === 'flareTank'
    ? { ...unit, crew: unit.crew ? { gunner: true, ...unit.crew } : unit.crew, canFire: true, isUtilityUnit: false, ammunition: unit.ammunition ?? 12, maxAmmunition: 12 }
    : unit) : state.units
})

migrations[21] = state => ({
  ...state,
  units: Array.isArray(state.units)
    ? state.units.map(unit => ({
      ...unit,
      coverAssociation: unit.coverAssociation ?? null,
      coverOrder: unit.coverOrder ?? null,
      coverCompromised: unit.coverCompromised === true
    }))
    : state.units
})

// FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
// older saves have no civilian orbital owned-counts ledger. Default it to an
// explicit null; the load path validates and restores it separately.
// (Version 21 belongs to the ground-unit cover feature on dev; the civilian
// ledger migration is 22 so both advance one version at a time.)
migrations[22] = state => ({
  ...state,
  gameState: { ...state.gameState, civilianOrbitalHoldings: state.gameState?.civilianOrbitalHoldings ?? null }
})

// Older naval units have no ordinary fire episode; preserve all prior state.
migrations[23] = state => ({
  ...state,
  units: Array.isArray(state.units) ? state.units.map(unit => isNavalUnitType(unit?.type) ? {
    navalFireStartedAt: null, navalFireEpisodeSeen: false, navalFireClearedMask: 0, navalFireSuppressionMs: 0, ...unit
  } : unit) : state.units
})

// Existing civilian holdings preserve their owner, original counts and sequence.
// New purchase categories start empty; validation remains in the save restore path.
migrations[24] = state => ({
  ...state,
  gameState: {
    ...state.gameState,
    civilianOrbitalHoldings: state.gameState?.civilianOrbitalHoldings
      ? { observation: 0, broadband: 0, ...state.gameState.civilianOrbitalHoldings }
      : null
  }
})

// Separate nominal multiplayer order lane is absent in all older saves.
migrations[25] = state => ({ ...state, gameState: { ...state.gameState, orbitalPurchaseRuntime: null } })

// NPC-only order mode changes the semantics of the optional runtime field.
// Existing shared v25 accounts keep their precise contents; no NPC-only
// marker or new account is fabricated on migration.
migrations[26] = state => ({ ...state })

// Ordinary workshop lift records are optional; old saves have no active lift reservation.
migrations[27] = state => ({ ...state })

// Optional ordinary rescue facility orders are absent in older saves.
migrations[28] = state => ({ ...state })

// Existing owned-count ledgers and order accounts default missing return deadlines to zero on restore.
migrations[29] = state => ({ ...state })

// Older saves keep free ammunition resupply and receive empty typed-ammo defaults.
migrations[31] = state => ({
  ...state,
  gameState: {
    ...state.gameState,
    ammoEconomy: state.gameState?.ammoEconomy || { legacyFreeResupply: true, owners: {} }
  },
  units: Array.isArray(state.units)
    ? state.units.map(unit => {
      if (!unit) return unit
      if (unit.type === 'ammunitionTruck') {
        return { ...unit, typedAmmo: unit.typedAmmo || null, ammoCargoByType: unit.ammoCargoByType || null }
      }
      return unit
    })
    : state.units,
  buildings: Array.isArray(state.buildings)
    ? state.buildings.map(building => {
      if (!building) return building
      if (building.type === 'sulfurSilo') return { ...building, sulfurTnt: building.sulfurTnt || 0 }
      if (building.type === 'ammunitionDepot') return { ...building, ammoStore: building.ammoStore || {} }
      return building
    })
    : state.buildings,
  mapTileState: Array.isArray(state.mapTileState)
    ? state.mapTileState.map(row => Array.isArray(row)
      ? row.map(tile => tile ? { sulfur: false, sulfurDensity: 0, ...tile } : tile)
      : row)
    : state.mapTileState
})

// Absence of landLevel denotes flat ground. Keep existing tile arrays intact.
migrations[30] = state => ({
  ...state,
  gameState: {
    mapLandFlattening: 100,
    mapLandMaxLevel: 1,
    mapLandDeepLevel: 1,
    ...state.gameState
  }
})

export function migrateLiveState(state, fromVersion, toVersion) {
  assertSchemaVersion(fromVersion, 'source version')
  assertSchemaVersion(toVersion, 'target version')
  if (fromVersion > toVersion) {
    throw new Error(`Cannot migrate live state backwards from version ${fromVersion} to ${toVersion}`)
  }

  validateState(state, fromVersion)
  // The unversioned preview fork reused Dev's 21/22 for incompatible data.
  if ((fromVersion === 21 || fromVersion === 22) && toVersion >= 30 &&
    (['mapLandFlattening', 'mapLandMaxLevel', 'mapLandDeepLevel'].some(key => Object.hasOwn(state.gameState || {}, key)) ||
      state.mapTileState?.some(row => row?.some(tile => tile?.landLevel != null)))) {
    throw new Error('Ambiguous terrain preview save. Load it in its original preview.')
  }
  let migrated = state
  for (let version = fromVersion + 1; version <= toVersion; version += 1) {
    const migrate = migrations[version]
    if (typeof migrate !== 'function') {
      throw new Error(`Missing live state migration from version ${version - 1} to ${version}`)
    }
    const previous = migrated
    migrated = migrate(previous)
    validateState(migrated, version)
    if (migrated === previous) {
      throw new Error(`Live state migration to version ${version} must return a new state object`)
    }
    migrated = { ...migrated, schemaVersion: version }
  }

  if (fromVersion === toVersion && state.schemaVersion !== toVersion) {
    migrated = { ...state, schemaVersion: toVersion }
  }
  return migrated
}
