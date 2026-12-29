import { observePilotCompletion } from './game/ownEconomyHistory.js'
import { clearSupplyLaunch, reserveSupplySpot } from './game/ordinarySupplyParking.js'
import { recordScopedProductionCompletion } from './game/scopedProductionLedger.js'
import {
  createCivilianPurchaseKey,
  getCivilianOrbitalBuildBlock,
  isCivilianOrbitalPayloadType,
  quoteNextCivilianOrbitalPrice,
  recordCivilianOrbitalPayloadCompletion,
  dispatchLocalOrbitalCargo
} from './game/civilianOrbitalPayloads.js'
import { ownOrbitalReturnPending } from './game/orbitalOrderView.js'
import { recordCivilianOrbitalPayloadCompletionEvent } from './game/civilianOrbitalCompletionEvents.js'
import { offerHangarStreet } from './ui/hangarStreetPrompt.js'
import { getAssemblySpeedMultiplier, getConstructionAssemblySpeedMultiplier } from './production/assemblyBonuses.js'
import { getAdvancedBuildingRequirement } from './production/advancedBuildingAccess.js'
import { bindStackedPlacementCancellation } from './ui/productionPlacementBridge.js'
import { getProductionPlacementSettings } from './ui/productionPlacementSettings.js'
import { hasResearchCenterPrerequisites } from './production/researchCenterRequirements.js'
import { getProductionDuration, ownerProductionRate, syncProductionClock, vehicleFactorySpeedUnitTypes } from './production/timing.js'
import { areOwnedFacilitiesDisconnected, isOrdinaryCivilianBuildingOperational } from './game/buildingPowerDisconnect.js'
import { completeProductionItem, failCompletionReceipt, noteProductionBlocked } from './policies/completionReceipts.js'
import { spawnUnit, findPath } from './units.js'
import { findClosestOre } from './logic.js'
import { buildingCosts, factories, units } from './main.js'
import { showNotification } from './ui/notifications.js'
import { clearChainBuildState, gameState } from './gameState.js'
import { buildingData, canPlaceBuilding, isNearExistingBuilding, updatePowerSupply } from './buildings.js'
import { unitCosts } from './units.js'
import { announceInsufficientFunds } from './audio/announcerCues.js'
import { playSound } from './sound.js'
import { assignHarvesterToOptimalRefinery } from './game/harvesterLogic.js'
import { constructPlayerBuilding } from './game/playerBuildingLifecycle.js'
import { broadcastUnitSpawn, isHost } from './network/gameCommandSync.js'
import { gameRandom } from './utils/gameRandom.js'
import { isLocalOrdinaryBlueprintReservationMode, isOrdinaryBlueprintReservation, updateOrdinaryBlueprintReservation, serializeOrdinaryBlueprint } from './planning/ordinaryBlueprintReservation.js'
import { mapBlueprintsToFootprints } from './planning/blueprintPlanning.js'
import { AIRCRAFT_TYPES, isQuadcopterType, aircraftProductionRequirement, findAircraftProducer, getAircraftSpawnBlock, getAircraftProductionSpeed } from './production/aircraftProduction.js'
import { getSimulationTime } from './game/time.js'
import { isLocalPartyAutomationLocked } from './network/multiplayerStore.js'
import { isReplayInteractionLocked, isReplayModeActive, recordReplayCommand } from './replaySystem.js'
import { claimFirstProductionNarration, preloadMilestoneForProduction } from './ui/milestoneMediaCache.js'
import { resolveSpawnFactory } from './production/spawnFactorySelection.js'
import { applyUnitBuildDelivery } from './policies/unitBuildDelivery.js'

// FEAT-9c1a1d9c6dbf45d3a0682e876792488a. Use only the existing abstract
// production prerequisites. A switched-off facility pauses progress and cost,
// unlike a destroyed or absent facility; no production capability is added.
function vehicleProductionPowerBlocked(type) {
  return vehicleFactorySpeedUnitTypes.includes(type) &&
    areOwnedFacilitiesDisconnected(gameState.buildings, gameState.humanPlayer, 'vehicleFactory')
}

function buildingProductionPowerBlocked(type) {
  if (areOwnedFacilitiesDisconnected(gameState.buildings, gameState.humanPlayer, 'constructionYard')) return true
  if (!isCivilianOrbitalPayloadType(type)) return false
  return (buildingData[type]?.operationalPrerequisiteAll || []).some(required =>
    areOwnedFacilitiesDisconnected(gameState.buildings, gameState.humanPlayer, required))
}

function productionPowerPaused(current, blocked, timestamp) {
  if (blocked) {
    current.powerDisconnectBlocked = true
    return true
  }
  if (current.powerDisconnectBlocked) {
    current.startTime = timestamp - (current.progress || 0) * current.duration
    current.powerDisconnectBlocked = false
  }
  return false
}

function playUnitReadySound(unitType) {
  if (claimFirstProductionNarration(unitType)) return
  if (unitType === 'flareTank') {
    import('./audio/fireAudio.js').then(module => module.playZippoReady()).catch(() => {})
    return
  }
  if (unitType === 'fireEngine') {
    import('./audio/fireAudio.js').then(module => module.playFireEngineReady()).catch(() => {})
    return
  }
  const readySounds = ['unitReady01', 'unitReady02', 'unitReady03']
  const randomSound = readySounds[Math.floor(gameRandom() * readySounds.length)]
  playSound(randomSound, 1.0, 0, true)
}

// List of unit types considered vehicles requiring a Vehicle Factory
// Ambulance should spawn from the vehicle factory as well
const vehicleUnitTypes = ['tank', 'tank-v2', 'rocketTank', 'tank_v1', 'tank-v3', 'lightTank', 'harvester', 'ambulance', 'fireEngine', 'flareTank', 'tankerTruck', 'ammunitionTruck', 'recoveryTank', 'howitzer', 'mineLayer', 'mineSweeper']
const navalUnitTypes = ['destroyer', 'supplyShip', 'hovercraft', 'vehicleFerry', 'aircraftCarrier', 'navalMineLayer', 'battleship', 'submarine']


