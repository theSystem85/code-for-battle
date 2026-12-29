import { describe, it, expect } from 'vitest'

import '../setup.js'
import { buildAiaContext, diffAiaContexts, AIA_CONTEXT_BUILDING_TYPES, AIA_CONTEXT_UNIT_TYPES } from '../../src/aia/aiaContext.js'

function ownBuilding(type, overrides = {}) {
  return {
    id: `${type}-${Math.random().toString(36).slice(2)}`,
    type,
    owner: 'player1',
    x: 5,
    y: 5,
    width: 3,
    height: 3,
    health: 100,
    maxHealth: 100,
    constructionFinished: true,
    ...overrides
  }
}

function baseState(overrides = {}) {
  return {
    humanPlayer: 'player1',
    money: 12400,
    buildings: [],
    units: [],
    factories: [],
    powerSupplyByOwner: { player1: 250 },
    playerTotalPowerProduction: 450,
    playerPowerConsumption: 200,
    ...overrides
  }
}

describe('AIA aggregate context', () => {
  it('[U11435] summarises only own whitelisted buildings and service units', () => {
    const state = baseState({
      buildings: [
        ownBuilding('powerPlant'),
        ownBuilding('oreRefinery'),
        ownBuilding('aiCenter'),
        ownBuilding('tank', { type: 'bunker' }), // non-whitelist type ignored
        ownBuilding('powerPlant', { owner: 'player2' }), // other party ignored
        ownBuilding('gasStation', { health: 0 }), // destroyed ignored
        ownBuilding('hospital', { constructionFinished: false }) // under construction ignored
      ],
      units: [
        { id: 'u1', type: 'harvester', owner: 'player1', health: 100, maxHealth: 100, gas: 50, maxGas: 100 },
        { id: 'u2', type: 'tank_v1', owner: 'player1', health: 100 }, // combat unit never aggregated
        { id: 'u3', type: 'harvester', owner: 'player2', health: 100 },
        { id: 'u4', type: 'ambulance', owner: 'player1', health: 40, maxHealth: 100, gas: 10, maxGas: 100 }
      ]
    })
    const context = buildAiaContext(state)
    expect(context.buildings.powerPlant).toBe(1)
    expect(context.buildings.oreRefinery).toBe(1)
    expect(context.buildings.aiCenter).toBe(1)
    expect(context.buildings.gasStation).toBe(0)
    expect(context.buildings.hospital).toBe(0)
    expect(context.units.harvester).toBe(1)
    expect(context.units.ambulance).toBe(1)
    expect(context.units.tank_v1).toBeUndefined()
    expect(context.service.vehicles).toBe(2)
    expect(context.service.damagedVehicles).toBe(1)
    // Both the half-full harvester (50/100) and the near-empty ambulance (10/100)
    // are below the 75% low-fuel threshold.
    expect(context.service.lowFuelVehicles).toBe(2)
    expect(context.money).toBe(12400)
  })

  it('[U11436] never exposes entity ids, coordinates or opponent state', () => {
    const state = baseState({
      buildings: [ownBuilding('powerPlant', { id: 'secret-building-id' })],
      units: [{ id: 'secret-unit-id', type: 'harvester', owner: 'player1', health: 100, x: 42, y: 43 }]
    })
    const context = buildAiaContext(state)
    const serialized = JSON.stringify(context)
    expect(serialized).not.toContain('secret-building-id')
    expect(serialized).not.toContain('secret-unit-id')
    expect(serialized).not.toContain('"x"')
    expect(serialized).not.toContain('"y"')
    expect(serialized).not.toContain('player2')
    // Only aggregate whitelisted keys may appear.
    expect(Object.keys(context.buildings).sort()).toEqual([...AIA_CONTEXT_BUILDING_TYPES].sort())
    expect(Object.keys(context.units).sort()).toEqual([...AIA_CONTEXT_UNIT_TYPES].sort())
  })

  it('[U11437] reports the power situation from the own grid', () => {
    const ok = buildAiaContext(baseState())
    expect(ok.power.net).toBe(250)
    expect(ok.power.lowEnergy).toBe(false)

    const strained = buildAiaContext(baseState({
      powerSupplyByOwner: { player1: -60 },
      lowEnergyMode: true
    }))
    expect(strained.power.net).toBe(-60)
    expect(strained.power.lowEnergy).toBe(true)
  })

  it('[U11438] includes own queue aggregates when a production source is provided', () => {
    const context = buildAiaContext(baseState(), {
      productionQueue: {
        currentBuilding: { type: 'oreRefinery' },
        buildingItems: [
          { type: 'powerPlant' },
          { type: 'powerPlant' },
          { type: 'tank' } // non-ordinary type excluded
        ],
        completedBuildings: [{}, {}]
      }
    })
    expect(context.queue.currentBuilding).toBe('oreRefinery')
    expect(context.queue.queued.powerPlant).toBe(2)
    expect(context.queue.queued.tank).toBeUndefined()
    expect(context.queue.readyToPlace).toBe(2)
  })

  it('[U11439] diffs two snapshots into benign progress only', () => {
    const before = buildAiaContext(baseState({ money: 10000, buildings: [ownBuilding('powerPlant')] }))
    const after = buildAiaContext(baseState({
      money: 11500,
      buildings: [ownBuilding('powerPlant'), ownBuilding('oreRefinery')]
    }))
    const progress = diffAiaContexts(before, after)
    expect(progress.moneyDelta).toBe(1500)
    expect(progress.buildings).toEqual([{ type: 'oreRefinery', delta: 1 }])
    expect(progress.units).toEqual([])
    expect(diffAiaContexts(null, after)).toBeNull()
    expect(diffAiaContexts(before, null)).toBeNull()
  })
})
