import { isQuadcopterType } from '../production/aircraftProductionRules.js'
import { areAllied } from '../game/diplomacy.js'
import { noteDefenceDirectOrder } from '../policies/defenceCommandApi.js'
import { getSimulationTime } from '../game/time.js'
// attackGroupHandler.js
import { TILE_SIZE } from '../config.js'
import { gameState } from '../gameState.js'
import { markWaypointsAdded } from '../game/waypointSounds.js'
import { activateGroupGuard } from './mouseCommands.js'
import { createReplayEntityReference, createReplayUnitReferences, recordReplayCommand } from '../replaySystem.js'
import { requestTransportLoadGroup } from '../game/navalFleetSystem.js'

const DEFENSIVE_BUILDING_TYPES = new Set(['rocketTurret', 'teslaCoil', 'artilleryTurret', 'turretGunV1', 'turretGunV2', 'turretGunV3'])
const TRANSPORT_TYPES = new Set(['hovercraft', 'vehicleFerry'])

export class AttackGroupHandler {
  constructor() {
    this.isAttackGroupSelecting = false
    this.attackGroupStartWorld = { x: 0, y: 0 }
    this.attackGroupWasDragging = false
    this.potentialAttackGroupStart = { x: 0, y: 0 }
    this.hasSelectedCombatUnits = false
    this.disableAGFRendering = false
  }

  shouldStartAttackGroupMode(selectedUnits) {
    const hasSelectedUnits = selectedUnits && selectedUnits.length > 0

    // Treat utility/service vehicles as non-combat for AGF: they should not trigger AGF on drag
    const isServiceVehicle = (u) => (
      u.isUtilityUnit === true || u.type === 'rescueHelicopter' || u.type === 'ambulance' || u.type === 'tankerTruck' || u.type === 'recoveryTank' ||
      u.type === 'ammunitionTruck' || u.type === 'fireEngine' || u.type === 'mineSweeper' || u.type === 'mineLayer'
    )

    // Combat units are human-owned, not buildings, and not utility/service or harvesters
    const hasCombatUnits = hasSelectedUnits && selectedUnits.some(unit =>
      unit.owner === gameState.humanPlayer && !unit.isBuilding &&
      unit.type !== 'harvester' && !isQuadcopterType(unit.type) && !TRANSPORT_TYPES.has(unit.type) && !isServiceVehicle(unit)
    )
    const hasTransports = hasSelectedUnits && selectedUnits.some(unit =>
      unit.owner === gameState.humanPlayer && TRANSPORT_TYPES.has(unit.type)
    )
    const hasDefensiveBuildings = hasSelectedUnits && selectedUnits.some(unit =>
      unit.owner === gameState.humanPlayer && unit.isBuilding && DEFENSIVE_BUILDING_TYPES.has(unit.type)
    )
    const hasSelectedFactory = hasSelectedUnits && selectedUnits.some(unit =>
      (unit.isBuilding && (unit.type === 'vehicleFactory' || unit.type === 'constructionYard')) ||
      (unit.id && (unit.id === gameState.humanPlayer))
    )
    const notInSpecialMode = !gameState.buildingPlacementMode &&
                            !gameState.repairMode &&
                            !gameState.sellMode &&
                            !gameState.attackGroupMode
    return hasSelectedUnits && (hasCombatUnits || hasTransports || hasDefensiveBuildings) && !hasSelectedFactory && notInSpecialMode
  }

  handleMouseUp(worldX, worldY, units, selectedUnits, unitCommands, mapGrid, standardCommandFn, recoverQuadcopterGroup) {
    this.isAttackGroupSelecting = false
    gameState.disableAGFRendering = true

    if (this.attackGroupWasDragging) {
      const guardTargets = this.findFriendlyUnitsInAttackGroup(units, selectedUnits)
      const recoveryTanks = selectedUnits.filter(unit => unit.type === 'recoveryTank')
      const recovering = recoveryTanks.length > 0 && recoverQuadcopterGroup?.(recoveryTanks, guardTargets, units, mapGrid)
      // Recovery takes precedence for the service units; the other selected
      // units still perform the normal AGF guard/attack orders.
      const combatSelection = recovering ? selectedUnits.filter(unit => unit.type !== 'recoveryTank') : selectedUnits
      this.loadSelectedTransports(combatSelection, guardTargets, mapGrid, units)
      this.activateGuardForGroup(combatSelection, guardTargets)
      const enemyTargets = this.findEnemyUnitsInAttackGroup(units)
      if (enemyTargets.length > 0) {
        if (gameState.altKeyDown) {
          combatSelection.forEach(unit => {
            if (!unit.commandQueue) unit.commandQueue = []
            unit.commandQueue.push({ type: 'agf', targets: enemyTargets })
          })
          markWaypointsAdded()
        } else {
          this.setupAttackQueue(combatSelection, enemyTargets, unitCommands, mapGrid)
        }
      }
    } else if (standardCommandFn) {
      standardCommandFn(worldX, worldY, selectedUnits, unitCommands, mapGrid, gameState.altKeyDown)
    }

    gameState.attackGroupMode = false
    gameState.attackGroupStart = { x: 0, y: 0 }
    gameState.attackGroupEnd = { x: 0, y: 0 }

    this.resetAttackGroupState()

    setTimeout(() => {
      gameState.disableAGFRendering = false
    }, 50)
  }

