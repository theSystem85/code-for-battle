import { isQuadcopterType } from '../production/aircraftProductionRules.js'
// Path Finding Module - Handles unit pathfinding and formation management
import { PATH_CALC_INTERVAL, PATHFINDING_THRESHOLD, TILE_SIZE, MOVE_TARGET_REACHED_THRESHOLD, PATH_CACHE_TTL, MAX_PATHS_PER_CYCLE } from '../config.js'
import { findPath } from '../units.js'
import { pathOptionsIgnoringOwnMines } from './ownMineSafety.js'
import { logPerformance } from '../performanceUtils.js'
import { getSimulationTime } from './time.js'

// Simple in-memory cache for sharing A* paths between units
import { pathCache, getPathCacheRevision } from './pathCache.js'
import { getNavigationState, isOrdinaryNavigation, navigationState, NAVIGATION_BLOCK_GRACE_MS } from './ordinaryNavigation.js'

/**
 * Retrieve a cached path or reuse a path to the same end coordinate
 * from another unit if available. If a cached path doesn't exist,
 * calculate a new one and store it.
 */
function getCachedPath(start, end, mapGrid, occupancyMap, options = null, simulationTime = null) {
  const contextOptions = pathOptionsIgnoringOwnMines(start, options || {})
  const derivedOwner = contextOptions.unitOwner ?? start.owner ?? start.ownerId ?? start.playerId ?? null
  const ownerKey = derivedOwner || 'any'
  const ignoreKey = contextOptions.ignoreFriendlyMines ? 'ignoreFriendly' : 'respectFriendly'
  // Clearance depends on hull length and the departure point (shore escape).
  const movementKey = contextOptions.movementType === 'water'
    ? `water-${contextOptions.navalUnitType || start.type || ''}-${Boolean(contextOptions.strictDestination)}-${Boolean(contextOptions.allowNavalDestinationAdjustment)}`
    : contextOptions.movementType || 'land'
  const endKey = `${simulationTime === null ? '' : 'sim-'}${end.x},${end.y}-${occupancyMap ? 1 : 0}-${ownerKey}-${ignoreKey}-${movementKey}`
  const now = simulationTime ?? performance.now()
  let entries = pathCache.get(endKey)

  // Remove stale entries
  if (entries) {
    entries = entries.filter(e => now >= e.time && now - e.time < PATH_CACHE_TTL)
    if (entries.length > 0) {
      pathCache.set(endKey, entries)
    } else {
      pathCache.delete(endKey)
    }
  }

  if (entries) {
    for (const entry of entries) {
      if (contextOptions.movementType === 'water' &&
          (entry.path[0]?.x !== start.x || entry.path[0]?.y !== start.y)) continue
      const idx = entry.path.findIndex(p => p.x === start.x && p.y === start.y)
      if (idx !== -1) {
        return entry.path.slice(idx)
      }
    }
  }

  const pathOptions = { ...contextOptions }
  if (!pathOptions.unitOwner && derivedOwner) {
    pathOptions.unitOwner = derivedOwner
  }
  const path = findPath(start, end, mapGrid, occupancyMap, undefined, pathOptions)
  if (path && path.length > 0) {
    if (!entries) {
      entries = []
      pathCache.set(endKey, entries)
    }
    entries.push({ path, time: now })
  }
  return path
}