// Enhanced production queue system
export const productionQueue = {
  unitItems: [],
  buildingItems: [],
  currentUnit: null,
  currentBuilding: null,
  pausedUnit: false,
  pausedBuilding: false,
  completedBuildings: [], // Ready buildings in completion order.
  stackedPlacementActive: false,

  // Store how much money has been paid so far for current productions
  unitPaid: 0,
  buildingPaid: 0,

  // Reference to production controller for updating button states
  productionController: null,
  productionProgressBuilding: null,

  clearMapProductionProgress: function() {
    if (this.productionProgressBuilding) this.productionProgressBuilding.productionProgress = null
    this.productionProgressBuilding = null
  },

  resolveCurrentUnitSpawnBuilding: function() {
    const current = this.currentUnit
    if (!current) return null
    const buildings = gameState.buildings || []
    let candidates = []
    let nextIndex = 0
    if (AIRCRAFT_TYPES.includes(current.type)) {
      return findAircraftProducer(buildings, current.type, gameState.humanPlayer, current.factoryId)
    } else if (navalUnitTypes.includes(current.type)) {
      candidates = buildings.filter(b => b.type === 'shipyard' && b.owner === gameState.humanPlayer && b.health > 0)
      nextIndex = gameState.nextShipyardIndex ?? 0
    } else if (vehicleUnitTypes.includes(current.type)) {
      candidates = buildings.filter(b =>
        b.type === 'vehicleFactory' && b.owner === gameState.humanPlayer && isOrdinaryCivilianBuildingOperational(b)
      )
      nextIndex = gameState.nextVehicleFactoryIndex ?? 0
    }
    const resolution = resolveSpawnFactory(candidates, candidates, current.factoryId, nextIndex)
    return resolution.factory
  },

  updateMapProductionProgress: function(progress) {
    const spawnBuilding = this.resolveCurrentUnitSpawnBuilding()
    if (this.productionProgressBuilding !== spawnBuilding) this.clearMapProductionProgress()
    this.productionProgressBuilding = spawnBuilding
    if (spawnBuilding) spawnBuilding.productionProgress = progress
  },

  // Set production controller reference
  setProductionController: function(pc) {
    this.productionController = pc
  },

  // Utility function to update batch counter display
  updateBatchCounter: function(button, count) {
    const batchCounter = button.querySelector('.batch-counter')
    if (batchCounter) {
      if (count <= 0) {
        batchCounter.style.display = 'none'
        button.classList.remove('active')
        button.classList.remove('paused')
        const progressBar = button.querySelector('.production-progress')
        if (progressBar) progressBar.style.width = '0%'
      } else {
        batchCounter.textContent = count
        batchCounter.style.display = 'flex'
      }
    }
  },

  removeBlueprint: function(item) {
    clearChainBuildState()
    if (item && item.blueprint) {
      gameState.blueprints = gameState.blueprints.filter(bp => bp !== item.blueprint)
    }
  },

  refundSuspendedProduction: function(item) {
    if (isHost() || !gameState.multiplayerSession?.isRemote) {
      gameState.money += item.suspendedProduction?.paid || 0
    }
  },

  // Stack changes run only on player input or queue transitions, never per tick.
  setStackPaused: function(button, isBuilding, paused, options = {}) {
    const items = isBuilding ? this.buildingItems : this.unitItems
    const currentKey = isBuilding ? 'currentBuilding' : 'currentUnit'
    const paidKey = isBuilding ? 'buildingPaid' : 'unitPaid'
    const pausedKey = isBuilding ? 'pausedBuilding' : 'pausedUnit'
    const matching = items.filter(item => item.button === button)
    if (!matching.length || Boolean(matching[0].stackPaused) === paused) return false

    const current = this[currentKey]
    // Preserve paid progress when yielding the lane, including when a resumed
    // stack takes priority over the stack that ran during its pause.
    if (current && (current.button === button || !paused)) {
      items[0].suspendedProduction = {
        progress: current.progress, duration: current.duration, powerRate: current.powerRate, paid: this[paidKey]
      }
      current.button.classList.remove('active')
      this[currentKey] = null
      this[paidKey] = 0
      this[pausedKey] = false
    }
    matching.forEach(item => { item.stackPaused = paused })
    button.classList.toggle('paused', paused)
    if (!paused) {
      const index = items.indexOf(matching[0])
      items.splice(index, 1)
      items.unshift(matching[0])
    }
    if (!this[currentKey]) {
      if (isBuilding) this.startNextBuildingProduction()
      else this.startNextUnitProduction()
    }
    if (options.record !== false) {
      recordReplayCommand({
        type: 'production_stack_pause', queueType: isBuilding ? 'building' : 'unit',
        itemType: matching[0].type, paused
      }, { source: options.source || 'human' })
    }
    return true
  },

  selectNextUnpausedItem: function(items, eligible = null) {
    const index = items.findIndex(item => !item.stackPaused && (!eligible || eligible(item)))
    if (index < 0) return false
    if (index > 0) items.unshift(items.splice(index, 1)[0])
    return true
  },

  restoreSuspendedProduction: function(item, current, paidKey) {
    const saved = item.suspendedProduction
    if (!saved) return
    current.progress = saved.progress
    current.duration = saved.duration
    current.powerRate = Number.isFinite(saved.powerRate) ? Math.max(0.1, Math.min(1, saved.powerRate)) : ownerProductionRate(gameState, gameState.humanPlayer)
    current.startTime = getSimulationTime(gameState) - saved.progress * saved.duration
    this[paidKey] = saved.paid
    const bar = item.button.querySelector('.production-progress')
    if (bar) bar.style.width = `${saved.progress * 100}%`
    delete item.suspendedProduction
  },

  removeQueuedUnitByButton: function(button, options = {}) {
    if (!button) return false

    for (let i = this.unitItems.length - 1; i >= 0; i--) {
      const queued = this.unitItems[i]
      if (queued.button !== button) {
        continue
      }

      if (i === 0 && this.currentUnit && this.currentUnit.button === button) {
        this.cancelUnitProduction(options)
        return true
      }

      this.tryResumeProduction()
      failCompletionReceipt(this.unitItems[i]?.completionReceiptId)
      this.unitItems.splice(i, 1)
      this.refundSuspendedProduction(queued)
      this.updateBatchCounter(button, this.unitItems.filter(item => item.button === button).length)

      if (options.record !== false) {
        recordReplayCommand({
          type: 'production_cancel',
          queueType: 'unit',
          itemType: queued.type,
          scope: 'queued'
        }, { source: options.source || 'human' })
      }

      return true
    }

    return false
  },

  removeQueuedBuildingByButton: function(button, options = {}) {
    if (!button) return false

    for (let i = this.buildingItems.length - 1; i >= 0; i--) {
      const queued = this.buildingItems[i]
      if (queued.button !== button) {
        continue
      }

      if (i === 0 && this.currentBuilding && this.currentBuilding.button === button) {
        this.cancelBuildingProduction(options)
        return true
      }

      this.tryResumeProduction()
      failCompletionReceipt(this.buildingItems[i]?.completionReceiptId)
      this.buildingItems.splice(i, 1)
      this.refundSuspendedProduction(queued)
      this.removeBlueprint(queued)
      this.updateBatchCounter(button, this.buildingItems.filter(item => item.button === button).length)

      if (options.record !== false) {
        recordReplayCommand({
          type: 'production_cancel',
          queueType: 'building',
          itemType: queued.type,
          scope: 'queued'
        }, { source: options.source || 'human' })
      }

      return true
    }

    return false
  },

  cancelBlueprintPlans: function(blueprintsToCancel = []) {
    const targetSet = new Set(Array.isArray(blueprintsToCancel) ? blueprintsToCancel : [])
    if (targetSet.size === 0) {
      return 0
    }

    const isRemoteClientSession = !isHost() && gameState.multiplayerSession?.isRemote
    const affectedButtons = new Set()
    let cancelledCount = 0

    const currentBlueprint = this.currentBuilding?.blueprint || null
    if (currentBlueprint && targetSet.has(currentBlueprint)) {
      if (!isRemoteClientSession) {
        gameState.money += this.buildingPaid || 0
      }

      const currentItem = this.buildingItems.shift()
      failCompletionReceipt(currentItem?.completionReceiptId)
      if (currentItem?.button) {
        affectedButtons.add(currentItem.button)
      }

      if (this.currentBuilding?.button) {
        const progressBar = this.currentBuilding.button.querySelector('.production-progress')
        if (progressBar) {
          progressBar.style.width = '0%'
        }
      }

      this.currentBuilding = null
      this.pausedBuilding = false
      this.buildingPaid = 0
      cancelledCount += 1
    }

    for (let i = this.buildingItems.length - 1; i >= 0; i--) {
      const item = this.buildingItems[i]
      if (item?.blueprint && targetSet.has(item.blueprint)) {
        if (item.button) {
          affectedButtons.add(item.button)
        }
        failCompletionReceipt(this.buildingItems[i]?.completionReceiptId)
        this.refundSuspendedProduction(item)
        this.buildingItems.splice(i, 1)
        cancelledCount += 1
      }
    }

    gameState.blueprints = (gameState.blueprints || []).filter(bp => !targetSet.has(bp))

    affectedButtons.forEach(button => {
      const remainingCount = this.buildingItems.filter(item => item.button === button).length
      this.updateBatchCounter(button, remainingCount)
    })

    if (!this.currentBuilding && this.buildingItems.length > 0) {
      this.startNextBuildingProduction()
    }

    this.tryResumeProduction()
    return cancelledCount
  },

  // BUG-f1bd2fa0fb454cc58a8fe1a989de5f08: The registry limit applies to the whole player-owned pipeline: placed,
  // ready, currently producing (already at queue[0]) and queued structures.
  countOwnedBuildingType: function(type) {
    const owner = gameState.humanPlayer === 'player' ? 'player1' : gameState.humanPlayer
    return (gameState.buildings || []).filter(building =>
      building.type === type && building.health > 0 &&
      (building.owner === 'player' ? 'player1' : building.owner) === owner).length
  },

  // Recover legacy over-limit stacks without charging for unusable work.
  // Run only on queue transitions, building changes and save restoration.
  reconcileBuildingLimits: function() {
    const limitedTypes = new Set([...this.completedBuildings, ...this.buildingItems]
      .map(item => item.type).filter(type => Number.isFinite(buildingData[type]?.limit)))
    if (!limitedTypes.size) return false

    const remaining = new Map([...limitedTypes].map(type =>
      [type, Math.max(0, buildingData[type].limit - this.countOwnedBuildingType(type))]))
    const affected = new Set()
    const canKeep = type => {
      if (!remaining.has(type)) return true
      const count = remaining.get(type)
      if (count <= 0) return false
      remaining.set(type, count - 1)
      return true
    }
    const refund = amount => {
      if (isHost() || !gameState.multiplayerSession?.isRemote) gameState.money += amount || 0
    }

    // Prefer already finished structures, then the active order and FIFO queue.
    for (let i = 0; i < this.completedBuildings.length;) {
      const item = this.completedBuildings[i]
      if (canKeep(item.type)) { i++; continue }
      this.completedBuildings.splice(i, 1)
      refund(buildingCosts[item.type])
      failCompletionReceipt(item.completionReceiptId, 'building limit reached')
      affected.add(item.button)
    }
    for (let i = 0; i < this.buildingItems.length;) {
      const item = this.buildingItems[i]
      if (canKeep(item.type)) { i++; continue }
      if (i === 0 && this.currentBuilding && this.currentBuilding.type === item.type) {
        refund(this.buildingPaid)
        this.currentBuilding = null
        this.buildingPaid = 0
        this.pausedBuilding = false
        item.button.classList.remove('active', 'paused')
      } else {
        this.refundSuspendedProduction(item)
      }
      failCompletionReceipt(item.completionReceiptId, 'building limit reached')
      this.removeBlueprint(item)
      this.buildingItems.splice(i, 1)
      affected.add(item.button)
    }
    if (affected.size) {
      for (const button of affected) {
        this.updateBatchCounter(button, this.buildingItems.filter(item => item.button === button).length)
        if (!this.completedBuildings.some(item => item.button === button)) button.classList.remove('ready-for-placement')
        this.updateReadyBuildingCounter(button)
      }
      if (gameState.buildingPlacementMode && limitedTypes.has(gameState.currentBuildingType) &&
          !this.completedBuildings.some(item => item.type === gameState.currentBuildingType)) {
        this.stackedPlacementActive = false
        gameState.buildingPlacementMode = false
        gameState.currentBuildingType = null
      }
      gameState.pendingButtonUpdate = true
    }
    return affected.size > 0
  },

  addItem: function(type, button, isBuilding = false, blueprint = null, rallyPoint = null, options = {}) {
    if (isBuilding && !gameState.mapEditMode) {
      const limit = buildingData[type]?.limit
      if (Number.isFinite(limit) && this.countOwnedBuildingType(type) +
          this.buildingItems.filter(item => item.type === type).length +
          this.completedBuildings.filter(item => item.type === type).length >= limit) {
        if (blueprint && !this.buildingItems.some(item => item.blueprint === blueprint)) {
          gameState.blueprints = (gameState.blueprints || []).filter(item => item !== blueprint)
        }
        failCompletionReceipt(options.completionReceiptId, 'building limit reached')
        showNotification(`Limit ${limit} per player`)
        return false
      }
      const requirement = getAdvancedBuildingRequirement(type, gameState.buildings, gameState.humanPlayer)
      if (requirement) {
        showNotification(requirement)
        return
      }
    }
    if (type === 'technologyResearchCenter' && !gameState.mapEditMode && !hasResearchCenterPrerequisites(gameState.buildings, gameState.humanPlayer)) {
      showNotification('Requires an operational Radar Station and Command Center.')
      return
    }
    if (type === 'fireEngine') {
      const capacity = gameState.buildings.filter(b => b.type === 'fireDepartment' && b.health > 0 && b.owner === gameState.humanPlayer && isOrdinaryCivilianBuildingOperational(b)).length * 4
      const existing = units.filter(u => u.type === 'fireEngine' && u.health > 0 && u.owner === gameState.humanPlayer).length
      const queued = this.unitItems.filter(item => item.type === 'fireEngine').length
      if (existing + queued >= capacity) { showNotification('Fire departments can host four engines each.'); return }
    }
    const allowReplay = options.allowReplay === true
    const shouldRecord = options.record !== false

    if (!allowReplay && isLocalPartyAutomationLocked()) {
      showNotification('Your party is currently controlled by Local AI or LLM. Use the multiplayer dropdown to take over control.')
      return
    }

    if (!allowReplay && (isReplayModeActive() || isReplayInteractionLocked())) {
      showNotification('Replay mode is active: build commands are disabled.')
      return
    }

    // FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405) / FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406):
    // abstract civilian orbital payloads are gated explicitly in sessions that
    // cannot safely own their counts. Reject before recording or charging,
    // including replay playback and editor paths.
    if (isCivilianOrbitalPayloadType(type)) {
      const block = getCivilianOrbitalBuildBlock(gameState)
      if (block) {
        showNotification(block)
        return
      }
    }

    if (shouldRecord) {
      recordReplayCommand({
        type: 'production_add',
        itemType: type,
        isBuilding: Boolean(isBuilding),
        rallyPoint: rallyPoint || null,
        completionReceiptId: options.completionReceiptId || null,
        completionItemId: options.completionItemId || null,
        factoryId: options.factoryId || null,
        blueprint: serializeOrdinaryBlueprint(blueprint)
      }, { source: options.source || 'human' })
    }

    // Only block queuing if game is paused
    if (gameState.gamePaused) {
      button.classList.add('error')
      setTimeout(() => button.classList.remove('error'), 300)
      showNotification('Cannot build while game is paused. Press Start to begin.')
      return
    }

    // DO NOT check for money or deduct money here

    if (isBuilding) {
      if (gameState.newBuildingTypes.has(type)) {
        gameState.newBuildingTypes.delete(type)
        const label = button.querySelector('.new-label')
        if (label) label.style.display = 'none'
      }
      this.buildingItems.push({ type, button, isBuilding, blueprint, stackPaused: this.buildingItems.some(item => item.button === button && item.stackPaused), completionReceiptId: options.completionReceiptId || null })
      const currentCount = this.buildingItems.filter(item => item.button === button).length
      this.updateBatchCounter(button, currentCount)

      if (!this.currentBuilding && !this.pausedBuilding) {
        this.startNextBuildingProduction()
      }
    } else {
      if (gameState.newUnitTypes.has(type)) {
        gameState.newUnitTypes.delete(type)
        const label = button.querySelector('.new-label')
        if (label) label.style.display = 'none'
      }
      this.unitItems.push({
        type,
        button,
        isBuilding,
        stackPaused: this.unitItems.some(item => item.button === button && item.stackPaused),
        rallyPoint,
        completionReceiptId: options.completionReceiptId || null,
        completionItemId: options.completionItemId || null,
        factoryId: options.factoryId || null,
        automationDelivery: options.automationDelivery || null
      })
      const currentCount = this.unitItems.filter(item => item.button === button).length
      this.updateBatchCounter(button, currentCount)

      if (!this.currentUnit && !this.pausedUnit) {
        this.startNextUnitProduction()
      }
    }
  },

  // Count player's vehicle factories for build speed bonus
  getVehicleFactoryMultiplier: function() {
    // Default multiplier is 1x speed if at least one factory exists
    if (!gameState.buildings || gameState.buildings.length === 0) {
      return 0 // No factories = 0 multiplier (cannot build)
    }

    // Count vehicle factories owned by player
    const vehicleFactories = gameState.buildings.filter(
      building => building.type === 'vehicleFactory' && building.owner === gameState.humanPlayer &&
        isOrdinaryCivilianBuildingOperational(building)
    )

    // Speed multiplier is the number of factories (1 factory = 1x, 2 = 2x, etc.)
    // If 0 factories, return 0 to prevent production start.
    return vehicleFactories.length
  },

  startNextUnitProduction: function() {
    if (this.unitItems.length === 0 || this.pausedUnit) return

    // Don't start production if game is paused
    if (gameState.gamePaused) {
      return
    }

    if (!this.selectNextUnpausedItem(this.unitItems)) return
    const item = this.unitItems[0]
    this.powerDisconnectUnitWaiting = vehicleProductionPowerBlocked(item.type)
    if (this.powerDisconnectUnitWaiting) return
    const cost = unitCosts[item.type] || 0

    // Reset paid tracker for this production
    this.unitPaid = 0

    const aircraft = AIRCRAFT_TYPES.includes(item.type)
    const producer = aircraft && findAircraftProducer(gameState.buildings || [], item.type, gameState.humanPlayer, item.factoryId)
    if (aircraft && !producer) {
      showNotification(aircraftProductionRequirement(item.type))
      failCompletionReceipt(item.completionReceiptId, 'the required aircraft production building is unavailable')
      this.refundSuspendedProduction(item)
      this.unitItems.shift()
      this.updateBatchCounter(item.button, this.unitItems.filter(queued => queued.button === item.button).length)
      this.startNextUnitProduction()
      return
    }

    // Check for vehicle factory requirement and multiplier
    let vehicleMultiplier = 1 // Default multiplier
    if (vehicleFactorySpeedUnitTypes.includes(item.type)) {
      vehicleMultiplier = this.getVehicleFactoryMultiplier()
      if (vehicleMultiplier === 0) {
        if (vehicleUnitTypes.includes(item.type)) {
          // This should ideally be caught by the button disable logic, but acts as a safeguard
          console.error(`Attempted to start ${item.type} production without a Vehicle Factory.`)
          showNotification(`Cannot produce ${item.type}: Vehicle Factory required.`)
          // Cancel this item? Or just wait? Let's remove it and refund.
          failCompletionReceipt(item.completionReceiptId, 'the required production building is unavailable')
          this.unitItems.shift() // Remove the item
          gameState.money += cost // Refund
          this.updateBatchCounter(item.button, this.unitItems.filter(i => i.button === item.button).length) // Update counter
          this.startNextUnitProduction() // Try the next item
          return
        }
        vehicleMultiplier = 1
      }
    }

    if (navalUnitTypes.includes(item.type)) {
      const hasShipyard = gameState.buildings.some(b => b.type === 'shipyard' && b.owner === gameState.humanPlayer && b.health > 0)
      const hasSupplyBuilding = gameState.buildings.some(b => ['gasStation', 'hospital', 'ammunitionFactory', 'vehicleWorkshop'].includes(b.type) && b.owner === gameState.humanPlayer && b.health > 0)
      if (item.type === 'supplyShip' && !hasSupplyBuilding) {
        console.error('Attempted to start supply ship production without a supply building.')
        showNotification('Cannot produce Supply Ship: supply building required.')
        failCompletionReceipt(item.completionReceiptId, 'the required production building is unavailable')
        this.unitItems.shift()
        gameState.money += cost
        this.updateBatchCounter(item.button, this.unitItems.filter(i => i.button === item.button).length)
        this.startNextUnitProduction()
        return
      }
      if (!hasShipyard) {
        console.error(`Attempted to start ${item.type} production without a Shipyard.`)
        showNotification(`Cannot produce ${item.type}: Shipyard required.`)
        failCompletionReceipt(item.completionReceiptId, 'the required production building is unavailable')
        this.unitItems.shift()
        gameState.money += cost
        this.updateBatchCounter(item.button, this.unitItems.filter(i => i.button === item.button).length)
        this.startNextUnitProduction()
        return
      }
    }

    const assemblySpeed = getAssemblySpeedMultiplier(item.type, gameState.buildings, gameState.humanPlayer)
    const powerRate = ownerProductionRate(gameState, gameState.humanPlayer)
    const duration = getProductionDuration(cost, false, vehicleMultiplier * assemblySpeed * getAircraftProductionSpeed(producer),
      powerRate)


    this.currentUnit = {
      type: item.type,
      button: item.button,
      progress: 0,
      startTime: getSimulationTime(gameState),
      duration: duration,
      powerRate,
      isBuilding: item.isBuilding, // Should always be false here
      rallyPoint: item.rallyPoint || null,
      factoryId: producer?.id || item.factoryId || null,
      completionReceiptId: item.completionReceiptId || null,
      completionItemId: item.completionItemId || null,
      automationDelivery: item.automationDelivery || null
    }

    this.updateMapProductionProgress(0)
    if (item.type === 'supplyShip' && !item.rallyPoint && !this.productionProgressBuilding?.rallyPoint &&
        (isHost() || !gameState.multiplayerSession?.isRemote)) {
      clearSupplyLaunch(gameState, this.productionProgressBuilding, units)
    }

    this.restoreSuspendedProduction(item, this.currentUnit, 'unitPaid')

    // Warm the milestone clip before the unit exists. Playback waits for the milestone.
    preloadMilestoneForProduction(item.type, false)

    // Mark button as active
    item.button.classList.add('active')
    playSound('constructionStarted', 1.0, 0, true)

    // Show notification about production speed if multiple factories exist
    if (vehicleFactorySpeedUnitTypes.includes(item.type) && vehicleMultiplier > 1) {
      showNotification(`${item.type} production speed: ${vehicleMultiplier}x`)
    }
  },

  // Count player's construction yards for build speed bonus
  getConstructionYardMultiplier: function() {
    // Return 0 if there are no buildings at all
    if (!gameState.buildings || gameState.buildings.length === 0) {
      return 0
    }

    // Count active construction yards owned by the player
    const constructionYards = gameState.buildings.filter(
      building =>
        building.type === 'constructionYard' &&
        building.owner === gameState.humanPlayer &&
        building.health > 0 && isOrdinaryCivilianBuildingOperational(building)
    )

    // If none exist, the player cannot construct buildings
    if (constructionYards.length === 0) return 0

    // Each additional yard speeds up construction by 1x
    return (constructionYards.length + 1) * getConstructionAssemblySpeedMultiplier(gameState.buildings, gameState.humanPlayer)
  },

  startNextBuildingProduction: function() {
    this.reconcileBuildingLimits()
    if (this.buildingItems.length === 0 || this.pausedBuilding) return

    // Don't start production if there's already a building in production
    if (this.currentBuilding) return

    // Don't start production if game is paused
    if (gameState.gamePaused) {
      return
    }

    const waitingForReturn = ownOrbitalReturnPending(gameState)
    // Legacy orders already stacked before the departure wait; independent
    // structures can use the normal queue in the meantime.
    this.orbitalReturnBuildingWaiting = false
    if (!this.selectNextUnpausedItem(this.buildingItems, waitingForReturn ? item => !isCivilianOrbitalPayloadType(item.type) : null)) {
      this.orbitalReturnBuildingWaiting = waitingForReturn && this.buildingItems.some(item => !item.stackPaused && isCivilianOrbitalPayloadType(item.type))
      return
    }
    const item = this.buildingItems[0]
    if (isCivilianOrbitalPayloadType(item.type) && getCivilianOrbitalBuildBlock(gameState)) return
    this.powerDisconnectBuildingWaiting = buildingProductionPowerBlocked(item.type)
    if (this.powerDisconnectBuildingWaiting) return

    const yardMultiplier = this.getConstructionYardMultiplier()
    if (yardMultiplier === 0) {
      if (isOrdinaryBlueprintReservation(item.blueprint)) {
        noteProductionBlocked(item.completionReceiptId, 'the reserved building is waiting for a construction yard')
        return
      }
      // No construction yard left - cancel this item and notify player
      failCompletionReceipt(item.completionReceiptId, 'the construction yard was lost')
      this.buildingItems.shift()
      this.updateBatchCounter(item.button, this.buildingItems.filter(i => i.button === item.button).length)
      showNotification('Cannot construct building: Construction Yard required.')
      return
    }

    if (item.blueprint) {
      const info = buildingData[item.type]
      const planningBuildings = mapBlueprintsToFootprints(gameState.blueprints || [], gameState.humanPlayer, {
        exclude: new Set([item.blueprint])
      })
      let nearBase = false
      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          if (
            isNearExistingBuilding(
              item.blueprint.x + x,
              item.blueprint.y + y,
              [...gameState.buildings, ...planningBuildings],
              factories,
              3,
              gameState.humanPlayer,
              item.type
            )
          ) {
            nearBase = true
            break
          }
        }
        if (nearBase) break
      }
      if (!nearBase) {
        noteProductionBlocked(item.completionReceiptId, 'the planned placement does not touch the base')
        return
      }
    }

    // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
    // civilian orbital payloads quote the generic volume price from their
    // completed purchases only. Future queued items are included in the next
    // displayed quote, not counted ahead of the actual current purchase.
    // The snapshot drives payment and duration.
    const civilianPayload = isCivilianOrbitalPayloadType(item.type)
    if (civilianPayload && !item.civilianPurchaseKey) item.civilianPurchaseKey = createCivilianPurchaseKey(gameState)
    const cost = civilianPayload
      ? quoteNextCivilianOrbitalPrice(gameState, item.type)
      : (buildingCosts[item.type] || 0)

    // Reset paid tracker for this production
    this.buildingPaid = 0

    const constructionMultiplier = yardMultiplier
    const powerRate = ownerProductionRate(gameState, gameState.humanPlayer)
    const duration = getProductionDuration(cost, true, constructionMultiplier,
      powerRate)


    this.currentBuilding = {
      type: item.type,
      button: item.button,
      progress: 0,
      startTime: getSimulationTime(gameState),
      duration: duration,
      powerRate,
      isBuilding: item.isBuilding,
      completionReceiptId: item.completionReceiptId || null,
      completionItemId: item.completionItemId || null,
      blueprint: item.blueprint || null,
      civilianPrice: civilianPayload ? cost : null,
      civilianPurchaseKey: civilianPayload ? item.civilianPurchaseKey : null
    }

    this.restoreSuspendedProduction(item, this.currentBuilding, 'buildingPaid')

    // Warm the milestone clip before the building exists. Playback waits for the milestone.
    preloadMilestoneForProduction(item.type, true)

    // Mark button as active
    item.button.classList.add('active')
    playSound('constructionStarted', 1.0, 0, true)

    // Show notification about construction speed if we have construction yards
    if (constructionMultiplier > 1) {
      showNotification(`Construction speed: ${constructionMultiplier}x`)
    }
  },

  dispatchFinishedOrbitalCargo: function() {
    if (!gameState.civilianOrbitalHoldings?.pendingCargo?.length) return
    const cargo = dispatchLocalOrbitalCargo(gameState, this.buildingItems.some(item => !item.stackPaused && isCivilianOrbitalPayloadType(item.type)))
    if (!cargo.length) return
    if (cargo.includes('civilianSolarArray')) updatePowerSupply(gameState.buildings, gameState)
    recordCivilianOrbitalPayloadCompletionEvent({ type: cargo[0], cargo, owner: gameState.humanPlayer, state: gameState })
    gameState.pendingButtonUpdate = true
  },

  updateProgress: function(timestamp) {
    // Skip progress updates if game is paused
    if (gameState.gamePaused) {
      return
    }

    if (this === productionQueue) this.dispatchFinishedOrbitalCargo()
    const isRemoteClientSession = !isHost() && gameState.multiplayerSession?.isRemote

    // A queued job waiting solely for an offline facility resumes automatically.
    if (!this.currentUnit && this.powerDisconnectUnitWaiting && !this.pausedUnit && this.unitItems.length &&
      !vehicleProductionPowerBlocked(this.unitItems[0].type)) this.startNextUnitProduction()
    if (!this.currentBuilding && this.powerDisconnectBuildingWaiting && !this.pausedBuilding && this.buildingItems.length &&
      !buildingProductionPowerBlocked(this.buildingItems[0].type)) this.startNextBuildingProduction()

    if (!this.currentBuilding && this.orbitalReturnBuildingWaiting && !this.pausedBuilding && !ownOrbitalReturnPending(gameState)) {
      this.orbitalReturnBuildingWaiting = false
      this.startNextBuildingProduction()
    }

    // Update unit production
    if (this.currentUnit && !this.pausedUnit &&
      !productionPowerPaused(this.currentUnit, vehicleProductionPowerBlocked(this.currentUnit.type), timestamp)) {
      const item = this.unitItems[0]
      const cost = unitCosts[item.type] || 0
      syncProductionClock(this.currentUnit, timestamp, ownerProductionRate(gameState, gameState.humanPlayer))
      const elapsed = timestamp - this.currentUnit.startTime
      const progress = Math.min(elapsed / this.currentUnit.duration, 1)

      // Calculate how much should be paid up to this progress
      const shouldHavePaid = Math.floor(cost * progress)
      const toPay = shouldHavePaid - this.unitPaid

      if (toPay > 0) {
        if (isRemoteClientSession) {
          this.unitPaid += toPay
        } else if (gameState.money >= toPay) {
          gameState.money -= toPay
          this.unitPaid += toPay
        } else {
          // Not enough money, pause progress here
          this.pausedUnit = true
          this.clearMapProductionProgress()
          showNotification('Unit production paused: not enough money.')
          announceInsufficientFunds()
          return
        }
      }

      this.currentUnit.progress = progress
      this.updateMapProductionProgress(progress)
      const progressBar = this.currentUnit.button.querySelector('.production-progress')
      if (progressBar) {
        progressBar.style.width = `${progress * 100}%`
      }
      if (progress >= 1) {
        if (AIRCRAFT_TYPES.includes(item.type)) {
          const factory = this.productionProgressBuilding
          if (!factory) {
            if (isQuadcopterType(item.type)) {
              this.cancelUnitProduction({ record: false })
              showNotification('Quadcopter production cancelled: no operational Drone Factory.')
            }
            return
          }
          const block = getAircraftSpawnBlock(factory, item.type, gameState.mapGrid, gameState.occupancyMap)
          if (block) {
            if (!this.currentUnit.aircraftSpawnBlockedNotified) {
              this.currentUnit.aircraftSpawnBlockedNotified = true
              showNotification(`Aircraft production is waiting for ${block}.`)
            }
            return
          }
        }
        this.completeCurrentUnitProduction()
      }
    }

    // Update building production
    if (this.currentBuilding && !this.pausedBuilding &&
      !productionPowerPaused(this.currentBuilding, buildingProductionPowerBlocked(this.currentBuilding.type), timestamp)) {
      // Safety check: ensure there's a building item in the queue
      if (this.buildingItems.length === 0) {
        window.logger.warn('Current building exists but buildingItems queue is empty, clearing current building')
        this.currentBuilding = null
        return
      }

      const item = this.buildingItems[0]
      if (isCivilianOrbitalPayloadType(item.type)) {
        const current = this.currentBuilding
        if (getCivilianOrbitalBuildBlock(gameState)) {
          current.civilianScopeBlocked = true
          return // no elapsed progress or charge while a real guest is present
        }
        if (current.civilianScopeBlocked) {
          current.startTime = timestamp - (current.progress || 0) * current.duration
          current.civilianScopeBlocked = false
        }
      }
      // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
      // civilian payloads pay their snapshot volume quote; other buildings keep
      // the static price.
      const cost = Number.isFinite(this.currentBuilding.civilianPrice)
        ? this.currentBuilding.civilianPrice
        : (buildingCosts[item.type] || 0)
      syncProductionClock(this.currentBuilding, timestamp, ownerProductionRate(gameState, gameState.humanPlayer))
      const elapsed = timestamp - this.currentBuilding.startTime
      const progress = Math.min(elapsed / this.currentBuilding.duration, 1)

      // Calculate how much should be paid up to this progress
      const shouldHavePaid = Math.floor(cost * progress)
      const toPay = shouldHavePaid - this.buildingPaid

      if (toPay > 0) {
        if (isRemoteClientSession) {
          this.buildingPaid += toPay
        } else if (gameState.money >= toPay) {
          gameState.money -= toPay
          this.buildingPaid += toPay
        } else {
          // Not enough money, pause progress here
          this.pausedBuilding = true
          showNotification('Building production paused: not enough money.')
          announceInsufficientFunds()
          return
        }
      }

      this.currentBuilding.progress = progress
      const progressBar = this.currentBuilding.button.querySelector('.production-progress')
      if (progressBar) {
        progressBar.style.width = `${progress * 100}%`
      }
      if (progress >= 1) {
        this.completeCurrentBuildingProduction()
      }
    }
  },

  completeCurrentUnitProduction: function() {
    if (!this.currentUnit) return
    // Reserve and consume synchronously, before advancing the yard or
    // removing the paid item. A blocked retry retains unitPaid and the receipt.
    let supplySpot
    if (this.currentUnit.type === 'supplyShip' && !this.currentUnit.rallyPoint &&
        (isHost() || !gameState.multiplayerSession?.isRemote)) {
      const now = getSimulationTime(gameState)
      if (now < this.currentUnit.nextSupplyCheck) return
      const yard = this.resolveCurrentUnitSpawnBuilding()
      if (!yard?.rallyPoint) {
        supplySpot = reserveSupplySpot(gameState, yard, units)
        if (!supplySpot) {
          this.currentUnit.nextSupplyCheck = now + 500
          return
        }
      }
    }
    this.clearMapProductionProgress()
    const completionReceiptId = this.currentUnit.completionReceiptId
    let itemSpawned = false

    // Remove item from queue
    this.unitItems.shift()
    this.updateBatchCounter(this.currentUnit.button, this.unitItems.filter(item => item.button === this.currentUnit.button).length)

    const unitType = this.currentUnit.type
    let spawnFactory = null
    let rallyPointTarget = this.currentUnit.rallyPoint || null // Rally point from drag&drop

    if (AIRCRAFT_TYPES.includes(unitType)) {
      spawnFactory = this.resolveCurrentUnitSpawnBuilding()
      if (isQuadcopterType(unitType) && !rallyPointTarget) rallyPointTarget = spawnFactory?.rallyPoint || null
    } else if (navalUnitTypes.includes(unitType)) {
      const shipyards = gameState.buildings.filter(
        b => b.type === 'shipyard' && b.owner === gameState.humanPlayer && b.health > 0
      )
      if (shipyards.length > 0) {
        const requestedShipyard = resolveSpawnFactory(
          shipyards,
          shipyards,
          this.currentUnit.factoryId,
          gameState.nextShipyardIndex ?? 0
        )
        spawnFactory = requestedShipyard.factory
        if (requestedShipyard.selection === 'round-robin') {
          gameState.nextShipyardIndex = gameState.nextShipyardIndex ?? 0
          gameState.nextShipyardIndex++
        }
        if (!rallyPointTarget && spawnFactory.rallyPoint) {
          rallyPointTarget = spawnFactory.rallyPoint
        }
      }
    // All vehicle units (including harvesters) should spawn from vehicle factories
    } else if (vehicleUnitTypes.includes(unitType)) {
      // Find player-owned vehicle factories
      const vehicleFactories = gameState.buildings.filter(
        b => b.type === 'vehicleFactory' && b.owner === gameState.humanPlayer && isOrdinaryCivilianBuildingOperational(b)
      )

      if (vehicleFactories.length > 0) {
        const requestedFactory = resolveSpawnFactory(
          vehicleFactories,
          vehicleFactories,
          this.currentUnit.factoryId,
          gameState.nextVehicleFactoryIndex ?? 0
        )
        spawnFactory = requestedFactory.factory
        if (requestedFactory.selection === 'round-robin') {
          gameState.nextVehicleFactoryIndex = gameState.nextVehicleFactoryIndex ?? 0
          gameState.nextVehicleFactoryIndex++
        }

        // Use this specific factory's rally point if no custom one was set
        if (!rallyPointTarget) {
          rallyPointTarget = spawnFactory.rallyPoint
        }
      } else {
        // This case should ideally not happen due to button disabling logic
        console.error(`Cannot spawn ${unitType}: No Vehicle Factory found.`)
        showNotification(`Production cancelled: ${unitType} requires a Vehicle Factory.`)
        // Reset and try next production
        this.currentUnit.button.classList.remove('active', 'paused')
        if (!itemSpawned) failCompletionReceipt(completionReceiptId, 'the unit could not be spawned')
        this.clearMapProductionProgress()
        this.currentUnit = null
        this.startNextUnitProduction() // Try next in queue
        return
      }
    } else {
      // For any other non-vehicle units (currently none), use main factory
      const playerFactory = factories.find(f => f.id === gameState.humanPlayer)
      spawnFactory = playerFactory
      if (!rallyPointTarget) {
        rallyPointTarget = playerFactory?.rallyPoint
      }
    }

    if (spawnFactory) {
      // Check if we're in multiplayer as a client (not the host)
      const isRemoteClient = !isHost() && gameState.multiplayerSession?.isRemote

      if (isRemoteClient) {
        // Client: Send spawn request to host - don't spawn locally
        // The host will spawn the unit and it will appear in the next snapshot
        if (completionReceiptId) broadcastUnitSpawn(unitType, spawnFactory.id, rallyPointTarget, this.currentUnit.automationDelivery, { receiptId: completionReceiptId, itemId: this.currentUnit.completionItemId })
        else broadcastUnitSpawn(unitType, spawnFactory.id, rallyPointTarget, this.currentUnit.automationDelivery)
        itemSpawned = true // A requested spawn is pending until the authoritative acknowledgement.

        // Narrator replaces the ready sting the first time this unit rolls off the line.
        playUnitReadySound(unitType)
      } else {
        // Host or single player: Spawn unit locally
        // Pass the specific factory's rally point to spawnUnit
        const newUnit = spawnUnit(
          spawnFactory,
          unitType,
          units,
          gameState.mapGrid,
          rallyPointTarget,
          gameState.occupancyMap,
          { buildDuration: this.currentUnit.duration, ...(supplySpot && { supplySpot }) }
        )
        if (newUnit) {
          newUnit.productionCompletedAt = getSimulationTime(gameState)
          units.push(newUnit)
          recordScopedProductionCompletion(gameState, 'unit', newUnit)
          itemSpawned = true
          completeProductionItem(completionReceiptId, this.currentUnit.completionItemId)
          applyUnitBuildDelivery(newUnit, this.currentUnit.automationDelivery)
          // Narrator replaces the ready sting the first time this unit rolls off the line.
          playUnitReadySound(unitType)

          // If the produced unit is a harvester and no custom rally point was set, automatically send it to harvest
          if (newUnit.type === 'harvester' && !rallyPointTarget) {
            // Assign harvester to optimal refinery for even distribution
            assignHarvesterToOptimalRefinery(newUnit, gameState)

            // Access the targetedOreTiles from the imported module
            const targetedOreTiles = gameState?.targetedOreTiles || {}

            // Find closest ore, considering assigned refinery if applicable
            const orePos = findClosestOre(newUnit, gameState.mapGrid, targetedOreTiles, newUnit.assignedRefinery)
            if (orePos) {
              // Register this ore tile as targeted by this unit
              const tileKey = `${orePos.x},${orePos.y}`
              if (gameState?.targetedOreTiles) {
                gameState.targetedOreTiles[tileKey] = newUnit.id
              }

              const newPath = findPath(
                { x: newUnit.tileX, y: newUnit.tileY, owner: newUnit.owner },
                orePos,
                gameState.mapGrid,
                gameState.occupancyMap,
                undefined,
                { unitOwner: newUnit.owner }
              )

              newUnit.oreField = orePos
              newUnit.moveTarget = { x: orePos.x, y: orePos.y }
              newUnit.path = newPath.length > 1 ? newPath.slice(1) : []
            }
          }
        } else {
          // Handle spawn failure (e.g., no valid position)
          window.logger.warn(`Failed to spawn ${unitType} from factory ${spawnFactory.id || spawnFactory.type}`)
          // Optional: Refund cost?
          // gameState.money += unitCosts[unitType] || 0;
          // moneyEl.textContent = gameState.money; // Assuming moneyEl is accessible
          showNotification(`Spawn failed for ${unitType}. Area might be blocked.`)
        }
      }
    } else {
      console.error(`Could not find appropriate factory to spawn ${unitType}.`)
      // Optional: Refund cost?
    }

    // Reset and start next production
    this.currentUnit.button.classList.remove('active', 'paused')

    const progressBar = this.currentUnit.button.querySelector('.production-progress')
    if (progressBar) {
      progressBar.style.width = '0%'
    }

    if (!itemSpawned) failCompletionReceipt(completionReceiptId, 'the unit could not be spawned')
    this.clearMapProductionProgress()
    this.currentUnit = null
    this.pausedUnit = false  // Clear pause state when unit completes

    // Start next if available
    if (this.unitItems.length > 0) {
      this.startNextUnitProduction()
    }
  },

  completeCurrentBuildingProduction: function() {
    if (!this.currentBuilding) return
    this.reconcileBuildingLimits()
    if (!this.currentBuilding) {
      this.startNextBuildingProduction()
      return
    }

    // FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405) / FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406):
    // civilian orbital payloads complete as abstract owned purchases. There is
    // no map placement, no ready-for-placement state and no ground building.
    if (isCivilianOrbitalPayloadType(this.currentBuilding.type)) {
      this.completeCivilianOrbitalPayloadProduction()
      return
    }

    const reservedBlueprint = this.currentBuilding.blueprint
    if (isOrdinaryBlueprintReservation(reservedBlueprint)) {
      // Experimental local-only foundation. No guest placement is attempted
      // until authoritative acceptance/rejection and replay are implemented.
      if (!isLocalOrdinaryBlueprintReservationMode(gameState) || (reservedBlueprint.reservation.owner && reservedBlueprint.reservation.owner !== gameState.humanPlayer)) return
      const planningBuildings = mapBlueprintsToFootprints(gameState.blueprints || [], gameState.humanPlayer, { exclude: new Set([reservedBlueprint]) })
      const valid = canPlaceBuilding(this.currentBuilding.type, reservedBlueprint.x, reservedBlueprint.y, gameState.mapGrid, units, [...gameState.buildings, ...planningBuildings], factories, gameState.humanPlayer, { reservationExclude: reservedBlueprint })
      const before = reservedBlueprint.reservation
      const state = updateOrdinaryBlueprintReservation(reservedBlueprint, valid, getSimulationTime(gameState))
      if (state.status !== 'ready') {
        if (before.blockedSince === null || (!before.timedOut && state.status === 'blocked_timeout')) {
          noteProductionBlocked(this.currentBuilding.completionReceiptId, state.status === 'blocked_timeout' ? 'reserved building placement timed out' : 'reserved building placement is waiting')
        }
        return
      }
    }

    clearChainBuildState()

    // Remove item from queue immediately when completed
    const finishedItem = this.buildingItems.shift()

    // Update batch counter (subtract 1 for the completed building)
    this.updateBatchCounter(this.currentBuilding.button, this.buildingItems.filter(item => item.button === this.currentBuilding.button).length)

    const blueprint = this.currentBuilding.blueprint
    if (blueprint) {
      const planningBuildings = mapBlueprintsToFootprints(gameState.blueprints || [], gameState.humanPlayer)
      if (canPlaceBuilding(this.currentBuilding.type, blueprint.x, blueprint.y, gameState.mapGrid, units, [...gameState.buildings, ...planningBuildings], factories, gameState.humanPlayer, { reservationExclude: blueprint })) {
        const constructed = constructPlayerBuilding(this.currentBuilding.type, blueprint.x, blueprint.y, gameState, gameState.mapGrid, this.productionController, this.currentBuilding.completionReceiptId)
        if (constructed?.health > 0 && constructed.owner === gameState.humanPlayer) {
          recordScopedProductionCompletion(gameState, 'building', constructed)
          if (isHost() || !gameState.multiplayerSession?.isRemote) completeProductionItem(this.currentBuilding.completionReceiptId, `${this.currentBuilding.completionReceiptId}:building`)
          offerHangarStreet(constructed, gameState, units, factories, this)
        }
        else failCompletionReceipt(this.currentBuilding.completionReceiptId, 'the building was not finalized')
      } else {
        noteProductionBlocked(this.currentBuilding.completionReceiptId, 'the produced building still needs a valid placement')
        this.completedBuildings.push({ type: this.currentBuilding.type, button: this.currentBuilding.button, completionReceiptId: this.currentBuilding.completionReceiptId || null })
        this.currentBuilding.button.classList.add('ready-for-placement')
        this.updateReadyBuildingCounter(this.currentBuilding.button)
        showNotification(`${buildingData[this.currentBuilding.type].displayName} ready to place.`)
      }
      this.removeBlueprint(this.currentBuilding)
    } else {
      this.completedBuildings.push({ type: this.currentBuilding.type, button: this.currentBuilding.button, completionReceiptId: this.currentBuilding.completionReceiptId || null })
      this.currentBuilding.button.classList.add('ready-for-placement')
      this.updateReadyBuildingCounter(this.currentBuilding.button)
      showNotification(`${buildingData[this.currentBuilding.type].displayName} ready to place.`)
    }

    this.currentBuilding.button.classList.remove('active')

    const progressBar = this.currentBuilding.button.querySelector('.production-progress')
    if (progressBar) {
      progressBar.style.width = '0%'
    }

    if (getProductionPlacementSettings().autoActivate && !gameState.buildingPlacementMode &&
        !gameState.draggedBuildingType && !gameState.chainBuildMode && !gameState.mapEditMode &&
        !gameState.repairMode && !gameState.sellMode &&
        !isReplayModeActive() && !isLocalPartyAutomationLocked()) {
      this.startReadyBuildingPlacement(false)
    }

    playSound('constructionComplete', 1.0, 0, true)

    this.currentBuilding = null
    observePilotCompletion(gameState, finishedItem)
    this.pausedBuilding = false  // Clear pause state when building completes

    // Start next building production if available
    if (this.buildingItems.length > 0) {
      this.startNextBuildingProduction()
    }
  },

  // FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405) / FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406):
  // finalize one completed abstract civilian orbital payload. The owned count
  // records exactly once on the ordinary local game path (the ledger refuses
  // replay, multiplayer, editor and foreign-owner sessions), and only a
  // recorded purchase emits the single presentation-only completion event
  // (#1404 visual-timeline prerequisite). No animation, placement, sell path
  // or hidden information is created here.
  completeCivilianOrbitalPayloadProduction: function() {
    if (!this.currentBuilding) return
    const current = this.currentBuilding

    clearChainBuildState()

    // Remove the completed item from the queue and update its batch counter.
    this.buildingItems.shift()
    this.updateBatchCounter(current.button, this.buildingItems.filter(item => item.button === current.button).length)

    const recorded = recordCivilianOrbitalPayloadCompletion(gameState, current.type, current.civilianPurchaseKey, true)

    if (recorded) {
      this.dispatchFinishedOrbitalCargo()
      showNotification(`${buildingData[current.type].displayName} orbital payload completed.`)
      // Refresh the button price/ownership display on the next simulation frame.
      gameState.pendingButtonUpdate = true
    }

    current.button.classList.remove('active')

    const progressBar = current.button.querySelector('.production-progress')
    if (progressBar) {
      progressBar.style.width = '0%'
    }

    playSound('constructionComplete', 1.0, 0, true)

    this.currentBuilding = null
    this.pausedBuilding = false  // Clear pause state when the payload completes

    // Start next building production if available
    if (this.buildingItems.length > 0) {
      this.startNextBuildingProduction()
    }
  },

  setUnitPaused: function(paused, options = {}) {
    if (!this.currentUnit) return false

    const nextPaused = Boolean(paused)
    if (this.pausedUnit === nextPaused) {
      return false
    }

    this.pausedUnit = nextPaused
    if (this.pausedUnit) {
      this.currentUnit.button.classList.add('paused')
      playSound('constructionPaused', 1.0, 0, true)
    } else {
      this.currentUnit.button.classList.remove('paused')
      playSound('constructionStarted', 1.0, 0, true)
    }

    if (options.record !== false) {
      recordReplayCommand({
        type: 'production_pause',
        queueType: 'unit',
        paused: this.pausedUnit
      }, { source: options.source || 'human' })
    }

    return true
  },

  togglePauseUnit: function() {
    return this.setUnitPaused(!this.pausedUnit)
  },

  setBuildingPaused: function(paused, options = {}) {
    if (!this.currentBuilding) return false

    const nextPaused = Boolean(paused)
    if (this.pausedBuilding === nextPaused) {
      return false
    }

    this.pausedBuilding = nextPaused
    if (this.pausedBuilding) {
      this.currentBuilding.button.classList.add('paused')
      playSound('constructionPaused', 1.0, 0, true)
    } else {
      this.currentBuilding.button.classList.remove('paused')
      playSound('constructionStarted', 1.0, 0, true)
    }

    if (options.record !== false) {
      recordReplayCommand({
        type: 'production_pause',
        queueType: 'building',
        paused: this.pausedBuilding
      }, { source: options.source || 'human' })
    }

    return true
  },

  togglePauseBuilding: function() {
    return this.setBuildingPaused(!this.pausedBuilding)
  },

  cancelUnitProduction: function(options = {}) {
    if (!this.currentUnit) return

    const isRemoteClientSession = !isHost() && gameState.multiplayerSession?.isRemote

    failCompletionReceipt(this.currentUnit.completionReceiptId)
    const button = this.currentUnit.button
    const type = this.currentUnit.type

    if (options.record !== false) {
      recordReplayCommand({
        type: 'production_cancel',
        queueType: 'unit',
        itemType: type,
        scope: 'current'
      }, { source: options.source || 'human' })
    }

    // Play cancel sound before cancelling
    playSound('constructionCancelled', 1.0, 0, true)

    // Return money for the current production (refund only paid amount)
    if (!isRemoteClientSession) {
      gameState.money += this.unitPaid || 0
    }

    // Remove item from queue
    this.unitItems.shift()

    // Count remaining items of this type
    const remainingCount = this.unitItems.filter(item => item.button === button).length

    // Update batch counter
    this.updateBatchCounter(button, remainingCount)

    // Reset the progress bar
    const progressBar = button.querySelector('.production-progress')
    if (progressBar) {
      progressBar.style.width = '0%'
    }

    // Clear current production
    this.clearMapProductionProgress()
    this.currentUnit = null
    this.pausedUnit = false

    // Start next item in queue if available
    if (this.unitItems.length > 0) {
      this.startNextUnitProduction()
    }

    // Resume any paused productions that might now be affordable
    this.tryResumeProduction()
  },

  cancelBuildingProduction: function(options = {}) {
    if (!this.currentBuilding) return

    clearChainBuildState()

    const isRemoteClientSession = !isHost() && gameState.multiplayerSession?.isRemote

    failCompletionReceipt(this.currentBuilding.completionReceiptId)
    const button = this.currentBuilding.button
    const type = this.currentBuilding.type

    if (options.record !== false) {
      recordReplayCommand({
        type: 'production_cancel',
        queueType: 'building',
        itemType: type,
        scope: 'current'
      }, { source: options.source || 'human' })
    }

    // Play cancel sound before cancelling
    playSound('constructionCancelled', 1.0, 0, true)

    // Return money for the current production (refund only paid amount)
    if (!isRemoteClientSession) {
      gameState.money += this.buildingPaid || 0
    }

    // Remove item from queue and blueprint
    this.buildingItems.shift()
    this.removeBlueprint(this.currentBuilding)

    // Count remaining items of this type
    const remainingCount = this.buildingItems.filter(item => item.button === button).length

    // Update batch counter
    this.updateBatchCounter(button, remainingCount)

    // Reset the progress bar
    const progressBar = button.querySelector('.production-progress')
    if (progressBar) {
      progressBar.style.width = '0%'
    }

    // Clear current production
    this.currentBuilding = null
    this.pausedBuilding = false

    // Start next item in queue if available
    if (this.buildingItems.length > 0) {
      this.startNextBuildingProduction()
    }

    // Resume other productions that might have been paused
    this.tryResumeProduction()
  },

  // Method to cancel a building placement
  cancelBuildingPlacement: function() {
    clearChainBuildState()
    // Find the completed building that matches the current placement mode
    const buildingType = gameState.currentBuildingType
    if (!buildingType) return

    const completedBuildingIndex = this.completedBuildings.findIndex(building => building.type === buildingType)
    if (completedBuildingIndex === -1) return

    const completedBuilding = this.completedBuildings[completedBuildingIndex]
    const button = completedBuilding.button
    const type = completedBuilding.type

    // Play cancel sound
    playSound('constructionCancelled', 1.0, 0, true)

    // Return money for the building
    const isRemoteClientSession = !isHost() && gameState.multiplayerSession?.isRemote
    if (!isRemoteClientSession) {
      gameState.money += buildingCosts[type] || 0
    }

    // Remove the completed building from the array
    failCompletionReceipt(this.completedBuildings[completedBuildingIndex]?.completionReceiptId)
    this.completedBuildings.splice(completedBuildingIndex, 1)

    // Clear building placement mode
    this.stackedPlacementActive = false
    gameState.buildingPlacementMode = false
    gameState.currentBuildingType = null

    // Remove ready-for-placement class only if there are no more completed buildings of this type
    const hasMoreOfThisType = this.completedBuildings.some(building => building.button === button)
    if (!hasMoreOfThisType) {
      button.classList.remove('ready-for-placement')
    }

    this.updateReadyBuildingCounter(button)

    // Show notification
    showNotification(`${buildingData[type].displayName} construction canceled`)

    // Resume other productions if possible
    this.tryResumeProduction()
  },

  // Method to enable building placement mode for a ready building
  enableBuildingPlacementMode: function(buildingType, button, options = {}) {
    // Find the completed building for this button
    const completedBuilding = this.completedBuildings.find(building => building.button === button)
    if (!completedBuilding) {
      return false
    }

    this.stackedPlacementActive = options.stacked === true

    // Enable placement mode
    gameState.buildingPlacementMode = true
    gameState.currentBuildingType = buildingType

    // Show notification to place building
    showNotification(`Click on the map to place your ${buildingData[buildingType].displayName}`)

    return true
  },

  startReadyBuildingPlacement: function(stacked = true) {
    const next = this.completedBuildings[0]
    if (!next || gameState.mapEditMode || isReplayModeActive() || isLocalPartyAutomationLocked()) return false
    return this.enableBuildingPlacementMode(next.type, next.button, { stacked })
  },

  advanceReadyBuildingPlacement: function() {
    const shouldAdvance = this.stackedPlacementActive || getProductionPlacementSettings().autoAdvance
    if (shouldAdvance && this.startReadyBuildingPlacement(this.stackedPlacementActive)) return true
    this.stackedPlacementActive = false
    return false
  },

  refreshReadyBuildingTab: function() {
    document.querySelector('#productionTabs [data-tab="buildings"]')?.classList.toggle('has-ready-buildings', this.completedBuildings.length > 0)
  },

  // Method to exit building placement mode without canceling the building
  exitBuildingPlacementMode: function() {
    clearChainBuildState()
    if (!gameState.buildingPlacementMode) return

    // Clear building placement mode
    this.stackedPlacementActive = false
    gameState.buildingPlacementMode = false
    gameState.currentBuildingType = null

    // Show notification
    showNotification('Exited placement mode. Click build button again to place.')
  },

  // Resume production after the game is unpaused
  resumeProductionAfterUnpause: function() {
    // If there are items in the unit queue but no current production, start it
    if (this.unitItems.length > 0 && !this.currentUnit && !this.pausedUnit) {
      this.startNextUnitProduction()
    }

    // If there are items in the building queue but no current production, start it
    if (this.buildingItems.length > 0 && !this.currentBuilding && !this.pausedBuilding) {
      this.startNextBuildingProduction()
    }
  },

  // Call this whenever money is added (e.g., after harvesting or selling)
  tryResumeProduction: function() {
    let resumed = false
    // Resume unit production if paused and enough money for next step
    if (this.pausedUnit && this.currentUnit) {
      const item = this.unitItems[0]
      const cost = unitCosts[item.type] || 0
      if (gameState.money > 0 && this.unitPaid < cost) {
        this.pausedUnit = false
        // Adjust startTime so progress resumes smoothly
        this.currentUnit.startTime = getSimulationTime(gameState) - this.currentUnit.progress * this.currentUnit.duration
        resumed = true
      }
    }
    // Resume building production if paused and enough money for next step
    if (this.pausedBuilding && this.currentBuilding) {
      const item = this.buildingItems[0]
      // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
      // keep the civilian snapshot quote consistent while resuming.
      const cost = Number.isFinite(this.currentBuilding.civilianPrice)
        ? this.currentBuilding.civilianPrice
        : (buildingCosts[item.type] || 0)
      if (gameState.money > 0 && this.buildingPaid < cost &&
          !(isCivilianOrbitalPayloadType(item.type) && getCivilianOrbitalBuildBlock(gameState))) {
        this.pausedBuilding = false
        this.currentBuilding.startTime = getSimulationTime(gameState) - this.currentBuilding.progress * this.currentBuilding.duration
        resumed = true
      }
    }
    // If no current production, try to start next
    if (!this.currentUnit && this.unitItems.length > 0) {
      this.startNextUnitProduction()
      resumed = true
    }
    if (!this.currentBuilding && this.buildingItems.length > 0) {
      this.startNextBuildingProduction()
      resumed = true
    }
    // Force a progress update if anything resumed
    if (resumed) {
      this.updateProgress(getSimulationTime(gameState))
    }
  },

  // Method to cancel a specific ready building (called from right-click)
  cancelReadyBuilding: function(buildingType, button) {
    // Clear any lingering pause states that might interfere with cancellation
    if (this.currentBuilding === null) {
      this.pausedBuilding = false
    }

    // Find the completed building for this button
    const completedBuildingIndex = this.completedBuildings.findIndex(
      building => building.type === buildingType && building.button === button
    )

    if (completedBuildingIndex === -1) return

    clearChainBuildState()

    const _completedBuilding = this.completedBuildings[completedBuildingIndex]

    // Play cancel sound
    playSound('constructionCancelled', 1.0, 0, true)

    // Return money for the building
    const isRemoteClientSession = !isHost() && gameState.multiplayerSession?.isRemote
    if (!isRemoteClientSession) {
      gameState.money += buildingCosts[buildingType] || 0
    }

    // Remove the completed building from the array
    failCompletionReceipt(this.completedBuildings[completedBuildingIndex]?.completionReceiptId)
    this.completedBuildings.splice(completedBuildingIndex, 1)

    // If this building was in placement mode, exit placement mode
    if (
      gameState.buildingPlacementMode &&
      gameState.currentBuildingType === buildingType
    ) {
      gameState.buildingPlacementMode = false
      gameState.currentBuildingType = null
    }

    // Remove ready-for-placement class only if there are no more completed buildings of this type
    const hasMoreOfThisType = this.completedBuildings.some(building => building.button === button)
    if (!hasMoreOfThisType) {
      button.classList.remove('ready-for-placement')
      // Clear progress bar when no more ready buildings of this type
      const progressBar = button.querySelector('.production-progress')
      if (progressBar) {
        progressBar.style.width = '0%'
      }
    }

    // Update ready building counter
    this.updateReadyBuildingCounter(button)

    // Show notification
    showNotification(`${buildingData[buildingType].displayName} construction canceled`)

    // Resume other productions if possible
    this.tryResumeProduction()
  },

  // Method to update the ready building counter display
  updateReadyBuildingCounter: function(button) {
    this.refreshReadyBuildingTab()
    const readyCount = this.completedBuildings.filter(building => building.button === button).length

    let readyCounter = button.querySelector('.ready-counter')
    if (!readyCounter) {
      // Create the ready counter element if it doesn't exist
      readyCounter = document.createElement('div')
      readyCounter.classList.add('ready-counter')
      button.appendChild(readyCounter)
    }

    if (readyCount > 0) {
      readyCounter.textContent = readyCount
      readyCounter.style.display = 'flex'
    } else {
      readyCounter.style.display = 'none'
    }
  },

  getSerializableState: function() {
    const serializeRallyPoint = (rallyPoint) => {
      if (!rallyPoint || typeof rallyPoint !== 'object') return null
      const { x, y } = rallyPoint
      return {
        x: Number.isFinite(x) ? x : 0,
        y: Number.isFinite(y) ? y : 0
      }
    }

    const serializeBlueprint = serializeOrdinaryBlueprint

    const clampProgress = (item) => {
      if (!item) return 0
      if (typeof item.progress === 'number') {
        return Math.max(0, Math.min(1, item.progress))
      }
      if (Number.isFinite(item.startTime) && Number.isFinite(item.duration) && item.duration > 0) {
        const elapsed = getSimulationTime(gameState) - item.startTime
        return Math.max(0, Math.min(1, elapsed / item.duration))
      }
      return 0
    }

    const serializeQueueItem = (item) => ({
      type: item.type,
      stackPaused: Boolean(item.stackPaused),
      suspendedProduction: item.suspendedProduction ? { ...item.suspendedProduction } : null,
      rallyPoint: serializeRallyPoint(item.rallyPoint),
      blueprint: serializeBlueprint(item.blueprint),
      factoryId: item.factoryId || null,
      completionReceiptId: item.completionReceiptId || null,
      completionItemId: item.completionItemId || null,
      automationDelivery: item.automationDelivery || null,
      // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
      // civilian payload purchase keys keep completion recording exactly-once
      // across save/load; ordinary queue items never carry them.
      civilianPurchaseKey: item.civilianPurchaseKey || null
    })

    return {
      unitItems: this.unitItems.map(serializeQueueItem),
      buildingItems: this.buildingItems.map(serializeQueueItem),
      currentUnit: this.currentUnit
        ? {
          type: this.currentUnit.type,
          progress: clampProgress(this.currentUnit),
          duration: Number.isFinite(this.currentUnit.duration) ? this.currentUnit.duration : 0,
          powerRate: this.currentUnit.powerRate ?? 1,
          rallyPoint: serializeRallyPoint(this.currentUnit.rallyPoint),
          factoryId: this.currentUnit.factoryId || null,
          completionReceiptId: this.currentUnit.completionReceiptId || null,
          completionItemId: this.currentUnit.completionItemId || null,
          automationDelivery: this.currentUnit.automationDelivery || null
        }
        : null,
      currentBuilding: this.currentBuilding
        ? {
          type: this.currentBuilding.type,
          progress: clampProgress(this.currentBuilding),
          duration: Number.isFinite(this.currentBuilding.duration) ? this.currentBuilding.duration : 0,
          powerRate: this.currentBuilding.powerRate ?? 1,
          completionReceiptId: this.currentBuilding.completionReceiptId || null,
          blueprint: serializeBlueprint(this.currentBuilding.blueprint),
          civilianPrice: Number.isFinite(this.currentBuilding.civilianPrice) ? this.currentBuilding.civilianPrice : null,
          civilianPurchaseKey: this.currentBuilding.civilianPurchaseKey || null
        }
        : null,
      pausedUnit: Boolean(this.pausedUnit),
      pausedBuilding: Boolean(this.pausedBuilding),
      unitPaid: Number.isFinite(this.unitPaid) ? this.unitPaid : 0,
      buildingPaid: Number.isFinite(this.buildingPaid) ? this.buildingPaid : 0,
      stackedPlacementActive: Boolean(this.stackedPlacementActive),
      completedBuildings: this.completedBuildings.map(item => ({ type: item.type, completionReceiptId: item.completionReceiptId || null }))
    }
  },

  restoreFromSerializableState: function(state) {
    const resetButtonState = (button) => {
      if (!button) return
      button.classList.remove('active', 'paused', 'ready-for-placement')
      const progressBar = button.querySelector('.production-progress')
      if (progressBar) {
        progressBar.style.width = '0%'
      }
      const batchCounter = button.querySelector('.batch-counter')
      if (batchCounter) {
        batchCounter.style.display = 'none'
      }
      const readyCounter = button.querySelector('.ready-counter')
      if (readyCounter) {
        readyCounter.style.display = 'none'
      }
    }

    // Reset existing queue state
    this.unitItems = []
    this.buildingItems = []
    this.completedBuildings = []
    this.stackedPlacementActive = Boolean(state?.stackedPlacementActive)
    this.clearMapProductionProgress()
    this.currentUnit = null
    this.currentBuilding = null
    this.unitPaid = 0
    this.buildingPaid = 0
    this.pausedUnit = false
    this.pausedBuilding = false
    this.orbitalReturnBuildingWaiting = false

    if (this.productionController) {
      if (this.productionController.unitButtons instanceof Map) {
        this.productionController.unitButtons.forEach((button, type) => {
          if (productionQueue.getUnitLane(type) === this) resetButtonState(button)
        })
      }
      if (this === productionQueue && this.productionController.buildingButtons instanceof Map) {
        this.productionController.buildingButtons.forEach(resetButtonState)
      }
    }

    if (!state || typeof state !== 'object') {
      return
    }

    const getUnitButton = (type) => {
      if (!type) return null
      if (this.productionController && this.productionController.unitButtons instanceof Map) {
        const button = this.productionController.unitButtons.get(type)
        if (button) return button
      }
      if (typeof document !== 'undefined') {
        return document.querySelector(`.production-button[data-unit-type="${type}"]`)
      }
      return null
    }

    const getBuildingButton = (type) => {
      if (!type) return null
      if (this.productionController && this.productionController.buildingButtons instanceof Map) {
        const button = this.productionController.buildingButtons.get(type)
        if (button) return button
      }
      if (typeof document !== 'undefined') {
        return document.querySelector(`.production-button[data-building-type="${type}"]`)
      }
      return null
    }

    const cloneRallyPoint = (rallyPoint) => {
      if (!rallyPoint || typeof rallyPoint !== 'object') return null
      const { x, y } = rallyPoint
      return {
        x: Number.isFinite(x) ? x : 0,
        y: Number.isFinite(y) ? y : 0
      }
    }

    const blueprintLookup = new Map()
    if (!Array.isArray(gameState.blueprints)) {
      gameState.blueprints = []
    }
    gameState.blueprints.forEach(bp => {
      if (!bp || typeof bp !== 'object') return
      const key = `${bp.type}:${bp.x}:${bp.y}`
      blueprintLookup.set(key, bp)
    })

    const getBlueprintReference = (blueprint) => {
      if (!blueprint || typeof blueprint !== 'object') return null
      const key = `${blueprint.type}:${blueprint.x}:${blueprint.y}`
      if (blueprintLookup.has(key)) {
        return blueprintLookup.get(key)
      }
      const bp = serializeOrdinaryBlueprint(blueprint)
      blueprintLookup.set(key, bp)
      gameState.blueprints.push(bp)
      return bp
    }

    if (Array.isArray(state.unitItems)) {
      state.unitItems.forEach(item => {
        const button = getUnitButton(item.type)
        if (!button) return
        const rallyPoint = cloneRallyPoint(item.rallyPoint)
        this.unitItems.push({
          type: item.type,
          button,
          stackPaused: Boolean(item.stackPaused),
          suspendedProduction: item.suspendedProduction ? { ...item.suspendedProduction } : null,
          isBuilding: false,
          rallyPoint,
          factoryId: item.factoryId || null,
          completionReceiptId: item.completionReceiptId || null,
          completionItemId: item.completionItemId || null,
          automationDelivery: item.automationDelivery || null
        })
      })
    }

    if (Array.isArray(state.buildingItems)) {
      state.buildingItems.forEach(item => {
        const button = getBuildingButton(item.type)
        if (!button) return
        const blueprint = getBlueprintReference(item.blueprint)
        this.buildingItems.push({
          type: item.type,
          button,
          stackPaused: Boolean(item.stackPaused),
          suspendedProduction: item.suspendedProduction ? { ...item.suspendedProduction } : null,
          isBuilding: true,
          completionReceiptId: item.completionReceiptId || null,
          completionItemId: item.completionItemId || null,
          blueprint,
          civilianPurchaseKey: item.civilianPurchaseKey || null
        })
      })
    }

    this.unitPaid = Number.isFinite(state.unitPaid) ? state.unitPaid : 0
    this.buildingPaid = Number.isFinite(state.buildingPaid) ? state.buildingPaid : 0
    this.pausedUnit = Boolean(state.pausedUnit)
    this.pausedBuilding = Boolean(state.pausedBuilding)

    const clamp = (value) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
    const now = getSimulationTime(gameState)

    const reorderToFront = (items, predicate) => {
      if (!Array.isArray(items) || items.length === 0) return null
      const index = items.findIndex(predicate)
      if (index === -1) {
        return items[0]
      }
      if (index > 0) {
        const [item] = items.splice(index, 1)
        items.unshift(item)
        return item
      }
      return items[0]
    }

    const rallyPointsMatch = (a, b) => {
      if (!a && !b) return true
      if (!a || !b) return false
      return a.x === b.x && a.y === b.y
    }

    const blueprintsMatch = (a, b) => {
      if (!a && !b) return true
      if (!a || !b) return false
      return a.type === b.type && a.x === b.x && a.y === b.y
    }

    if (state.currentUnit && this.unitItems.length > 0) {
      const match = reorderToFront(this.unitItems, item =>
        item.type === state.currentUnit.type &&
        item.automationDelivery === (state.currentUnit.automationDelivery || null) &&
        (!state.currentUnit.completionReceiptId || (item.completionReceiptId === state.currentUnit.completionReceiptId && item.completionItemId === state.currentUnit.completionItemId)) &&
        rallyPointsMatch(item.rallyPoint, state.currentUnit.rallyPoint)
      )
      if (match) {
        const duration = Number.isFinite(state.currentUnit.duration) ? state.currentUnit.duration : 0
        const progress = clamp(state.currentUnit.progress)
        const rallyPoint = state.currentUnit.rallyPoint ? cloneRallyPoint(state.currentUnit.rallyPoint) : match.rallyPoint
        match.rallyPoint = rallyPoint
        this.currentUnit = {
          type: match.type,
          button: match.button,
          progress,
          startTime: duration > 0
            ? now - (progress * duration)
            : now,
          duration,
          powerRate: Number.isFinite(state.currentUnit.powerRate) ? Math.max(0.1, Math.min(1, state.currentUnit.powerRate)) : ownerProductionRate(gameState, gameState.humanPlayer),
          isBuilding: false,
          rallyPoint,
          factoryId: state.currentUnit.factoryId || match.factoryId || null,
          completionReceiptId: state.currentUnit.completionReceiptId || match.completionReceiptId || null,
          completionItemId: state.currentUnit.completionItemId || match.completionItemId || null,
          automationDelivery: state.currentUnit.automationDelivery || match.automationDelivery || null
        }
        match.button.classList.add('active')
        if (this.pausedUnit) {
          match.button.classList.add('paused')
        }
        preloadMilestoneForProduction(match.type, false)
        const progressBar = match.button.querySelector('.production-progress')
        if (progressBar) {
          progressBar.style.width = `${progress * 100}%`
        }
      }
    } else {
      this.pausedUnit = false
    }

    if (state.currentBuilding && this.buildingItems.length > 0) {
      const match = reorderToFront(this.buildingItems, item =>
        item.type === state.currentBuilding.type && (!state.currentBuilding.completionReceiptId || item.completionReceiptId === state.currentBuilding.completionReceiptId) && blueprintsMatch(item.blueprint, state.currentBuilding.blueprint)
      )
      if (match) {
        const duration = Number.isFinite(state.currentBuilding.duration) ? state.currentBuilding.duration : 0
        const progress = clamp(state.currentBuilding.progress)
        const blueprint = getBlueprintReference(state.currentBuilding.blueprint) || match.blueprint
        match.blueprint = blueprint
        this.currentBuilding = {
          type: match.type,
          button: match.button,
          progress,
          startTime: duration > 0
            ? now - (progress * duration)
            : now,
          duration,
          powerRate: Number.isFinite(state.currentBuilding.powerRate) ? Math.max(0.1, Math.min(1, state.currentBuilding.powerRate)) : ownerProductionRate(gameState, gameState.humanPlayer),
          isBuilding: true,
          completionReceiptId: state.currentBuilding.completionReceiptId || match.completionReceiptId || null,
          blueprint,
          // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
          // restore the civilian snapshot quote and purchase key so an interrupted
          // payload production keeps paying and records exactly once.
          civilianPrice: Number.isFinite(state.currentBuilding.civilianPrice) ? state.currentBuilding.civilianPrice : null,
          civilianPurchaseKey: state.currentBuilding.civilianPurchaseKey || match.civilianPurchaseKey || null
        }
        match.button.classList.add('active')
        if (this.pausedBuilding) {
          match.button.classList.add('paused')
        }
        preloadMilestoneForProduction(match.type, true)
        const progressBar = match.button.querySelector('.production-progress')
        if (progressBar) {
          progressBar.style.width = `${progress * 100}%`
        }
      }
    } else {
      this.pausedBuilding = false
    }

    const updateCountersFor = (items) => {
      const counts = new Map()
      items.forEach(item => {
        if (!item.button) return
        counts.set(item.button, (counts.get(item.button) || 0) + 1)
      })
      counts.forEach((count, button) => {
        this.updateBatchCounter(button, count)
      })
    }

    updateCountersFor(this.unitItems)
    updateCountersFor(this.buildingItems)
    if (!this.currentBuilding && this.buildingItems.some(item => !item.stackPaused && isCivilianOrbitalPayloadType(item.type))) this.orbitalReturnBuildingWaiting = true

    if (Array.isArray(state.completedBuildings)) {
      state.completedBuildings.forEach(item => {
        const button = getBuildingButton(item.type)
        if (!button) return
        this.completedBuildings.push({ type: item.type, button, completionReceiptId: item.completionReceiptId || null })
      })

      const processedButtons = new Set()
      this.completedBuildings.forEach(entry => {
        const button = entry.button
        if (!button) return
        if (!processedButtons.has(button)) {
          button.classList.add('ready-for-placement')
          processedButtons.add(button)
        }
        this.updateReadyBuildingCounter(button)
      })
    }
  }
}

