import { TILE_SIZE } from '../config.js'

const HALF_TILE = TILE_SIZE / 2

export function isQuadcopterLandTile(map, x, y) {
  const tile = map?.[y]?.[x]
  return Boolean(tile && (tile.type === 'land' || tile.type === 'street') &&
    !tile.bridge && !tile.isBridge && !tile.building && !tile.seedCrystal && !tile.impassable)
}

export function isQuadcopterLandingPoint(map, x, y) {
  return isQuadcopterLandTile(map, Math.floor((x + HALF_TILE) / TILE_SIZE), Math.floor((y + HALF_TILE) / TILE_SIZE))
}

// Bounded nearest-land search, used only when there is no cached safe point
// or a flight is about to spend its coastal reserve. Stable ties use row/column.
export function findQuadcopterShore(map, x, y, budget) {
  const tileX = Math.floor((x + HALF_TILE) / TILE_SIZE)
  const tileY = Math.floor((y + HALF_TILE) / TILE_SIZE)
  const maxY = map.length - 1
  const maxX = (map[0]?.length || 0) - 1
  const maxRing = Math.min(Math.ceil(budget / TILE_SIZE + 0.5), Math.max(maxX, maxY))
  let best = null
  let bestSq = budget * budget
  function consider(tx, ty) {
    if (!isQuadcopterLandTile(map, tx, ty)) return
    const px = tx * TILE_SIZE
    const py = ty * TILE_SIZE
    const dx = px - x
    const dy = py - y
    const distanceSq = dx * dx + dy * dy
    if (distanceSq > bestSq || (distanceSq === bestSq && best && (py > best.y || (py === best.y && px >= best.x)))) return
    bestSq = distanceSq
    best = { x: px, y: py }
  }
  consider(tileX, tileY)
  for (let ring = 1; ring <= maxRing && (ring * TILE_SIZE - HALF_TILE) ** 2 <= bestSq; ring++) {
    for (let tx = Math.max(0, tileX - ring); tx <= Math.min(maxX, tileX + ring); tx++) {
      if (tileY - ring >= 0) consider(tx, tileY - ring)
      if (tileY + ring <= maxY) consider(tx, tileY + ring)
    }
    for (let ty = Math.max(0, tileY - ring + 1); ty < Math.min(maxY + 1, tileY + ring); ty++) {
      if (tileX - ring >= 0) consider(tileX - ring, ty)
      if (tileX + ring <= maxX) consider(tileX + ring, ty)
    }
  }
  return best
}

function reserveAllowsStep(anchor, nextX, nextY, distanceLeft) {
  return anchor && Math.hypot(anchor.x - nextX, anchor.y - nextY) <= distanceLeft + 1e-8
}

function rememberGround(unit, x, y) {
  if (!unit.quadcopterLastGround) unit.quadcopterLastGround = { x, y }
  else {
    unit.quadcopterLastGround.x = x
    unit.quadcopterLastGround.y = y
  }
  unit.quadcopterShoreSearchDone = false
}

export function reserveQuadcopterShore(unit, map, nextX, nextY, battery, travel) {
  if (isQuadcopterLandingPoint(map, nextX, nextY)) {
    rememberGround(unit, nextX, nextY)
    return null
  }
  if (isQuadcopterLandingPoint(map, unit.x, unit.y)) rememberGround(unit, unit.x, unit.y)
  let anchor = unit.quadcopterLastGround
  if (anchor && !isQuadcopterLandingPoint(map, anchor.x, anchor.y)) {
    anchor = null
    unit.quadcopterLastGround = null
    unit.quadcopterShoreSearchDone = false
  }
  const remaining = battery - travel
  if (reserveAllowsStep(anchor, nextX, nextY, remaining)) return null
  if (!unit.quadcopterShoreSearchDone) {
    const nearest = findQuadcopterShore(map, unit.x, unit.y, battery)
    unit.quadcopterShoreSearchDone = true
    if (nearest && (!anchor || Math.hypot(nearest.x - unit.x, nearest.y - unit.y) < Math.hypot(anchor.x - unit.x, anchor.y - unit.y))) {
      anchor = nearest
      unit.quadcopterLastGround = nearest
    }
    if (reserveAllowsStep(anchor, nextX, nextY, remaining)) return null
  }
  return anchor && Math.hypot(anchor.x - unit.x, anchor.y - unit.y) <= battery + 1e-8
    ? { x: anchor.x, y: anchor.y }
    : null
}
