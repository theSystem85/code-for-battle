// FEAT-e6a3c5c043fb65f9e0bc75478224f3d7 weight-limited ammo truck cargo
import {
  AMMO_TYPE_IDS,
  TRUCK_PAYLOAD_KG,
  ammoWeightKg,
  emptyAmmoCounts,
  maxFitCount,
  remainingTruckCapacityKg,
  sortedLoadedAmmoLines,
  totalAmmoWeightKg
} from './catalog.js'
import { takeDepotAmmo } from './economy.js'
import { getPlatformAmmoLoadout } from './mapping.js'
import { ensureTypedAmmo, refillTypedAmmo } from './typedAmmo.js'

export function ensureTruckCargo(truck) {
  if (!truck || truck.type !== 'ammunitionTruck') return emptyAmmoCounts()
  if (!truck.ammoCargoByType || typeof truck.ammoCargoByType !== 'object') {
    // Keep a legacy round-count cargo until typed stores are initialized.
    if (Number(truck.ammoCargo) > 0) return emptyAmmoCounts()
    truck.ammoCargoByType = emptyAmmoCounts()
  } else {
    for (const id of AMMO_TYPE_IDS) {
      if (!Number.isFinite(truck.ammoCargoByType[id])) truck.ammoCargoByType[id] = 0
    }
  }
  truck.maxAmmoCargoKg = TRUCK_PAYLOAD_KG
  truck.ammoCargoKg = totalAmmoWeightKg(truck.ammoCargoByType)
  truck.ammoCargo = truck.ammoCargoKg
  truck.maxAmmoCargo = TRUCK_PAYLOAD_KG
  return truck.ammoCargoByType
}

export function fillTruckDefaultCargo(truck) {
  if (!truck || truck.type !== 'ammunitionTruck') return emptyAmmoCounts()
  const cargo = emptyAmmoCounts()
  cargo.tankShell120 = 210
  cargo.artilleryShell = 120
  truck.ammoCargoByType = cargo
  return ensureTruckCargo(truck)
}

export function emptyTruckCargo(truck) {
  if (!truck || truck.type !== 'ammunitionTruck') return emptyAmmoCounts()
  truck.ammoCargoByType = emptyAmmoCounts()
  return ensureTruckCargo(truck)
}

export function loadTruckFromDepots(truck, buildings) {
  const cargo = ensureTruckCargo(truck)
  let loaded = 0
  for (const typeId of Object.keys(cargo).sort()) {
    const fit = maxFitCount(typeId, cargo)
    if (fit <= 0) continue
    const taken = takeDepotAmmo(buildings, truck.owner, typeId, fit)
    cargo[typeId] += taken
    loaded += taken
  }
  truck.ammoCargoByType = cargo
  truck.ammoCargoKg = totalAmmoWeightKg(cargo)
  truck.ammoCargo = truck.ammoCargoKg
  return loaded
}

export function transferTruckCargo(fromTruck, toTruck) {
  const from = ensureTruckCargo(fromTruck)
  const to = ensureTruckCargo(toTruck)
  let moved = 0
  for (const typeId of Object.keys(from).sort()) {
    while (from[typeId] > 0 && remainingTruckCapacityKg(to) >= ammoWeightKg(typeId, 1)) {
      from[typeId] -= 1
      to[typeId] += 1
      moved += 1
    }
  }
  fromTruck.ammoCargoByType = from
  toTruck.ammoCargoByType = to
  fromTruck.ammoCargoKg = totalAmmoWeightKg(from)
  toTruck.ammoCargoKg = totalAmmoWeightKg(to)
  fromTruck.ammoCargo = fromTruck.ammoCargoKg
  toTruck.ammoCargo = toTruck.ammoCargoKg
  return moved
}

export function truckTooltipText(truck) {
  const lines = sortedLoadedAmmoLines(truck?.ammoCargoByType)
  const used = totalAmmoWeightKg(truck?.ammoCargoByType)
  if (lines.length === 0) return `Ammo truck\nEmpty\n0 / ${TRUCK_PAYLOAD_KG} kg`
  return [
    'Ammo truck',
    ...lines.map(line => `${line.name}: ${line.count}`),
    `${Math.round(used)} / ${TRUCK_PAYLOAD_KG} kg`
  ].join('\n')
}

export function neededAmmoForTarget(target) {
  const loadout = getPlatformAmmoLoadout(target?.type)
  if (!loadout) return []
  return loadout.map(slot => {
    const current = target.typedAmmo?.[slot.type]
    const have = Number.isFinite(current) ? current : slot.capacity
    return { type: slot.type, needed: Math.max(0, slot.capacity - have) }
  }).filter(entry => entry.needed > 0)
}

export function resupplyTargetFromTruck(truck, target) {
  const cargo = ensureTruckCargo(truck)
  ensureTypedAmmo(target)
  if (!target.typedAmmo) return 0
  let moved = 0
  for (const need of neededAmmoForTarget(target)) {
    const available = cargo[need.type] || 0
    const give = Math.min(available, need.needed)
    if (give <= 0) continue
    const gained = refillTypedAmmo(target, need.type, give)
    cargo[need.type] -= gained
    moved += gained
  }
  truck.ammoCargoByType = cargo
  truck.ammoCargoKg = totalAmmoWeightKg(cargo)
  truck.ammoCargo = truck.ammoCargoKg
  return moved
}
