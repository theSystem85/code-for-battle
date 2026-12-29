import { describe, expect, it, vi } from 'vitest'
import { eligibleOwnEconomyChoices, ownEconomyPilotScope, tickOwnEconomyPilot } from '../../src/ai/localOwnEconomyPilot.js'
import { buildOwnEconomySummary } from '../../src/ai/localEconomyModel.js'

const state = () => ({ gameStarted: true, gameInstanceId: 'own-match', humanPlayer: 'player1', money: 5000,
  playerPowerSupply: -50, playerTotalPowerProduction: 100, playerPowerConsumption: 150,
  multiplayerSession: { status: 'idle', localRole: 'host' },
  buildings: [{ owner: 'player1', type: 'oreRefinery', health: 100 }],
  partyStates: [{ partyId: 'player1', aiActive: false }] })
const settings = { ownEconomyPilotEnabled: true, endpoint: { provider: 'ollama', baseUrl: 'http://localhost:11434', model: 'own-test' } }

describe('own-party ordinary construction pilot', () => {
  it('[U99949] exposes only eligible engine-supplied ordinary choices; off/remote/replay excluded', () => {
    const current = state()
    const canQueue = type => type === 'powerPlant'
    expect(eligibleOwnEconomyChoices(buildOwnEconomySummary(current), canQueue)).toEqual({ 'review power supply': 'powerPlant' })
    for (const patch of [{ replayMode: true }, { isSpectator: true }, { gamePaused: true }, { multiplayerSession: { isRemote: true } }, { buildingPlacementMode: true }]) {
      expect(ownEconomyPilotScope({ ...current, ...patch })).toBe(false)
    }
  })
  it('[U99952] a positive net surplus is not mistaken for insufficient gross generation', () => {
    const current = { ...state(), playerPowerSupply: 50, playerTotalPowerProduction: 200, playerPowerConsumption: 150 }
    const summary = buildOwnEconomySummary(current)
    expect(summary.generatedPower).toBe(200)
    expect(eligibleOwnEconomyChoices(summary, type => type === 'powerPlant')).toEqual({})
  })
  it('[U99950] one accepted own power choice maps to one engine order, and interval suppresses repeats', async() => {
    const current = state()
    const queue = vi.fn()
    const decide = vi.fn(async() => 'review power supply')
    const args = { state: current, units: [], canQueue: type => type === 'powerPlant', queue, readSettings: () => settings, decide }
    await tickOwnEconomyPilot({ ...args, now: 1 })
    expect(decide.mock.calls[0][3]).toEqual(['review power supply', 'no change'])
    expect(queue).toHaveBeenCalledOnce()
    expect(queue).toHaveBeenCalledWith('powerPlant')
    await tickOwnEconomyPilot({ ...args, now: 5000 })
    expect(decide).toHaveBeenCalledOnce()
  })
  it('[U99951] stale eligibility or revocation blocks queued orders; malformed choices ignored', async() => {
    const current = state()
    const queue = vi.fn()
    let resolve, revision = 0
    const args = { state: current, units: [], canQueue: type => type === 'powerPlant', queue, readSettings: () => settings, readRevision: () => revision,
      decide: () => new Promise(done => { resolve = done }) }
    const pending = tickOwnEconomyPilot({ ...args, now: 0 })
    current.playerPowerConsumption = 50
    current.playerPowerSupply = 50
    resolve('review power supply')
    await pending
    expect(queue).not.toHaveBeenCalled()
    current.playerPowerConsumption = 150
    current.playerPowerSupply = -50
    const next = tickOwnEconomyPilot({ ...args, now: 60001 })
    revision++
    resolve('review power supply')
    await next
    expect(queue).not.toHaveBeenCalled()
    await tickOwnEconomyPilot({ ...args, now: 120002, decide: async() => 'unrecognized choice' })
    expect(queue).not.toHaveBeenCalled()
  })
})
