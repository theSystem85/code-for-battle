// FEAT-e6a3c5c043fb65f9e0bc75478224f3d7 ammo production economy
import {
  AMMO_BATCH_DURATION_MS,
  AMMO_TYPE_IDS,
  DEPOT_CAPACITY_KG,
  SILO_CAPACITY_TNT,
  ammoTntCost,
  cloneAmmoCounts,
  emptyAmmoCounts,
  getAmmoType,
  totalAmmoWeightKg
} from './catalog.js'

export function createAmmoEconomyState() {
  return {
    legacyFreeResupply: false,
    owners: {}
  }
}

export function ensureOwnerEconomy(economy, owner) {
  let state = economy.owners[owner]
  if (!state) {
    state = economy.owners[owner] = {
      sulfurTnt: 0,
      depot: emptyAmmoCounts(),
      batches: []
    }
  }
  if (!state.depot || typeof state.depot !== 'object') {
    state.depot = emptyAmmoCounts()
  } else {
    for (const id of AMMO_TYPE_IDS) {
      if (!Number.isFinite(state.depot[id])) state.depot[id] = 0
    }
  }
  if (!Array.isArray(state.batches)) state.batches = []
  if (!Number.isFinite(state.sulfurTnt)) state.sulfurTnt = 0
  return state
}

export function ownerHasFilledSilo(buildings, owner) {
  return (buildings || []).some(building =>
    building &&
    building.type === 'sulfurSilo' &&
    building.owner === owner &&
    building.health > 0 &&
    building.constructionFinished !== false &&
    (building.sulfurTnt || 0) >= (building.siloCapacityTnt || SILO_CAPACITY_TNT)
  )
}

export function totalOwnerSulfurTnt(buildings, owner) {
  return (buildings || []).reduce((sum, building) => {
    if (!building || building.type !== 'sulfurSilo' || building.owner !== owner || building.health <= 0) return sum
    return sum + Math.max(0, building.sulfurTnt || 0)
  }, 0)
}

export function spendOwnerSulfur(buildings, owner, amount) {
  let remaining = Math.max(0, amount)
  const silos = (buildings || [])
    .filter(building => building && building.type === 'sulfurSilo' && building.owner === owner && building.health > 0)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
  for (const silo of silos) {
    if (remaining <= 0) break
    const take = Math.min(silo.sulfurTnt || 0, remaining)
    silo.sulfurTnt = Math.max(0, (silo.sulfurTnt || 0) - take)
    remaining -= take
  }
  return remaining <= 0
}

export function addSulfurToSilos(buildings, owner, amount) {
  let remaining = Math.max(0, amount)
  const silos = (buildings || [])
    .filter(building => building && building.type === 'sulfurSilo' && building.owner === owner && building.health > 0)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
  for (const silo of silos) {
    if (remaining <= 0) break
    const capacity = silo.siloCapacityTnt || SILO_CAPACITY_TNT
    const space = Math.max(0, capacity - (silo.sulfurTnt || 0))
    const add = Math.min(space, remaining)
    silo.sulfurTnt = (silo.sulfurTnt || 0) + add
    remaining -= add
  }
  return amount - remaining
}

export function depotFreeKg(depot) {
  return Math.max(0, DEPOT_CAPACITY_KG - totalAmmoWeightKg(depot))
}

export function canStartAmmoBatch({ buildings, owner, ammoType, factory }) {
  const entry = getAmmoType(ammoType)
  if (!entry) return { ok: false, reason: 'unknown-type' }
  if (!factory || factory.type !== 'ammunitionFactory' || factory.owner !== owner || factory.health <= 0) {
    return { ok: false, reason: 'no-factory' }
  }
  if (!ownerHasFilledSilo(buildings, owner)) return { ok: false, reason: 'silo-not-filled' }
  const cost = ammoTntCost(ammoType, entry.batchSize)
  if (totalOwnerSulfurTnt(buildings, owner) < cost) return { ok: false, reason: 'insufficient-sulfur' }
  return { ok: true, cost, batchSize: entry.batchSize }
}

export function startAmmoBatch({ economy, buildings, owner, ammoType, factory, now = 0 }) {
  const check = canStartAmmoBatch({ buildings, owner, ammoType, factory })
  if (!check.ok) return check
  if (!spendOwnerSulfur(buildings, owner, check.cost)) return { ok: false, reason: 'insufficient-sulfur' }
  const ownerState = ensureOwnerEconomy(economy, owner)
  ownerState.sulfurTnt = totalOwnerSulfurTnt(buildings, owner)
  ownerState.batches.push({
    id: `${owner}-${ammoType}-${now}-${ownerState.batches.length}`,
    ammoType,
    count: check.batchSize,
    factoryId: factory.id,
    remainingMs: AMMO_BATCH_DURATION_MS,
    costTnt: check.cost
  })
  return { ok: true, cost: check.cost, batchSize: check.batchSize }
}

