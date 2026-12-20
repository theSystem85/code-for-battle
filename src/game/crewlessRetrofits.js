import { TILE_SIZE } from '../config.js'
import { hasBlockingBuilding } from '../utils/buildingPassability.js'
import { isGroundUnit } from '../utils/groundUnit.js'

// FEAT-1ff7f4cea45b4e94b68f91c367c72815: in-game support infrastructure
export const RETROFIT_DURATION_MS = 5000
export const CREWLESS_CENTER_CAPACITY = 10

const ownerOf = owner => owner === 'player' ? 'player1' : owner
const key = entity => entity?.id == null ? null : String(entity.id)
const operational = (b, type) => b?.type === type && key(b) !== null && b.health > 0 &&
  b.constructionFinished !== false && !b.isBeingSold && b.powered !== false && b.isPowered !== false
const sameOwner = (a, b) => typeof a?.owner === 'string' && ownerOf(a.owner) === ownerOf(b?.owner)
const byId = (a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0
const isTransported = unit => Boolean(unit.embarkedOnId || unit.transportOperation || unit.transportTransfer ||
  unit.c5Drop || unit.c5Boarding || unit.factoryExit || unit.towedBy || unit.towedUnit || unit.towedWreck ||
  unit.quadRecoveryOrder || unit.quadRecoveryCargo?.length)

export const isCrewlessCenterOperational = center => operational(center, 'aiCenter') && center.crewlessCapacity !== 0
export const isCrewlessActive = unit => unit?.crewlessInstalled === true && unit.crewlessActive === true
export const isCrewlessOffline = unit => unit?.crewlessInstalled === true && unit.crewlessActive !== true
export const isCrewlessUpgrading = unit => {
  const progress = unit?.crewlessRetrofit?.progressMs ?? 0
  return progress > 0 && progress < RETROFIT_DURATION_MS
}

export function isInCrewlessServiceArea(unit, factory) {
  const x = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
  const y = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)
  if (![x, y, factory.x, factory.y, factory.width, factory.height].every(Number.isFinite)) return false
  const dx = Math.max(factory.x - x, x - (factory.x + factory.width - 1), 0)
  const dy = Math.max(factory.y - y, y - (factory.y + factory.height - 1), 0)
  return dx + dy <= 1
}

export function getCrewlessApproachTile(unit, factory, mapGrid, units = []) {
  return getApproachTiles(unit, factory, mapGrid, units)[0]?.tile ?? null
}

function getApproachTiles(unit, factory, mapGrid, units) {
  const candidates = []
  for (let y = factory.y - 1; y <= factory.y + factory.height; y++) {
    for (let x = factory.x - 1; x <= factory.x + factory.width; x++) {
      const wall = x === factory.x - 1 || x === factory.x + factory.width
      const end = y === factory.y - 1 || y === factory.y + factory.height
      if (wall === end) continue
      const tile = mapGrid?.[y]?.[x]
      if (!tile || tile.type === 'water' || hasBlockingBuilding(tile) || tile.blocked || occupied(unit, units, x, y)) continue
      const d = Math.abs(x * TILE_SIZE - unit.x) + Math.abs(y * TILE_SIZE - unit.y)
      candidates.push({ tile: { x, y }, distance: d })
    }
  }
  return candidates.sort((a, b) => a.distance - b.distance)
}

const occupied = (unit, units, x, y) => units.some(other => other !== unit && other.health > 0 &&
  ((Math.floor((other.x + TILE_SIZE / 2) / TILE_SIZE) === x && Math.floor((other.y + TILE_SIZE / 2) / TILE_SIZE) === y) ||
    (other.path?.at(-1)?.x === x && other.path?.at(-1)?.y === y)))

function getExitTile(unit, factory, mapGrid, units) {
  let nearest = null, distance = Infinity
  for (let y = factory.y - 3; y < factory.y + factory.height + 3; y++) {
    for (let x = factory.x - 3; x < factory.x + factory.width + 3; x++) {
      const tile = mapGrid?.[y]?.[x]
      const dx = Math.max(factory.x - x, x - (factory.x + factory.width - 1), 0)
      const dy = Math.max(factory.y - y, y - (factory.y + factory.height - 1), 0)
      if (dx + dy < 2 || !tile || tile.type === 'water' || hasBlockingBuilding(tile) || tile.blocked || occupied(unit, units, x, y)) continue
      const d = Math.abs(x * TILE_SIZE - unit.x) + Math.abs(y * TILE_SIZE - unit.y)
      if (d < distance) { distance = d; nearest = { x, y } }
    }
  }
  return nearest
}

