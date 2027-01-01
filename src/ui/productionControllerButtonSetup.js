import { observePilotQueueResult } from '../game/ownEconomyHistory.js'
import { AIRCRAFT_TYPES, aircraftProductionRequirement, findAircraftProducer } from '../production/aircraftProduction.js'
import { advancedBuildingTypes, hasBuildingBlueprint } from '../production/advancedBuildingAccess.js'
import { subscribePerks } from '../perks/perkState.js'
import { setupProductionHoverCard } from './productionHoverCard.js'
import { failCompletionReceipt } from '../policies/completionReceipts.js'
import { gameState } from '../gameState.js'
import { unitCosts, buildingCosts } from '../main.js'
import { productionQueue } from '../productionQueue.js'
import { showNotification } from './notifications.js'
import { buildingData } from '../buildings.js'
import { applyProductionBrush } from './mapEditorControls.js'
import { attachProductionTooltipHandlers } from './productionTooltip.js'
import { isReplayModeActive } from '../replaySystem.js'
import { initUnitDragPreview } from './unitDragPreview.js'
import { isCivilianOrbitalPayloadType } from '../game/civilianOrbitalPayloads.js'
import { countDedicatedOrbitalOrders, readDedicatedOrbitalView } from '../game/orbitalOrderView.js'
import { requestDedicatedOrbitalOrder } from './orbitalOrderControls.js'
import { setupAmmoProductionUi } from './ammoProductionUi.js'

export function handleProductionStackWheel(event, { increase, decrease }) {
  // Use the modifier carried by this event. The global Shift state can be
  // stale after focus changes and must never turn an ordinary scroll into a
  // production command.
  if (!event.shiftKey) return false

  const deltaX = Number(event.deltaX) || 0
  const deltaY = Number(event.deltaY) || 0
  let delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY

  if (delta === 0 && Number.isFinite(event.wheelDelta) && event.wheelDelta !== 0) {
    delta = -event.wheelDelta
  }
  if (delta === 0 && Number.isFinite(event.detail) && event.detail !== 0) {
    delta = event.detail
  }
  if (delta === 0) return false

  event.preventDefault()
  event.stopPropagation()
  if (delta < 0) increase()
  else decrease()
  return true
}

const mobileLandscapeBuildingLabelMap = {
  vehicleFactory: 'Vehicle Fab',
  radarStation: 'Radar',
  droneFactory: 'Drone',
  aiCenter: 'AI',
  rocketLaunchBase: 'Launch',
  spaceshipFactory: 'Spaceship',
  planeFactory: 'Plane',
  commandCenter: 'Command',
  technologyResearchCenter: 'Research',
  vehicleWorkshop: 'Workshop',
  ammunitionFactory: 'Ammo Fab',
  sulfurSilo: 'Silo',
  ammunitionDepot: 'Depot',
  turretGunV1: 'Turret V1',
  turretGunV2: 'Turret V2',
  turretGunV3: 'Turret V3'
}

function updateMobileLandscapeBuildingLabels(controller) {
  const isMobileLandscape = document.body.classList.contains('mobile-landscape')

  controller.buildingButtons.forEach((button, buildingType) => {
    const nameElement = button.querySelector('.building-name')
    if (!nameElement) {
      return
    }

    if (!nameElement.dataset.defaultName) {
      nameElement.dataset.defaultName = nameElement.textContent.trim()
    }

    const shortLabel = mobileLandscapeBuildingLabelMap[buildingType]

    if (isMobileLandscape) {
      nameElement.textContent = shortLabel || nameElement.dataset.defaultName
      return
    }

    nameElement.textContent = nameElement.dataset.defaultName

    if (shortLabel && nameElement.scrollWidth > nameElement.clientWidth) {
      nameElement.textContent = shortLabel
    }
  })
}

function attachMobileLandscapeLabelSync(controller) {
  if (controller.mobileLandscapeLabelSyncAttached) {
    return
  }

  const syncLabels = () => {
    updateMobileLandscapeBuildingLabels(controller)
  }

  document.addEventListener('mobile-landscape-layout-changed', syncLabels)
  window.addEventListener('resize', syncLabels)

  controller.mobileLandscapeLabelSyncAttached = true
}