  loadSelectedTransports(selectedUnits, targets, mapGrid, units = targets) {
    const transports = (selectedUnits || []).filter(unit =>
      unit.owner === gameState.humanPlayer && TRANSPORT_TYPES.has(unit.type)
    )
    let remainingTargets = (targets || []).filter(target =>
      !target.isBuilding &&
      !target.isNaval &&
      !target.isAirUnit &&
      target.type !== 'apache' &&
      target.type !== 'f22Raptor' &&
      target.type !== 'f35' &&
      !target.factoryExit && !target.embarkedOnId
    )

    transports.forEach(transport => {
      if (remainingTargets.length === 0) return
      requestTransportLoadGroup(transport, remainingTargets, mapGrid, gameState.occupancyMap, units)
      const queuedIds = transport.pendingLoadUnitIds || []
      remainingTargets = remainingTargets.filter(target => !queuedIds.includes(target.id))
    })
  }

  findFriendlyUnitsInAttackGroup(units, selectedUnits) {
    const x1 = Math.min(gameState.attackGroupStart.x, gameState.attackGroupEnd.x)
    const y1 = Math.min(gameState.attackGroupStart.y, gameState.attackGroupEnd.y)
    const x2 = Math.max(gameState.attackGroupStart.x, gameState.attackGroupEnd.x)
    const y2 = Math.max(gameState.attackGroupStart.y, gameState.attackGroupEnd.y)
    const selectedIds = new Set((selectedUnits || []).map(unit => unit.id))
    const humanPlayer = gameState.humanPlayer || 'player1'

    return (units || []).filter(unit => {
      if (!unit || unit.health <= 0 || unit.owner !== humanPlayer || selectedIds.has(unit.id)) {
        return false
      }
      const centerX = unit.x + TILE_SIZE / 2
      const centerY = unit.y + TILE_SIZE / 2
      return centerX >= x1 && centerX <= x2 && centerY >= y1 && centerY <= y2
    })
  }

  activateGuardForGroup(selectedUnits, guardTargets) {
    if (!Array.isArray(guardTargets) || guardTargets.length === 0) {
      return
    }
    const combatUnits = selectedUnits.filter(unit =>
      unit.type !== 'harvester' && !isQuadcopterType(unit.type) &&
      !TRANSPORT_TYPES.has(unit.type) &&
      unit.owner === gameState.humanPlayer &&
      !unit.isBuilding
    )
    if (combatUnits.length === 0) return
    if (!activateGroupGuard(combatUnits, guardTargets)) {
      return
    }

    const unitIds = combatUnits.map(unit => unit.id).filter(Boolean)
    const unitRefs = createReplayUnitReferences(unitIds)
    const guardTargetRefs = guardTargets
      .map(target => createReplayEntityReference(target))
      .filter(Boolean)

    recordReplayCommand({
      type: 'unit_command',
      owner: gameState.humanPlayer,
      unitIds,
      ...(unitRefs.length > 0 ? { unitRefs } : {}),
      command: 'guard',
      ...(guardTargetRefs[0] ? { targetRef: guardTargetRefs[0] } : {}),
      ...(guardTargetRefs.length > 0 ? { guardTargetRefs } : {})
    }, { source: 'human' })
  }

  resetAttackGroupState() {
    this.isAttackGroupSelecting = false
    this.attackGroupWasDragging = false
    this.hasSelectedCombatUnits = false
    this.potentialAttackGroupStart = { x: 0, y: 0 }
    this.attackGroupStartWorld = { x: 0, y: 0 }
    gameState.selectionActive = false
    gameState.selectionStart = { x: 0, y: 0 }
    gameState.selectionEnd = { x: 0, y: 0 }
  }

