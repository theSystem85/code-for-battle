import { canDispatchFireEngine, getFireServiceTarget, findFireServiceDestination } from './fireEngineService.js'
import { tryDirectQuadcopterRecovery } from './quadRecoveryClick.js'
import { isQuadcopterType } from '../production/aircraftProductionRules.js'
import { findPathForOwner } from '../units.js'
import { needsAmmo as targetNeedsAmmo } from '../utils/ammunition.js'
import { applyMapAction } from '../ui/mapActions/mapActionCommands.js'
import { dispatchMapAction } from '../ui/mapActions/mapActionDispatch.js'
import { broadcastGameCommand } from '../network/commandBroadcast.js'
import { COMMAND_TYPES } from '../network/commandTypes.js'
import { canSupplyShipServe } from '../game/shipyardServiceLogic.js'
import { unitContainsPoint } from './unitHitTest.js'
import { queueDefenseBuildingTarget } from './unitCommands/defenceCommands.js'
import { TILE_SIZE } from '../config.js'
import { gameState } from '../gameState.js'
import { markWaypointsAdded } from '../game/waypointSounds.js'
import { findWreckAtTile } from '../game/unitWreckManager.js'
import { playSound } from '../sound.js'
import { findEnemyTarget } from './mouseHelpers.js'
import { isForceAttackModifierActive } from '../utils/inputUtils.js'
import { appendMoveWaypoint } from '../game/moveWaypoints.js'
import { isLocalPartyAutomationLocked } from '../network/multiplayerStore.js'
import { createReplayEntityReference, createReplayUnitReferences, isReplayInteractionLocked, recordReplayCommand } from '../replaySystem.js'
import {
  commandCarrierStrike,
  requestWaterMineAction,
  tryHandleFleetCommand
} from '../game/navalFleetSystem.js'
import { unitsBasedAtSelectedAirstrips } from '../game/airWingOrders.js'
import { canUnitTargetEntity } from '../game/unitCombat/combatHelpers.js'
import { FLARE_TANK_TYPE } from '../game/oilTrails.js'
import { showNotification } from '../ui/notifications.js'

const DEFENSIVE_BUILDING_TYPES = new Set(['turretGunV1', 'turretGunV2', 'turretGunV3', 'rocketTurret', 'teslaCoil', 'artilleryTurret'])
const AIRSTRIP_SUPPLY_UNIT_TYPES = new Set(['ambulance', 'tankerTruck', 'ammunitionTruck', 'recoveryTank'])
const NAVAL_TRANSPORT_TYPES = new Set(['hovercraft', 'vehicleFerry'])

function recordHumanUnitCommand(unitIds, command) {
  const unitRefs = createReplayUnitReferences(unitIds)
  recordReplayCommand({
    type: 'unit_command',
    owner: gameState.humanPlayer,
    unitIds,
    ...(unitRefs.length > 0 ? { unitRefs } : {}),
    ...command
  }, { source: 'human' })
}

function getBattleshipTurretSelections(units) {
  return Object.fromEntries((units || [])
    .filter(unit => unit.type === 'battleship')
    .map(unit => [unit.id, unit.selectedTurret || null]))
}


function findForcedAttackTargetForBuilding(worldX, worldY, units, selectionManager, gameFactories = []) {
  let target = findEnemyTarget(worldX, worldY, gameFactories, units)
  if (target) {
    return target
  }

  if (gameState.buildings && gameState.buildings.length > 0) {
    for (const building of gameState.buildings) {
      if (!building || building.type === 'street' || building.health <= 0 || selectionManager.isHumanPlayerBuilding(building)) {
        continue
      }
      const buildingX = building.x * TILE_SIZE
      const buildingY = building.y * TILE_SIZE
      const buildingWidth = building.width * TILE_SIZE
      const buildingHeight = building.height * TILE_SIZE
      if (worldX >= buildingX && worldX < buildingX + buildingWidth && worldY >= buildingY && worldY < buildingY + buildingHeight) {
        target = building
        break
      }
    }
  }

  return target
}


