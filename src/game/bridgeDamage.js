import { TILE_SIZE } from '../config.js'
import { collapseTimes, bridges, eachDeck, BRIDGE_HP } from './bridgeRoads.js'
import { clearPathCache } from './pathCache.js'
import { clearFlowFields } from './flowField.js'
import { addFixedOccupancy } from './occupancyTags.js'
import { notifyTopologyMutation } from '../rendering/prepared/mapMutationNotifier.js'

function bounds(span) {
  return { left: span.x, top: span.y, right: span.x + (span.vertical ? 2 : span.length),
    bottom: span.y + (span.vertical ? span.length : 2) }
}

// Include smoothed path segments whose endpoints are both off the deck.
function crossesDeck(path, x, y, box) {
  if (!Array.isArray(path)) return false
  for (const point of path) {
    if (Math.min(x, point.x) < box.right && Math.max(x, point.x) >= box.left &&
        Math.min(y, point.y) < box.bottom && Math.max(y, point.y) >= box.top) return true
    x = point.x
    y = point.y
  }
  return false
}

function updateSpan(grid, state, span, health, units) {
  if (health === span.health) return
  const box = bounds(span)
  span.health = health
  if (health > 0 || span.broken) return
  span.broken = true
  collapseTimes.set(span, performance.now())
  eachDeck(span, (x, y) => {
    const tile = grid[y][x]
    if (tile.bridge !== span) return
    delete tile.bridge
    tile.bridgeGap = true
    tile.type = 'water'
    delete tile.decal
    const row = state.occupancyMap?.[y]
    if (row) row[x] = addFixedOccupancy(row[x])
  })
  notifyTopologyMutation(grid, box)
  clearPathCache()
  clearFlowFields()
  for (const unit of units || []) {
    if (unit.isNaval || unit.type === 'hovercraft' || unit.embarkedOnId || unit.c5Drop ||
        ((unit.isAirUnit || unit.type === 'apache' || unit.type === 'f35') && unit.flightState !== 'grounded')) continue
    const x = Math.floor(unit.x / TILE_SIZE + .5)
    const y = Math.floor(unit.y / TILE_SIZE + .5)
    if (x >= box.left && x < box.right && y >= box.top && y < box.bottom) {
      unit.health = 0
    } else if (crossesDeck(unit.path, x, y, box)) {
      unit.path = []
      unit.lastPathCalcTime = 0
    }
  }
}

export function damageBridges(grid, state, units, x, y, damage, radius, constant = false) {
  if (!(damage > 0) || !Number.isFinite(damage)) return
  for (const span of bridges(grid)) {
    if (!span.health) continue
    const box = bounds(span)
    const dx = Math.max(box.left * TILE_SIZE - x, 0, x - box.right * TILE_SIZE)
    const dy = Math.max(box.top * TILE_SIZE - y, 0, y - box.bottom * TILE_SIZE)
    const distance = Math.hypot(dx, dy)
    if (distance > 0 && !(distance < radius)) continue
    const amount = constant || !distance ? damage : damage * (1 - distance / radius)
    updateSpan(grid, state, span, Math.max(0, span.health - amount), units)
  }
}

function reopen(grid, state, span) {
  eachDeck(span, (x, y) => {
    const tile = grid[y][x]
    tile.type = 'street'
    delete tile.bridgeGap
    tile.bridge = span
    const row = state.occupancyMap?.[y]
    if (row) row[x] = addFixedOccupancy(row[x], -1)
  })
  delete span.broken
  collapseTimes.delete(span)
  notifyTopologyMutation(grid, bounds(span))
  clearPathCache()
  clearFlowFields()
}

export function repairBridge(grid, state, span, amount, units) {
  if (!Number.isFinite(amount) || amount <= 0) return
  const next = Math.min(BRIDGE_HP, span.health + amount)
  if (span.broken && next === BRIDGE_HP) {
    // Leave the last point pending if a surface unit is using the gap.
    let obstructed = false
    eachDeck(span, (x, y) => {
      const tile = grid[y][x]
      if (tile.type !== 'water' || tile.building || tile.seedCrystal) obstructed = true
    })
    const occupied = units.some(u => {
      if (u.isNaval || u.health <= 0 || u.embarkedOnId || (u.isAirUnit && u.flightState !== 'grounded')) return false
      const x = Math.floor(u.x / TILE_SIZE + .5)
      const y = Math.floor(u.y / TILE_SIZE + .5)
      return x >= span.x && x < span.x + (span.vertical ? 2 : span.length) &&
        y >= span.y && y < span.y + (span.vertical ? span.length : 2)
    })
    if (obstructed || occupied) {
      span.health = BRIDGE_HP - 1
      return
    }
    reopen(grid, state, span)
  }
  span.health = next
}

export function applyBridgeSnapshot(grid, state, records) {
  if (!Array.isArray(records)) return
  for (const span of bridges(grid)) {
    const record = records.find(r => r?.x === span.x && r.y === span.y)
    if (!Number.isFinite(record?.health) || record.health < 0 || record.health > BRIDGE_HP) continue
    const broken = record.health === 0 || record.broken === true
    if (broken && !span.broken) updateSpan(grid, state, span, 0)
    if (!broken && span.broken) reopen(grid, state, span)
    span.health = record.health
  }
}
