import { describe, expect, it } from 'vitest'
import { getMissingMigrationVersions, migrateLiveState } from '../../src/gameStateMigrations.js'
import { GAME_STATE_SCHEMA_VERSION } from '../../src/gameStateSchema.js'
import { FIRE_DAMAGE_PER_SECOND, FIRE_EXTINGUISH_SECONDS } from '../../src/config.js'
import { updateNavalFireStatuses, navalFireSegmentCount, navalFireActiveMask, readNavalFireState,
  updateLocalNavalFireService, NAVAL_FIRE_DURATION_MS, NAVAL_FIRE_NEXT_SEGMENT_MS, navalFireSegmentOffset,
  readNavalFireHose, serializeLocalNavalFireState } from '../../src/game/navalFireStatus.js'
import { canSupplyShipServe } from '../../src/game/shipyardServiceLogic.js'

const ship = (type = 'vehicleFerry', extra = {}) => ({
  id: type, type, isNaval: true, health: 25, maxHealth: 100, owner: 'player1',
  x: 96, y: 96, movement: { isMoving: false, currentSpeed: 0 }, ...extra
})
const local = now => ({ gameStarted: true, simulationTime: now, humanPlayer: 'not-owner' })
const tick = (units, now, delta = 1000) => updateNavalFireStatuses(units, local(now), delta)
const rescue = (units, now, delta) => updateLocalNavalFireService(units, local(now), delta)

