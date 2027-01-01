// FEAT-e6a3c5c043fb65f9e0bc75478224f3d7 typed magazines with legacy defaults
import { getPlatformAmmoLoadout } from './mapping.js'
import { getAmmoCapacityKey, getAmmoCurrentKey } from '../../utils/ammunition.js'

export function ensureTypedAmmo(entity) {
  if (!entity) return null
  const loadout = getPlatformAmmoLoadout(entity.type)
  if (!loadout) return null
  if (!entity.typedAmmo || typeof entity.typedAmmo !== 'object') {
    entity.typedAmmo = {}
    const legacyCurrent = readLegacyAmmo(entity)
    const legacyMax = readLegacyMax(entity)
    if (loadout.length === 1 && Number.isFinite(legacyCurrent)) {
      entity.typedAmmo[loadout[0].type] = Math.max(0, Math.min(loadout[0].capacity, Math.floor(legacyCurrent)))
    } else {
      const ratio = legacyMax > 0 && Number.isFinite(legacyCurrent) ? legacyCurrent / legacyMax : 1
      for (const slot of loadout) {
        entity.typedAmmo[slot.type] = Math.max(0, Math.round(slot.capacity * ratio))
      }
    }
    capTypedToEntityMax(entity, loadout)
  } else {
    for (const slot of loadout) {
      if (!Number.isFinite(entity.typedAmmo[slot.type])) {
        entity.typedAmmo[slot.type] = slot.capacity
      }
      entity.typedAmmo[slot.type] = Math.max(0, Math.min(slot.capacity, Math.floor(entity.typedAmmo[slot.type])))
    }
    reconcileTypedWithLegacy(entity, loadout)
    capTypedToEntityMax(entity, loadout)
  }
  syncLegacyFromTyped(entity)
  return entity.typedAmmo
}

function entityMagazineMax(entity, loadout) {
  const catalogCapacity = loadout.reduce((sum, slot) => sum + slot.capacity, 0)
  const legacyMax = readLegacyMax(entity)
  if (Number.isFinite(legacyMax) && legacyMax >= 0) return Math.min(catalogCapacity, legacyMax)
  return catalogCapacity
}

function capTypedToEntityMax(entity, loadout) {
  const max = entityMagazineMax(entity, loadout)
  const total = typedAmmoTotal(entity)
  if (total <= max) return
  let remaining = total - max
  for (let i = loadout.length - 1; i >= 0 && remaining > 0; i -= 1) {
    const slot = loadout[i]
    const take = Math.min(entity.typedAmmo[slot.type] || 0, remaining)
    entity.typedAmmo[slot.type] -= take
    remaining -= take
  }
}

function reconcileTypedWithLegacy(entity, loadout) {
  const legacyCurrent = readLegacyAmmo(entity)
  if (!Number.isFinite(legacyCurrent)) return
  const typedTotal = typedAmmoTotal(entity)
  if (legacyCurrent === typedTotal) return
  // Whole-round losses (firing, workshop restore) shrink the typed magazine.
  if (legacyCurrent < typedTotal) {
    let remaining = typedTotal - Math.max(0, Math.floor(legacyCurrent))
    for (const slot of loadout) {
      if (remaining <= 0) break
      const take = Math.min(entity.typedAmmo[slot.type] || 0, remaining)
      entity.typedAmmo[slot.type] -= take
      remaining -= take
    }
    return
  }
  // Fractional service refill stays on the legacy field until a whole round lands.
  if (legacyCurrent < typedTotal + 1) return
  let remaining = Math.max(0, Math.floor(legacyCurrent) - typedTotal)
  const max = entityMagazineMax(entity, loadout)
  remaining = Math.min(remaining, Math.max(0, max - typedTotal))
  for (const slot of loadout) {
    if (remaining <= 0) break
    const space = Math.max(0, slot.capacity - (entity.typedAmmo[slot.type] || 0))
    const add = Math.min(space, remaining)
    entity.typedAmmo[slot.type] = (entity.typedAmmo[slot.type] || 0) + add
    remaining -= add
  }
}

export function consumeTypedAmmo(entity, ammoType, amount = 1) {
  ensureTypedAmmo(entity)
  if (!entity?.typedAmmo || !Number.isFinite(entity.typedAmmo[ammoType])) return false
  if (entity.typedAmmo[ammoType] < amount) return false
  entity.typedAmmo[ammoType] -= amount
  syncLegacyFromTyped(entity)
  return true
}

export function refillTypedAmmo(entity, ammoType, amount) {
  ensureTypedAmmo(entity)
  const loadout = getPlatformAmmoLoadout(entity?.type)
  const slot = loadout?.find(entry => entry.type === ammoType)
  if (!slot) return 0
  const current = entity.typedAmmo[ammoType] || 0
  const next = Math.min(slot.capacity, current + Math.max(0, amount))
  const gained = next - current
  entity.typedAmmo[ammoType] = next
  syncLegacyFromTyped(entity)
  return gained
}

export function typedAmmoTotal(entity) {
  const loadout = getPlatformAmmoLoadout(entity?.type)
  if (!loadout || !entity.typedAmmo) return 0
  return loadout.reduce((sum, slot) => sum + (entity.typedAmmo[slot.type] || 0), 0)
}

export function typedAmmoCapacity(entity) {
  const loadout = getPlatformAmmoLoadout(entity?.type)
  if (!loadout) return 0
  return loadout.reduce((sum, slot) => sum + slot.capacity, 0)
}

function readLegacyAmmo(entity) {
  const key = getAmmoCurrentKey(entity)
  return entity[key]
}

function readLegacyMax(entity) {
  const key = getAmmoCapacityKey(entity)
  return entity[key]
}

function writeLegacyAmmo(entity, currentKey, maxKey, total, capacity) {
  if (!Number.isFinite(entity[maxKey])) entity[maxKey] = capacity
  const current = entity[currentKey]
  // Keep an in-progress fractional refill instead of snapping back to whole rounds.
  if (Number.isFinite(current) && current > total && current < total + 1) return
  entity[currentKey] = total
}

function syncLegacyFromTyped(entity) {
  const loadout = getPlatformAmmoLoadout(entity.type)
  const total = typedAmmoTotal(entity)
  const capacity = loadout ? entityMagazineMax(entity, loadout) : typedAmmoCapacity(entity)
  if (typeof entity.maxRocketAmmo === 'number') {
    writeLegacyAmmo(entity, 'rocketAmmo', 'maxRocketAmmo', total, capacity)
  } else if (typeof entity.mineCapacity === 'number') {
    writeLegacyAmmo(entity, 'remainingMines', 'mineCapacity', total, capacity)
  } else if (typeof entity.maxAmmo === 'number' && entity.isBuilding) {
    writeLegacyAmmo(entity, 'ammo', 'maxAmmo', total, capacity)
  } else if (typeof entity.maxAmmunition === 'number' || loadout) {
    writeLegacyAmmo(entity, 'ammunition', 'maxAmmunition', total, capacity)
  }
}

export function emptyTypedMagazine(entity) {
  if (!entity) return
  if (entity.typedAmmo && typeof entity.typedAmmo === 'object') {
    for (const key of Object.keys(entity.typedAmmo)) entity.typedAmmo[key] = 0
  }
  if (typeof entity.ammunition === 'number') entity.ammunition = 0
  if (typeof entity.rocketAmmo === 'number') entity.rocketAmmo = 0
  if (typeof entity.remainingMines === 'number') entity.remainingMines = 0
  if (typeof entity.ammo === 'number' && entity.isBuilding) entity.ammo = 0
}
