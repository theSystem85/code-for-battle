import { describe, expect, it } from 'vitest'
import {
  AMMO_TYPE_IDS,
  TRUCK_PAYLOAD_KG,
  ammoTntCost,
  ammoWeightKg,
  fullResupplyWeightKg,
  remainingTruckCapacityKg,
  sortedLoadedAmmoLines
} from '../../src/game/ammoProduction/catalog.js'
import { AMMO_PLATFORM_MAP, getPlatformAmmoLoadout } from '../../src/game/ammoProduction/mapping.js'
import {
  canStartAmmoBatch,
  createAmmoEconomyState,
  depotFillRatio,
  ownerHasFilledSilo,
  restoreAmmoEconomy,
  serializeAmmoEconomy,
  startAmmoBatch,
  storeProducedAmmo,
  takeDepotAmmo,
  tickAmmoBatches
} from '../../src/game/ammoProduction/economy.js'
import { ensureTruckCargo, fillTruckDefaultCargo, loadTruckFromDepots, resupplyTargetFromTruck, transferTruckCargo, truckTooltipText } from '../../src/game/ammoProduction/truck.js'
import { ensureTypedAmmo } from '../../src/game/ammoProduction/typedAmmo.js'
import { generateSulfurFields, harvestSulfurTile } from '../../src/game/ammoProduction/sulfur.js'
import { migrateLiveState } from '../../src/gameStateMigrations.js'
import { GAME_STATE_SCHEMA_VERSION } from '../../src/gameStateSchema.js'
import { UNIT_AMMO_CAPACITY } from '../../src/config.js'

