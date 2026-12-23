// FEAT-ab812e8e21be481eb8d04867a3f084db
// Abstract, fictional RTS terrain/status effects. All durations, chances and
// HP changes are gameplay constants, not a physical model.
import { FIRE_EXTINGUISH_SECONDS, TILE_SIZE } from '../config.js'
import { gameRandom } from '../utils/gameRandom.js'

export const OIL_TRAIL_LIMIT = 192
export const OIL_TRAIL_LIFETIME = 45000
export const OIL_GLOW_LIFETIME = 4500
// IMP-68b867fc5169434cb0c3c4eb42967307: independent lifetime of the manually painted game status.
export const FLARE_CARPET_TILE_LIFETIME = 20000
export const OIL_GLOW_DELAY = 350
export const FLARE_TANK_TYPE = 'flareTank'
export const FLARE_CARPET_MAX_CELLS = 24
export const FLARE_CARPET_COOLDOWN = 8000
const corners = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const trailNeighbours = [...corners, [1, 1], [1, -1], [-1, 1], [-1, -1]]
const indexByState = new WeakMap()

const eligible = unit => unit && unit.health > 0 && !unit.isBuilding && !unit.isAirUnit &&
  !unit.isNaval && !unit.embarkedOnId && !unit.c5Drop && Number.isFinite(unit.gas) && unit.maxGas > 0
const tileKey = (x, y) => y * 65536 + x
const isValidTile = (grid, x, y) => Number.isInteger(x) && Number.isInteger(y) &&
  grid?.[y]?.[x] && grid[y][x].type !== 'water'

function getIndex(state) {
  const trails = state.oilTrails ||= []
  let index = indexByState.get(state)
  if (index?.trails === trails) return index
  index = { trails, byTile: new Map(), litCount: 0 }
  for (const trail of trails) {
    index.byTile.set(tileKey(trail.x, trail.y), trail)
    if (trail.litAt != null) index.litCount++
  }
  indexByState.set(state, index)
  return index
}

function removeTrail(index, i) {
  const trail = index.trails[i]
  if (trail.litAt != null) index.litCount--
  index.byTile.delete(tileKey(trail.x, trail.y))
  index.trails.splice(i, 1)
}

export function readOilLeakState(unit) {
  return {
    oilLeakActive: unit.oilLeakActive === true,
    oilLeakObservedHealth: Number.isFinite(unit.oilLeakObservedHealth) ? unit.oilLeakObservedHealth : unit.health,
    oilLeakLastX: Number.isInteger(unit.oilLeakLastX) ? unit.oilLeakLastX : null,
    oilLeakLastY: Number.isInteger(unit.oilLeakLastY) ? unit.oilLeakLastY : null,
    oilBurningUntil: Math.max(0, Number(unit.oilBurningUntil) || 0)
  }
}

export function restoreOilTrails(state, grid, records, sourceTime = state.simulationTime || 0) {
  state.oilTrails = []
  indexByState.delete(state)
  const index = getIndex(state)
  if (!Array.isArray(records)) return
  const now = state.simulationTime || 0
  const offset = now - (Number.isFinite(sourceTime) ? sourceTime : now)
  for (const record of records.slice(-OIL_TRAIL_LIMIT)) {
    if (!record || !isValidTile(grid, record.x, record.y) || !Number.isFinite(record.expiresAt) ||
        record.expiresAt + offset <= now || index.byTile.has(tileKey(record.x, record.y))) continue
    const lifetime = record.kind === 'carpet' ? FLARE_CARPET_TILE_LIFETIME : OIL_TRAIL_LIFETIME
    const trail = { x: record.x, y: record.y, expiresAt: Math.min(now + lifetime, record.expiresAt + offset),
      litAt: Number.isFinite(record.litAt) ? Math.min(now, record.litAt + offset) : null,
      ...(record.kind === 'carpet' ? { kind: 'carpet' } : {}),
      ...(record.suppression > 0 ? { suppression: Math.min(FIRE_EXTINGUISH_SECONDS, record.suppression) } : {}) }
    if (trail.litAt != null) {
      const litExpiresAt = trail.litAt + (trail.kind === 'carpet' ? FLARE_CARPET_TILE_LIFETIME : OIL_GLOW_LIFETIME)
      if (litExpiresAt <= now) continue
      if (trail.kind === 'carpet') trail.expiresAt = Math.min(trail.expiresAt, litExpiresAt)
    }
    index.trails.push(trail)
    index.byTile.set(tileKey(trail.x, trail.y), trail)
    if (trail.litAt != null) index.litCount++
  }
}

