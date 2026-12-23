import { readSupervisedOwnerView } from './cfbSupervisedOwnerView.mjs'

// Synthetic owner-only fixture; no real user, game or network data.
export const fixtureGrant = '11111111-2222-4333-8444-555555555555'
export function fixture({ money = 1000, x = 1, count = 32, grantId = fixtureGrant } = {}) {
  const state = {
    humanPlayer: 'player2', gameInstanceId: 'private-instance', gameStarted: true,
    gamePaused: false, money, playerPowerSupply: 40, playerTotalPowerProduction: 70, playerPowerConsumption: 30,
    mapTilesX: 100, mapTilesY: 100,
    partyStates: [{ partyId: 'player2', owner: 'Private Alias', aiActive: false }, { partyId: 'player1', owner: 'Private Opponent', aiActive: false }],
    multiplayerSession: { localRole: 'client', status: 'connected', isRemote: true, inviteToken: 'private-token' },
    units: [...Array.from({ length: count }, (_, i) => ({ id: 'private-own-' + i, owner: 'player2', type: 'harvester', health: 100,
      tileX: i === 0 ? x : i, tileY: 7, gas: 50, maxGas: 100 })), { id: 'private-opponent', owner: 'player1', type: 'harvester', health: 100, tileX: 98, tileY: 99 }],
    buildings: Array.from({ length: 4 }, (_, i) => ({ id: 'private-refinery-' + i, owner: 'player2', health: 100, type: 'oreRefinery' }))
  }
  return readSupervisedOwnerView({ kind: 'own_context', state, bindings: { instance: state.gameInstanceId, role: 'guest', party: state.humanPlayer, contextGrant: grantId }, ui: { ready: true, buttons: {} } })
}