describe('ammunition production economy', () => {
  it('[U05221] covers eleven ammunition types and the exact HEMTT refill weight', () => {
    expect(AMMO_TYPE_IDS).toHaveLength(11)
    expect(TRUCK_PAYLOAD_KG).toBe(9780)
    expect(fullResupplyWeightKg()).toBe(9780)
    expect(ammoWeightKg('tankShell120', 42 * 5) + ammoWeightKg('artilleryShell', 40 * 3)).toBe(9780)
    expect(UNIT_AMMO_CAPACITY.howitzer).toBe(40)
    expect(UNIT_AMMO_CAPACITY.tank_v1).toBe(42)
  })

  it('[U05222] maps every armed platform and prices TNT equivalents from catalog cost', () => {
    expect(getPlatformAmmoLoadout('strikeQuadcopter')).toEqual([{ type: 'droneExplosives', capacity: 1 }])
    expect(getPlatformAmmoLoadout('f22Raptor')).toEqual([
      { type: 'aim120', capacity: 6 },
      { type: 'gbu32', capacity: 2 }
    ])
    expect(Object.keys(AMMO_PLATFORM_MAP).length).toBeGreaterThan(15)
    expect(ammoTntCost('m919', 1)).toBe(2)
    expect(ammoTntCost('tankShell120', 1)).toBe(170)
  })

  it('[U05223] starts a batch only with a filled silo and enough sulfur', () => {
    const factory = { id: 'fab', type: 'ammunitionFactory', owner: 'player1', health: 100 }
    const emptySilo = { id: 'silo', type: 'sulfurSilo', owner: 'player1', health: 100, sulfurTnt: 100, siloCapacityTnt: 4000 }
    const filledSilo = { ...emptySilo, sulfurTnt: 4000 }
    expect(canStartAmmoBatch({ buildings: [factory, emptySilo], owner: 'player1', ammoType: 'tankShell120', factory }).reason).toBe('silo-not-filled')
    expect(ownerHasFilledSilo([filledSilo], 'player1')).toBe(true)
    const economy = createAmmoEconomyState()
    const started = startAmmoBatch({
      economy,
      buildings: [factory, filledSilo],
      owner: 'player1',
      ammoType: 'tankShell120',
      factory,
      now: 10
    })
    expect(started.ok).toBe(true)
    expect(filledSilo.sulfurTnt).toBe(4000 - ammoTntCost('tankShell120', 10))
    const depot = { id: 'depot', type: 'ammunitionDepot', owner: 'player1', health: 100, ammoStore: {} }
    tickAmmoBatches(economy, [factory, filledSilo, depot], 8000)
    expect(depot.ammoStore.tankShell120).toBe(10)
  })

  it('[U05224] loads mixed truck cargo by weight and transfers only by explicit request', () => {
    const depot = {
      id: 'depot',
      type: 'ammunitionDepot',
      owner: 'player1',
      health: 100,
      ammoStore: { tankShell120: 210, artilleryShell: 120 }
    }
    const truckA = { id: 'a', type: 'ammunitionTruck', owner: 'player1' }
    const truckB = { id: 'b', type: 'ammunitionTruck', owner: 'player1' }
    ensureTruckCargo(truckA)
    ensureTruckCargo(truckB)
    loadTruckFromDepots(truckA, [depot])
    expect(truckA.ammoCargoKg).toBeLessThanOrEqual(TRUCK_PAYLOAD_KG)
    expect(remainingTruckCapacityKg(truckA.ammoCargoByType)).toBeGreaterThanOrEqual(0)
    const moved = transferTruckCargo(truckA, truckB)
    expect(moved).toBeGreaterThan(0)
    expect(truckB.ammoCargoKg).toBeGreaterThan(0)
    const lines = sortedLoadedAmmoLines(truckB.ammoCargoByType)
    expect(lines[0].count).toBeGreaterThanOrEqual(lines[lines.length - 1].count)
    expect(truckTooltipText(truckB)).toContain('Ammo truck')
  })

  it('[U05225] stores depot fill, harvests sulfur, and migrates schema 30 saves to legacy free resupply', () => {
    const depot = { type: 'ammunitionDepot', ammoStore: { tankShell120: 100 } }
    expect(depotFillRatio(depot)).toBeGreaterThan(0)
    const leftover = storeProducedAmmo(
      [{ id: 'd', type: 'ammunitionDepot', owner: 'player1', health: 10, ammoStore: {} }],
      'player1',
      'submarineTorpedo',
      40
    )
    expect(leftover).toBeGreaterThan(0)
    expect(takeDepotAmmo([{ id: 'd', type: 'ammunitionDepot', owner: 'player1', health: 10, ammoStore: { landMine: 3 } }], 'player1', 'landMine', 2)).toBe(2)

    const grid = Array.from({ length: 32 }, () => Array.from({ length: 32 }, () => ({ type: 'land', ore: false, seedCrystal: false })))
    let seed = 1
    const placed = generateSulfurFields(grid, () => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    })
    expect(placed).toBeGreaterThan(0)
    const tile = grid.flat().find(cell => cell.sulfur)
    expect(harvestSulfurTile(tile)).toBeGreaterThan(0)

    const tank = { type: 'tank_v1', ammunition: 21, maxAmmunition: 42 }
    ensureTypedAmmo(tank)
    expect(tank.typedAmmo.tankShell120).toBe(21)

    const f22 = { type: 'f22Raptor', rocketAmmo: 8, maxRocketAmmo: 8 }
    ensureTypedAmmo(f22)
    f22.rocketAmmo = 7
    ensureTypedAmmo(f22)
    expect(f22.rocketAmmo).toBe(7)
    expect(f22.typedAmmo.aim120 + f22.typedAmmo.gbu32).toBe(7)

    expect(GAME_STATE_SCHEMA_VERSION).toBe(31)
    const migrated = migrateLiveState({
      schemaVersion: 30,
      gameState: { money: 1 },
      units: [{ type: 'ammunitionTruck', ammoCargo: 500 }],
      buildings: [],
      mapTileState: [[{ type: 'land' }]]
    }, 30, 31)
    expect(migrated.gameState.ammoEconomy.legacyFreeResupply).toBe(true)
    const restored = restoreAmmoEconomy(serializeAmmoEconomy(createAmmoEconomyState()))
    expect(restored.legacyFreeResupply).toBe(false)
  })

  it('[U05226] keeps fractional service refills and fills fresh trucks to the HEMTT payload', () => {
    const tank = { type: 'tank_v1', ammunition: 5, maxAmmunition: 30 }
    ensureTypedAmmo(tank)
    tank.ammunition = 5.48
    ensureTypedAmmo(tank)
    expect(tank.ammunition).toBeCloseTo(5.48)
    expect(tank.maxAmmunition).toBe(30)
    expect(tank.typedAmmo.tankShell120).toBe(5)

    const f22 = { type: 'f22Raptor', rocketAmmo: 0, maxRocketAmmo: 8 }
    ensureTypedAmmo(f22)
    f22.rocketAmmo = 0.013
    ensureTypedAmmo(f22)
    expect(f22.rocketAmmo).toBeCloseTo(0.013)

    const truck = { id: 'fresh', type: 'ammunitionTruck', owner: 'player1' }
    fillTruckDefaultCargo(truck)
    expect(truck.ammoCargo).toBe(TRUCK_PAYLOAD_KG)
    expect(truck.maxAmmoCargo).toBe(TRUCK_PAYLOAD_KG)

    const target = { type: 'tank_v1', ammunition: 10, maxAmmunition: 42 }
    expect(resupplyTargetFromTruck(truck, target)).toBe(32)
    expect(target.ammunition).toBe(42)
    expect(truck.ammoCargoByType.tankShell120).toBe(178)
  })
})
