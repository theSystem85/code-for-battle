// Isolated ordinary unarmed supply-ship delivery planning. No production hooks,
// command dispatch, simulation writes or opponent/other-category hull reads.
import { TILE_SIZE } from '../config.js'
import { createNavalClearanceCheck } from './navalClearance.js'
import { getNavalHullDimensions, getShipyardLaunchTile, isTileInShipyardServiceArea, isWaterPassableTile } from '../utils/navalUtils.js'
import { isReturningForSupplies, normalizeServiceOwner } from './serviceUnitIndex.js'

const SUPPLY = 'supplyShip'
const SEARCH_RADIUS = 6
const shipLength = () => getNavalHullDimensions(SUPPLY).length
export const ORDINARY_DELIVERY_GAP = TILE_SIZE / 2
const minGap = () => shipLength() + ORDINARY_DELIVERY_GAP
const centerTile = coord => Math.floor((coord + TILE_SIZE / 2) / TILE_SIZE)

function isOwnOrdinary(unit, owner) {
  // Ownership and type are checked before reading coordinates or order state.
  return unit && normalizeServiceOwner(unit.owner) === owner && unit.type === SUPPLY && unit.health > 0 &&
    Number.isFinite(unit.x) && Number.isFinite(unit.y)
}

function validYard(yard, owner) {
  return !!owner && yard?.type === 'shipyard' && normalizeServiceOwner(yard.owner) === owner &&
    yard.health > 0 && !yard.destroyed && !yard.isBeingSold && yard.constructionFinished !== false
}

function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y) }
function ownCenters(units, owner, excluded) {
  const centers = []
  for (const unit of units || []) {
    if (unit === excluded || !isOwnOrdinary(unit, owner)) continue
    centers.push({ x: unit.x + TILE_SIZE / 2, y: unit.y + TILE_SIZE / 2 })
  }
  return centers
}
const worldCenter = tile => ({ x: (tile.x + 0.5) * TILE_SIZE, y: (tile.y + 0.5) * TILE_SIZE })

// First deterministic legal parking spot within the ordinary service region.
// A blocked result has no coordinate. No fallback to a congested launch tile.
// This helper checks ONLY known own ordinary supply hulls and static clearance;
// it is not an authoritative spawn/scene-occupancy check.
function findSpot(yard, owner, grid, units, excluded, extraCenters, accept) {
  const launch = getShipyardLaunchTile(yard, grid)
  if (!launch) return null
  const existing = ownCenters(units, owner, excluded).concat(extraCenters)
  const clearance = createNavalClearanceCheck(grid, SUPPLY).isSafeDestination
  for (let radius = 0; radius <= SEARCH_RADIUS; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue
        const tile = { x: launch.x + dx, y: launch.y + dy }
        if (!isWaterPassableTile(grid, tile.x, tile.y) || !isTileInShipyardServiceArea(yard, tile.x, tile.y, grid) || !clearance(tile.x, tile.y)) continue
        if (existing.some(other => distance(worldCenter(tile), other) < minGap())) continue
        if (accept && !accept(tile, launch)) continue
        return tile
      }
    }
  }
  return null
}

export function planOrdinarySupplyDelivery({ yard, owner, grid, units, rallyPoint = null, accept = null }) {
  const own = normalizeServiceOwner(owner)
  if (!validYard(yard, own) || !Array.isArray(grid?.[0])) return { status: 'blocked' }
  // Explicit rally always remains with the existing ordinary delivery path.
  if (rallyPoint || yard.rallyPoint) return { status: 'preserve-rally' }
  const spot = findSpot(yard, own, grid, units, null, [], accept)
  return spot ? { status: 'ready', spot } : { status: 'blocked' }
}

function idle(unit) {
  return !unit.factoryExit && !unit.embarkedOnId && !unit.transportOperation && !unit.carrierOperation && !unit.transportTransfer &&
    !unit.target && !unit.moveTarget && !unit.path?.length && !unit.isRetreating && !unit.remoteControlActive &&
    !unit.guardMode && !unit.patrol && !unit.mapHoldPosition && !isReturningForSupplies(unit) &&
    !unit.movement?.isMoving && !(unit.movement?.currentSpeed > 0.01)
}

// Offers ordinary parking paths at the selected own yard only. It never writes
// a vessel's position, route or commands. The caller-supplied path finder must
// return a route to the exact requested legal destination (no adjusted fallback).
export function planOrdinarySupplyClearing({ yard, owner, grid, units, rallyPoint = null, pathTo }) {
  const own = normalizeServiceOwner(owner)
  if (!validYard(yard, own) || !Array.isArray(grid?.[0]) || rallyPoint || yard.rallyPoint || typeof pathTo !== 'function') return []
  const launch = getShipyardLaunchTile(yard, grid)
  if (!launch) return []
  const launchCenter = worldCenter(launch)
  const assigned = []
  const plans = []
  for (const unit of units || []) {
    if (!isOwnOrdinary(unit, own) || !idle(unit)) continue
    const origin = { x: centerTile(unit.x), y: centerTile(unit.y) }
    if (!isTileInShipyardServiceArea(yard, origin.x, origin.y, grid)) continue
    if (distance({ x: unit.x + TILE_SIZE / 2, y: unit.y + TILE_SIZE / 2 }, launchCenter) >= minGap()) continue
    let chosenPath = null
    const spot = findSpot(yard, own, grid, units, unit, assigned, tile => {
      if (distance(worldCenter(tile), launchCenter) < minGap()) return false
      const path = pathTo(unit, tile)
      const end = path?.[path.length - 1]
      if (!Array.isArray(path) || path.length < 2 || end?.x !== tile.x || end?.y !== tile.y) return false
      chosenPath = path
      return true
    })
    if (!spot) continue
    assigned.push(worldCenter(spot))
    plans.push({ id: unit.id, spot, path: chosenPath.slice(1) })
  }
  return plans
}