  findEnemyUnitsInAttackGroup(units) {
    const x1 = Math.min(gameState.attackGroupStart.x, gameState.attackGroupEnd.x)
    const y1 = Math.min(gameState.attackGroupStart.y, gameState.attackGroupEnd.y)
    const x2 = Math.max(gameState.attackGroupStart.x, gameState.attackGroupEnd.x)
    const y2 = Math.max(gameState.attackGroupStart.y, gameState.attackGroupEnd.y)

    const enemyTargets = []
    const humanPlayer = gameState.humanPlayer || 'player1'

    const isHumanPlayerTarget = (target) => {
      return target.owner === humanPlayer || (humanPlayer === 'player1' && target.owner === 'player') || areAllied(gameState, humanPlayer, target.owner)
    }

    for (const unit of units) {
      if (unit.factoryExit || unit.embarkedOnId || (unit.type === 'submarine' && unit.depthState !== 'surfaced')) continue
      if (!isHumanPlayerTarget(unit) && unit.health > 0) {
        const centerX = unit.x + TILE_SIZE / 2
        const centerY = unit.y + TILE_SIZE / 2
        if (centerX >= x1 && centerX <= x2 && centerY >= y1 && centerY <= y2) {
          enemyTargets.push(unit)
        }
      }
    }

    if (gameState.buildings) {
      for (const building of gameState.buildings) {
        if (building.type !== 'street' && !isHumanPlayerTarget(building) && building.health > 0) {
          const buildingCenterX = (building.x + building.width / 2) * TILE_SIZE
          const buildingCenterY = (building.y + building.height / 2) * TILE_SIZE

          if (buildingCenterX >= x1 && buildingCenterX <= x2 &&
              buildingCenterY >= y1 && buildingCenterY <= y2) {
            enemyTargets.push(building)
          }
        }
      }
    }

    if (gameState.factories) {
      for (const factory of gameState.factories) {
        if (!isHumanPlayerTarget(factory) && factory.health > 0) {
          const factoryCenterX = (factory.x + factory.width / 2) * TILE_SIZE
          const factoryCenterY = (factory.y + factory.height / 2) * TILE_SIZE

          if (factoryCenterX >= x1 && factoryCenterX <= x2 &&
              factoryCenterY >= y1 && factoryCenterY <= y2) {
            enemyTargets.push(factory)
          }
        }
      }
    }

    return enemyTargets
  }

  setupAttackQueue(selectedUnits, enemyTargets, unitCommands, mapGrid) {
    gameState.attackGroupTargets = [...enemyTargets]
    unitCommands.isAttackGroupOperation = true

    const combatUnits = selectedUnits.filter(unit =>
      unit.type !== 'harvester' && !isQuadcopterType(unit.type) &&
      !TRANSPORT_TYPES.has(unit.type) &&
      unit.owner === gameState.humanPlayer &&
      !unit.isBuilding
    )

    combatUnits.forEach((unit) => {
      unit.attackQueue = []
      unit.target = null
      enemyTargets.forEach(target => {
        unit.attackQueue.push(target)
      })
      if (unit.attackQueue.length > 0) {
        unit.target = unit.attackQueue[0]
      }
    })

    if (combatUnits.length > 0 && combatUnits[0].target) {
      unitCommands.handleAttackCommand(combatUnits, combatUnits[0].target, mapGrid, false)
    }

    const defensiveBuildings = selectedUnits.filter(unit =>
      unit.owner === gameState.humanPlayer && unit.isBuilding && DEFENSIVE_BUILDING_TYPES.has(unit.type)
    )

    defensiveBuildings.forEach(building => {
      if (building.holdFire) {
        building.holdFire = false
      }
      building.forcedAttack = true
      noteDefenceDirectOrder(building, 'attack', getSimulationTime(gameState))
      const liveTargets = enemyTargets.filter(target => target && (target.health === undefined || target.health > 0))
      if (liveTargets.length === 0) {
        return
      }

      const activeTarget = building.forcedAttackTarget
      const activeTargetLive = Boolean(activeTarget && (activeTarget.health === undefined || activeTarget.health > 0))
      building.forcedAttackTarget = activeTargetLive ? activeTarget : null

      if (!Array.isArray(building.forcedAttackQueue)) {
        building.forcedAttackQueue = []
      }

      const existingIds = new Set()
      if (building.forcedAttackTarget?.id) {
        existingIds.add(building.forcedAttackTarget.id)
      }
      building.forcedAttackQueue.forEach(target => {
        if (target?.id) existingIds.add(target.id)
      })

      liveTargets.forEach(target => {
        if (!target?.id || existingIds.has(target.id)) {
          return
        }
        if (!building.forcedAttackTarget) {
          building.forcedAttackTarget = target
          existingIds.add(target.id)
          return
        }
        building.forcedAttackQueue.unshift(building.forcedAttackTarget)
        building.forcedAttackTarget = target
        existingIds.add(target.id)
      })
    })

    unitCommands.isAttackGroupOperation = false
  }

  shouldDisableAGFRendering() {
    return this.disableAGFRendering
  }

  updateAGFCapability(selectedUnits) {
    this.hasSelectedCombatUnits = this.shouldStartAttackGroupMode(selectedUnits)
  }
}