export function handleForceAttackCommand(handler, worldX, worldY, units, selectedUnits, unitCommands, mapGrid, selectionManager) {
  const commandableUnits = selectedUnits.filter(u => selectionManager.isCommandableUnit(u))
  if (commandableUnits.length === 0) {
    return false
  }
  if (isReplayInteractionLocked() || isLocalPartyAutomationLocked()) {
    return false
  }
  const navalMineLayers = commandableUnits.filter(unit => unit.type === 'navalMineLayer')
  const waterMineTileX = Math.floor(worldX / TILE_SIZE)
  const waterMineTileY = Math.floor(worldY / TILE_SIZE)
  if (navalMineLayers.length && navalMineLayers.some(unit => requestWaterMineAction(unit, waterMineTileX, waterMineTileY, mapGrid))) {
    return true
  }
  selectionManager.clearWreckSelection()
  if (commandableUnits[0].type !== 'factory') {
    let forceAttackTarget = null
    const first = commandableUnits[0]

    if (first.isBuilding) {
      forceAttackTarget = findForcedAttackTargetForBuilding(worldX, worldY, units, selectionManager, handler.gameFactories || [])
    } else {
      if (gameState.buildings && gameState.buildings.length > 0) {
        for (const building of gameState.buildings) {
          if (building.type !== 'street' && selectionManager.isHumanPlayerBuilding(building)) {
            const buildingX = building.x * TILE_SIZE
            const buildingY = building.y * TILE_SIZE
            const buildingWidth = building.width * TILE_SIZE
            const buildingHeight = building.height * TILE_SIZE

            if (worldX >= buildingX &&
                worldX < buildingX + buildingWidth &&
                worldY >= buildingY &&
                worldY < buildingY + buildingHeight) {
              forceAttackTarget = building
              break
            }
          }
        }
      }

      if (!forceAttackTarget) {
        for (const unit of units) {
          if (selectionManager.isHumanPlayerUnit(unit) && !unit.selected) {
            if (unitContainsPoint(unit, worldX, worldY)) {
              forceAttackTarget = unit
              break
            }
          }
        }
      }
    }

    const targetTileX = Math.floor(worldX / TILE_SIZE)
    const targetTileY = Math.floor(worldY / TILE_SIZE)

    if (!forceAttackTarget) {
      const wreckTarget = findWreckAtTile(gameState, targetTileX, targetTileY)
      if (wreckTarget) {
        forceAttackTarget = wreckTarget
      }
    }

    if (!forceAttackTarget) {
      if (mapGrid[targetTileY]?.[targetTileX]?.building?.type === 'street') return false

      forceAttackTarget = {
        id: `ground_${targetTileX}_${targetTileY}_${Date.now()}`,
        type: 'groundTarget',
        x: worldX,
        y: worldY,
        tileX: targetTileX,
        tileY: targetTileY,
        health: 1,
        maxHealth: 1,
        isGroundTarget: true
      }
    }

    if (forceAttackTarget) {
      const carriers = commandableUnits.filter(unit => !unit.isBuilding && unit.type === 'aircraftCarrier')
      const airstripWing = unitsBasedAtSelectedAirstrips(selectedUnits, units)
      const directAttackers = commandableUnits.filter(unit => !unit.isBuilding && unit.type !== 'aircraftCarrier')
      const wingAttackers = airstripWing.filter(unit => !directAttackers.includes(unit))
      const hasAirstripOrder = airstripWing.length > 0
      if (first.isBuilding && !hasAirstripOrder && carriers.length === 0) {
        commandableUnits.forEach(b => {
          queueDefenseBuildingTarget(b, forceAttackTarget)
        })
        return true
      }
      commandableUnits.forEach(building => {
        if (building.isBuilding && DEFENSIVE_BUILDING_TYPES.has(building.type)) {
          queueDefenseBuildingTarget(building, forceAttackTarget)
        }
      })
      carriers.forEach(carrier => commandCarrierStrike(carrier, forceAttackTarget, units, false))
      const attackers = [...directAttackers, ...wingAttackers]
      if (attackers.length) {
        attackers.forEach(unit => {
          unit.forcedAttack = true
        })
        unitCommands.handleAttackCommand(attackers, forceAttackTarget, mapGrid, true)
      }
      if (attackers.length || carriers.length || hasAirstripOrder) {
        recordHumanUnitCommand([...attackers, ...carriers].map(unit => unit.id), {
          command: 'attack',
          targetRef: createReplayEntityReference(forceAttackTarget),
          forceAttack: true
        })
        return true
      }
    }
  }
  return false
}

