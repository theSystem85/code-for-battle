import { TILE_SIZE } from '../config.js'
import { hasBuildingFire } from './fireQueries.js'
import { igniteTile } from './fireSystem.js'
import { getOilTrailAt, addTemporaryFlareCell, applyFlameCarpet, flareCarpetAvailable, FLARE_CARPET_COOLDOWN,
  FLARE_CARPET_MAX_CELLS, FLARE_CARPET_TILE_LIFETIME, JET_STEP, JET_TAIL, JET_TRAVEL } from './oilTrails.js'

function launch(unit, points, state, grid) {
  if (!applyFlameCarpet(unit, points, state, grid)) return false
  if (!state.shadowOfWarEnabled || state.visibilityMap?.[unit.tileY]?.[unit.tileX]?.visible) {
    import('../audio/fireAudio.js').then(api => api.playZippoFireCue()).catch(() => {})
  }
  return true
}

export function fireRemoteJet(unit, state, grid) {
  if (!flareCarpetAvailable(unit, state.simulationTime)) return false
  const angle = unit.turretDirection ?? unit.direction ?? 0
  const points = []
  for (let i = 1; i <= 5; i++) {
    points.push({ x: unit.x + (0.5 + i * Math.cos(angle)) * TILE_SIZE,
      y: unit.y + (0.5 + i * Math.sin(angle)) * TILE_SIZE })
  }
  return launch(unit, points, state, grid)
}

// Movement owns pursuit. Only sample a bounded prefix of the current route at
// launch, interpolating sparse waypoints and stopping at the first range exit.
export function updateZippoCombat(unit, state, grid) {
  const now = state.simulationTime || 0
  const jet = unit.flareJet
  if (unit.crew && (!unit.crew.gunner || !unit.crew.commander)) {
    if (jet) unit.flareJet = null
    return
  }
  if (jet) {
    const age = now + FLARE_CARPET_COOLDOWN - unit.flareCarpetReadyAt
    const last = jet.cells.length - 1
    if (age < 0) return
    const cell = jet.cells[Math.min(last, jet.next)]
    const desired = Math.atan2(cell.y * TILE_SIZE - unit.y, cell.x * TILE_SIZE - unit.x)
    const turn = desired - jet.heading
    const fraction = Math.min(1, jet.next ? (age - JET_TRAVEL) / JET_STEP - jet.next + 1 : age / JET_TRAVEL)
    unit.turretDirection = jet.heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.max(0, fraction)
    while (jet.next <= last && age >= JET_TRAVEL + jet.next * JET_STEP) {
      const { x, y } = jet.cells[jet.next++]
      jet.heading = Math.atan2(y * TILE_SIZE - unit.y, x * TILE_SIZE - unit.x)
      unit.turretDirection = jet.heading
      if (!grid[y]?.[x] || grid[y][x].fire) continue
      if (!igniteTile(state, grid, x, y)) addTemporaryFlareCell(state, grid, x, y, FLARE_CARPET_TILE_LIFETIME)
    }
    if (age >= JET_TRAVEL + last * JET_STEP + JET_TAIL) unit.flareJet = null
    return
  }
  const target = unit.target
  if (!target || target.health <= 0 || unit.isRetreating || unit.remoteControlActive) return
  const mobile = target.tileX !== undefined
  const x = mobile ? target.x / TILE_SIZE : target.x + (target.width - 1) / 2
  const y = mobile ? target.y / TILE_SIZE : target.y + (target.height - 1) / 2
  const ux = unit.x / TILE_SIZE, uy = unit.y / TILE_SIZE
  const angle = Math.atan2(y - uy, x - ux)
  const turn = angle - (unit.turretDirection ?? unit.direction ?? 0)
  const rate = unit.turretRotationSpeed || 0.06
  unit.turretDirection = (unit.turretDirection ?? unit.direction ?? 0) +
    Math.max(-rate, Math.min(rate, Math.atan2(Math.sin(turn), Math.cos(turn))))
  if (Math.hypot(x - ux, y - uy) > 5 || !flareCarpetAvailable(unit, now)) return
  const tx = Math.round(x), ty = Math.round(y)
  if (!target.path?.length && (grid[ty]?.[tx]?.fire || getOilTrailAt(state, tx, ty)?.kind === 'carpet')) return
  const points = [{ x: (x + 0.5) * TILE_SIZE, y: (y + 0.5) * TILE_SIZE }]
  if (!mobile && state.partyStates?.some(party => party.partyId === unit.owner && party.aiActive)) {
    appendRaidTargets(points, target, grid, ux, uy)
  }
  if (mobile && target.path?.length) {
    appendRoute(points, target.path, tx, ty, ux, uy)
  }
  if (target.type === 'harvester' && target.harvesting) {
    for (let oy = ty - 1; oy <= ty + 1; oy++) {
      for (let ox = tx - 1; ox <= tx + 1 && points.length < FLARE_CARPET_MAX_CELLS; ox++) {
        if (grid[oy]?.[ox]?.ore && Math.hypot(ox - ux, oy - uy) <= 5) {
          points.push({ x: (ox + 0.5) * TILE_SIZE, y: (oy + 0.5) * TILE_SIZE })
        }
      }
    }
  }
  launch(unit, points, state, grid)
}

// One bounded neighbourhood per AI burst, never an entity-list scan.
// Only sweep the same opponent's structures, once per footprint.
function appendRaidTargets(points, target, grid, ux, uy) {
  const visited = new Set([target])
  for (let y = Math.ceil(uy - 5); y <= uy + 5; y++) {
    for (let x = Math.ceil(ux - 5); x <= ux + 5; x++) {
      const building = grid[y]?.[x]?.building
      if (!building || building.owner !== target.owner || visited.has(building) ||
          building.health <= 0 || building.type === 'street' || building.type === 'concreteWall' ||
          Math.hypot(x - ux, y - uy) > 5) continue
      visited.add(building)
      if (hasBuildingFire(grid, building)) continue
      points.push({ x: (x + 0.5) * TILE_SIZE, y: (y + 0.5) * TILE_SIZE })
      if (points.length === FLARE_CARPET_MAX_CELLS) return
    }
  }
}

function appendRoute(points, path, px, py, ux, uy) {
  for (let i = 0; i < Math.min(path.length, FLARE_CARPET_MAX_CELLS); i++) {
    const point = path[i]
    const dx = point.x - px, dy = point.y - py
    const steps = Math.max(Math.abs(dx), Math.abs(dy))
    for (let j = 1; j <= steps; j++) {
      const tx = Math.round(px + j * dx / steps), ty = Math.round(py + j * dy / steps)
      if (Math.hypot(tx - ux, ty - uy) > 5 || points.length >= FLARE_CARPET_MAX_CELLS) return
      points.push({ x: (tx + 0.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE })
    }
    px = point.x
    py = point.y
  }
}
