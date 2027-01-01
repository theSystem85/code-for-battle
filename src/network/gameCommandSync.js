import { resolveCrewlessRetrofitCommand, resolveDroneFactoryRally } from './crewlessRetrofitCommand.js'
import { beginCrewlessRetrofit } from '../game/crewlessRetrofits.js'
import { getBuildingIdentifier } from '../utils.js'
import { applyDiplomacyCommand } from '../game/diplomacy.js'
import { applyProductionCompletionAck } from '../policies/completionReceipts.js'
import { units as automationEntities } from '../main.js'
import { applyAutomationMutation, getPolicyDocument, subscribeAutomationMutations, setAutomationAuthoringGuard } from '../policies/policyStore.js'
import { createReplayEntityReference, recordReplayCommand } from '../replayCommandPrimitives.js'
import { applyPerkPurchase, canPurchasePerk, getPolicyLock, isCommandPerkActive, isPurchasedCommandPerkActive } from '../perks/perkState.js'
import { AUTO_REPAIR_PERK_ID, START_PERK_BY_VARIANT } from '../perks/perkCatalog.js'
import { applyC5Order } from '../game/c5GalaxySystem.js'

export function isAutomationEditPerkAllowed(command) {
  if (command?.operation === 'autoRepairOptIn' && command.payload?.enabled !== false) {
    return isPurchasedCommandPerkActive(command.actorId, AUTO_REPAIR_PERK_ID)
  }
  if (['buildOptIn', 'unitBuildOptIn'].includes(command?.operation) && command.payload?.enabled !== false) {
    const variant = command.operation === 'buildOptIn' ? 'build' : 'unitBuild'
    return isCommandPerkActive(command.actorId, START_PERK_BY_VARIANT[variant])
  }
  if (!['enable', 'apply', 'applyBuilding'].includes(command?.operation) || command.payload?.enabled === false) return true
  const policy = getPolicyDocument(command.payload?.policyId)
  return Boolean(policy) && !getPolicyLock(command.actorId, policy)
}
/**
 * Game Command Synchronization Module - Coordinator
 *
 * This module serves as a thin coordinator layer that:
 * 1. Imports specialized functionality from modular sub-systems
 * 2. Re-exports all functions for backward compatibility
 * 3. Coordinates command handling and processing
 * 4. Maintains core state (pending commands, listeners)
 *
 * Architecture:
 * - commandTypes.js: Command type definitions and payload creators
 * - networkStats.js: Network usage tracking
 * - commandBroadcast.js: Broadcasting commands to peers
 * - stateSync.js: Game state synchronization and snapshots
 * - lockstepSync.js: Deterministic lockstep synchronization
 */

import { gameState } from '../gameState.js'
import { acceptLocalOrbitalOrder, acceptRemoteOrbitalOrder } from '../game/orbitalPurchaseRuntime.js'
import { applyRemoteBuildingPowerDisconnect } from '../game/buildingPowerDisconnect.js'

// ============ IMPORT FROM SPECIALIZED MODULES ============

// Command types and payload creators
import {
  COMMAND_TYPES,
  GAME_COMMAND_MESSAGE_TYPE,
  createMoveCommand,
  createAttackCommand,
  createBuildingPlaceCommand,
  createProductionCommand
} from './commandTypes.js'

// Network statistics tracking
import {
  getNetworkStats,
  updateNetworkStats
} from './networkStats.js'

// Command broadcasting functions
import {
  isHost,
  broadcastToAllPeers,
  broadcastGameCommand,
  broadcastUnitStop,
  broadcastUnitMove,
  broadcastUnitAttack,
  broadcastBuildingPlace,
  broadcastBuildingDamage,
  broadcastBuildingSell,
  broadcastProductionStart,
  broadcastUnitSpawn,
  broadcastGamePauseState
} from './commandBroadcast.js'

