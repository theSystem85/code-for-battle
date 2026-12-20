import { describe, expect, it } from 'vitest'
import { readCrewlessRetrofitState } from '../../src/game/crewlessRetrofitState.js'
import { migrateLiveState } from '../../src/gameStateMigrations.js'
import { resolveCrewlessRetrofitCommand, resolveDroneFactoryRally } from '../../src/network/crewlessRetrofitCommand.js'

const factory = { id: 'my-factory', type: 'droneFactory', owner: 'player1', health: 100 }
const units = ['b', 'a', 'c'].map((id, i) => ({ id, owner: i === 2 ? 'player2' : 'player1' }))

describe('crewless retrofit persistence and command authority', () => {
  it('[U07593] copies queued retrofit progress even when no data center exists', () => {
    const source = { crewlessRetrofit: { factoryId: 'my-factory', centerId: null, progressMs: 125 } }
    const result = readCrewlessRetrofitState(source)
    expect(result.crewlessRetrofit).toEqual(source.crewlessRetrofit)
    expect(result.crewlessRetrofit).not.toBe(source.crewlessRetrofit)
    expect(readCrewlessRetrofitState(JSON.parse(JSON.stringify(result)))).toEqual(result)
  })
  it('[U07594] keeps offline installations and sanitizes invalid assignments', () => {
    expect(readCrewlessRetrofitState({ crewlessInstalled: true, crewlessActive: true })).toEqual({
      crewlessInstalled: true, crewlessActive: false, crewlessCenterId: null, crewlessRetrofit: null
    })
    expect(readCrewlessRetrofitState({ crewlessRetrofit: { factoryId: 'x', progressMs: -1 } }).crewlessRetrofit).toBeNull()
  })
  it('[U07595] migrates old saves without taking away crew or creating orders', () => {
    const original = { schemaVersion: 15, gameState: {}, units: [{ id: 'old', crew: { driver: true } }] }
    const upgraded = migrateLiveState(original, 15, 17)
    expect(upgraded.schemaVersion).toBe(17)
    expect(upgraded.units[0]).toMatchObject({ crew: { driver: true }, crewlessRetrofit: null, crewlessInstalled: false })
    expect(original.units[0]).not.toHaveProperty('crewlessInstalled')
  })
  it('[U07596] uses owned entities and stable unique ordering irrespective of client selection order', () => {
    expect(resolveCrewlessRetrofitCommand({ factoryId: factory.id, unitIds: ['b','a','a'] }, 'player1', units, [factory])?.units.map(unit => unit.id)).toEqual(['a','b'])
    expect(resolveCrewlessRetrofitCommand({ factoryId: factory.id, unitIds: ['a','c'] }, 'player1', units, [factory])).toBeNull()
    expect(resolveCrewlessRetrofitCommand({ factoryId: factory.id, unitIds: ['c'] }, 'player2', units, [factory])).toBeNull()
    expect(resolveCrewlessRetrofitCommand({ factoryId: factory.id, unitIds: ['a'] }, 'player1', units, [factory, { ...factory }])).toBeNull()
  })
  it('[U07597] accepts only a valid tile on an owned Drone Factory rally request', () => {
    const request = { factoryId: factory.id, tileX: 0, tileY: 0 }
    const map = [[{ type: 'land' }]]
    expect(resolveDroneFactoryRally(request, 'player1', [factory], map)?.rallyPoint).toEqual({ x: 0, y: 0 })
    expect(resolveDroneFactoryRally(request, 'player2', [factory], map)).toBeNull()
    expect(resolveDroneFactoryRally({ ...request, tileX: 1 }, 'player1', [factory], map)).toBeNull()
  })
})
