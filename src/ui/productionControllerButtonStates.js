import { AIRCRAFT_TYPES, aircraftProductionRequirement, findAircraftProducer } from '../production/aircraftProduction.js'
import { getAdvancedBuildingRequirement, hasBuildingBlueprint } from '../production/advancedBuildingAccess.js'
import { hasResearchCenterPrerequisites } from '../production/researchCenterRequirements.js'
import { gameState } from '../gameState.js'
import { readDedicatedOrbitalView } from '../game/orbitalOrderView.js'
import { syncDedicatedOrbitalButtons } from './orbitalOrderControls.js'
import { getMissingBuildingRequirements } from '../production/buildingRequirements.js'
import { buildingData } from '../data/buildingData.js'
import { productionQueue } from '../productionQueue.js'
import { describeCivilianReceiverCapacity, getCivilianReceiverCapacity } from '../game/civilianReceiver.js'
import {
  CIVILIAN_ORBITAL_PAYLOAD_TYPES,
  describeCivilianOrbitalHoldings,
  getCivilianOrbitalBuildBlock,
  isCivilianOrbitalPayloadType,
  quoteNextCivilianOrbitalPrice
} from '../game/civilianOrbitalPayloads.js'

// FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405) / FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406):
// civilian orbital buttons show the live volume price and their abstract,
// display-only owned count. Pure UI refresh from existing state on the
// event-driven button-state path; no gameplay data and no per-frame work.
function updateCivilianOrbitalButtonDisplays(controller) {
  if (readDedicatedOrbitalView(gameState)) { syncDedicatedOrbitalButtons(controller, gameState, true); return }
  for (const type of CIVILIAN_ORBITAL_PAYLOAD_TYPES) {
    const button = controller?.buildingButtons?.get(type)
    if (!button) continue
    const price = quoteNextCivilianOrbitalPrice(gameState, type, productionQueue.buildingItems, productionQueue.currentBuilding)
    if (!Number.isFinite(price)) continue
    const costElement = button.querySelector('.building-cost')
    if (costElement) costElement.textContent = `$${price}`
    const powerElement = button.querySelector('.building-power')
    if (powerElement) powerElement.textContent = describeCivilianOrbitalHoldings(type, gameState)
    button.dataset.productionCost = String(price)
  }
}