describe('Ordinary fictional naval fire status and rescue service', () => {
  it('[U13340] starts only once at critical health, then automatically arms for a new episode after recovery', () => {
    const unit = ship('supplyShip', { health: 26 })
    tick([unit], 0)
    expect(navalFireActiveMask(unit, 0)).toBe(0)
    unit.health = 25
    tick([unit], 1000)
    expect(navalFireActiveMask(unit, 1000)).toBe(1)
    tick([unit], 1000 + NAVAL_FIRE_DURATION_MS)
    expect(navalFireActiveMask(unit, 32000)).toBe(0)
    tick([unit], 33000)
    expect(unit.navalFireStartedAt).toBeNull()
    unit.health = 30
    tick([unit], 34000)
    unit.health = 25
    tick([unit], 35000)
    expect(unit.navalFireStartedAt).toBe(35000)
  })

  it('[U13341] larger ordinary vessel has more along-length visual segments and abstract HP loss follows their count', () => {
    const small = ship('supplyShip')
    const large = ship()
    expect(navalFireSegmentCount(small)).toBe(1)
    expect(navalFireSegmentCount(large)).toBe(2)
    tick([small, large], 0)
    expect(small.health).toBeCloseTo(25 - FIRE_DAMAGE_PER_SECOND)
    const previous = large.health
    tick([small, large], NAVAL_FIRE_NEXT_SEGMENT_MS)
    expect(navalFireActiveMask(large, NAVAL_FIRE_NEXT_SEGMENT_MS)).toBe(3)
    expect(previous - large.health).toBeCloseTo(2 * FIRE_DAMAGE_PER_SECOND)
    expect(navalFireSegmentOffset(large.type, 0, 2)).toBeLessThan(0)
    expect(navalFireSegmentOffset(large.type, 1, 2)).toBeGreaterThan(0)
  })

  it('[U13342] ordinary stationary supply service extinguishes another owned vessel with no workshop prerequisite', () => {
    const supplier = ship('supplyShip', { health: 100, owner: 'player', x: 32 })
    const recipient = ship()
    const opponent = ship('vehicleFerry', { id: 'foreign', owner: 'player2' })
    tick([supplier, recipient, opponent], 0)
    tick([supplier, recipient, opponent], 4000)
    // Original ordinary refuelling/repair hover eligibility is unchanged.
    expect(canSupplyShipServe(supplier, recipient, [])).toBe(false)
    expect(canSupplyShipServe(supplier, supplier, [])).toBe(false)
    expect(canSupplyShipServe(supplier, opponent, [])).toBe(false)
    rescue([supplier, recipient, opponent], 4000, FIRE_EXTINGUISH_SECONDS * 1000 / 2)
    expect(readNavalFireHose(supplier)).toEqual({ targetId: recipient.id, segment: 0 })
    expect(navalFireActiveMask(recipient, 4000)).toBe(3)
    rescue([supplier, recipient, opponent], 4000, FIRE_EXTINGUISH_SECONDS * 1000 * 2)
    expect(recipient.navalFireStartedAt).toBeNull()
    expect(navalFireActiveMask(opponent, 4000)).toBe(3)
    tick([supplier, recipient, opponent], 5000)
    expect(recipient.navalFireStartedAt).toBeNull()
    rescue([supplier, recipient, opponent], 5000, 50)
    expect(readNavalFireHose(supplier)).toBeNull()
  })

  it('[U13343] supply vessel cannot extinguish itself or service out-of-range, moving or unavailable recipients', () => {
    const supplier = ship('supplyShip')
    const far = ship('vehicleFerry', { x: 500 })
    const moving = ship('vehicleFerry', { id: 'moving', movement: { isMoving: true } })
    const submerged = ship('submarine', { depthState: 'submerged' })
    const units = [supplier, far, moving, submerged]
    tick(units, 0)
    rescue(units, 0, 2000)
    expect(readNavalFireHose(supplier)).toBeNull()
    expect(navalFireActiveMask(supplier, 0)).toBe(1)
    expect(navalFireActiveMask(far, 0)).toBe(1)
    expect(navalFireActiveMask(moving, 0)).toBe(1)
    expect(navalFireActiveMask(submerged, 0)).toBe(0)
  })

  it('[U13344] suppressing the only active segment cancels future segments until a new health episode', () => {
    const supplier = ship('supplyShip', { health: 100, x: 32 })
    const recipient = ship()
    tick([recipient], 0)
    rescue([supplier, recipient], 0, FIRE_EXTINGUISH_SECONDS * 1000)
    expect(navalFireActiveMask(recipient, 0)).toBe(0)
    tick([recipient], 4000)
    expect(navalFireActiveMask(recipient, 4000)).toBe(0)
  })

  it('[U13345] local serialized lifecycle retains exact start time, cleared segments and suppression', () => {
    const recipient = ship('vehicleFerry', { navalFireStartedAt: 100, navalFireEpisodeSeen: true,
      navalFireClearedMask: 1, navalFireSuppressionMs: 200 })
    const data = JSON.parse(JSON.stringify(readNavalFireState(recipient)))
    const restored = ship('vehicleFerry', data)
    expect(restored.navalFireStartedAt).toBe(100)
    expect(restored.navalFireClearedMask).toBe(1)
    expect(restored.navalFireSuppressionMs).toBe(200)
    expect(navalFireActiveMask(restored, 2500)).toBe(2)
    expect(readNavalFireState({ type: 'harvester' })).toEqual({})
    expect(readNavalFireHose({ type: 'supplyShip', navalFireHose: { targetId: 'other', segment: 100 } })).toBeNull()
  })

  it('[U13347] migrates old saves without changing nonnaval units or mutating previous state', () => {
    const ferry = Object.freeze(ship())
    const ground = Object.freeze({ id: 'ground', type: 'harvester' })
    const old = Object.freeze({ schemaVersion: 22, gameState: {}, units: Object.freeze([ferry, ground]) })
    const result = migrateLiveState(old, 22, GAME_STATE_SCHEMA_VERSION)
    expect(result.units[0]).toMatchObject({ navalFireStartedAt: null, navalFireEpisodeSeen: false,
      navalFireClearedMask: 0, navalFireSuppressionMs: 0 })
    expect(result.units[1]).toBe(ground)
    expect(ferry).not.toHaveProperty('navalFireStartedAt')
    expect(getMissingMigrationVersions()).toEqual([])
  })

  it('[U13348] never runs status or rescue for multiplayer, replay, editor or spectator scopes', () => {
    const supplier = ship('supplyShip', { health: 100, x: 32 })
    const recipient = ship()
    const blocked = [
      { multiplayerSession: { localRole: 'host', status: 'connected' } },
      { multiplayerSession: { localRole: 'guest', status: 'idle' } },
      { partyStates: [{ partyId: 'other', aiActive: false, lastConnectedAt: 1 }] },
      { multiplayerSession: { localRole: 'host', status: 'idle', isRemote: true } },
      { replayMode: true }, { replay: { recordingActive: true } }, { mapEditMode: true }, { isSpectator: true }
    ]
    for (const flags of blocked) {
      const state = { ...local(1000), ...flags }
      updateNavalFireStatuses([supplier, recipient], state, 1000)
      expect(recipient.health).toBe(25)
      expect(recipient.navalFireStartedAt).toBeUndefined()
    }
    tick([recipient], 1000)
    for (const flags of blocked) {
      updateLocalNavalFireService([supplier, recipient], { ...local(1000), ...flags }, 1000)
      expect(navalFireActiveMask(recipient, 1000)).toBe(1)
      expect(readNavalFireHose(supplier)).toBeNull()
    }
  })

  it('[U13349] local-only save serialization omits earlier episodes when the save scope becomes nonlocal', () => {
    const recipient = ship('vehicleFerry', { navalFireStartedAt: 100, navalFireEpisodeSeen: true,
      navalFireClearedMask: 1, navalFireSuppressionMs: 200 })
    expect(serializeLocalNavalFireState(recipient, local(2500))).toMatchObject({
      navalFireStartedAt: 100, navalFireEpisodeSeen: true, navalFireClearedMask: 1, navalFireSuppressionMs: 200
    })
    for (const flags of [
      { multiplayerSession: { localRole: 'host', status: 'connected' } },
      { multiplayerSession: { localRole: 'guest', status: 'idle' } },
      { partyStates: [{ partyId: 'other', aiActive: false, lastConnectedAt: 1 }] },
      { replayMode: true }, { replay: { recordingActive: true } }, { mapEditMode: true }, { isSpectator: true }
    ]) expect(serializeLocalNavalFireState(recipient, { ...local(2500), ...flags })).toEqual({})
    expect(recipient.navalFireStartedAt).toBe(100)
  })

  it('[U13346] clears fire on repaired, unavailable and destroyed ordinary sprites', () => {
    const repaired = ship()
    const destroyed = ship('supplyShip')
    const missing = ship('hovercraft')
    tick([repaired, destroyed, missing], 0)
    repaired.health = repaired.maxHealth
    destroyed.health = 0
    missing.factoryExit = {}
    tick([repaired, destroyed, missing], 2000)
    expect([repaired, destroyed, missing].map(unit => unit.navalFireStartedAt)).toEqual([null, null, null])
  })
})