// PERF-13843f8c851e48f28e95debe837c1bd0 / PERF-41dc77aabcfe4c108485872819631483
// Ordinary ground move requests share a bounded per-simulation-tick budget.
// A valid route receives no periodic refresh. Only the existing movement collision
// result can request a replacement route: static contact immediately, movable
// obstruction only after sustained failure to advance.
function updateOrdinaryNavigation(units, mapGrid, occupancyMap, gameState, now) {
  const budget = Math.max(1, MAX_PATHS_PER_CYCLE)
  const candidates = []
  const revision = getPathCacheRevision()
  for (const unit of units) {
    if (!unit.moveTarget || unit.health <= 0 || !isOrdinaryNavigation(unit)) continue
    const target = unit.moveTarget
    const state = getNavigationState(unit)
    const hasPath = unit.path?.length > 0
    const staticBlocked = hasPath && !unit.isDodging && state?.staticBlockedPath === unit.path &&
      state.staticBlockedTargetX === target.x && state.staticBlockedTargetY === target.y
    const blocked = hasPath && !unit.isDodging && state?.blockedPath === unit.path &&
      state.blockedSince !== null && now - state.blockedSince >= NAVIGATION_BLOCK_GRACE_MS
    const needsRetry = blocked || staticBlocked
    if (hasPath && !needsRetry) {
      if (state) state.queuedAt = null
      continue
    }
    const distance = Math.hypot(target.x - unit.tileX, target.y - unit.tileY)
    if (!hasPath && (distance === 0 || (unit.lastPathCalcTime && distance < MOVE_TARGET_REACHED_THRESHOLD))) {
      unit.moveTarget = null
      if (state) state.queuedAt = null
      continue
    }
    const sameRequest = state && state.targetX === target.x && state.targetY === target.y &&
      state.startX === unit.tileX && state.startY === unit.tileY && state.revision === revision && now >= state.lastAttempt
    // Failed attempts cannot consume the immediate budget on every frame. A new
    // destination, changed start tile or explicit map invalidation is eligible now.
    if (sameRequest && (state.failed || needsRetry) && now - state.lastAttempt < PATH_CALC_INTERVAL) continue
    if (!needsRetry && !state && unit.lastPathCalcTime && now - unit.lastPathCalcTime < 100) continue
    if (!needsRetry && unit.lastPathCalcTime && unit.owner !== gameState.humanPlayer && unit.lastTargetChangeTime && now - unit.lastTargetChangeTime < 2000) continue
    const waiting = state || navigationState(unit)
    if (!Number.isFinite(waiting.queuedAt) || waiting.queuedAt > now) waiting.queuedAt = now
    const queuedAt = waiting.queuedAt
    // Keep at most one frame's budget of candidates instead of sorting every
    // waiting unit. Equal priorities retain the stable input order.
    let index = candidates.length
    while (index > 0) {
      const previous = candidates[index - 1]
      if (previous.queuedAt < queuedAt || (previous.queuedAt === queuedAt && previous.distance <= distance)) break
      index--
    }
    if (index >= budget) continue
    candidates.splice(index, 0, { unit, target, distance, blocked, staticBlocked, queuedAt })
    if (candidates.length > budget) candidates.pop()
  }
  // Oldest eligible request first. Distance and original entity order break ties.
  // A single eligible fresh order is handled in this very tick.
  if (!candidates.length) return
  let formationReferences
  for (let i = 0; i < Math.min(candidates.length, budget); i++) {
    const { unit, target, blocked, staticBlocked } = candidates[i]
    const state = navigationState(unit)
    state.lastAttempt = now
    state.queuedAt = null
    state.targetX = target.x
    state.targetY = target.y
    state.startX = unit.tileX
    state.startY = unit.tileY
    state.revision = revision
    let adjusted = target
    if (unit.formationActive && unit.formationOffset && unit.groupNumber) {
      if (!formationReferences) {
        formationReferences = new Map()
        for (const member of units) {
          if (!member.factoryExit && member.formationActive && member.groupNumber && member.moveTarget && !formationReferences.has(member.groupNumber)) {
            formationReferences.set(member.groupNumber, member)
          }
        }
      }
      if (formationReferences.get(unit.groupNumber) !== unit) {
        adjusted = { x: Math.floor((target.x * TILE_SIZE + unit.formationOffset.x) / TILE_SIZE),
          y: Math.floor((target.y * TILE_SIZE + unit.formationOffset.y) / TILE_SIZE) }
      }
    }
    const useOccupancy = Boolean(occupancyMap)
    const start = { x: unit.tileX, y: unit.tileY, owner: unit.owner, type: unit.type }
    const options = pathOptionsIgnoringOwnMines(start, { unitOwner: unit.owner, includeMovableOccupancy: blocked && !staticBlocked })
    // A collision-confirmed retry must not reuse the route that just failed.
    const newPath = (blocked || staticBlocked) ? findPath(start, adjusted, mapGrid, occupancyMap, undefined, options) :
      getCachedPath(start, adjusted, mapGrid, useOccupancy ? occupancyMap : null, options, now)
    state.failed = !(newPath?.length > 1)
    if (!state.failed) {
      unit.path = newPath.slice(1)
      unit.lastPathCalcTime = now
      unit.pathComputedWithOccupancy = useOccupancy
      state.blockedSince = null
      state.staticBlockedPath = null
    }
  }
}

/**
 * Updates unit pathfinding with formation support and throttling
 * @param {Array} units - Array of unit objects
 * @param {Array} mapGrid - 2D array representing the map
 * @param {Object} occupancyMap - Map of occupied tiles
 * @param {Object} gameState - Game state object
 */