// State synchronization functions
import {
  setProductionControllerRef,
  updateUnitInterpolation,
  setClientPartyId,
  getClientPartyId,
  resetClientState,
  createGameStateSnapshot,
  applyGameStateSnapshot,
  startGameStateSync,
  stopGameStateSync,
  notifyClientConnected,
  isRemoteClient
} from './stateSync.js'

// Lockstep synchronization functions
import {
  isLockstepEnabled,
  initializeLockstepSession,
  queueLockstepInput,
  broadcastStateHash,
  processLockstepTick,
  disableLockstep,
  handleLockstepCommand
} from './lockstepSync.js'

// ============ RE-EXPORT FOR BACKWARD COMPATIBILITY ============

// Command types and constants
export {
  COMMAND_TYPES,
  GAME_COMMAND_MESSAGE_TYPE
}

// Command payload creators
export {
  createMoveCommand,
  createAttackCommand,
  createBuildingPlaceCommand,
  createProductionCommand
}

// Network statistics
export {
  getNetworkStats,
  updateNetworkStats
}

// Command broadcasting
export {
  isHost,
  broadcastToAllPeers,
  broadcastGameCommand,
  broadcastUnitStop,
  broadcastUnitMove,
  broadcastUnitAttack,
  broadcastBuildingPlace,
  broadcastBuildingDamage,
  broadcastBuildingSell,
  broadcastProductionStart,
  broadcastUnitSpawn,
  broadcastGamePauseState
}

// State synchronization
export {
  setProductionControllerRef,
  updateUnitInterpolation,
  setClientPartyId,
  getClientPartyId,
  resetClientState,
  createGameStateSnapshot,
  applyGameStateSnapshot,
  startGameStateSync,
  stopGameStateSync,
  notifyClientConnected,
  isRemoteClient
}

// Lockstep synchronization
export {
  isLockstepEnabled,
  initializeLockstepSession,
  queueLockstepInput,
  broadcastStateHash,
  processLockstepTick,
  disableLockstep,
  handleLockstepCommand
}

// ============ MODULE-LEVEL STATE ============

// Queue for commands received from remote players (processed by host)
const pendingRemoteCommands = []

// Listeners for command reception
const commandListeners = new Set()
setAutomationAuthoringGuard(() => !gameState.replayMode)
subscribeAutomationMutations(edit => {
  if (gameState.replayMode) return
  const command = { ...edit, tick: gameState.frameCount || 0, languageVersion: 1 }
  recordReplayCommand({ type: 'automation-edit', payload: command })
  if (gameState.multiplayerSession) broadcastGameCommand(COMMAND_TYPES.AUTOMATION_EDIT, command, command.actorId)
})

// ============ CORE COORDINATOR FUNCTIONS ============

/**
 * Handle received game command from remote peer
 * Main entry point for processing commands from the network
 *
 * @param {Object} command - The received command
 * @param {string} sourceId - Source peer ID
 * @param {string} sourceSessionPartyId - Party assigned to the host-side WebRTC session
 */
