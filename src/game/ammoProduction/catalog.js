// FEAT-e6a3c5c043fb65f9e0bc75478224f3d7 ammunition catalog
import catalog from '../../data/ammoCatalog.json'

export const AMMO_CATALOG = catalog
export const AMMO_TYPE_IDS = Object.freeze(Object.keys(catalog.types))
export const TRUCK_PAYLOAD_KG = catalog.truck.payloadKg
export const TNT_USD_PER_EQUIVALENT = catalog.tntUsdPerEquivalent
export const SILO_CAPACITY_TNT = catalog.siloCapacityTnt
export const DEPOT_CAPACITY_KG = catalog.depotCapacityKg
export const AMMO_BATCH_DURATION_MS = catalog.batchDurationMs

export function getAmmoType(typeId) {
  return catalog.types[typeId] || null
}

export function ammoWeightKg(typeId, count = 1) {
  const entry = getAmmoType(typeId)
  if (!entry) return 0
  return entry.weightKg * Math.max(0, count)
}

export function ammoTntCost(typeId, count = 1) {
  const entry = getAmmoType(typeId)
  if (!entry) return 0
  const perUnit = Math.max(1, Math.ceil(entry.priceUsd / TNT_USD_PER_EQUIVALENT))
  return perUnit * Math.max(0, count)
}

export function emptyAmmoCounts() {
  const counts = {}
  for (const id of AMMO_TYPE_IDS) counts[id] = 0
  return counts
}

export function cloneAmmoCounts(source) {
  const counts = emptyAmmoCounts()
  if (!source || typeof source !== 'object') return counts
  for (const id of AMMO_TYPE_IDS) {
    const value = Number(source[id])
    counts[id] = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  }
  return counts
}

export function totalAmmoWeightKg(counts) {
  let total = 0
  if (!counts || typeof counts !== 'object') return 0
  for (const id of AMMO_TYPE_IDS) {
    const value = Number(counts[id])
    if (Number.isFinite(value) && value > 0) total += ammoWeightKg(id, Math.floor(value))
  }
  return total
}

export function remainingTruckCapacityKg(counts) {
  return Math.max(0, TRUCK_PAYLOAD_KG - totalAmmoWeightKg(counts))
}

export function maxFitCount(typeId, counts) {
  const weight = ammoWeightKg(typeId, 1)
  if (weight <= 0) return 0
  return Math.floor(remainingTruckCapacityKg(counts) / weight)
}

export function sortedLoadedAmmoLines(counts) {
  const safe = cloneAmmoCounts(counts)
  return AMMO_TYPE_IDS
    .map(id => ({ id, count: safe[id], name: catalog.types[id].displayName }))
    .filter(line => line.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

export function fullResupplyWeightKg({ tankCount = 5, tankMagazine = 42, howitzerCount = 3, howitzerMagazine = 40 } = {}) {
  return tankCount * tankMagazine * catalog.types.tankShell120.weightKg
    + howitzerCount * howitzerMagazine * catalog.types.artilleryShell.weightKg
}