export function updateVehicleButtonStates(controller) {
  // In edit mode, enable all units regardless of tech tree
  if (gameState.mapEditMode) {
    const unitButtons = document.querySelectorAll('.production-button[data-unit-type]')
    unitButtons.forEach(button => {
      button.classList.remove('disabled')
      button.dataset.requirement = ''
      button.style.display = ''
    })
    return
  }

  const hasVehicleFactory = gameState.buildings.some(
    b => b.type === 'vehicleFactory' && b.owner === gameState.humanPlayer && b.health > 0
  )
  const hasRefinery = gameState.buildings.some(
    b => b.type === 'oreRefinery' && b.owner === gameState.humanPlayer && b.health > 0
  )
  const hasGasStation = gameState.buildings.some(
    b => b.type === 'gasStation' && b.owner === gameState.humanPlayer && b.health > 0
  )
  const hasWorkshop = gameState.buildings.some(
    b => b.type === 'vehicleWorkshop' && b.owner === gameState.humanPlayer && b.health > 0
  )
  const hasHospital = gameState.buildings.some(
    b => b.type === 'hospital' && b.owner === gameState.humanPlayer && b.health > 0
  )
  const hasRadar = gameState.buildings.some(
    b => b.type === 'radarStation' && b.owner === gameState.humanPlayer && b.health > 0
  )
  const unitButtons = document.querySelectorAll('.production-button[data-unit-type]')
  const hasShipyard = gameState.buildings.some(
    b => b.type === 'shipyard' && b.owner === gameState.humanPlayer && b.health > 0
  )
  const hasAmmunitionFactory = gameState.buildings.some(
    b => b.type === 'ammunitionFactory' && b.owner === gameState.humanPlayer && b.health > 0
  )

  unitButtons.forEach(button => {
    const unitType = button.getAttribute('data-unit-type')

    if (unitType === 'fireEngine') {
      const ready = hasVehicleFactory && gameState.buildings.some(b => b.type === 'fireDepartment' && b.owner === gameState.humanPlayer && b.health > 0)
      button.classList.toggle('disabled', !ready)
      button.dataset.requirement = ready ? '' : 'Requires Vehicle Factory & Fire Department'
    } else if (unitType === 'tankerTruck') {
      if (hasVehicleFactory && hasGasStation) {
        button.classList.remove('disabled')
        button.dataset.requirement = ''
      } else {
        button.classList.add('disabled')
        button.dataset.requirement = 'Requires Vehicle Factory & Gas Station'
      }
    } else if (unitType === 'recoveryTank') {
      if (hasVehicleFactory && hasWorkshop) {
        button.classList.remove('disabled')
        button.dataset.requirement = ''
      } else {
        button.classList.add('disabled')
        button.dataset.requirement = 'Requires Vehicle Factory & Workshop'
      }
    } else if (unitType === 'ammunitionTruck') {
      if (hasVehicleFactory && hasAmmunitionFactory) {
        button.classList.remove('disabled')
        button.dataset.requirement = ''
      } else {
        button.classList.add('disabled')
        button.dataset.requirement = 'Requires Vehicle Factory & Ammunition Factory'
      }
    } else if (unitType === 'howitzer') {
      if (hasVehicleFactory && hasRadar) {
        button.classList.remove('disabled')
        button.dataset.requirement = ''
      } else {
        button.classList.add('disabled')
        button.dataset.requirement = 'Requires Vehicle Factory & Radar Station'
      }
    } else if (unitType === 'ambulance') {
      if (hasVehicleFactory && hasHospital) {
        button.classList.remove('disabled')
        button.dataset.requirement = ''
      } else {
        button.classList.add('disabled')
        button.dataset.requirement = 'Requires Vehicle Factory & Hospital'
      }
    } else if (AIRCRAFT_TYPES.includes(unitType)) {
      const hasAircraftProduction = Boolean(findAircraftProducer(gameState.buildings, unitType, gameState.humanPlayer))
      button.classList.toggle('disabled', !hasAircraftProduction)
      button.dataset.requirement = hasAircraftProduction ? '' : aircraftProductionRequirement(unitType)
    } else if (controller.navalUnitTypes.includes(unitType) && unitType !== 'supplyShip') {
      if (hasShipyard) {
        button.classList.remove('disabled')
        button.dataset.requirement = ''
      } else {
        button.classList.add('disabled')
        button.dataset.requirement = 'Requires Shipyard'
      }
    } else if (unitType === 'supplyShip') {
      const hasSupplyBuilding = hasGasStation || hasHospital || hasAmmunitionFactory || hasWorkshop
      if (hasShipyard && hasSupplyBuilding) {
        button.classList.remove('disabled')
        button.dataset.requirement = ''
      } else {
        button.classList.add('disabled')
        button.dataset.requirement = 'Requires Shipyard and Gas Station, Hospital, Ammunition Factory, or Workshop'
      }
    } else if (unitType === 'mineLayer') {
      if (hasVehicleFactory && hasWorkshop && hasAmmunitionFactory) {
        button.classList.remove('disabled')
        button.dataset.requirement = ''
      } else {
        button.classList.add('disabled')
        button.dataset.requirement = 'Requires Vehicle Factory, Workshop & Ammunition Factory'
      }
    } else if (unitType === 'mineSweeper') {
      if (hasVehicleFactory && hasWorkshop) {
        button.classList.remove('disabled')
        button.dataset.requirement = ''
      } else {
        button.classList.add('disabled')
        button.dataset.requirement = 'Requires Vehicle Factory & Workshop'
      }
    } else if (controller.vehicleUnitTypes.includes(unitType)) {
      if (hasVehicleFactory) {
        button.classList.remove('disabled')
        button.dataset.requirement = '' // Clear tooltip
      } else {
        button.classList.add('disabled')
        button.dataset.requirement = 'Requires Vehicle Factory' // Add tooltip
      }
    } else if (unitType === 'harvester') {
      if (hasVehicleFactory && hasRefinery) {
        button.classList.remove('disabled')
        button.dataset.requirement = '' // Clear tooltip
      } else {
        button.classList.add('disabled')
        button.dataset.requirement = 'Requires Vehicle Factory & Ore Refinery' // Add tooltip
      }
    }
  })
}