export const updateGlobalPathfinding = logPerformance(_updateGlobalPathfinding, false)
function _updateGlobalPathfinding(units, mapGrid, occupancyMap, gameState) {
  const now = getSimulationTime(gameState)
  updateOrdinaryNavigation(units, mapGrid, occupancyMap, gameState, now)

  // IMMEDIATE path calculation for units with moveTarget but no path
  // This ensures remote player units get paths right away without waiting for the interval
  const unitsNeedingImmediatePath = units.filter(u =>
    u.moveTarget && !isOrdinaryNavigation(u) && !u.factoryExit &&
    u.type !== 'rescueHelicopter' && u.type !== 'f22Raptor' && !isQuadcopterType(u.type) &&
    (!u.path || u.path.length === 0) &&
    !u.lastPathCalcTime && // Only units that haven't had paths calculated yet
    !(u.crew && typeof u.crew === 'object' && !u.crew.driver) // Skip units without driver
  )

  unitsNeedingImmediatePath.forEach(unit => {
    const targetPos = unit.moveTarget
    const startNode = { x: unit.tileX, y: unit.tileY, owner: unit.owner, type: unit.type }
    const cacheOptions = {
      unitOwner: unit.owner,
      movementType: unit.type === 'hovercraft' ? 'amphibious' : unit.isNaval ? 'water' : undefined
    }
    const distance = Math.hypot(targetPos.x - unit.tileX, targetPos.y - unit.tileY)
    const useOccupancyMap = distance <= PATHFINDING_THRESHOLD

    const newPath = useOccupancyMap
      ? getCachedPath(startNode, targetPos, mapGrid, occupancyMap, cacheOptions)
      : getCachedPath(startNode, targetPos, mapGrid, null, cacheOptions)

    if (newPath.length > 1) {
      unit.path = newPath.slice(1)
      unit.lastPathCalcTime = now
      unit.pathComputedWithOccupancy = useOccupancyMap
    }
  })

  if (!gameState.lastGlobalPathCalc || now - gameState.lastGlobalPathCalc > PATH_CALC_INTERVAL) {
    gameState.lastGlobalPathCalc = now

    // Group units by formation to calculate centers before path recalculations
    const formationGroups = {}

    // First pass: identify all formation groups and calculate centers
    units.forEach(unit => {
      if (unit.factoryExit || isQuadcopterType(unit.type)) return
      if (unit.formationActive && unit.groupNumber) {
        if (!formationGroups[unit.groupNumber]) {
          formationGroups[unit.groupNumber] = {
            units: [],
            centerX: 0,
            centerY: 0
          }
        }
        formationGroups[unit.groupNumber].units.push(unit)
      }
    })

    // Calculate the center position of each formation group
    Object.values(formationGroups).forEach(group => {
      if (group.units.length > 0) {
        group.centerX = group.units.reduce((sum, unit) => sum + unit.x, 0) / group.units.length
        group.centerY = group.units.reduce((sum, unit) => sum + unit.y, 0) / group.units.length
      }
    })

    // Collect units needing path recalculation and sort by priority
    const unitsNeedingPaths = []

    units.forEach(unit => {
      if (isOrdinaryNavigation(unit) || unit.factoryExit || isQuadcopterType(unit.type)) return
      if (unit.type === 'f22Raptor' || unit.type === 'rescueHelicopter') {
        return
      }

      // Skip units without a driver - they cannot move
      if (unit.crew && typeof unit.crew === 'object' && !unit.crew.driver) {
        return
      }

      // SKIP units that have an attack target - they are handled by updateUnitMovement()
      // This prevents duplicate path calculations between the two systems
      if (unit.target && unit.target.health !== undefined && unit.target.health > 0) {
        return // Attack movement is handled in updateUnitMovement()
      }

      // Skip if path was calculated very recently (within this frame or last few frames)
      // This prevents immediate recalculation after updateUnitMovement() sets a path
      const recentPathCalc = unit.lastPathCalcTime && (now - unit.lastPathCalcTime < 100)
      const recentAttackPathCalc = unit.lastAttackPathCalcTime && (now - unit.lastAttackPathCalcTime < 100)
      if (recentPathCalc || recentAttackPathCalc) {
        return
      }

      // Get the target position from moveTarget
      const targetPos = unit.moveTarget
      if (!targetPos) return

      // Calculate distance for priority sorting (closer units get priority)
      const distance = Math.hypot(targetPos.x - unit.tileX, targetPos.y - unit.tileY)

      // Skip if essentially at target already
      if (distance < MOVE_TARGET_REACHED_THRESHOLD) {
        unit.moveTarget = null
        return
      }

      // Determine if the unit entered the close-range zone with a stale
      // long-distance path (computed without the occupancy map). If so,
      // force a recalculation so the new path accounts for fixed blockers.
      // Use strict equality (=== false) so units without the flag (legacy/test
      // paths) are not affected.
      const hasStaleNonOccupancyPath = unit.path && unit.path.length > 0 &&
        unit.pathComputedWithOccupancy === false && distance <= PATHFINDING_THRESHOLD

      if (!unit.path || unit.path.length === 0 || hasStaleNonOccupancyPath) {
        // For AI units, respect target change timer
        if (unit.owner !== gameState.humanPlayer && unit.lastTargetChangeTime &&
          now - unit.lastTargetChangeTime < 2000) {
          return // Skip recalculation if target was changed recently
        }

        unitsNeedingPaths.push({ unit, targetPos, distance, isAttackMode: false, formationGroups })
      }
    })

    // Sort by distance (closer units have higher priority) and limit to MAX_PATHS_PER_CYCLE
    unitsNeedingPaths.sort((a, b) => a.distance - b.distance)
    const unitsToProcess = unitsNeedingPaths.slice(0, MAX_PATHS_PER_CYCLE)

    // Process batched path calculations
    unitsToProcess.forEach(({ unit, targetPos, distance, formationGroups }) => {
      // Store move target for future recalculations
      unit.moveTarget = targetPos

      // Apply formation offset if unit is in formation mode
      let adjustedTarget = { ...targetPos }

      // If unit is in formation mode and has formation offset, adjust the target
      if (unit.formationActive && unit.formationOffset && unit.groupNumber) {
        const formationGroup = formationGroups[unit.groupNumber]

        // If this unit is part of a known formation group
        if (formationGroup && formationGroup.units.some(u => u.moveTarget)) {
          // Use the first unit with a moveTarget as the formation reference point
          const referenceUnit = formationGroup.units.find(u => u.moveTarget)
          if (referenceUnit && referenceUnit !== unit) {
            // Apply formation offset to target position
            adjustedTarget = {
              x: Math.floor((targetPos.x * TILE_SIZE + unit.formationOffset.x) / TILE_SIZE),
              y: Math.floor((targetPos.y * TILE_SIZE + unit.formationOffset.y) / TILE_SIZE)
            }
          }
        }
      }

      // Close range still consults occupancy so fixed blockers stay on the path.
      // Movable occupants are not blockers; contact physics pushes them aside.
      const useOccupancyMap = distance <= PATHFINDING_THRESHOLD
      const startNode = { x: unit.tileX, y: unit.tileY, owner: unit.owner, type: unit.type }
      const cacheOptions = {
        unitOwner: unit.owner,
        movementType: unit.type === 'hovercraft' ? 'amphibious' : unit.isNaval ? 'water' : undefined
      }
      const newPath = useOccupancyMap
        ? getCachedPath(startNode, adjustedTarget, mapGrid, occupancyMap, cacheOptions)
        : getCachedPath(startNode, adjustedTarget, mapGrid, null, cacheOptions)

      if (newPath.length > 1) {
        unit.path = newPath.slice(1)
        unit.lastPathCalcTime = now
        unit.pathComputedWithOccupancy = useOccupancyMap
      } else if (Math.hypot(unit.tileX - targetPos.x, unit.tileY - targetPos.y) < MOVE_TARGET_REACHED_THRESHOLD) {
        // Clear moveTarget if we've reached destination
        unit.moveTarget = null
      }
    })
  }
}

/**
 * Creates formation offsets for a group of units
 * @param {Array} units - Array of units to arrange in formation
 * @param {number} groupNumber - Formation group identifier
 */
export function createFormationOffsets(units, groupNumber) {
  const unitsPerRow = Math.ceil(Math.sqrt(units.length))
  const spacing = 48 // 1.5 tiles spacing between units

  units.forEach((unit, index) => {
    const row = Math.floor(index / unitsPerRow)
    const col = index % unitsPerRow

    // Center the formation
    const offsetX = (col - (unitsPerRow - 1) / 2) * spacing
    const offsetY = row * spacing

    unit.formationOffset = { x: offsetX, y: offsetY }
    unit.formationActive = true
    unit.groupNumber = groupNumber
  })
}

/**
 * Clears formation data from units
 * @param {Array} units - Array of units to clear formation from
 */
export function clearFormation(units) {
  units.forEach(unit => {
    unit.formationOffset = null
    unit.formationActive = false
    unit.groupNumber = null
  })
}

export { getCachedPath }