export function handleReceivedCommand(command, sourceId, sourceSessionPartyId) {
  if (!command || command.type !== GAME_COMMAND_MESSAGE_TYPE) {
    return
  }

  // Handle lockstep-specific commands first
  if (command.commandType && command.commandType.startsWith('lockstep-')) {
    handleLockstepCommand(command)
    return
  }

  // Validate the command comes from an authorized party
  const sourceParty = command.sourcePartyId
  if (!sourceParty) {
    window.logger.warn('Received game command without source party')
    return
  }

  if (isHost()) {
    // Host validates and processes/re-broadcasts the command
    // Only accept commands from the party that the remote player controls (aiActive === false)
    const partyState = gameState.partyStates?.find(p => p.partyId === sourceParty)

    window.logger('[Host] Received command from party:', sourceParty, 'type:', command.commandType)
    window.logger('[Host] PartyState found:', partyState ? { partyId: partyState.partyId, aiActive: partyState.aiActive, owner: partyState.owner } : 'NOT FOUND')
    window.logger('[Host] All partyStates:', gameState.partyStates?.map(p => ({ partyId: p.partyId, aiActive: p.aiActive })))

    if (!partyState) {
      window.logger.warn('Received command from unknown party:', sourceParty)
      return
    }

    // Only reject if aiActive is explicitly true (AI controlled)
    // Accept if aiActive is false or undefined (human controlled)
    if (partyState.aiActive === true) {
      window.logger.warn('Received command from AI-controlled party:', sourceParty)
      return
    }

    if (command.commandType === COMMAND_TYPES.BUILDING_REPAIR_MANUAL &&
      (sourceSessionPartyId !== sourceParty || gameState.replayMode || gameState.gamePaused || gameState.mapEditMode ||
       typeof command.payload?.buildingId !== 'string' || command.payload.buildingId.length > 160 || Object.keys(command.payload).length !== 1)) return

    if (command.commandType === COMMAND_TYPES.CREWLESS_RETROFIT || command.commandType === COMMAND_TYPES.DRONE_FACTORY_RALLY) {
      // The WebRTC session's party is authoritative, never its message payload.
      if (sourceSessionPartyId !== sourceParty || gameState.replayMode) return
      if (command.commandType === COMMAND_TYPES.CREWLESS_RETROFIT) commitCrewlessRetrofit(command.payload, sourceParty)
      else commitDroneFactoryRally(command.payload, sourceParty)
      // Clients receive the authoritative reservation/progress via host snapshots.
      return
    }

    if (command.commandType === COMMAND_TYPES.DIPLOMACY) {
      if (!sourceId?.startsWith('remote-' + sourceParty + '-') || command.payload?.action === 'settings') return
      if (applyDiplomacyCommand(gameState, sourceParty, command.payload)) {
        recordReplayCommand({ type: COMMAND_TYPES.DIPLOMACY, actor: sourceParty, payload: command.payload })
      }
      return
    }

    if (command.commandType === COMMAND_TYPES.AUTOMATION_EDIT) {
      if (command.payload?.actorId !== sourceParty || command.payload?.languageVersion !== 1) return
      if (!isAutomationEditPerkAllowed(command.payload)) return
      const result = applyAutomationMutation(command.payload, [...automationEntities, ...(gameState.buildings || [])])
      if (!result.ok) return
      recordReplayCommand({ type: 'automation-edit', payload: command.payload })
      broadcastToAllPeers({ ...command, isHost: true })
      return
    }

    if (command.commandType === COMMAND_TYPES.ORBITAL_PURCHASE) {
      if (sourceSessionPartyId !== sourceParty) return
      const result = acceptRemoteOrbitalOrder(gameState, gameState.factories, sourceSessionPartyId, command.payload)
      if (result.consumed) recordReplayCommand({ type: COMMAND_TYPES.ORBITAL_PURCHASE, payload: command.payload }, { source: 'remote-human', playerId: sourceParty })
      return // Never relay private commands or peer-provided purchase progress.
    }

    if (command.commandType === COMMAND_TYPES.PERK_PURCHASE) {
      // The WebRTC invite session identifies the purchasing party; neither
      // the message's actor nor its claimed source ID can grant that authority.
      if (sourceSessionPartyId !== sourceParty || sourceParty === gameState.humanPlayer || gameState.replayMode) return
      const payload = command.payload || {}
      if (payload.actorId !== sourceParty || !canPurchasePerk(sourceParty, payload.perkId).ok) return
      const result = applyPerkPurchase(sourceParty, payload.perkId, payload.expectedCost)
      if (!result.ok) return
      recordReplayCommand({ type: COMMAND_TYPES.PERK_PURCHASE, payload: { ...payload } })
      broadcastToAllPeers({ ...command, isHost: true })
      return
    }

    if (command.commandType === COMMAND_TYPES.MAP_ACTION &&
        ['recoverQuadcopter', 'recoverQuadcopterGroup', 'deliverQuadcopters'].includes(command.payload?.action) &&
        !sourceId?.startsWith('remote-' + sourceParty + '-')) return

    // Queue the command for processing
    pendingRemoteCommands.push({
      ...command,
      receivedAt: Date.now()
    })
    window.logger('[Host] Command queued for processing, queue length:', pendingRemoteCommands.length)

    // Re-broadcast to other peers so they stay in sync
    broadcastToAllPeers(command)
  } else {
    // Remote client receives commands from host - apply them
    // Commands from host are authoritative
    if (command.isHost) {
      applyCommand(command)
    }
  }

  // Notify listeners
  commandListeners.forEach(listener => {
    try {
      listener(command)
    } catch (err) {
      window.logger.warn('Command listener error:', err)
    }
  })
}