function loadButtonImage(button) {
  const img = button.querySelector('img')
  if (img && img.dataset && img.dataset.src && img.src !== img.dataset.src) {
    img.src = img.dataset.src
  }
}

function loadImagesForAvailableTypes(controller) {
  // Load images for already available unit types
  gameState.availableUnitTypes.forEach(unitType => {
    const button = controller.unitButtons.get(unitType)
    if (button) {
      loadButtonImage(button)
    }
  })

  // Load images for already available building types
  gameState.availableBuildingTypes.forEach(buildingType => {
    const button = controller.buildingButtons.get(buildingType)
    if (button) {
      loadButtonImage(button)
    }
  })
}

export function setupAllProductionButtons(controller) {
  setupAmmoProductionUi()
  // Only setup once to prevent duplicate event listeners
  if (controller.isSetup) {
    // Just update button states if already set up
    controller.updateVehicleButtonStates()
    controller.updateBuildingButtonStates()
    controller.updateMobileCategoryToggle()
    updateMobileLandscapeBuildingLabels(controller)
    return
  }

  // Clear the button maps since we're refreshing all references
  controller.unitButtons.clear()
  controller.buildingButtons.clear()

  controller.setupUnitButtons()
  controller.setupBuildingButtons()
  subscribePerks(() => {
    const owner = gameState.humanPlayer || 'player1'
    if (advancedBuildingTypes.some(type => hasBuildingBlueprint(type, owner) !== gameState.availableBuildingTypes.has(type))) {
      controller.syncTechTreeWithBuildings()
    }
  })

  // Initial update of button states when setting up
  controller.updateVehicleButtonStates()
  controller.updateBuildingButtonStates()
  controller.updateMobileCategoryToggle()
  updateMobileLandscapeBuildingLabels(controller)
  attachMobileLandscapeLabelSync(controller)

  // Load images for already unlocked buildings/units
  controller.syncTechTreeWithBuildings()
  loadImagesForAvailableTypes(controller)

  document.body.classList.remove('production-buttons-loading')
  controller.isSetup = true
}