// Unit production is split by factory domain. Each lane reuses the exact same
// validated payment, duration, spawn and rally-point implementation above, but
// owns its queue/current/paid/pause state. Buildings remain on the root lane.
// This avoids duplicating production logic while allowing all three factories
// to advance in the same simulation tick.
const unitLaneMethods = {
  addItem: productionQueue.addItem,
  updateProgress: productionQueue.updateProgress,
  tryResumeProduction: productionQueue.tryResumeProduction,
  resumeProductionAfterUnpause: productionQueue.resumeProductionAfterUnpause,
  getSerializableState: productionQueue.getSerializableState,
  restoreFromSerializableState: productionQueue.restoreFromSerializableState
}
const airUnitTypes = new Set(AIRCRAFT_TYPES)
const unitProductionLaneForType = type => navalUnitTypes.includes(type) ? 'naval' : airUnitTypes.has(type) ? 'air' : 'ground'
const createUnitLane = () => {
  const lane = Object.create(productionQueue)
  Object.assign(lane, {
    unitItems: [], currentUnit: null, pausedUnit: false, unitPaid: 0,
    buildingItems: [], currentBuilding: null, pausedBuilding: false, buildingPaid: 0,
    completedBuildings: [], stackedPlacementActive: false,
    updateProgress: unitLaneMethods.updateProgress,
    tryResumeProduction: unitLaneMethods.tryResumeProduction,
    resumeProductionAfterUnpause: unitLaneMethods.resumeProductionAfterUnpause
  })
  return lane
}