/** Dedicated nominal orbital order dispatch, identical local and guest input. */
export function dispatchOrbitalPurchaseOrder(command) {
  if (command?.owner !== gameState.humanPlayer || gameState.replayMode) return { code: 'unauthorized', consumed: false }
  if (!isHost()) {
    broadcastGameCommand(COMMAND_TYPES.ORBITAL_PURCHASE, command, gameState.humanPlayer)
    return { code: 'requested', consumed: false }
  }
  const result = acceptLocalOrbitalOrder(gameState, gameState.factories, command)
  if (result.consumed) recordReplayCommand({ type: COMMAND_TYPES.ORBITAL_PURCHASE, payload: command })
  return result
}

/**
 * Apply a received command to the local game state
 * Called on remote clients to sync their state with the host
 *
 * @param {Object} command - The command to apply
 */
function applyCommand(command) {
  // Commands are applied based on type
  switch (command.commandType) {
    case COMMAND_TYPES.PERK_PURCHASE:
      if (command.isHost && command.payload?.actorId === command.sourcePartyId) {
        applyPerkPurchase(command.payload.actorId, command.payload.perkId, command.payload.expectedCost)
      }
      break
    case COMMAND_TYPES.AUTOMATION_COMPLETION_ACK:
      if (command.isHost) applyProductionCompletionAck(command.payload || {})
      break
    case COMMAND_TYPES.AUTOMATION_EDIT:
      if (command.payload?.actorId === command.sourcePartyId && command.payload?.languageVersion === 1) {
        applyAutomationMutation(command.payload, [...automationEntities, ...(gameState.buildings || [])])
      }
      break
    case COMMAND_TYPES.GAME_PAUSE:
      if (!isHost()) {
        gameState.gamePaused = true
      }
      break

    case COMMAND_TYPES.GAME_RESUME:
      if (!isHost()) {
        gameState.gamePaused = false
      }
      break

    case COMMAND_TYPES.GAME_STATE_SNAPSHOT:
      applyGameStateSnapshot(command.payload)
      break

    case COMMAND_TYPES.AMMO_BATCH_START:
      if (isHost() && command.payload?.ammoType && command.payload?.owner === command.sourcePartyId) {
        import('../ui/ammoProductionUi.js').then(({ applyAmmoBatchCommand }) => {
          applyAmmoBatchCommand(command.payload.ammoType, command.payload.owner)
        })
      }
      break

    case COMMAND_TYPES.BUILDING_SELL:
      // Apply building sell command from remote player
      if (command.payload) {
        const { buildingId, sellStartTime } = command.payload
        const building = gameState.buildings.find(b => b.id === buildingId)
        if (building && !building.isBeingSold) {
          building.isBeingSold = true
          building.sellStartTime = sellStartTime
          // Note: Money is handled by the selling party, we just sync the visual state
        }
      }
      break

    case COMMAND_TYPES.BUILDING_POWER_DISCONNECT:
      if (command.payload) {
        const { buildingId, disconnected } = command.payload
        const building = gameState.buildings.find(b => b.id === buildingId)
        if (building) {
          applyRemoteBuildingPowerDisconnect(building, disconnected, gameState)
        }
      }
      break

    // Other command types are handled by the existing game logic
    // through the command listeners
    default:
      break
  }
}