function applyGuardTargets(commandableUnits, guardTargets) {
  if (!Array.isArray(guardTargets) || guardTargets.length === 0) {
    return false
  }

  const uniqueTargets = []
  const seen = new Set()
  guardTargets.forEach(target => {
    if (!target || target.health <= 0) return
    const key = target.id || `${target.x}_${target.y}`
    if (seen.has(key)) return
    seen.add(key)
    uniqueTargets.push(target)
  })

  if (uniqueTargets.length === 0) {
    return false
  }

  commandableUnits.forEach(u => {
    u.guardTargets = uniqueTargets.slice()
    u.guardTarget = u.guardTargets[0]
    u.guardOrderMode = null
    u.guardMode = true
    u.target = null
    u.moveTarget = null
  })
  return true
}

export function handleGuardCommand(_handler, worldX, worldY, units, selectedUnits, unitCommands, selectionManager, _mapGrid) {
  let guardTarget = null
  for (const unit of units) {
    if (selectionManager.isHumanPlayerUnit(unit) && !unit.selected) {
      if (unitContainsPoint(unit, worldX, worldY)) {
        guardTarget = unit
        break
      }
    }
  }

  return handleGuardTargetCommand(selectedUnits, guardTarget, selectionManager)
}

export function handleGuardTargetCommand(selectedUnits, guardTarget, selectionManager) {
  if (NAVAL_TRANSPORT_TYPES.has(guardTarget?.type) || guardTarget?.type === 'c5Galaxy') return false
  const commandableUnits = selectedUnits.filter(u =>
    u.id !== guardTarget?.id &&
    !isQuadcopterType(u.type) && !NAVAL_TRANSPORT_TYPES.has(u.type) && u.type !== 'c5Galaxy' &&
    selectionManager.isCommandableUnit(u) &&
    u.isBuilding !== true
  )
  unitsBasedAtSelectedAirstrips(selectedUnits, gameState.units || []).forEach(unit => {
    if (unit.id === guardTarget?.id || commandableUnits.includes(unit)) return
    commandableUnits.push(unit)
  })
  if (commandableUnits.length === 0) {
    return false
  }
  if (isReplayInteractionLocked() || isLocalPartyAutomationLocked()) {
    return false
  }

  if (guardTarget && applyGuardTargets(commandableUnits, [guardTarget])) {
    recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
      command: 'guard',
      targetRef: createReplayEntityReference(guardTarget)
    })
    playSound('confirmed', 0.5)
    return true
  }
  return false
}

export function activateGroupGuard(commandableUnits, guardTargets) {
  return applyGuardTargets(commandableUnits, guardTargets)
}

function orderAirstripWingAttack(handler, wing, target, mapGrid, unitCommands, append) {
  if (!wing.length || !target || !unitCommands?.handleAttackCommand) return false
  if (append) {
    wing.forEach(unit => {
      if (!unit.commandQueue) unit.commandQueue = []
      unit.commandQueue.push({ type: 'attack', target })
    })
  } else {
    unitCommands.handleAttackCommand(wing, target, mapGrid, false)
  }
  recordHumanUnitCommand(wing.map(unit => unit.id), {
    command: 'attack',
    targetRef: createReplayEntityReference(target),
    ...(append ? { queueAppend: true } : {})
  })
  return true
}

