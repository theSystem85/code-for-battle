import { describe, expect, it } from 'vitest'
import { updatePowerSupply } from '../../src/buildings.js'
import { createCivilianOrbitalHoldings } from '../../src/game/civilianOrbitalPayloads.js'
import { energyBreakdown } from '../../src/ui/energyBreakdown.js'

const own = 'player1'
const plant = (overrides = {}) => ({ owner: own, type: 'powerPlant', health: 100, power: 200, ...overrides })
const receiver = { owner: own, type: 'civilianReceiverStation', health: 100, power: 0, constructionFinished: true }
function fixture() {
  return {
    humanPlayer: own, gameStarted: true,
    partyStates: [{ partyId: own, owner: 'Human', aiActive: false }, { partyId: 'player2', owner: 'AI', aiActive: true }],
    civilianOrbitalHoldings: { ...createCivilianOrbitalHoldings(own), solar: 2 },
    factories: [{ owner: own, health: 100 }, { owner: 'player2', health: 100 }],
    buildings: [plant(), plant(), plant({ powerDisconnected: true }), plant({ owner: 'player2' }), plant({ health: 0 }), plant({ isBeingSold: true }), { ...receiver }, { ...receiver }, { owner: own, type: 'hospital', health: 100, power: -250 }]
  }
}

describe('energy breakdown', () => {
  it('[U99998] matches the authoritative grid and separates sources and active counts', () => {
    const state = fixture()
    updatePowerSupply(state.buildings, state)
    expect(energyBreakdown(state)).toEqual({ production: 650, consumption: 250, balance: 400, complete: true, sources: [
      { type: 'constructionYard', label: 'Construction Yard', count: 1, active: 1, mw: 50 },
      { type: 'powerPlant', label: 'Power Plant', count: 3, active: 2, mw: 400 },
      { type: 'civilianSolarArray', label: 'Icarus Solar Satellite', count: 2, active: 2, mw: 200 }
    ] })
  })
  it('[U99999] retains offline counts, updates actual output, and never duplicates satellite production', () => {
    const state = fixture()
    for (const building of state.buildings) if (building.type === 'civilianReceiverStation' || building.type === 'powerPlant') building.powerDisconnected = true
    updatePowerSupply(state.buildings, state)
    const result = energyBreakdown(state)
    expect(result).toMatchObject({ production: 50, consumption: 250, balance: -200, complete: true })
    expect(result.sources.slice(1)).toMatchObject([{ count: 3, active: 0, mw: 0 }, { count: 2, active: 0, mw: 0 }])
  })
  it('[U99894] flags unreconciled grid totals without hiding known sources', () => {
    const state = fixture()
    state.playerTotalPowerProduction = 4000
    expect(energyBreakdown(state)).toMatchObject({ production: 4000, complete: false })
    expect(energyBreakdown(state).sources).toContainEqual({ type: 'powerPlant', label: 'Power Plant', count: 3, active: 2, mw: 400 })
    state.multiplayerSession = { localRole: 'client', isRemote: true }
    expect(energyBreakdown(state).complete).toBe(false)
    expect(energyBreakdown(state).sources).toContainEqual({ type: 'powerPlant', label: 'Power Plant', count: 3, active: 2, mw: 400 })
  })
})