function commitCrewlessRetrofit(payload, partyId) {
  const buildings = gameState.buildings || []
  const order = resolveCrewlessRetrofitCommand(payload, partyId, automationEntities, buildings)
  if (!order) return false
  const accepted = order.units.filter(unit => beginCrewlessRetrofit(unit, order.factory, automationEntities, buildings))
  if (!accepted.length) return false
  recordReplayCommand({
    type: COMMAND_TYPES.CREWLESS_RETROFIT, owner: partyId,
    targetRef: createReplayEntityReference({ ...order.factory, isBuilding: true }),
    unitIds: accepted.map(unit => unit.id),
    unitRefs: accepted.map(createReplayEntityReference)
  })
  return true
}

export function requestCrewlessRetrofit(selectedUnits, factory) {
  if (!factory || !Array.isArray(selectedUnits) || gameState.replayMode) return false
  const payload = { factoryId: getBuildingIdentifier(factory), unitIds: selectedUnits.map(unit => unit?.id) }
  const owner = gameState.humanPlayer
  if (isHost()) return commitCrewlessRetrofit(payload, owner)
  if (!resolveCrewlessRetrofitCommand(payload, owner, automationEntities, gameState.buildings || [])) return false
  broadcastGameCommand(COMMAND_TYPES.CREWLESS_RETROFIT, payload, owner)
  return true
}

function commitDroneFactoryRally(payload, partyId) {
  const resolved = resolveDroneFactoryRally(payload, partyId, gameState.buildings || [], gameState.mapGrid)
  if (!resolved) return false
  resolved.factory.rallyPoint = resolved.rallyPoint
  recordReplayCommand({ type: 'set_rally', targetRef: createReplayEntityReference({ ...resolved.factory, isBuilding: true }), rallyPoint: resolved.rallyPoint })
  return true
}

export function requestCrewlessRally(factory, tileX, tileY) {
  if (!factory || gameState.replayMode) return false
  const payload = { factoryId: getBuildingIdentifier(factory), tileX, tileY }
  const owner = gameState.humanPlayer
  if (isHost()) return commitDroneFactoryRally(payload, owner)
  if (!resolveDroneFactoryRally(payload, owner, gameState.buildings || [], gameState.mapGrid)) return false
  broadcastGameCommand(COMMAND_TYPES.DRONE_FACTORY_RALLY, payload, owner)
  return true
}

const c5OrderActions = {
  [COMMAND_TYPES.C5_LOAD]: 'load',
  [COMMAND_TYPES.C5_UNLOAD]: 'unload',
  [COMMAND_TYPES.C5_AIRDROP]: 'airdrop',
  [COMMAND_TYPES.C5_MOVE]: 'move'
}

export function applyC5Command(commandType, payload, owner, units, state) {
  return applyC5Order(c5OrderActions[commandType], payload, owner, units, state)
}

export function dispatchC5Command(commandType, payload, units, mapGrid = gameState.mapGrid) {
  if (isHost() && !applyC5Command(commandType, payload, gameState.humanPlayer, units,
    { ...gameState, mapGrid })) return false
  if (!isHost()) broadcastGameCommand(commandType, payload)
  return true
}

/**
 * Process pending remote commands (called by host in game loop)
 * Returns and clears the queue of commands to process
 *
 * @returns {Array} List of commands to process
 */
export function processPendingRemoteCommands() {
  if (!isHost() || pendingRemoteCommands.length === 0) {
    return []
  }

  const commands = [...pendingRemoteCommands]
  pendingRemoteCommands.length = 0
  return commands
}

/**
 * Subscribe to game command events
 * Allows other modules to listen for incoming commands
 *
 * @param {Function} handler - Callback function
 * @returns {Function} Unsubscribe function
 */
export function subscribeToGameCommands(handler) {
  if (typeof handler !== 'function') {
    return () => {}
  }

  commandListeners.add(handler)
  return () => commandListeners.delete(handler)
}
