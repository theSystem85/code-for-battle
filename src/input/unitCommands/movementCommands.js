import { allocateGroundMoveTiles } from '../../game/groupParking.js'
import { cancelOrdinaryWorkshopService } from '../../game/ordinaryWorkshopLift.js'
import { RESCUE_HELICOPTER, setRescueMove } from '../../game/rescueSupport.js'
import { canOrderQuadcopter } from '../../game/quadcopterBattery.js'
import { isQuadcopterType } from '../../production/aircraftProductionRules.js'
import { isWaterPassableTile } from '../../utils/navalUtils.js'
import { isGroundUnit } from '../../utils/groundUnit.js'
import { TILE_SIZE } from '../../config.js'
import { playMoveOrderSound } from '../../audio/unitAcknowledgements.js'
import { playPositionalSound } from '../../sound.js'
import { showNotification } from '../../ui/notifications.js'
import { gameState } from '../../gameState.js'
import { findPathForOwner } from '../../units.js'
import { cancelRetreatForUnits } from '../../behaviours/retreat.js'
import { clearTankerKamikazeState } from '../../game/tankerTruckUtils.js'
import { broadcastUnitMove, dispatchC5Command } from '../../network/gameCommandSync.js'
import { COMMAND_TYPES } from '../../network/commandTypes.js'
import { resetUnitVelocityForNewPath } from '../../game/unifiedMovement.js'
import { clearAttackGroupState, cancelRecoveryTask, cancelCurrentUtilityTask, clearUtilityQueueState } from './utilityQueue.js'
import { hasBlockingBuilding } from '../../utils/buildingPassability.js'
import { getBuildingIdentifier } from '../../utils.js'
import { interruptHarvesterAutomation } from '../../game/harvesterLogic.js'
import { createCommandPathOptions } from './commandPathOptions.js'
import { startC5Mission } from '../../game/c5GalaxySystem.js'
function clearUnitCoverOnMove(unit) {
  if (unit?.coverOrder) return
  delete unit.coverAssociation
  delete unit.coverOrder
  unit.coverCompromised = false
}