export function tickAmmoBatches(economy, buildings, deltaMs) {
  if (!economy || !economy.owners) return
  for (const owner of Object.keys(economy.owners).sort()) {
    const ownerState = ensureOwnerEconomy(economy, owner)
    const remaining = []
    for (const batch of ownerState.batches) {
      batch.remainingMs -= deltaMs
      if (batch.remainingMs > 0) {
        remaining.push(batch)
        continue
      }
      storeProducedAmmo(buildings, owner, batch.ammoType, batch.count, ownerState)
    }
    if (remaining.length !== ownerState.batches.length) ownerState.batches = remaining
    ownerState.sulfurTnt = totalOwnerSulfurTnt(buildings, owner)
  }
}

export function storeProducedAmmo(buildings, owner, ammoType, count, ownerState) {
  const depots = (buildings || [])
    .filter(building => building && building.type === 'ammunitionDepot' && building.owner === owner && building.health > 0)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
  let leftover = count
  for (const depot of depots) {
    if (leftover <= 0) break
    if (!depot.ammoStore || typeof depot.ammoStore !== 'object') depot.ammoStore = emptyAmmoCounts()
    if (!Number.isFinite(depot.ammoStore[ammoType])) depot.ammoStore[ammoType] = 0
    const weight = getAmmoType(ammoType)?.weightKg || 0
    const free = depotFreeKg(depot.ammoStore)
    const fit = weight > 0 ? Math.min(leftover, Math.floor(free / weight)) : 0
    depot.ammoStore[ammoType] += fit
    leftover -= fit
  }
  if (ownerState) {
    ownerState.depot = sumDepotStores(buildings, owner)
  }
  return leftover
}

export function sumDepotStores(buildings, owner) {
  const total = emptyAmmoCounts()
  for (const building of buildings || []) {
    if (!building || building.type !== 'ammunitionDepot' || building.owner !== owner || building.health <= 0) continue
    const store = cloneAmmoCounts(building.ammoStore)
    for (const id of AMMO_TYPE_IDS) total[id] += store[id]
  }
  return total
}

export function takeDepotAmmo(buildings, owner, ammoType, count) {
  let remaining = Math.max(0, Math.floor(count))
  const depots = (buildings || [])
    .filter(building => building && building.type === 'ammunitionDepot' && building.owner === owner && building.health > 0)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
  let taken = 0
  for (const depot of depots) {
    if (remaining <= 0) break
    if (!depot.ammoStore || typeof depot.ammoStore !== 'object') depot.ammoStore = emptyAmmoCounts()
    if (!Number.isFinite(depot.ammoStore[ammoType])) depot.ammoStore[ammoType] = 0
    const take = Math.min(depot.ammoStore[ammoType] || 0, remaining)
    depot.ammoStore[ammoType] -= take
    remaining -= take
    taken += take
  }
  return taken
}

export function depotFillRatio(building) {
  if (!building || building.type !== 'ammunitionDepot') return 0
  return Math.min(1, totalAmmoWeightKg(building.ammoStore) / DEPOT_CAPACITY_KG)
}

export function siloFillRatio(building) {
  if (!building || building.type !== 'sulfurSilo') return 0
  const capacity = building.siloCapacityTnt || SILO_CAPACITY_TNT
  return Math.min(1, Math.max(0, (building.sulfurTnt || 0) / capacity))
}

export function serializeAmmoEconomy(economy) {
  if (!economy) return restoreAmmoEconomy(null)
  const owners = {}
  for (const owner of Object.keys(economy.owners || {}).sort()) {
    const state = economy.owners[owner]
    owners[owner] = {
      sulfurTnt: state.sulfurTnt || 0,
      depot: cloneAmmoCounts(state.depot),
      batches: Array.isArray(state.batches) ? state.batches.map(batch => ({ ...batch })) : []
    }
  }
  return {
    legacyFreeResupply: Boolean(economy.legacyFreeResupply),
    owners
  }
}

export function restoreAmmoEconomy(saved) {
  if (!saved || typeof saved !== 'object') {
    return { ...createAmmoEconomyState(), legacyFreeResupply: true }
  }
  const economy = createAmmoEconomyState()
  economy.legacyFreeResupply = Boolean(saved.legacyFreeResupply)
  for (const owner of Object.keys(saved.owners || {})) {
    const state = ensureOwnerEconomy(economy, owner)
    state.sulfurTnt = Number(saved.owners[owner].sulfurTnt) || 0
    state.depot = cloneAmmoCounts(saved.owners[owner].depot)
    state.batches = Array.isArray(saved.owners[owner].batches)
      ? saved.owners[owner].batches.map(batch => ({ ...batch }))
      : []
  }
  return economy
}