// Shared ordinary game-click adapter: marker vehicles use a single board
// point and the exact same UI action as a drawn Flame Carpet.
export function dispatchFlareTileClick(markerUnits, worldX, worldY, units, unitCommands, mapGrid) {
  const accepted = dispatchMapAction({ action: 'flameCarpet', x: worldX, y: worldY, points: [{ x: worldX, y: worldY }],
    entityIds: markerUnits.map(unit => unit.id) }, {
    units, buildings: gameState.buildings, commands: unitCommands, mapGrid, occupancyMap: gameState.occupancyMap
  })
  if (!accepted) showNotification('Flame Carpet is not available at this game tile', 2000)
  return accepted
}

export function handleStandardCommands(handler, worldX, worldY, selectedUnits, unitCommands, mapGrid, altPressed = false) {
  const selectionManager = handler.selectionManager
  const commandableUnits = selectedUnits.filter(u => selectionManager.isCommandableUnit(u) && !u.isBuilding)
  const airstripWing = unitsBasedAtSelectedAirstrips(selectedUnits, handler.gameUnits || gameState.units || [])
  if (isReplayInteractionLocked() || isLocalPartyAutomationLocked()) {
    return
  }
  if (commandableUnits.length === 0 || commandableUnits[0].type === 'factory') {
    if (airstripWing.length === 0 || commandableUnits[0]?.type === 'factory') return
    const wingTarget = findEnemyTarget(worldX, worldY, handler.gameFactories || [], handler.gameUnits || [])
    if (!wingTarget) return
    orderAirstripWingAttack(handler, airstripWing, wingTarget, mapGrid, unitCommands, altPressed)
    return
  }

  if (tryDirectQuadcopterRecovery(commandableUnits, handler.gameUnits || gameState.units || [], worldX, worldY, mapGrid)) return

  let target = null
  let oreTarget = null
  let refineryTarget = null

  const tileX = Math.floor(worldX / TILE_SIZE)
  const tileY = Math.floor(worldY / TILE_SIZE)
  if (tryHandleFleetCommand(commandableUnits, worldX, worldY, handler.gameUnits || [], mapGrid)) {
    return
  }
  const fireServiceBuilding = !altPressed && getFireServiceTarget(gameState, mapGrid, tileX, tileY, gameState.humanPlayer, commandableUnits)
  if (fireServiceBuilding) {
    const reserved = new Set()
    for (const unit of commandableUnits) {
      if (!canDispatchFireEngine(unit, gameState.humanPlayer)) continue
      const origin = { x: Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE), y: Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE), type: unit.type }
      const destination = findFireServiceDestination(mapGrid, fireServiceBuilding, unit, tile =>
        findPathForOwner(origin, tile, mapGrid, gameState.occupancyMap, unit.owner,
          { strictDestination: true, includeMovableOccupancy: false })?.length > 0, reserved)
      if (!destination) continue
      reserved.add(destination.y * mapGrid[0].length + destination.x)
      const position = { x: destination.x * TILE_SIZE + TILE_SIZE / 2, y: destination.y * TILE_SIZE + TILE_SIZE / 2 }
      unitCommands.handleMovementCommand([unit], position.x, position.y, mapGrid)
      recordHumanUnitCommand([unit.id], { command: 'move', targetPos: { space: 'world', ...position } })
    }
    return
  }
  const hasSelectedHarvesters = commandableUnits.some(unit => unit.type === 'harvester')
  const hasSelectedApaches = commandableUnits.some(unit => unit.type === 'apache' || unit.type === 'f35')

  if (
    hasSelectedApaches &&
    commandableUnits.every(unit => unit.type === 'apache' || unit.type === 'f35') &&
    gameState.buildings &&
    Array.isArray(gameState.buildings)
  ) {
    for (const building of gameState.buildings) {
      if ((building.type === 'helipad' || building.type === 'airstrip') &&
          building.owner === gameState.humanPlayer &&
          building.health > 0 &&
          tileX >= building.x && tileX < building.x + building.width &&
          tileY >= building.y && tileY < building.y + building.height) {
        unitCommands.handleApacheHelipadCommand(commandableUnits, building, mapGrid)
        recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
          command: 'apache_helipad',
          targetRef: createReplayEntityReference(building)
        })
        return
      }
    }
  }

  if (hasSelectedHarvesters && gameState.buildings && Array.isArray(gameState.buildings)) {
    for (const building of gameState.buildings) {
      if (building.type === 'oreRefinery' &&
          building.owner === gameState.humanPlayer &&
          building.health > 0 &&
          tileX >= building.x && tileX < building.x + building.width &&
          tileY >= building.y && tileY < building.y + building.height) {
        refineryTarget = building
        break
      }
    }
  }

  if (hasSelectedHarvesters &&
      mapGrid && Array.isArray(mapGrid) && mapGrid.length > 0 &&
      tileX >= 0 && tileY >= 0 && tileX < mapGrid[0].length && tileY < mapGrid.length &&
      mapGrid[tileY][tileX].ore) {
    oreTarget = { x: tileX, y: tileY }
  }

  let workshopTarget = null
  let hospitalTarget = null
  let gasStationTarget = null
  if (gameState.buildings && Array.isArray(gameState.buildings)) {
    for (const building of gameState.buildings) {
      if (building.type === 'vehicleWorkshop' && building.owner === gameState.humanPlayer && building.health > 0 &&
          tileX >= building.x && tileX < building.x + building.width &&
          tileY >= building.y && tileY < building.y + building.height) {
        workshopTarget = building
        break
      }
    }

    const hasNotFullyLoadedAmbulances = commandableUnits.some(unit => unit.type === 'ambulance' && unit.medics < 4)
    if (hasNotFullyLoadedAmbulances) {
      for (const building of gameState.buildings) {
        if (building.type === 'hospital' && building.owner === gameState.humanPlayer && building.health > 0 &&
            tileX >= building.x && tileX < building.x + building.width &&
            tileY >= building.y && tileY < building.y + building.height) {
          hospitalTarget = building
          break
        }
      }
    }

    const needsGas = commandableUnits.some(u => typeof u.maxGas === 'number' && u.gas < u.maxGas * 0.75)
    if (needsGas) {
      for (const building of gameState.buildings) {
        if (building.type === 'gasStation' && building.owner === gameState.humanPlayer && building.health > 0 &&
            tileX >= building.x && tileX < building.x + building.width &&
            tileY >= building.y && tileY < building.y + building.height) {
          gasStationTarget = building
          break
        }
      }
    }
  }

  if (refineryTarget) {
    unitCommands.handleRefineryUnloadCommand(commandableUnits, refineryTarget, mapGrid)
    recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
      command: 'refinery_unload',
      targetRef: createReplayEntityReference(refineryTarget)
    })
  } else if (workshopTarget) {
    unitCommands.handleRepairWorkshopCommand(commandableUnits, workshopTarget, mapGrid)
    recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
      command: 'repair_workshop',
      targetRef: createReplayEntityReference(workshopTarget)
    })
  } else if (hospitalTarget) {
    unitCommands.handleAmbulanceRefillCommand(commandableUnits, hospitalTarget, mapGrid)
    recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
      command: 'ambulance_refill',
      targetRef: createReplayEntityReference(hospitalTarget)
    })
  } else if (gasStationTarget) {
    unitCommands.handleGasStationRefillCommand(commandableUnits, gasStationTarget, mapGrid)
    recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
      command: 'gas_refill',
      targetRef: createReplayEntityReference(gasStationTarget)
    })
  } else if (oreTarget) {
    unitCommands.handleHarvesterCommand(commandableUnits, oreTarget, mapGrid)
    recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
      command: 'harvest_ore',
      targetRef: { kind: 'ore', x: oreTarget.x, y: oreTarget.y }
    })
  } else {
    const humanPlayer = gameState.humanPlayer || 'player1'
    const friendlyAirstrip = (gameState.buildings || []).find(building => {
      if (!building || building.health <= 0 || building.type !== 'airstrip') return false
      const isFriendly =
        building.owner === humanPlayer ||
        (humanPlayer === 'player1' && building.owner === 'player')
      return isFriendly &&
        tileX >= building.x && tileX < building.x + building.width &&
        tileY >= building.y && tileY < building.y + building.height
    })

    const clickedFriendlyBuilding = (gameState.buildings || []).some(building => {
      if (!building || building.type === 'street' || building.health <= 0) return false
      const isFriendly =
        building.owner === humanPlayer ||
        (humanPlayer === 'player1' && building.owner === 'player')
      return isFriendly &&
        tileX >= building.x && tileX < building.x + building.width &&
        tileY >= building.y && tileY < building.y + building.height
    })

    const clickedFriendlyFactory = (handler.gameFactories || []).some(factory => {
      if (!factory) return false
      const isFriendly =
        factory.id === humanPlayer ||
        (humanPlayer === 'player1' && factory.id === 'player')
      return isFriendly &&
        worldX >= factory.x * TILE_SIZE &&
        worldX < (factory.x + factory.width) * TILE_SIZE &&
        worldY >= factory.y * TILE_SIZE &&
        worldY < (factory.y + factory.height) * TILE_SIZE
    })

    if ((clickedFriendlyBuilding || clickedFriendlyFactory) && !commandableUnits.every(unit => isQuadcopterType(unit.type))) {
      const onlyF22Selected = commandableUnits.length > 0 && commandableUnits.every(unit => unit.type === 'f22Raptor' || unit.type === 'f35')
      const onlySupplyUnitsSelected =
        commandableUnits.length > 0 &&
        commandableUnits.every(unit => AIRSTRIP_SUPPLY_UNIT_TYPES.has(unit.type))

      if (friendlyAirstrip && (onlyF22Selected || onlySupplyUnitsSelected)) {
        unitCommands.handleMovementCommand(commandableUnits, worldX, worldY, mapGrid)
        recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
          command: 'move',
          targetPos: { space: 'world', x: worldX, y: worldY }
        })
      }
      return
    }

    target = findEnemyTarget(worldX, worldY, handler.gameFactories || [], handler.gameUnits || [])

    // Normal game-entity click uses the same bounded abstract tile effect.
    // The marker vehicle has no new projectile, trajectory, or target tracking.
    const markerUnits = target && commandableUnits.filter(unit => unit.type === FLARE_TANK_TYPE)
    if (markerUnits?.length) {
      dispatchFlareTileClick(markerUnits, worldX, worldY, handler.gameUnits || gameState.units || [], unitCommands, mapGrid)
      if (markerUnits.length === commandableUnits.length) return
      for (let i = commandableUnits.length - 1; i >= 0; i--) {
        if (commandableUnits[i].type === FLARE_TANK_TYPE) commandableUnits.splice(i, 1)
      }
    }

    if (target && commandableUnits.some(unit => !isQuadcopterType(unit.type) || canUnitTargetEntity(unit, target))) {
      if (altPressed) {
        const carriers = commandableUnits.filter(unit => unit.type === 'aircraftCarrier')
        carriers.forEach(unit => commandCarrierStrike(unit, target, handler.gameUnits || [], true))
        const queuedAttackers = commandableUnits.filter(unit =>
          unit.type !== 'aircraftCarrier' && canUnitTargetEntity(unit, target))
        airstripWing.forEach(unit => {
          if (!queuedAttackers.includes(unit)) queuedAttackers.push(unit)
        })
        queuedAttackers.forEach(unit => {
          if (!unit.commandQueue) unit.commandQueue = []
          unit.commandQueue.push({ type: 'attack', target })
        })
        recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
          command: 'attack',
          targetRef: createReplayEntityReference(target),
          queueAppend: true
        })
        markWaypointsAdded()
        handler.requestRenderFrame?.()
      } else {
        const carriers = commandableUnits.filter(unit => unit.type === 'aircraftCarrier')
        carriers.forEach(unit => commandCarrierStrike(unit, target, handler.gameUnits || [], false))
        const normalAttackers = commandableUnits.filter(unit =>
          unit.type !== 'aircraftCarrier' && canUnitTargetEntity(unit, target))
        airstripWing.forEach(unit => {
          if (!normalAttackers.includes(unit)) normalAttackers.push(unit)
        })
        if (normalAttackers.length) unitCommands.handleAttackCommand(normalAttackers, target, mapGrid, false)
        recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
          command: 'attack',
          targetRef: createReplayEntityReference(target),
          battleshipTurretSelections: getBattleshipTurretSelections(commandableUnits)
        })
      }
    } else {
      if (altPressed) {
        appendMoveWaypoint(commandableUnits, worldX, worldY)
        recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
          command: 'move',
          targetPos: { space: 'world', x: worldX, y: worldY },
          queueAppend: true
        })
        markWaypointsAdded()
        handler.requestRenderFrame?.()
      } else {
        unitCommands.handleMovementCommand(commandableUnits, worldX, worldY, mapGrid)
        recordHumanUnitCommand(commandableUnits.map(unit => unit.id), {
          command: 'move',
          targetPos: { space: 'world', x: worldX, y: worldY }
        })
      }
    }
  }
}