export function setupUnitButtons(controller) {
  initUnitDragPreview()
  const unitButtons = document.querySelectorAll('.production-button[data-unit-type]')

  unitButtons.forEach(button => {
    const unitType = button.getAttribute('data-unit-type')
    controller.unitButtons.set(unitType, button)
    if (Number.isFinite(unitCosts[unitType])) button.dataset.productionCost = String(unitCosts[unitType])
    setupProductionHoverCard(button, { kind: 'unit', type: unitType }, gameState, productionQueue)

    // Check if this unit is already unlocked and make it visible
    if (gameState.availableUnitTypes.has(unitType)) {
      button.classList.add('unlocked')
    }

    if (gameState.newUnitTypes.has(unitType)) {
      const label = button.querySelector('.new-label')
      if (label) label.style.display = 'block'
    }

    const handleActivation = (event) => {
      if (controller.suppressNextClick) {
        controller.suppressNextClick = false
        return
      }

      const unitType = button.getAttribute('data-unit-type')

      // BUG-0711b674aee74c5fa5ec0b35e17237d6: either half queues the first item of an empty stack.
      const isUpperHalf = controller.getUnitProductionCount(button) === 0 || controller.isUpperHalfClick(event, button)
      controller.showStackDirectionIndicator(button, isUpperHalf ? 'increase' : 'decrease')

      if (!isUpperHalf) {
        const lane = productionQueue.getUnitLane(unitType)
        if (!lane.setStackPaused(button, false, true)) controller.removeQueuedUnit(button)
        return
      }

      if (productionQueue.getUnitLane(unitType).setStackPaused(button, false, false)) return

      if (gameState.mapEditMode) {
        applyProductionBrush('unit', unitType)
        return
      }

      // Prevent action if game is paused or button is disabled
      if (gameState.gamePaused || button.classList.contains('disabled')) {
        // Optionally show a notification if disabled
        if (button.classList.contains('disabled')) {
          showNotification('Cannot produce unit: Required building missing.')
        }
        return
      }
      unitCosts[unitType] || 0 // Cost is used for validation but not directly referenced

      // Check requirements for the unit type
      let requirementsMet = true
      let requirementText = ''

      if (unitType === 'fireEngine') {
        requirementsMet = gameState.buildings.some(b => b.type === 'fireDepartment' && b.owner === gameState.humanPlayer && b.health > 0)
        requirementText = 'Requires Fire Department'
      } else if (unitType === 'tankerTruck') {
        const hasVehicleFactory = gameState.buildings.some(b => b.type === 'vehicleFactory' && b.owner === gameState.humanPlayer)
        const hasGasStation = gameState.buildings.some(b => b.type === 'gasStation' && b.owner === gameState.humanPlayer)
        if (!hasVehicleFactory || !hasGasStation) {
          requirementsMet = false
          requirementText = 'Requires Vehicle Factory & Gas Station'
        }
      } else if (unitType === 'howitzer') {
        const hasVehicleFactory = gameState.buildings.some(b => b.type === 'vehicleFactory' && b.owner === gameState.humanPlayer)
        const hasRadar = gameState.buildings.some(b => b.type === 'radarStation' && b.owner === gameState.humanPlayer)
        if (!hasVehicleFactory || !hasRadar) {
          requirementsMet = false
          requirementText = 'Requires Vehicle Factory & Radar Station'
        }
      } else if (AIRCRAFT_TYPES.includes(unitType)) {
        requirementsMet = Boolean(findAircraftProducer(gameState.buildings, unitType, gameState.humanPlayer))
        requirementText = aircraftProductionRequirement(unitType)
      } else if (['destroyer', 'hovercraft', 'vehicleFerry', 'aircraftCarrier', 'navalMineLayer', 'battleship', 'submarine'].includes(unitType)) {
        const hasShipyard = gameState.buildings.some(b => b.type === 'shipyard' && b.owner === gameState.humanPlayer)
        if (!hasShipyard) {
          requirementsMet = false
          requirementText = 'Requires Shipyard'
        }
      } else if (unitType === 'supplyShip') {
        const hasShipyard = gameState.buildings.some(b => b.type === 'shipyard' && b.owner === gameState.humanPlayer)
        const hasSupplyBuilding = gameState.buildings.some(b => ['gasStation', 'hospital', 'ammunitionFactory', 'vehicleWorkshop'].includes(b.type) && b.owner === gameState.humanPlayer)
        if (!hasShipyard || !hasSupplyBuilding) {
          requirementsMet = false
          requirementText = 'Requires Shipyard and a supply building'
        }
      } else if (unitType === 'ammunitionTruck') {
        const hasVehicleFactory = gameState.buildings.some(b => b.type === 'vehicleFactory' && b.owner === gameState.humanPlayer)
        const hasAmmunitionFactory = gameState.buildings.some(b => b.type === 'ammunitionFactory' && b.owner === gameState.humanPlayer)
        if (!hasVehicleFactory || !hasAmmunitionFactory) {
          requirementsMet = false
          requirementText = 'Requires Vehicle Factory & Ammunition Factory'
        }
      } else if (controller.vehicleUnitTypes.includes(unitType)) {
        const hasVehicleFactory = gameState.buildings.some(b => b.type === 'vehicleFactory' && b.owner === gameState.humanPlayer)
        if (!hasVehicleFactory) {
          requirementsMet = false
          requirementText = 'Requires Vehicle Factory'
        }
      } else if (unitType === 'harvester') {
        const hasVehicleFactory = gameState.buildings.some(b => b.type === 'vehicleFactory' && b.owner === gameState.humanPlayer)
        const hasRefinery = gameState.buildings.some(b => b.type === 'oreRefinery' && b.owner === gameState.humanPlayer)
        if (!hasVehicleFactory || !hasRefinery) {
          requirementsMet = false
          requirementText = 'Requires Vehicle Factory & Ore Refinery'
        }
      }

      // If requirements are not met, disable the button and show tooltip
      if (!requirementsMet) {
        showNotification(`Cannot produce ${unitType}: ${requirementText}.`)
        button.classList.add('disabled')
        button.dataset.requirement = requirementText
        return // Stop processing
      }

      // Re-enable button if requirements were previously unmet but now are met
      button.classList.remove('disabled')
      button.dataset.requirement = '' // Clear requirement tooltip

      if (gameState.newUnitTypes.has(unitType)) {
        gameState.newUnitTypes.delete(unitType)
        const label = button.querySelector('.new-label')
        if (label) label.style.display = 'none'
      }

      // Always allow queuing
      productionQueue.addItem(unitType, button, false)
    }
    button.addEventListener('click', handleActivation)
    button.addEventListener('production-button-activate', handleActivation)

    button.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      // Prevent action if game is paused
      if (gameState.gamePaused) return

      const unitLane = productionQueue.getUnitLane(unitType)

      if (unitLane.unitItems.some(item => item.button === button && item.stackPaused)) {
        unitLane.removeQueuedUnitByButton(button)
        return
      }

      // Check if this button has the current production in its factory lane
      if (unitLane.currentUnit && unitLane.currentUnit.button === button) {
        if (!unitLane.pausedUnit) {
          // First right-click pauses
          unitLane.togglePauseUnit()
        } else {
          // Second right-click cancels
          unitLane.cancelUnitProduction()
        }
      } else {
        // Find the last queued item of this type
        // Allow canceling ALL queued items, including currently producing ones
        for (let i = unitLane.unitItems.length - 1; i >= 0; i--) {
          if (unitLane.unitItems[i].button === button) {
            // If we're canceling the currently producing unit, cancel it properly
            if (i === 0 && unitLane.currentUnit && unitLane.currentUnit.button === button) {
              unitLane.cancelUnitProduction()
              break
            } else {
              // Remove queued unit (no money refund for queued items)
              unitLane.tryResumeProduction()
              unitLane.unitItems.splice(i, 1)

              const remainingCount = unitLane.unitItems.filter(
                item => item.button === button
              ).length

              productionQueue.updateBatchCounter(button, remainingCount)
              break
            }
          }
        }
      }
    })

    // Shift + mouse wheel to adjust queued amount
    button.addEventListener('wheel', (e) => {
      handleProductionStackWheel(e, {
        increase: () => {
          if (!gameState.gamePaused && !button.classList.contains('disabled')) {
            const unitType = button.getAttribute('data-unit-type')
            productionQueue.addItem(unitType, button, false)
          }
        },
        decrease: () => controller.removeQueuedUnit(button)
      })
    }, { passive: false })

    // Drag and drop rally point placement
    button.setAttribute('draggable', 'true')

    const img = button.querySelector('img')
    if (img) {
      img.setAttribute('draggable', 'false')
      img.addEventListener('dragstart', e => {
        e.preventDefault()
        return false
      })
    }

    button.addEventListener('dragstart', (e) => {
      if (isReplayModeActive() || gameState.gamePaused || button.classList.contains('disabled')) {
        e.preventDefault()
        return false
      }
      gameState.draggedUnitType = unitType
      gameState.draggedUnitButton = button

      const dragImage = document.createElement('div')
      dragImage.style.width = '1px'
      dragImage.style.height = '1px'
      dragImage.style.backgroundColor = 'transparent'
      dragImage.style.position = 'absolute'
      dragImage.style.top = '-1000px'
      document.body.appendChild(dragImage)

      try {
        e.dataTransfer.setDragImage(dragImage, 0, 0)
      } catch (err) {
        window.logger.warn('Could not set custom drag image:', err)
      }

      setTimeout(() => {
        if (dragImage.parentNode) {
          document.body.removeChild(dragImage)
        }
      }, 10)
    })

    button.addEventListener('dragend', () => {
      gameState.draggedUnitType = null
      gameState.draggedUnitButton = null
    })

    controller.attachMobileDragHandlers(button, { kind: 'unit', type: unitType })
    attachProductionTooltipHandlers(button, { kind: 'unit', type: unitType }, controller)
  })
}

