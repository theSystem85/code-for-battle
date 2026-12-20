import { createReplayEntityReference, recordReplayCommand } from '../replayCommandPrimitives.js'
import { isSellableBuilding, sellOwnedBuilding } from '../buildingSellHandler.js'
import { getSimulationTime } from '../game/time.js'
import { broadcastGameCommand, COMMAND_TYPES, isHost } from '../network/gameCommandSync.js'
import { failCompletionReceipt } from './completionReceipts.js'
// Connects the base policy engine to the running game.
// Kept apart from basePolicyEngine.js so the engine and its tests never import
// the production queue, the sidebar or fog-of-war modules.
//
// Construction goes through the same pieces a player uses: the sidebar build
// button (tech unlock), a blueprint, and productionQueue.addItem. The engine
// still pays for the building while it is produced and still refuses to place
// it where canPlaceBuilding says no.

import { gameState } from '../gameState.js'
import { buildingData, canPlaceBuilding, getRepairableBuilding, startAutomationBuildingRepair } from '../buildings.js'
import { findBuildingPosition } from '../ai/enemyBuilding.js'
import { mapBlueprintsToFootprints } from '../planning/blueprintPlanning.js'
import { productionQueue } from '../productionQueue.js'
import { isPositionVisibleToPlayer } from '../game/shadowOfWar.js'
import { isLocalPartyAutomationLocked } from '../network/multiplayerStore.js'
import { isReplayInteractionLocked, isReplayModeActive } from '../replaySystem.js'
import { showNotification } from '../ui/notifications.js'
import { unitCosts } from '../units.js'

function partyState(owner) {
  const parties = gameState.partyStates
  if (!Array.isArray(parties)) return null
  for (let i = 0; i < parties.length; i++) {
    if (parties[i].partyId === owner) return parties[i]
  }
  return null
}

function getMoney(owner) {
  if (owner !== gameState.humanPlayer) {
    const party = partyState(owner)
    return party && Number.isFinite(party.money) ? party.money : undefined
  }
  return Number(gameState.money) || 0
}

function getPower(owner) {
  return owner === gameState.humanPlayer ? gameState.playerPowerSupply || 0 : undefined
}

function getMoneyEarned(owner) {
  return owner === gameState.humanPlayer && typeof gameState.totalMoneyEarned === 'number' ? gameState.totalMoneyEarned : undefined
}

function findButton(type) {
  if (typeof document === 'undefined') return null
  return document.querySelector(`.production-button[data-building-type="${type}"]`)
}

function findUnitButton(type) {
  if (typeof document === 'undefined') return null
  return document.querySelector(`.production-button[data-unit-type="${type}"]`)
}

function createUnitBuildAdapter() {
  return {
    lockReason() {
      if (gameState.gamePaused) return 'the game is paused'
      if (isReplayModeActive() || isReplayInteractionLocked()) return 'a replay is running'
      if (isLocalPartyAutomationLocked()) return 'an AI controls this party'
      return null
    },
    isAvailable(type) {
      const button = findUnitButton(type)
      return Boolean(button) && !button.classList.contains('disabled') && typeof unitCosts[type] === 'number'
    },
    queueLength() {
      return productionQueue.unitItems.length
    },
    queue(order) {
      const button = findUnitButton(order.unitType)
      if (!button) return false
      const before = productionQueue.unitItems.length
      for (let i = 0; i < order.quantity; i++) {
        productionQueue.addItem(order.unitType, button, false, null, null, {
          source: 'policy',
          automationDelivery: order.delivery,
          completionReceiptId: order.receiptId || null,
          completionItemId: order.receiptId ? `${order.receiptId}:${i}` : null
        })
      }
      const accepted = productionQueue.unitItems.length - before
      if (accepted !== order.quantity) {
        if (accepted > 0 && order.receiptId) {
          failCompletionReceipt(order.receiptId, 'only part of the requested stack was accepted')
          return true // Keep the failed receipt blocked rather than duplicating its accepted items on retry.
        }
        return false
      }
      const label = button.getAttribute('aria-label') || order.unitType
      showNotification(`Unit build automation queued ${order.quantity}× ${label}`)
      return true
    }
  }
}