export function handleServiceProviderClick(handler, provider, selectedUnits, unitCommands, mapGrid) {
  if (isReplayInteractionLocked()) {
    return false
  }
  if (!unitCommands || !provider) {
    return false
  }
  const selectionManager = handler.selectionManager
  if (!selectionManager || !selectionManager.isHumanPlayerUnit(provider)) {
    return false
  }

  const providerTypes = ['ammunitionTruck', 'tankerTruck', 'ambulance', 'recoveryTank']
  if (!providerTypes.includes(provider.type)) {
    return false
  }

  const requesters = selectedUnits.filter(unit => {
    const isFriendlyUnit = selectionManager.isHumanPlayerUnit(unit)
    const isFriendlyBuilding = Boolean(unit?.isBuilding && selectionManager.isHumanPlayerBuilding(unit))
    return (isFriendlyUnit || isFriendlyBuilding) && unit.id !== provider.id
  })

  if (requesters.length === 0) {
    return false
  }

  if (provider.type === 'ammunitionTruck') {
    let handled = false
    requesters.forEach(requester => {
      const needsAmmo = targetNeedsAmmo(requester)
      if (needsAmmo) {
        unitCommands.handleAmmunitionTruckResupplyCommand([provider], requester, mapGrid, { suppressNotifications: true })
        handled = true
      }
    })
    if (handled) {
      recordReplayCommand({
        type: 'unit_command',
        owner: gameState.humanPlayer,
        unitIds: [provider.id],
        command: 'service_provider_request',
        providerRef: createReplayEntityReference(provider),
        requesterRefs: requesters.map(createReplayEntityReference)
      }, { source: 'human' })
    }
    return handled
  }

  const handled = unitCommands.handleServiceProviderRequest(provider, requesters, mapGrid)
  if (handled) {
    recordReplayCommand({
      type: 'unit_command',
      owner: gameState.humanPlayer,
      unitIds: [provider.id],
      command: 'service_provider_request',
      providerRef: createReplayEntityReference(provider),
      requesterRefs: requesters.map(createReplayEntityReference)
    }, { source: 'human' })
  }
  return handled
}