export function setupBuildingButtons(controller) {
  const buildingButtons = document.querySelectorAll('.production-button[data-building-type]')

  buildingButtons.forEach(button => {
    const buildingType = button.getAttribute('data-building-type')
    controller.buildingButtons.set(buildingType, button)
    if (Number.isFinite(buildingCosts[buildingType])) button.dataset.productionCost = String(buildingCosts[buildingType])
    setupProductionHoverCard(button, { kind: 'building', type: buildingType }, gameState, productionQueue)

    // Check if this building is already unlocked and make it visible
    if (gameState.availableBuildingTypes.has(buildingType)) {
      button.classList.add('unlocked')
    }

    if (gameState.newBuildingTypes.has(buildingType)) {
      const label = button.querySelector('.new-label')
      if (label) label.style.display = 'block'
    }

    // Track double-click timing
    let lastClickTime = 0
    const DOUBLE_CLICK_THRESHOLD = 500 // 500ms for double-click

    // Drag and drop support
    button.setAttribute('draggable', 'true')

    // Disable dragging on the image inside the button to prevent it from interfering
    const img = button.querySelector('img')
    if (img) {
      img.setAttribute('draggable', 'false')
      // Also prevent default drag behavior on the image
      img.addEventListener('dragstart', (e) => {
        e.preventDefault()
        return false
      })
    }

    button.addEventListener('dragstart', (e) => {
      if (isReplayModeActive() || gameState.gamePaused || button.classList.contains('disabled')) {
        e.preventDefault()
        return false
      }
      // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
      // civilian orbital payloads complete as abstract owned purchases and are
      // never placed on the map, so they cannot start a drag placement.
      if (isCivilianOrbitalPayloadType(buildingType)) {
        e.preventDefault()
        return false
      }
      gameState.draggedBuildingType = buildingType
      gameState.draggedBuildingButton = button
      // Prime chain building only from the modifier carried by this drag
      // gesture. A stale global Shift flag (missed keyup after focus loss)
      // must never arm chain building on its own.
      gameState.chainBuildPrimed = Boolean(e.shiftKey)

      // Method 1: Try using a transparent 1x1 pixel div
      const dragImage = document.createElement('div')
      dragImage.style.width = '1px'
      dragImage.style.height = '1px'
      dragImage.style.backgroundColor = 'transparent'
      dragImage.style.position = 'absolute'
      dragImage.style.top = '-1000px'
      document.body.appendChild(dragImage)

      try {
        e.dataTransfer.setDragImage(dragImage, 0, 0)
      } catch (err) {
        window.logger.warn('Could not set custom drag image:', err)
      }

      // Clean up the temporary element after a brief delay
      setTimeout(() => {
        if (dragImage.parentNode) {
          document.body.removeChild(dragImage)
        }
      }, 10)
    })
    button.addEventListener('dragend', () => {
      gameState.draggedBuildingType = null
      gameState.draggedBuildingButton = null
      gameState.chainBuildPrimed = false
      gameState.buildingPlacementMode = false
      gameState.currentBuildingType = null
    })

    controller.attachMobileDragHandlers(button, { kind: 'building', type: buildingType })
    attachProductionTooltipHandlers(button, { kind: 'building', type: buildingType }, controller)

    const handleActivation = (event) => {
      if (controller.suppressNextClick) {
        controller.suppressNextClick = false
        return
      }

      const buildingType = button.getAttribute('data-building-type')
      const orbitalView = isCivilianOrbitalPayloadType(buildingType) && readDedicatedOrbitalView(gameState)
      if (orbitalView) {
        const increase = countDedicatedOrbitalOrders(orbitalView, buildingType) === 0 || controller.isUpperHalfClick(event, button)
        controller.showStackDirectionIndicator(button, increase ? 'increase' : 'decrease')
        requestDedicatedOrbitalOrder(gameState, buildingType, increase ? 'increase' : 'decrease', button.classList.contains('disabled'))
        return
      }
      const currentTime = performance.now()
      const hasExistingStack = controller.getBuildingProductionCount(button) > 0 ||
        button.classList.contains('ready-for-placement')
      let isUpperHalf = controller.isUpperHalfClick(event, button)

      if (!hasExistingStack) {
        isUpperHalf = true
      }

      controller.showStackDirectionIndicator(button, isUpperHalf ? 'increase' : 'decrease')

      if (!isUpperHalf) {
        if (!productionQueue.setStackPaused(button, true, true)) controller.removeQueuedBuilding(button)
        return
      }

      if (productionQueue.setStackPaused(button, true, false)) return

      if (gameState.mapEditMode) {
        // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
        // the map editor places real structures only; civilian orbital payloads
        // stay abstract and cannot become editor brush buildings.
        if (isCivilianOrbitalPayloadType(buildingType)) {
          showNotification('Orbital payloads are not map structures.')
          return
        }
        applyProductionBrush('building', buildingType)
        return
      }

      // Prevent action if game is paused or button is disabled
      if (gameState.gamePaused || button.classList.contains('disabled')) {
        if (button.classList.contains('disabled')) {
          showNotification('Cannot construct building: ' + (button.dataset.requirement || 'Prerequisite missing.'))
        }
        return
      }

      // Handle ready-for-placement buildings
      if (button.classList.contains('ready-for-placement')) {
        // Check if this is a double-click
        const timeSinceLastClick = currentTime - lastClickTime
        lastClickTime = currentTime

        if (timeSinceLastClick <= DOUBLE_CLICK_THRESHOLD && !Number.isFinite(buildingData[buildingType]?.limit)) {
          // Double-click: Queue another building of the same type (stacking)
          if (gameState.newBuildingTypes.has(buildingType)) {
            gameState.newBuildingTypes.delete(buildingType)
            const label = button.querySelector('.new-label')
            if (label) label.style.display = 'none'
          }
          productionQueue.addItem(buildingType, button, true)
          showNotification(`Queued another ${buildingData[buildingType].displayName}`)
        } else {
          // Single click: Enable placement mode
          if (productionQueue.enableBuildingPlacementMode(buildingType, button)) {
            // Placement mode enabled successfully
          } else {
            window.logger.warn('Failed to enable placement mode for building:', buildingType)
          }
        }
        return
      }

      // A ready building can wait at the cursor while other builds are queued.
      // Keep the existing protection for unfinished blueprint/drag placement.
      if (gameState.buildingPlacementMode && !productionQueue.completedBuildings.some(
        item => item.type === gameState.currentBuildingType
      )) {
        return
      }

      buildingCosts[buildingType] || 0 // Cost is used by productionQueue internally

      // Always allow queuing
      if (gameState.newBuildingTypes.has(buildingType)) {
        gameState.newBuildingTypes.delete(buildingType)
        const label = button.querySelector('.new-label')
        if (label) label.style.display = 'none'
      }

      productionQueue.addItem(buildingType, button, true)
      observePilotQueueResult(gameState, event, buildingType, button, productionQueue.buildingItems)
      lastClickTime = currentTime
    }
    button.addEventListener('click', handleActivation)
    button.addEventListener('production-button-activate', handleActivation)

    button.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      if (isCivilianOrbitalPayloadType(buildingType) && readDedicatedOrbitalView(gameState)) {
        requestDedicatedOrbitalOrder(gameState, buildingType, 'decrease')
        return
      }

      if (productionQueue.buildingItems.some(item => item.button === button && item.stackPaused)) {
        productionQueue.removeQueuedBuildingByButton(button)
        return
      }

      // If this is a ready-for-placement building, handle cancellation properly
      if (button.classList.contains('ready-for-placement')) {
        // Clear any lingering pause states that might interfere
        if (productionQueue.currentBuilding === null) {
          productionQueue.pausedBuilding = false
        }

        // Check if there are stacked buildings in queue
        const stackedCount = productionQueue.buildingItems.filter(item => item.button === button).length

        if (stackedCount > 0) {
          // If there are stacked buildings, cancel the last one from the queue
          // Allow canceling ALL stacked buildings, including currently producing ones
          for (let i = productionQueue.buildingItems.length - 1; i >= 0; i--) {
            const queued = productionQueue.buildingItems[i]
            if (queued.button === button) {
              // If we're canceling the currently producing building, cancel it properly
              if (i === 0 && productionQueue.currentBuilding && productionQueue.currentBuilding.button === button) {
                productionQueue.cancelBuildingProduction()
                showNotification('Cancelled building construction')
                break
              } else {
                // Remove queued building (no money refund for stacked buildings)
                productionQueue.tryResumeProduction()
                failCompletionReceipt(productionQueue.buildingItems[i]?.completionReceiptId)
                productionQueue.buildingItems.splice(i, 1)
                productionQueue.removeBlueprint(queued)

                const remainingCount = productionQueue.buildingItems.filter(
                  item => item.button === button
                ).length

                productionQueue.updateBatchCounter(button, remainingCount)
                showNotification('Cancelled stacked building construction')
                break
              }
            }
          }
        } else {
          // No stacked buildings, cancel the ready-for-placement building
          const buildingType = button.getAttribute('data-building-type')
          productionQueue.cancelReadyBuilding(buildingType, button)
        }
        return
      }

      // Check if this button has the current production
      if (productionQueue.currentBuilding && productionQueue.currentBuilding.button === button) {
        if (!productionQueue.pausedBuilding) {
          // First right-click pauses
          productionQueue.togglePauseBuilding()
        } else {
          // Second right-click cancels
          productionQueue.cancelBuildingProduction()
        }
      } else {
        // Find the last queued item of this type
        // Allow canceling ALL queued items, including currently producing ones
        for (let i = productionQueue.buildingItems.length - 1; i >= 0; i--) {
          const queued = productionQueue.buildingItems[i]
          if (queued.button === button) {
            // If we're canceling the currently producing building, cancel it properly
            if (i === 0 && productionQueue.currentBuilding && productionQueue.currentBuilding.button === button) {
              productionQueue.cancelBuildingProduction()
              break
            } else {
              // Remove queued building (no money refund for queued items)
              productionQueue.tryResumeProduction()
              failCompletionReceipt(productionQueue.buildingItems[i]?.completionReceiptId)
              productionQueue.buildingItems.splice(i, 1)
              productionQueue.removeBlueprint(queued)

              const remainingCount = productionQueue.buildingItems.filter(
                item => item.button === button
              ).length + (productionQueue.currentBuilding && productionQueue.currentBuilding.button === button ? 1 : 0)

              productionQueue.updateBatchCounter(button, remainingCount)
              break
            }
          }
        }
      }
    })

    // Shift + mouse wheel to adjust queued amount for buildings
    button.addEventListener('wheel', (e) => {
      if (isCivilianOrbitalPayloadType(buildingType) && readDedicatedOrbitalView(gameState)) {
        handleProductionStackWheel(e, {
          increase: () => requestDedicatedOrbitalOrder(gameState, buildingType, 'increase', button.classList.contains('disabled')),
          decrease: () => requestDedicatedOrbitalOrder(gameState, buildingType, 'cancel')
        })
        return
      }
      handleProductionStackWheel(e, {
        increase: () => {
          if (!gameState.gamePaused && !button.classList.contains('disabled')) {
            productionQueue.addItem(buildingType, button, true)
          }
        },
        decrease: () => {
          // Allow canceling ALL blue bubbles, including currently producing ones
          for (let i = productionQueue.buildingItems.length - 1; i >= 0; i--) {
            const queued = productionQueue.buildingItems[i]
            if (queued.button === button) {
              // If we're canceling the currently producing building, cancel it properly
              if (i === 0 && productionQueue.currentBuilding && productionQueue.currentBuilding.button === button) {
                productionQueue.cancelBuildingProduction()
                break
              } else {
                // Remove queued building (no money refund for queued items)
                productionQueue.tryResumeProduction()
                failCompletionReceipt(productionQueue.buildingItems[i]?.completionReceiptId)
                productionQueue.buildingItems.splice(i, 1)
                productionQueue.removeBlueprint(queued)

                const remainingCount = productionQueue.buildingItems.filter(
                  item => item.button === button
                ).length + (productionQueue.currentBuilding && productionQueue.currentBuilding.button === button ? 1 : 0)

                productionQueue.updateBatchCounter(button, remainingCount)
                break
              }
            }
          }
        }
      })
    }, { passive: false })
  })
}