export function getCrewlessRoster(center, units) {
  const id = key(center)
  const assigned = id === null ? [] : units.filter(unit => unit.health > 0 && sameOwner(unit, center) && (
    unit.crewlessCenterId === id || unit.crewlessRetrofit?.centerId === id))
  return { units: assigned, used: assigned.length, capacity: isCrewlessCenterOperational(center) ? CREWLESS_CENTER_CAPACITY : 0 }
}

export function getCrewlessOrder(unit, factory, _units, _buildings) {
  if (!isGroundUnit(unit) || !(unit.health > 0) || !unit.crew || typeof unit.crew !== 'object' ||
      unit.crewlessInstalled || unit.crewlessRetrofit || isTransported(unit)) {
    return { ok: false, reason: 'Ineligible vehicle' }
  }
  if (!operational(factory, 'droneFactory') || !sameOwner(unit, factory)) {
    return { ok: false, reason: 'An operational owned Drone Factory is required' }
  }
  if (!isInCrewlessServiceArea(unit, factory) && (!unit.crew.driver || !unit.crew.commander)) {
    return { ok: false, reason: 'The vehicle cannot drive to the Drone Factory' }
  }
  return { ok: true, reason: null, centerId: null }
}

export function beginCrewlessRetrofit(unit, factory, units, buildings) {
  const status = getCrewlessOrder(unit, factory, units, buildings)
  if (!status.ok) return false
  unit.crewlessRetrofit = { factoryId: key(factory), centerId: status.centerId, progressMs: 0 }
  return true
}

const touchedBuildings = new WeakSet()
const failedApproaches = new WeakMap()
const RETRY_DELAY_MS = 500

function approachFactory(unit, factory, units, mapGrid, moveToTile, stepMs) {
  if (!mapGrid || !moveToTile || unit.path?.length || !unit.crew?.driver || !unit.crew?.commander || stepMs <= 0) return
  const remaining = (failedApproaches.get(unit.crewlessRetrofit) ?? 0) - stepMs
  if (remaining > 0) {
    failedApproaches.set(unit.crewlessRetrofit, remaining)
    return
  }
  for (const { tile } of getApproachTiles(unit, factory, mapGrid, units)) {
    if (moveToTile(unit, tile) !== false) {
      failedApproaches.delete(unit.crewlessRetrofit)
      return
    }
  }
  failedApproaches.set(unit.crewlessRetrofit, RETRY_DELAY_MS)
}