export function handleRetreatClick(handler, selected, x, y, commands, mapGrid) {
  if (isReplayInteractionLocked() || isLocalPartyAutomationLocked()) return
  if (dispatchMapAction({ action: 'retreatTo', x, y, entityIds: selected.map(unit => unit.id) },
    { units: selected, buildings: gameState.buildings, commands, mapGrid })) handler.requestRenderFrame?.()
}

export function handleFallbackCommand(handler, worldX, worldY, selectedUnits, unitCommands, mapGrid, e, units = [], factories = []) {
  if (selectedUnits.length === 0 || gameState.buildingPlacementMode || gameState.repairMode || gameState.sellMode) {
    return
  }
  const selectionManager = handler.selectionManager
  const commandableUnits = selectedUnits.filter(u => selectionManager.isCommandableUnit(u) && !u.isBuilding)

  const defensiveBuildings = selectedUnits.filter(unit =>
    selectionManager.isCommandableUnit(unit) &&
    unit?.isBuilding && unit.owner === gameState.humanPlayer && DEFENSIVE_BUILDING_TYPES.has(unit.type)
  )

  if (!isForceAttackModifierActive(e) && defensiveBuildings.length > 0) {
    const fallbackTarget = findForcedAttackTargetForBuilding(worldX, worldY, units, selectionManager, factories)
    if (fallbackTarget && (fallbackTarget.health === undefined || fallbackTarget.health > 0)) {
      defensiveBuildings.forEach(building => {
        queueDefenseBuildingTarget(building, fallbackTarget)
      })
    }
  }

  if (commandableUnits.length === 0) {
    return
  }

  if (e.shiftKey) {
    handleRetreatClick(handler, commandableUnits, worldX, worldY, unitCommands, mapGrid)
    return
  }

  if (e.altKey || gameState.altKeyDown) {
    handleStandardCommands(handler, worldX, worldY, commandableUnits, unitCommands, mapGrid, true)
  } else if (!isForceAttackModifierActive(e)) {
    handleStandardCommands(handler, worldX, worldY, commandableUnits, unitCommands, mapGrid, false)
  }
}