export function updateBuildingButtonStates(controller) {
  // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
  // keep the civilian volume price and owned display fresh (also in edit mode).
  updateCivilianOrbitalButtonDisplays(controller)
  const receiverCard = controller?.buildingButtons?.get('civilianReceiverStation')
  const receiverPower = receiverCard?.querySelector('.building-power')
  if (receiverPower) receiverPower.textContent = describeCivilianReceiverCapacity(gameState)
  const receiverCapacity = receiverCard?.querySelector('.civilian-receiver-capacity')
  if (receiverCapacity) {
    const { available, installed, online } = getCivilianReceiverCapacity(gameState)
    receiverCapacity.textContent = `${available}/${installed} u`
    receiverCapacity.dataset.online = String(online)
    receiverCapacity.setAttribute('aria-label', describeCivilianReceiverCapacity(gameState))
  }
  // In edit mode, enable all buildings regardless of tech tree
  if (gameState.mapEditMode) {
    const buildingButtons = document.querySelectorAll('.production-button[data-building-type]')
    buildingButtons.forEach(button => {
      button.classList.remove('disabled')
      button.dataset.requirement = ''
      button.style.display = ''
    })
    return
  }

  const playerBuildings = (gameState.buildings || []).filter(
    b => b.owner === gameState.humanPlayer && b.health > 0
  )

  const receiverButton = controller?.buildingButtons?.get('civilianReceiverStation')
  if (receiverButton) receiverButton.dataset.receiverDetails = String(playerBuildings.some(b => b.type === 'civilianReceiverStation'))

  const ownedTypes = new Set(playerBuildings.map(building => building.type))

  const buildingButtons = document.querySelectorAll('.production-button[data-building-type]')

  buildingButtons.forEach(button => {
    const type = button.getAttribute('data-building-type')
    const shouldForceVisible =
      button.classList.contains('ready-for-placement') ||
      controller.getBuildingProductionCount(button) > 0

    const blueprintOwned = hasBuildingBlueprint(type, gameState.humanPlayer)
    // Guest building and perk snapshots can arrive before the old sidebar's
    // event-driven available-types cache is rebuilt. For the dedicated owner
    // lane, reconstruct only those four proven unlocked blueprints. Ordinary
    // operational requirements below and host admission are still mandatory.
    if (blueprintOwned && isCivilianOrbitalPayloadType(type) && readDedicatedOrbitalView(gameState) &&
      !gameState.availableBuildingTypes.has(type)) controller.forceUnlockBuildingType(type)
    if (!blueprintOwned || !gameState.availableBuildingTypes.has(type)) {
      button.classList.add('disabled')
      button.style.display = 'none'
      return
    }

    const advancedRequirement = getAdvancedBuildingRequirement(type, playerBuildings, gameState.humanPlayer)
    // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
    // explicitly gate the civilian entries in sessions that cannot own their
    // counts instead of silently diverging.
    const civilianBlock = isCivilianOrbitalPayloadType(type) && !readDedicatedOrbitalView(gameState) ? getCivilianOrbitalBuildBlock(gameState) : null
    const req = getMissingBuildingRequirements(type, ownedTypes)
    if (type === 'technologyResearchCenter' && !hasResearchCenterPrerequisites(playerBuildings, gameState.humanPlayer) && req.length === 0) {
      req.push('operational Radar Station and Command Center')
    }
    const limit = buildingData[type]?.limit
    const count = playerBuildings.filter(building => building.type === type).length + controller.getBuildingProductionCount(button)
    if (Number.isFinite(limit) && count >= limit) {
      button.classList.add('disabled')
      button.dataset.requirement = `Limit ${limit} per player`
      button.title = button.dataset.requirement
      button.style.display = ''
      return
    }

    if (req.length > 0 || advancedRequirement || civilianBlock) {
      button.classList.add('disabled')
      const requirementText = advancedRequirement || civilianBlock || 'Requires ' + req.join(' & ')
      button.dataset.requirement = requirementText
      if (!shouldForceVisible && !buildingData[type]?.researchPerk) {
        button.style.display = 'none'
      } else {
        button.style.display = ''
      }
    } else {
      button.classList.remove('disabled')
      button.dataset.requirement = ''
      button.style.display = ''
    }
  })
}