function addOilTrail(state, grid, x, y) {
  if (!isValidTile(grid, x, y) || grid[y][x].building) return
  const index = getIndex(state)
  const now = state.simulationTime || 0
  const key = tileKey(x, y)
  const current = index.byTile.get(key)
  if (current) {
    if (current.litAt == null) current.expiresAt = now + OIL_TRAIL_LIFETIME
    return
  }
  if (index.trails.length >= OIL_TRAIL_LIMIT) removeTrail(index, 0)
  const trail = { x, y, expiresAt: now + OIL_TRAIL_LIFETIME, litAt: null }
  index.trails.push(trail)
  index.byTile.set(key, trail)
}

// Called in the existing unit maintenance pass, not an additional map scan.
// The idle/safe path only observes health; tile work occurs for active leaks.
export function observeOilLeak(unit, state, grid, random = gameRandom) {
  if (!eligible(unit)) return
  const previous = unit.oilLeakObservedHealth
  if (previous !== unit.health) unit.oilLeakObservedHealth = unit.health
  if (unit.health >= unit.maxHealth) {
    if (unit.oilLeakActive) {
      unit.oilLeakActive = false
      unit.oilLeakLastX = null
      unit.oilLeakLastY = null
    }
    return
  }
  if (!unit.oilLeakActive && Number.isFinite(previous) && previous - unit.health >= 1 && random() < 0.25) {
    unit.oilLeakActive = true
    unit.oilLeakLastX = null
    unit.oilLeakLastY = null
  }
  if (!unit.oilLeakActive || unit.gas <= 0) return
  const x = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const y = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  if (x === unit.oilLeakLastX && y === unit.oilLeakLastY) return
  addOilTrail(state, grid, x, y)
  unit.oilLeakLastX = x
  unit.oilLeakLastY = y
}

function markLit(index, trail, now) {
  if (trail.litAt != null) return false
  trail.litAt = now
  trail.expiresAt = now + OIL_GLOW_LIFETIME
  index.litCount++
  return true
}

// Generic game event hook. Only an existing in-game trail can receive the
// status. No world/terrain alteration or physical propagation model.
export function activateOilTrailEffect(state, grid, x, y) {
  if (!state.oilTrails?.length || !isValidTile(grid, x, y)) return false
  const index = getIndex(state)
  const trail = index.byTile.get(tileKey(x, y))
  const now = state.simulationTime || 0
  return !!trail && trail.expiresAt > now && markLit(index, trail, now)
}

// Fictional game marker, not a projectile or a physical weapon simulation.
function addTemporaryFlareCell(state, grid, x, y, lifetime = OIL_GLOW_LIFETIME) {
  if (!isValidTile(grid, x, y)) return false
  const index = getIndex(state)
  const now = state.simulationTime || 0
  const existing = index.byTile.get(tileKey(x, y))
  if (existing) return markLit(index, existing, now)
  if (index.trails.length >= OIL_TRAIL_LIMIT) removeTrail(index, 0)
  const trail = { x, y, kind: 'carpet', expiresAt: now + lifetime, litAt: now }
  index.trails.push(trail)
  index.byTile.set(tileKey(x, y), trail)
  index.litCount++
  return true
}

export function flareCarpetAvailable(unit, now) {
  return unit?.type === FLARE_TANK_TYPE && unit.health > 0 && !unit.factoryExit && !unit.embarkedOnId &&
    !unit.transportOperation && !unit.transportTransfer && !unit.transportBoardingLocked &&
    (!unit.crew || unit.crew.commander) && (unit.flareCarpetReadyAt || 0) <= now
}

export function readFlareCarpetState(unit) {
  return unit?.type === FLARE_TANK_TYPE ? { flareCarpetReadyAt: Math.max(0, Number(unit.flareCarpetReadyAt) || 0) } : {}
}

// Purely abstract, local game board cells drawn by a human player. Fixed
// proximity and cell budget are fictional balance rules, not weapon range.
export function applyFlameCarpet(unit, points, state, grid) {
  const now = state.simulationTime || 0
  if (!flareCarpetAvailable(unit, now) || !Array.isArray(points) || !points.length || points.length > FLARE_CARPET_MAX_CELLS ||
      points.some(point => !Number.isFinite(point?.x) || !Number.isFinite(point?.y))) return false
  const cx = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const cy = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  let changed = false
  for (const point of points) {
    const x = Math.floor(point.x / TILE_SIZE), y = Math.floor(point.y / TILE_SIZE)
    if (Math.abs(x - cx) > 5 || Math.abs(y - cy) > 5 || !isValidTile(grid, x, y) || grid[y][x].type === 'rock') continue
    if (addTemporaryFlareCell(state, grid, x, y, FLARE_CARPET_TILE_LIFETIME)) changed = true
  }
  if (changed) unit.flareCarpetReadyAt = now + FLARE_CARPET_COOLDOWN
  return changed
}