productionQueue.unitQueues = {
  ground: productionQueue,
  naval: createUnitLane(),
  air: createUnitLane()
}

const setProductionControllerForAllLanes = productionQueue.setProductionController
productionQueue.setProductionController = function(controller) {
  setProductionControllerForAllLanes.call(this, controller)
  this.unitQueues.naval.productionController = controller
  this.unitQueues.air.productionController = controller
}

productionQueue.addItem = function(type, button, isBuilding = false, blueprint = null, rallyPoint = null, options = {}) {
  const lane = isBuilding ? this : this.unitQueues[unitProductionLaneForType(type)]
  return unitLaneMethods.addItem.call(lane, type, button, isBuilding, blueprint, rallyPoint, options)
}

productionQueue.getUnitLane = function(typeOrButton) {
  const type = typeof typeOrButton === 'string'
    ? typeOrButton
    : typeOrButton?.getAttribute?.('data-unit-type')
  return this.unitQueues[unitProductionLaneForType(type)]
}

productionQueue.updateProgress = function(timestamp) {
  // A building change can invalidate a previously paid/paused reservation.
  if (gameState.pendingButtonUpdate && this.reconcileBuildingLimits() && !this.currentBuilding) this.startNextBuildingProduction()
  unitLaneMethods.updateProgress.call(this, timestamp)
  unitLaneMethods.updateProgress.call(this.unitQueues.naval, timestamp)
  unitLaneMethods.updateProgress.call(this.unitQueues.air, timestamp)
}