export function handleMovementCommand(handler, selectedUnits, targetX, targetY, mapGrid, skipQueueClear = false) {
  const now = performance.now()
  const commandableUnits = selectedUnits.filter(unit => {
    if (unit.transportOperation || unit.transportTransfer) {
      return false
    }
    if (unit.crew && typeof unit.crew === 'object' && !unit.crew.commander) {
      return false
    }
    return true
  })

  if (commandableUnits.length === 0 && selectedUnits.some(unit =>
    unit.crew && typeof unit.crew === 'object' && !unit.crew.commander)) {
    showNotification('Cannot command units without commanders!', 2000)
    return
  }

  const unitsToCommand = commandableUnits.length > 0 ? commandableUnits : selectedUnits

  clearAttackGroupState(unitsToCommand)
  cancelRetreatForUnits(unitsToCommand)

  unitsToCommand.forEach(unit => clearUnitCoverOnMove(unit))

  if (!skipQueueClear) {
    unitsToCommand.forEach(unit => {
      cancelRecoveryTask(unit)
      unit.commandQueue = []
      unit.currentCommand = null
    })
  }

  const count = unitsToCommand.length

  let anyMoved = false
  let outOfGasCount = 0
  let humanOutOfGasCount = 0
  const noteOutOfGas = unit => {
    outOfGasCount++
    if (unit.owner === gameState.humanPlayer) humanOutOfGasCount++
  }
  let unreachableHumanCount = 0
  const mapHeight = mapGrid.length
  const mapWidth = mapGrid[0]?.length || 0
  let commandPathOptions
  const groundSlots = allocateGroundMoveTiles(unitsToCommand, targetX, targetY, mapGrid, gameState.units)
  unitsToCommand.forEach((unit, index) => {
    if (unit.type === 'harvester' && unit.ordinaryWorkshopService) {
      const destination = groundSlots.get(unit.id) || { x: Math.floor(targetX / TILE_SIZE), y: Math.floor(targetY / TILE_SIZE) }
      if (mapGrid?.[destination.y]?.[destination.x]) {
        interruptHarvesterAutomation(unit, gameState)
        unit.lastPlayerCommandTime = now
        const ore = mapGrid[destination.y][destination.x].ore && !mapGrid[destination.y][destination.x].seedCrystal
        unit.manualHoldPosition = ore ? null : destination
        unit.manualOreTarget = ore ? destination : null
        cancelOrdinaryWorkshopService(unit, destination)
        anyMoved = true
      }
      return
    }
    if (cancelOrdinaryWorkshopService(unit, { x: Math.floor(targetX / TILE_SIZE), y: Math.floor(targetY / TILE_SIZE) })) { anyMoved = true; return }
    unit.guardTarget = null
    unit.guardTargets = null
    unit.guardMode = false
    if (unit.type === 'tankerTruck') {
      clearTankerKamikazeState(unit)
    }
    unit.restorationMoveOverride = false
    unit.restorationMoveTarget = null
    let formationOffset = { x: 0, y: 0 }

    const colsCount = Math.ceil(Math.sqrt(count))
    const col = index % colsCount
    const row = Math.floor(index / colsCount)

    if (unit.formationActive && unit.formationOffset) {
      formationOffset = {
        x: unit.formationOffset.x,
        y: unit.formationOffset.y
      }
    } else {
      const formationSpacing = TILE_SIZE * 1.2
      formationOffset = {
        x: col * formationSpacing - ((colsCount - 1) * formationSpacing) / 2,
        y: row * formationSpacing - ((colsCount - 1) * formationSpacing) / 2
      }
    }

    const destX = Math.floor(targetX) + formationOffset.x
    const destY = Math.floor(targetY) + formationOffset.y
    const originalDestTile = { x: Math.floor(destX / TILE_SIZE), y: Math.floor(destY / TILE_SIZE) }

    const alreadyTargeted = unitsToCommand.slice(0, index).some(u =>
      u.moveTarget && u.moveTarget.x === originalDestTile.x && u.moveTarget.y === originalDestTile.y
    )

    let destTile = originalDestTile
    if (groundSlots.has(unit.id)) {
      destTile = groundSlots.get(unit.id)
      if (!destTile) {
        resetUnitVelocityForNewPath(unit)
        unit.path = []
        unit.moveTarget = null
        if (unit.owner === gameState.humanPlayer) unreachableHumanCount++
        return
      }
    } else if (alreadyTargeted) {
      const directions = [
        { dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 },
        { dx: 1, dy: -1 }, { dx: 1, dy: 1 }, { dx: -1, dy: 1 }, { dx: -1, dy: -1 }
      ]

      for (const dir of directions) {
        const newTile = {
          x: originalDestTile.x + dir.dx,
          y: originalDestTile.y + dir.dy
        }

        const candidateType = mapGrid[newTile.y]?.[newTile.x]?.type
        const terrainMatchesMovement = unit.isNaval
          ? isWaterPassableTile(mapGrid, newTile.x, newTile.y)
          : candidateType !== 'water' && candidateType !== 'rock'

        if (newTile.x >= 0 && newTile.y >= 0 &&
            newTile.x < mapGrid[0].length && newTile.y < mapGrid.length &&
            terrainMatchesMovement &&
            !hasBlockingBuilding(mapGrid[newTile.y][newTile.x]) &&
            !selectedUnits.slice(0, index).some(u =>
              u.moveTarget && u.moveTarget.x === newTile.x && u.moveTarget.y === newTile.y
            )) {
          destTile = newTile
          break
        }
      }
    }

    if (unit.type === RESCUE_HELICOPTER) {
      setRescueMove(unit, destTile)
      anyMoved = true
      return
    }

    if (unit.type === 'c5Galaxy') {
      if (unit.patrol) startC5Mission(unit, destTile, gameState.frameCount || 0, { mapGrid, buildings: gameState.buildings, drop: false })
      else dispatchC5Command(COMMAND_TYPES.C5_MOVE, { galaxyId: unit.id, target: destTile }, gameState.units, mapGrid)
      return
    }

    if (isQuadcopterType(unit.type)) {
      if (!canOrderQuadcopter(unit)) return
      unit.scoutSupplyOrder = unit.quadcopterStrikeOrder = unit.quadcopterRechargeOrder = unit.quadcopterWaitAttack = null
      unit.path = []
      unit.moveTarget = destTile
      anyMoved = true
      return
    }

    const gasDepleted = typeof unit.maxGas === 'number' && unit.gas <= 0

    if (unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35') {
      if (gasDepleted) {
        noteOutOfGas(unit)
        return
      }

      const clampedTile = {
        x: Math.max(0, Math.min(destTile.x, mapWidth > 0 ? mapWidth - 1 : destTile.x)),
        y: Math.max(0, Math.min(destTile.y, mapHeight > 0 ? mapHeight - 1 : destTile.y))
      }
      const center = {
        x: clampedTile.x * TILE_SIZE + TILE_SIZE / 2,
        y: clampedTile.y * TILE_SIZE + TILE_SIZE / 2
      }

      let airstripModeOptions = { mode: 'manual' }
      if (unit.type === 'f22Raptor') {
        const targetAirstrip = (gameState.buildings || []).find(building =>
          building.type === 'airstrip' &&
          building.owner === unit.owner &&
          building.health > 0 &&
          clampedTile.x >= building.x &&
          clampedTile.x < building.x + building.width &&
          clampedTile.y >= building.y &&
          clampedTile.y < building.y + building.height
        )
        if (targetAirstrip) {
          const targetAirstripId = getBuildingIdentifier(targetAirstrip)
          const f22RunwayTransitionStates = new Set([
            'wait_takeoff_clearance',
            'taxi_to_runway_start',
            'takeoff_roll',
            'liftoff',
            'wait_landing_clearance',
            'approach_runway',
            'landing_roll',
            'taxi_to_parking'
          ])

          const alreadyCommittedToTargetAirstrip = (
            unit.landedHelipadId === targetAirstripId ||
            unit.airstripId === targetAirstripId ||
            unit.helipadTargetId === targetAirstripId
          ) && (
            (
              unit.flightState === 'grounded' &&
              unit.f22State === 'parked' &&
              unit.landedHelipadId === targetAirstripId
            ) || f22RunwayTransitionStates.has(unit.f22State)
          )

          if (alreadyCommittedToTargetAirstrip) {
            return
          }

          const runwayExit = targetAirstrip.runwayPoints?.runwayExit || {
            x: (targetAirstrip.x + targetAirstrip.width - 1) * TILE_SIZE,
            y: (targetAirstrip.y + Math.floor(targetAirstrip.height / 2)) * TILE_SIZE
          }
          airstripModeOptions = {
            mode: 'airstrip',
            airstrip: targetAirstrip,
            stopRadius: TILE_SIZE * 0.4
          }
          center.x = runwayExit.worldX ?? runwayExit.x
          center.y = runwayExit.worldY ?? runwayExit.y
        }
      }

      if (unit.type === 'f35' || unit.type === 'apache') {
        const targetBuilding = (gameState.buildings || []).find(building =>
          building.owner === unit.owner &&
          building.health > 0 &&
          clampedTile.x >= building.x &&
          clampedTile.x < building.x + building.width &&
          clampedTile.y >= building.y &&
          clampedTile.y < building.y + building.height
        )

        if (targetBuilding?.type === 'airstrip') {
          airstripModeOptions = {
            mode: 'airstrip',
            airstrip: targetBuilding,
            stopRadius: TILE_SIZE * 0.3
          }
        } else if (targetBuilding?.type === 'helipad') {
          airstripModeOptions = {
            mode: 'helipad',
            helipadId: getBuildingIdentifier(targetBuilding),
            stopRadius: TILE_SIZE * 0.2
          }
        }
      }

      if (handler.assignApacheFlight && handler.assignApacheFlight(unit, clampedTile, center, airstripModeOptions)) {
        if (unit.type === 'apache') {
          unit.lastPlayerCommandTime = now
          unit.autoHelipadReturnActive = false
          unit.autoHelipadReturnTargetId = null
          unit.autoHelipadReturnAttackTargetId = null
          unit.autoHelipadReturnAttackTargetType = null
          unit.autoReturnToHelipadOnTargetLoss = false
        }
        unit.target = null
        unit.originalTarget = null
        unit.forcedAttack = false
        anyMoved = true
      }
      return
    }

    const path =
      gasDepleted
        ? null
        : findPathForOwner(
          { x: Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE), y: Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE), type: unit.type },
          destTile,
          mapGrid,
          gameState.occupancyMap,
          unit.owner,
          {
            ...(isGroundUnit(unit) ? { includeMovableOccupancy: false } : (commandPathOptions ||= createCommandPathOptions(gameState.units, mapGrid))),
            strictDestination: true,
            allowNavalDestinationAdjustment: unit.isNaval,
            movementType: unit.type === 'hovercraft' ? 'amphibious' : unit.isNaval ? 'water' : undefined
          }
        )

    if (path && path.length > 0) {
      // A new explicit movement order supersedes a pending ordinary service
      // request, including its deferred re-approach after recipient movement.
      if (!skipQueueClear && ['ambulance', 'tankerTruck', 'recoveryTank'].includes(unit.type) &&
          unit.utilityQueue?.source === 'user') {
        cancelCurrentUtilityTask(unit)
        clearUtilityQueueState(unit)
      }
      const isHarvester = unit.type === 'harvester'
      const isOreTarget = Boolean(
        isHarvester &&
        mapGrid?.[destTile.y]?.[destTile.x]?.ore &&
        !mapGrid[destTile.y][destTile.x].seedCrystal
      )

      if (isHarvester) {
        interruptHarvesterAutomation(unit, gameState)
        unit.lastPlayerCommandTime = now
        unit.manualHoldPosition = isOreTarget ? null : { x: destTile.x, y: destTile.y }
        unit.manualOreTarget = isOreTarget ? { x: destTile.x, y: destTile.y } : null
      }

      resetUnitVelocityForNewPath(unit)

      unit.path = path.length > 1 ? path.slice(1) : path
      if (unit.type !== 'battleship') unit.target = null
      unit.burstState = null
      unit.remoteRocketTarget = null
      unit.remoteReticleVisible = false
      unit.moveTarget = unit.isNaval ? { ...path[path.length - 1] } : destTile
      unit.movePatienceResetRequested = true
      unit.originalTarget = null

      if (unit.type === 'tank' || unit.type === 'tank_v1' || unit.type === 'tank-v2' || unit.type === 'tank-v3' || unit.type === 'lightTank' || unit.type === 'rocketTank') {
        unit.turretShouldFollowMovement = true
      }
      unit.originalPath = null
      unit.isDodging = false
      unit.dodgeEndTime = null
      unit.forcedAttack = false
      anyMoved = true
    } else if (gasDepleted) {
      noteOutOfGas(unit)
    } else {
      if (unit.owner === gameState.humanPlayer) {
        unreachableHumanCount++
      }

      resetUnitVelocityForNewPath(unit)
      unit.path = []
      unit.moveTarget = null
    }

  })
  if (outOfGasCount > 0) {
    const avgX = selectedUnits.reduce((sum, u) => sum + u.x, 0) / selectedUnits.length
    const avgY = selectedUnits.reduce((sum, u) => sum + u.y, 0) / selectedUnits.length
    playPositionalSound('outOfGas', avgX, avgY, 0.5)
  } else if (anyMoved) {
    const avgX = selectedUnits.reduce((sum, u) => sum + u.x, 0) / selectedUnits.length
    const avgY = selectedUnits.reduce((sum, u) => sum + u.y, 0) / selectedUnits.length
    playMoveOrderSound(selectedUnits, avgX, avgY, 0.5)
  }

  if (humanOutOfGasCount > 0) {
    showNotification(
      humanOutOfGasCount === 1
        ? 'Out of fuel. Move command aborted.'
        : `${humanOutOfGasCount} units are out of fuel. Move commands aborted.`,
      2200
    )
  }

  if (unreachableHumanCount > 0) {
    showNotification(
      unreachableHumanCount === 1
        ? 'Cannot reach that location. Move command aborted.'
        : `${unreachableHumanCount} units cannot reach that location. Move commands aborted.`,
      2200
    )
  }

  if (unitsToCommand.length > 0) {
    window.logger('[UnitCommands] Broadcasting move command for', unitsToCommand.length, 'units to', targetX, targetY)
    window.logger('[UnitCommands] Unit owners:', unitsToCommand.map(u => ({ id: u.id, owner: u.owner })))
    window.logger('[UnitCommands] gameState.humanPlayer:', gameState.humanPlayer)
    broadcastUnitMove(unitsToCommand, targetX, targetY)
  }
}
