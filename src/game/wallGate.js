// FEAT-4f46b6f964d54549ab85d7c88c2084b2: ordinary game-world gate access and presentation.

import { TILE_SIZE } from '../config.js'
import { diplomacyOwner, areAllied } from './diplomacy.js'
import { gameState } from '../gameState.js'

export const WALL_GATE_TYPES = ['wallGateHorizontal', 'wallGateVertical']
export const isWallGate = building => WALL_GATE_TYPES.includes(building?.type)
export function gateAccessAllowed(gate, owner, state = gameState) {
  return isWallGate(gate) && Boolean(owner && gate.owner) && gate.health > 0 && !gate.isBeingSold &&
    gate.constructionFinished !== false && (diplomacyOwner(owner) === diplomacyOwner(gate.owner) || areAllied(state, owner, gate.owner))
}
export function gateOpenFor(gate, owner, state = gameState) {
  return gateAccessAllowed(gate, owner, state) && gate.gateLowered === 1
}

// Purely game-world traffic, driven by the existing simulation clock.
// A gate holds its visual position while paused and does not close on a vehicle.
export function advanceWallGate(gate, units, now, state) {
  if (!isWallGate(gate)) return
  const dt = Math.max(0, Math.min(250, now - (gate.gateLastUpdate ?? now)))
  gate.gateLastUpdate = now
  if (gate.powerDisconnected) return
  const left = gate.x * TILE_SIZE
  const top = gate.y * TILE_SIZE
  const right = left + gate.width * TILE_SIZE
  const bottom = top + gate.height * TILE_SIZE
  let nearby = false
  let occupied = false
  for (const unit of units) {
    if (!unit || unit.health <= 0 || unit.isNaval || unit.isAirUnit || unit.isAirborne || unit.transportedBy) continue
    const cx = unit.x + TILE_SIZE / 2
    const cy = unit.y + TILE_SIZE / 2
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue
    if (cx >= left - TILE_SIZE / 2 && cx < right + TILE_SIZE / 2 && cy >= top - TILE_SIZE / 2 && cy < bottom + TILE_SIZE / 2) occupied = true
    if (gateAccessAllowed(gate, unit.owner, state) && (unit.moveTarget || unit.path?.length) && cx >= left - 3 * TILE_SIZE && cx <= right + 3 * TILE_SIZE && cy >= top - 3 * TILE_SIZE && cy <= bottom + 3 * TILE_SIZE) nearby = true
    if (nearby && occupied) break
  }
  const previous = gate.gateLowered ?? 0
  gate.gateLowered = Math.min(1, Math.max(0, previous + (nearby || (occupied && previous > 0) ? dt : -dt) / 300))
}