export function markFlareDestruction(unit, state, grid) {
  if (unit?.type !== FLARE_TANK_TYPE) return
  const x = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const y = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  addTemporaryFlareCell(state, grid, x, y)
  for (const [dx, dy] of corners) addTemporaryFlareCell(state, grid, x + dx, y + dy)
}

export function getOilTrailAt(state, x, y) {
  if (!state?.oilTrails?.length) return null
  const trail = getIndex(state).byTile.get(tileKey(x, y))
  // Water service runs before the expiry sweep, so never expose a stale mark.
  return trail?.expiresAt > (state.simulationTime || 0) ? trail : null
}

export function suppressOilTrailEffect(state, trail, seconds) {
  if (!state?.oilTrails?.length || !trail || !(seconds > 0)) return false
  const index = getIndex(state)
  if (!(trail.expiresAt > (state.simulationTime || 0)) || index.byTile.get(tileKey(trail.x, trail.y)) !== trail) return false
  trail.sprayed = true
  trail.suppression = (trail.suppression || 0) + seconds
  if (trail.suppression >= FIRE_EXTINGUISH_SECONDS) removeTrail(index, index.trails.indexOf(trail))
  return true
}

export function updateOilTrailEffects(state, grid, units, delta) {
  if (!state.oilTrails?.length) return
  const index = getIndex(state)
  const now = state.simulationTime || 0
  // Bounded active-list scan (192 max), indexed tile queries only.
  for (let i = index.trails.length - 1; i >= 0; i--) {
    const trail = index.trails[i]
    if (trail.expiresAt <= now) {
      removeTrail(index, i)
      continue
    }
    if (trail.litAt == null && grid?.[trail.y]?.[trail.x]?.fire) markLit(index, trail, now)
    if (trail.sprayed || trail.litAt == null || now - trail.litAt < OIL_GLOW_DELAY) continue
    for (const [dx, dy] of trailNeighbours) {
      const next = index.byTile.get(tileKey(trail.x + dx, trail.y + dy))
      if (next && !next.sprayed && next.expiresAt > now) markLit(index, next, now)
    }
  }
  for (const trail of index.trails) if (trail.sprayed) trail.sprayed = false
  if (index.litCount === 0 || !(delta > 0)) return
  for (const trail of index.trails) {
    if (trail.litAt == null || trail.kind !== 'carpet') continue
    const building = grid?.[trail.y]?.[trail.x]?.building
    if (!building || building.health <= 0) continue
    let loss = 2 * delta / 1000
    if (building.owner === state.humanPlayer && globalThis.window?.cheatSystem) loss = window.cheatSystem.preventDamage(building, loss)
    if (loss > 0) {
      building.health = Math.max(0, building.health - loss)
      building.destroyedCause = 'fire'
      building.lastAttackedTime = now
      building.needsRepairPause = true
    }
  }
  // The damage is a fixed arcade HP value, independent of movement, materials,
  // weapon type or terrain. Never affect aircraft or carried units.
  for (const unit of units) {
    if (!unit || unit.health <= 0 || unit.isAirUnit || unit.embarkedOnId || unit.c5Drop) continue
    const x = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
    const y = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
    const trail = index.byTile.get(tileKey(x, y))
    if (trail?.litAt == null) continue
    if (unit.oilLeakActive) unit.oilBurningUntil = now + OIL_GLOW_LIFETIME
    let loss = 2 * delta / 1000
    if (unit.owner === state.humanPlayer && globalThis.window?.cheatSystem) loss = window.cheatSystem.preventDamage(unit, loss)
    if (loss > 0) unit.health = Math.max(0, unit.health - loss)
  }
}

// A leaking game sprite which encounters the luminous marker gains a finite
// visual status. If it moves away, the same small abstract HP effect continues
// until the simulation clock expires; it is never charged twice on a marked cell.
export function updateOilBurningUnit(unit, state, delta) {
  if (!unit?.oilBurningUntil) return
  const now = state.simulationTime || 0
  if (unit.oilBurningUntil <= now || !eligible(unit) || unit.health >= unit.maxHealth) {
    unit.oilBurningUntil = 0
    return
  }
  const x = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const y = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  if (getOilTrailAt(state, x, y)?.litAt != null) return
  let loss = 2 * delta / 1000
  if (unit.owner === state.humanPlayer && globalThis.window?.cheatSystem) loss = window.cheatSystem.preventDamage(unit, loss)
  if (loss > 0) unit.health = Math.max(0, unit.health - loss)
}