export function updateCrewlessRetrofits(units, buildings, deltaMs, mapGrid, moveToTile, powerByOwner, onOffline) {
  // Default matches do not create an index, sort, or scan buildings each tick.
  const hasRetrofits = units.some(u => u.crewlessInstalled || u.crewlessRetrofit)
  if (!hasRetrofits && !touchedBuildings.has(buildings)) return
  if (hasRetrofits) touchedBuildings.add(buildings)
  else touchedBuildings.delete(buildings)
  const stepMs = Number.isFinite(deltaMs) ? Math.max(deltaMs, 0) : 0
  const centers = new Map(), factories = new Map()
  const hasPower = building => (powerByOwner?.[building.owner] ?? powerByOwner?.[ownerOf(building.owner)] ?? 0) >= 0
  for (const building of buildings) {
    if (building.type === 'aiCenter') {
      const available = operational(building, 'aiCenter') && hasPower(building)
      building.crewlessUsed = 0
      building.crewlessCapacity = available ? CREWLESS_CENTER_CAPACITY : 0
      if (available) {
        const owner = ownerOf(building.owner)
        if (!centers.has(owner)) centers.set(owner, [])
        centers.get(owner).push({ id: key(building), used: 0, building })
      }
    } else if (building.type === 'droneFactory') {
      if (building.crewlessRetrofitProgressMs != null) building.crewlessRetrofitProgressMs = null
      if (operational(building, 'droneFactory')) factories.set(key(building), building)
    }
  }
  for (const entries of centers.values()) entries.sort(byId)
  const owned = new Set()
  const newlyOfflineOwners = onOffline ? new Set() : null
  const relevant = units.filter(u => u.crewlessInstalled || u.crewlessRetrofit)
  relevant.sort((a, b) => Number(isCrewlessActive(b)) - Number(isCrewlessActive(a)) ||
    Number(Boolean(b.crewlessInstalled)) - Number(Boolean(a.crewlessInstalled)) ||
    Number((b.crewlessRetrofit?.progressMs ?? 0) > 0) - Number((a.crewlessRetrofit?.progressMs ?? 0) > 0) || byId(a, b))
  // Reserve surviving active assignments before displaced units compete for
  // spare capacity. Recovering a vehicle must not evict an existing subscriber.
  const retained = new Map()
  for (const unit of relevant) {
    if (!(unit.health > 0) || !isCrewlessActive(unit)) continue
    const center = centers.get(ownerOf(unit.owner))?.find(c =>
      c.id === unit.crewlessCenterId && c.used < CREWLESS_CENTER_CAPACITY)
    if (center) {
      retained.set(unit, center)
      center.building.crewlessUsed = ++center.used
    }
  }
  for (const unit of relevant) {
    const order = unit.crewlessRetrofit
    const factory = order ? factories.get(order.factoryId) : null
    if (!(unit.health > 0) || (order && (!sameOwner(unit, factory) || isTransported(unit)))) {
      unit.crewlessRetrofit = null
      unit.crewlessCenterId = null
      unit.crewlessActive = false
      continue
    }
    const available = centers.get(ownerOf(unit.owner))
    const preferred = unit.crewlessCenterId
    const center = retained.get(unit) ?? available?.find(c => c.id === preferred && c.used < CREWLESS_CENTER_CAPACITY) ??
      available?.find(c => c.used < CREWLESS_CENTER_CAPACITY)
    if (unit.crewlessInstalled) {
      if (!center && isCrewlessActive(unit)) newlyOfflineOwners?.add(ownerOf(unit.owner))
      if (center && !retained.has(unit)) center.building.crewlessUsed = ++center.used
      unit.crewlessCenterId = center?.id ?? null
      unit.crewlessActive = Boolean(center)
      unit.crew = null
      continue
    }

    const atFactory = isInCrewlessServiceArea(unit, factory)
    if (order.progressMs < RETROFIT_DURATION_MS) {
      if (!atFactory) {
        order.progressMs = 0
        approachFactory(unit, factory, units, mapGrid, moveToTile, stepMs)
        continue
      }
      if (owned.has(factory)) continue
      owned.add(factory)
      if (hasPower(factory)) order.progressMs = Math.min(RETROFIT_DURATION_MS, order.progressMs + stepMs)
      factory.crewlessRetrofitProgressMs = order.progressMs
      if (order.progressMs < RETROFIT_DURATION_MS) continue
    }
    // Before removing a stationary vehicle's crew, clear the factory bay via
    // normal movement. Do not ask an offline unit to move afterwards.
    if (atFactory && moveToTile && mapGrid && unit.crew?.driver && unit.crew?.commander) {
      if (!unit.path?.length) {
        const exit = getExitTile(unit, factory, mapGrid, units)
        if (exit && moveToTile(unit, exit) !== false) continue
      } else {
        continue
      }
    }
    if (center) center.building.crewlessUsed = ++center.used
    else newlyOfflineOwners?.add(ownerOf(unit.owner))
    unit.crew = null
    unit.crewlessInstalled = true
    unit.crewlessActive = Boolean(center)
    unit.crewlessCenterId = center?.id ?? null
    unit.crewlessRetrofit = null
    if (owned.has(factory)) factory.crewlessRetrofitProgressMs = null
    const rally = factory.rallyPoint
    if (center && moveToTile && Number.isInteger(rally?.x) && Number.isInteger(rally?.y)) {
      // The factory also launches aircraft, whose rally point may be over water.
      const tile = mapGrid?.[rally.y]?.[rally.x]
      if (!mapGrid || (tile && tile.type !== 'water' && tile.type !== 'rock' && !tile.blocked && !hasBlockingBuilding(tile))) {
        moveToTile(unit, rally)
      }
    }
  }
  for (const owner of newlyOfflineOwners ?? []) onOffline(owner)
}
