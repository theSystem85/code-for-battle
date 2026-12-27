import { describe, expect, it, vi } from 'vitest'
import { compileMappings, defaults } from '../../src/voice/commandRegistry.js'
import { eligibleVoiceSelection, runOrdinaryServiceAction } from '../../src/voice/ordinaryServiceActions.js'

const state = () => ({
  gameStarted: true, humanPlayer: 'player1',
  partyStates: [{ partyId: 'player1', owner: 'Human', aiActive: false }],
  multiplayerSession: { localRole: 'host', isRemote: false, status: 'idle' },
  mapGrid: [], buildings: []
})
const serviceUnit = (type = 'harvester', extra = {}) => ({ type, owner: 'player1', health: 50, tileX: 2, tileY: 2, maxGas: 100, gas: 5, ...extra })
describe('ordinary voice follow-up actions', () => {
  it('[U99100] supports only listed fixed local money cheat codes and no arbitrary cheat', () => {
    const grammar = compileMappings(defaults())
    expect(grammar.errors).toEqual([])
    expect(grammar.match('cheat give 1000').command.cheatCode).toBe('give 1000')
    expect(grammar.match('cheat give five thousand').command.cheatCode).toBe('give 5000')
    expect(grammar.match('cheat give 7777')).toBeNull()
    expect(grammar.match('save game').command.id).toBe('save')
  })
  it('[U99101] rejects mixed, foreign and multiplayer selections', () => {
    const u = serviceUnit(), foreign = serviceUnit('ambulance', { owner: 'player2' })
    expect(eligibleVoiceSelection(state(), [u], [u])).toEqual([u])
    expect(eligibleVoiceSelection(state(), [u, foreign], [u, foreign])).toEqual([])
    expect(eligibleVoiceSelection({ ...state(), multiplayerSession: { status: 'connected' } }, [u], [u])).toEqual([])
    expect(eligibleVoiceSelection(state(), [u], [])).toEqual([])
    expect(eligibleVoiceSelection(state(), [serviceUnit('unknown')], [])).toEqual([])
  })
  it('[U99102] calls ordinary refuel handler with nearest operational own facility only', () => {
    const u = serviceUnit(), s = state()
    const own = { type: 'gasStation', owner: 'player1', health: 100, x: 8, y: 8 }
    s.buildings = [{ ...own, owner: 'player2', x: 2, y: 2 }, { ...own, x: 3, powerDisconnected: true }, own]
    const handler = { handleGasStationRefillCommand: vi.fn() }
    expect(runOrdinaryServiceAction('return-gas', s, [u], [u], handler)).toBe('Facility service requested')
    expect(handler.handleGasStationRefillCommand).toHaveBeenCalledWith([u], own, s.mapGrid)
  })
  it('[U99103] requests own ordinary provider without directing a mixed selection', () => {
    const u = serviceUnit(), provider = serviceUnit('tankerTruck'), other = serviceUnit('tankerTruck', { owner: 'player2' })
    const handler = { handleServiceProviderRequest: vi.fn(() => true) }
    const s = state()
    expect(runOrdinaryServiceAction('request-fuel', s, [u], [u, provider, other], handler)).toBe('Ordinary service requested')
    expect(handler.handleServiceProviderRequest).toHaveBeenCalledWith(provider, [u], s.mapGrid)
    expect(runOrdinaryServiceAction('request-fuel', s, [u, other], [u, provider, other], handler)).toContain('Select only')
    expect(handler.handleServiceProviderRequest).toHaveBeenCalledTimes(1)
    const repair = serviceUnit('recoveryTank')
    expect(runOrdinaryServiceAction('request-repair', s, [u], [u, repair], handler)).toBe('Ordinary service requested')
    expect(handler.handleServiceProviderRequest).toHaveBeenLastCalledWith(repair, [u], s.mapGrid)
  })
})