export function handleSupplyShipServiceCommand(selectedUnits, target, selectionManager, unitCommands, mapGrid) {
  if (isReplayInteractionLocked() || isLocalPartyAutomationLocked()) return false
  const suppliers = selectedUnits.filter(unit => selectionManager.isCommandableUnit(unit) &&
    canSupplyShipServe(unit, target, gameState.buildings))
  if (!suppliers.length) return false
  const payload = { action: 'serveUnit', targetId: target.id, entityIds: suppliers.map(unit => unit.id) }
  const remote = gameState.multiplayerSession?.isRemote && gameState.multiplayerSession.localRole !== 'host'
  if (!remote && !applyMapAction(payload, gameState.humanPlayer || 'player1', {
    units: [target, ...suppliers], buildings: gameState.buildings, commands: unitCommands, mapGrid
  })) return false
  broadcastGameCommand(COMMAND_TYPES.MAP_ACTION, payload)
  return true
}

// Use reachable tiles outside the factory footprint; servicing itself is automatic.
export function handleMineLayerFactoryServiceCommand(factory, requesters, unitCommands, mapGrid) {
  if (isReplayInteractionLocked() || factory?.type !== 'ammunitionFactory' || factory.health <= 0) return false
  const layers = requesters.filter(unit => unit.type === 'mineLayer' && unit.health > 0 &&
    unit.owner === factory.owner && targetNeedsAmmo(unit))
  let handled = false
  for (const unit of layers) {
    let destination = null
    let shortestPath = Infinity
    for (let y = factory.y - 1; y <= factory.y + factory.height; y++) {
      for (let x = factory.x - 1; x <= factory.x + factory.width; x++) {
        if (x >= factory.x && x < factory.x + factory.width && y >= factory.y && y < factory.y + factory.height) continue
        if (mapGrid[y]?.[x] == null) continue
        const path = findPathForOwner(
          { x: Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE), y: Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE) },
          { x, y }, mapGrid, gameState.occupancyMap, unit.owner
        )
        if (path?.length > 0 && path.length < shortestPath) {
          shortestPath = path.length
          destination = { x: x * TILE_SIZE + TILE_SIZE / 2, y: y * TILE_SIZE + TILE_SIZE / 2 }
        }
      }
    }
    if (destination) {
      unit.deployingMine = false
      unitCommands.handleMovementCommand([unit], destination.x, destination.y, mapGrid)
      recordHumanUnitCommand([unit.id], { command: 'move', targetPos: { space: 'world', ...destination } })
      handled = true
    }
  }
  return handled
}
