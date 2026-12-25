import { describe, expect, it, vi } from 'vitest'
import { createOrdinaryBlueprintReservation, evaluateOrdinaryBlueprintReservation, updateOrdinaryBlueprintReservation, retryOrdinaryBlueprintReservation, serializeOrdinaryBlueprint, overlapsOrdinaryBlueprintReservation, isLocalOrdinaryBlueprintReservationMode, ownsOrdinaryBlueprintReservation } from '../../src/planning/ordinaryBlueprintReservation.js'

describe('ordinary civilian blueprint reservation foundation', () => {
  it('[U09755] reserves an engine-approved footprint and rejects overlap without probing', () => {
    const validate = vi.fn(() => true)
    const plan = createOrdinaryBlueprintReservation('powerPlant', 4, 6, [], validate)
    expect(plan).toMatchObject({ type: 'powerPlant', x: 4, y: 6, reservation: { version: 1, blockedSince: null, timedOut: false } })
    expect(createOrdinaryBlueprintReservation('hospital', 5, 7, [plan], validate)).toBeNull()
    expect(createOrdinaryBlueprintReservation('hospital', 5, 7, [{ type: 'powerPlant', x: 4, y: 6 }], validate)).toBeNull()
    expect(validate).toHaveBeenCalledTimes(1)
    expect(overlapsOrdinaryBlueprintReservation('hospital', 5, 7, [plan], plan)).toBe(false)
    expect(createOrdinaryBlueprintReservation('unknown', 4, 6, [], validate)).toBeNull()
    expect(createOrdinaryBlueprintReservation('fireDepartment', 4, 6, [], () => false)).toBeNull()
  })
  it('[U09756] counts continuous simulation time, times out at exactly ten seconds, and stays reserved', () => {
    const plan = createOrdinaryBlueprintReservation('hospital', 4, 6, [], () => true)
    expect(updateOrdinaryBlueprintReservation(plan, false, 500).status).toBe('waiting')
    expect(updateOrdinaryBlueprintReservation(plan, false, 500).status).toBe('waiting')
    expect(updateOrdinaryBlueprintReservation(plan, false, 10499).status).toBe('waiting')
    expect(updateOrdinaryBlueprintReservation(plan, true, 10499).status).toBe('ready')
    expect(updateOrdinaryBlueprintReservation(plan, false, 12000).status).toBe('waiting')
    expect(updateOrdinaryBlueprintReservation(plan, false, 22000).status).toBe('blocked_timeout')
    expect(evaluateOrdinaryBlueprintReservation(plan, true, 30000).status).toBe('blocked_timeout')
    expect(retryOrdinaryBlueprintReservation(plan)).toBe(true)
    expect(evaluateOrdinaryBlueprintReservation(plan, true, 30000).status).toBe('ready')
  })
  it('[U09757] retains timer metadata across save representation and preserves unaffected legacy plans', () => {
    const plan = createOrdinaryBlueprintReservation('oreRefinery', 4, 6, [], () => true)
    updateOrdinaryBlueprintReservation(plan, false, 123)
    const restored = serializeOrdinaryBlueprint(JSON.parse(JSON.stringify(serializeOrdinaryBlueprint({ ...plan, secret: 'private' }))))
    expect(restored).toEqual(plan)
    expect(evaluateOrdinaryBlueprintReservation(restored, false, 10123).status).toBe('blocked_timeout')
    expect(serializeOrdinaryBlueprint({ type: 'oreRefinery', x: 2, y: 3, secret: 'ignored' })).toEqual({ type: 'oreRefinery', x: 2, y: 3 })
    expect(isLocalOrdinaryBlueprintReservationMode({ multiplayerSession: { status: 'connected', isRemote: false } })).toBe(false)
    expect(isLocalOrdinaryBlueprintReservationMode({ replayMode: true })).toBe(false)
  })
  it('[U09761] retains exact owner binding through timeout, retry and serialization; denies connected/pending guests', () => {
    const plan = createOrdinaryBlueprintReservation('hospital', 4, 6, [], () => true, 'player1')
    expect(ownsOrdinaryBlueprintReservation(plan, 'player1')).toBe(true)
    expect(ownsOrdinaryBlueprintReservation(plan, 'player2')).toBe(false)
    updateOrdinaryBlueprintReservation(plan, false, 0)
    updateOrdinaryBlueprintReservation(plan, false, 10000)
    expect(retryOrdinaryBlueprintReservation(plan)).toBe(true)
    expect(ownsOrdinaryBlueprintReservation(serializeOrdinaryBlueprint(plan), 'player1')).toBe(true)
    const local = { humanPlayer: 'player1', multiplayerSession: { status: 'idle', isRemote: false }, partyStates: [{ partyId: 'player1', owner: 'You', aiActive: false }, { partyId: 'player2', owner: 'AI', aiActive: true }] }
    expect(isLocalOrdinaryBlueprintReservationMode(local)).toBe(true)
    expect(isLocalOrdinaryBlueprintReservationMode({ ...local, replay: { recordingActive: true } })).toBe(false)
    expect(isLocalOrdinaryBlueprintReservationMode({ ...local, partyStates: [...local.partyStates.slice(0, 1), { partyId: 'player2', owner: 'AI', aiActive: true, inviteToken: 'pending' }] })).toBe(false)
    expect(isLocalOrdinaryBlueprintReservationMode({ ...local, partyStates: [...local.partyStates.slice(0, 1), { partyId: 'player2', owner: 'Guest', aiActive: false }] })).toBe(false)
  })

})