function createBuildAdapter(context) {
  return {
    lockReason() {
      if (gameState.gamePaused) return 'the game is paused'
      if (isReplayModeActive() || isReplayInteractionLocked()) return 'a replay is running'
      if (isLocalPartyAutomationLocked()) return 'an AI controls this party'
      return null
    },
    findMaintenanceTarget(command, type, owner) {
      if (command === 'repairBuilding') return getRepairableBuilding(gameState, owner, type, getSimulationTime(gameState))
      return context.buildings.find(building => building.type === type && isSellableBuilding(building, owner, gameState))
    },
    maintainBuilding(command, building, owner) {
      if (command === 'sellBuilding') return sellOwnedBuilding(building, owner, gameState, { source: 'automation' })
      if (!isHost()) {
        broadcastGameCommand(COMMAND_TYPES.BUILDING_REPAIR, { buildingId: building.id }, owner)
        return true
      }
      if (!startAutomationBuildingRepair(gameState, building, getSimulationTime(gameState))) return false
      recordReplayCommand({ type: COMMAND_TYPES.BUILDING_REPAIR, owner, targetRef: createReplayEntityReference(building) }, { source: 'automation' })
      return true
    },
    hasConstructionYard(owner) {
      const buildings = context.buildings || []
      for (let i = 0; i < buildings.length; i++) {
        const building = buildings[i]
        if (building && building.type === 'constructionYard' && building.owner === owner && building.health > 0) return true
      }
      return false
    },
    isAvailable(type) {
      const button = findButton(type)
      return Boolean(button) && !button.classList.contains('disabled')
    },
    isQueueBusy() {
      return Boolean(
        productionQueue.currentBuilding ||
        productionQueue.buildingItems.length > 0 ||
        productionQueue.completedBuildings.length > 0 ||
        gameState.buildingPlacementMode
      )
    },
    getCost(type) {
      const data = buildingData[type]
      return data && typeof data.cost === 'number' ? data.cost : null
    },
    findPlacement(type, owner) {
      const planning = mapBlueprintsToFootprints(gameState.blueprints || [], owner)
      const all = [...(context.buildings || []), ...planning]
      // Reject candidates with the player validator during the search, rather
      // than giving up when the AI's first choice fails player placement rules.
      return findBuildingPosition(type, context.mapGrid, context.units || [], all, context.factories || [], owner,
        (x, y) => canPlaceBuilding(type, x, y, context.mapGrid, context.units || [], all, context.factories || [], owner))
    },
    queue(type, placement, receiptId) {
      const button = findButton(type)
      if (!button) return false
      const blueprint = { type, x: placement.x, y: placement.y }
      if (!Array.isArray(gameState.blueprints)) gameState.blueprints = []
      gameState.blueprints.push(blueprint)
      productionQueue.addItem(type, button, true, blueprint, null, { completionReceiptId: receiptId })
      const queued = productionQueue.buildingItems.some(item => item.blueprint === blueprint)
      if (!queued) {
        gameState.blueprints = gameState.blueprints.filter(item => item !== blueprint)
        return false
      }
      showNotification(`Base automation queued: ${buildingData[type].displayName}`)
      return true
    }
  }
}

/** Install the game helpers on the shared base policy context (once). */
export function installBasePolicyGameBindings(context) {
  context.getMoney = getMoney
  context.getPower = getPower
  context.getMoneyEarned = getMoneyEarned
  context.isPositionVisible = (owner, px, py) => isPositionVisibleToPlayer(gameState, context.mapGrid, px, py)
  context.build = createBuildAdapter(context)
  context.unitBuild = createUnitBuildAdapter()
  return context
}