productionQueue.tryResumeProduction = function() {
  unitLaneMethods.tryResumeProduction.call(this)
  unitLaneMethods.tryResumeProduction.call(this.unitQueues.naval)
  unitLaneMethods.tryResumeProduction.call(this.unitQueues.air)
}

productionQueue.resumeProductionAfterUnpause = function() {
  unitLaneMethods.resumeProductionAfterUnpause.call(this)
  unitLaneMethods.resumeProductionAfterUnpause.call(this.unitQueues.naval)
  unitLaneMethods.resumeProductionAfterUnpause.call(this.unitQueues.air)
}

productionQueue.getSerializableState = function() {
  const state = unitLaneMethods.getSerializableState.call(this)
  state.unitProductionLanes = {
    naval: unitLaneMethods.getSerializableState.call(this.unitQueues.naval),
    air: unitLaneMethods.getSerializableState.call(this.unitQueues.air)
  }
  return state
}

productionQueue.restoreFromSerializableState = function(state) {
  unitLaneMethods.restoreFromSerializableState.call(this, state)
  unitLaneMethods.restoreFromSerializableState.call(this.unitQueues.naval, state?.unitProductionLanes?.naval || {})
  unitLaneMethods.restoreFromSerializableState.call(this.unitQueues.air, state?.unitProductionLanes?.air || {})
  this.reconcileBuildingLimits()
  this.refreshReadyBuildingTab()
  for (const items of [this.unitItems, this.buildingItems, this.unitQueues.naval.unitItems, this.unitQueues.air.unitItems]) {
    for (const item of items) {
      if (item.stackPaused) item.button.classList.add('paused')
    }
  }
}

bindStackedPlacementCancellation(() => { productionQueue.stackedPlacementActive = false })
