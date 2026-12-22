import { TILE_SIZE } from '../config.js'
import { isGroundUnit } from '../utils/groundUnit.js'
import { isQuadcopterType } from '../production/aircraftProductionRules.js'

// State is local to the lifetime of a unit. Scheduling uses simulation time only.
const navigationStates = new WeakMap()
export const NAVIGATION_BLOCK_GRACE_MS = 5000

export function isOrdinaryNavigation(unit) {
  return isGroundUnit(unit) && !isQuadcopterType(unit.type) && !unit.target &&
    !unit.attackQueue?.length && !unit.isRetreating && !unit.patrol && !unit.mapHoldPosition &&
    !unit.remoteControlActive && !unit.sweepingOverrideMovement && !unit.factoryExit &&
    !unit.embarkedOnId && !unit.carrierOperation && !unit.transportOperation &&
    !unit.kamikazeMode && !(unit.crew && typeof unit.crew === 'object' && !unit.crew.driver)
}

export function navigationState(unit) {
  let state = navigationStates.get(unit)
  if (!state) {
    state = { lastAttempt: -Infinity, blockedSince: null }
    navigationStates.set(unit, state)
  }
  return state
}

export function getNavigationState(unit) {
  return navigationStates.get(unit)
}

// A collision begins a local blockage episode, never a distant obstacle scan.
// Meaningful progress toward the next waypoint, a new route/order, or a deliberate
// stop resets it. Small intermittent steps do not conceal a sustained blockage.
export function noteNavigationCollision(unit, collided, prevX, prevY, attemptedX, attemptedY, now, collisionType = null) {
  const existing = getNavigationState(unit)
  if (!collided && existing?.blockedSince == null) return
  if (!unit.moveTarget || !unit.path?.length || !isOrdinaryNavigation(unit) || unit.isDodging) {
    if (existing) {
      existing.blockedSince = null
      existing.staticBlockedPath = null
    }
    return
  }
  // BUG-fea29827e31241999a6d339654461ff9: existing local physical contact proves a static route obstruction; unlike
  // a movable neighbour it cannot be waited out. Request bounded replanning
  // without scanning all paths after a map edit.
  if (collided && (collisionType === 'building' || collisionType === 'terrain' || collisionType === 'bounds')) {
    const state = navigationState(unit)
    state.staticBlockedPath = unit.path
    state.staticBlockedTargetX = unit.moveTarget.x
    state.staticBlockedTargetY = unit.moveTarget.y
    state.blockedSince = null
    return
  }
  const attempted = Math.hypot(attemptedX - prevX, attemptedY - prevY)
  if (attempted < 0.01 && !unit.movement?.isMoving) {
    if (existing) existing.blockedSince = null
    return
  }
  const waypoint = unit.path[0]
  const distanceBefore = Math.hypot(waypoint.x * TILE_SIZE - prevX, waypoint.y * TILE_SIZE - prevY)
  const distanceAfter = Math.hypot(waypoint.x * TILE_SIZE - unit.x, waypoint.y * TILE_SIZE - unit.y)
  const sameEpisode = existing?.blockedSince != null && existing.blockedPath === unit.path &&
    existing.blockedWaypointX === waypoint.x && existing.blockedWaypointY === waypoint.y &&
    existing.blockedTargetX === unit.moveTarget.x && existing.blockedTargetY === unit.moveTarget.y &&
    now >= existing.blockedSince
  if (sameEpisode) {
    if (existing.blockedDistance - distanceAfter >= TILE_SIZE / 4) existing.blockedSince = null
    else return
  } else if (existing) existing.blockedSince = null
  if (!collided || attempted < 0.01 || distanceBefore - distanceAfter >= attempted * 0.35) return
  const state = navigationState(unit)
  state.blockedPath = unit.path
  state.blockedWaypointX = waypoint.x
  state.blockedWaypointY = waypoint.y
  state.blockedTargetX = unit.moveTarget.x
  state.blockedTargetY = unit.moveTarget.y
  state.blockedDistance = distanceAfter
  state.blockedSince = now
}
