import { AIRCRAFT_TYPES, findAircraftProducer, getAircraftProductionSpeed } from '../production/aircraftProduction.js'
import { getAssemblySpeedMultiplier } from '../production/assemblyBonuses.js'
import { UNIT_COSTS } from '../config.js'
import { buildingData } from '../data/buildingData.js'
import { describeCivilianReceiverCapacity } from '../game/civilianReceiver.js'
import { readDedicatedOrbitalView } from '../game/orbitalOrderView.js'
import { getBuildingRequirements } from '../production/buildingRequirements.js'
import { productionUnlockRules } from '../production/techTree.js'
import { getProductionDuration, ownerProductionRate, vehicleFactorySpeedUnitTypes } from '../production/timing.js'
import {
  describeCivilianOrbitalHoldings,
  isCivilianOrbitalPayloadType,
  quoteNextCivilianOrbitalPrice
} from '../game/civilianOrbitalPayloads.js'

/** Index existing production buttons once, combining tech unlocks and build-order gates. */
export function buildProductionUnlockIndex(buttons = document.querySelectorAll('.production-button')) {
  const unitTypes = new Set()
  const buildingTypes = new Set()
  for (const button of buttons) {
    if (button.dataset.unitType) unitTypes.add(button.dataset.unitType)
    if (button.dataset.buildingType) buildingTypes.add(button.dataset.buildingType)
  }
  const index = new Map([...buildingTypes].map(type => [type, { units: new Set(), buildings: new Set() }]))
  const prerequisites = new Map(Object.keys(buildingData).map(type => [type,
    // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
    // compound requireAll gates (civilian orbital payload prerequisites) are not
    // single-prerequisite unlock attributions; they stay in the requirement text.
    new Set(getBuildingRequirements(type).flatMap(requirement => requirement.requireAll ? [] : requirement.type))
  ]))
  for (const rule of productionUnlockRules) {
    for (const type of rule.requires.flat()) {
      for (const unit of rule.units || []) {
        if (unitTypes.has(unit)) index.get(type)?.units.add(unit)
      }
      for (const building of rule.buildings || []) prerequisites.get(building)?.add(type)
    }
  }
  // The starting Yard is the root of normal base construction. Stop traversal
  // there to avoid the Yard -> Workshop -> Yard expansion cycle, while retaining
  // its direct Power Plant gate and the Workshop's later Construction Yard unlock.
  const dependsOn = (type, prerequisite, visited = new Set()) => {
    if (type === 'constructionYard' || visited.has(type)) return false
    visited.add(type)
    for (const dependency of prerequisites.get(type) || []) {
      if (dependency === prerequisite || dependsOn(dependency, prerequisite, visited)) return true
    }
    return false
  }
  for (const building of buildingTypes) {
    const requirements = [...(prerequisites.get(building) || [])]
    for (const type of requirements) {
      // Attribute only to the last prerequisite(s), rather than every earlier gate.
      if (!requirements.some(other => other !== type && dependsOn(other, type))) {
        index.get(type)?.buildings.add(building)
      }
    }
  }
  return new Map([...index].map(([type, unlocks]) => [type, {
    units: [...unlocks.units], buildings: [...unlocks.buildings]
  }]))
}

let unlockIndex

export function getProductionUnlocks(kind, type) {
  if (kind !== 'building') return undefined
  if (!unlockIndex) unlockIndex = buildProductionUnlockIndex()
  return unlockIndex.get(type)
}

export function formatProductionUnlocks(unlocks) {
  const units = unlocks?.units.length || 0
  const buildings = unlocks?.buildings.length || 0
  return units || buildings
    ? `Unlocks: ${units} ${units === 1 ? 'unit' : 'units'}, ${buildings} ${buildings === 1 ? 'building' : 'buildings'}`
    : 'Unlocks: none'
}

/** Refresh only at setup and pointer/focus entry, never from a simulation tick. */
export function getCardBuildTime(kind, type, state, queue) {
  const isBuilding = kind === 'building'
  // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
  // civilian orbital payloads estimate from their live volume quote.
  const civilianPrice = isBuilding ? quoteNextCivilianOrbitalPrice(state, type, queue?.buildingItems, queue?.currentBuilding) : null
  const cost = isBuilding ? (civilianPrice ?? buildingData[type]?.cost) : UNIT_COSTS[type]
  let multiplier = 1
  if (isBuilding) {
    multiplier = queue.getConstructionYardMultiplier()
  } else if (vehicleFactorySpeedUnitTypes.includes(type)) {
    multiplier = queue.getVehicleFactoryMultiplier()
  } else if (AIRCRAFT_TYPES.includes(type)) {
    multiplier = getAircraftProductionSpeed(findAircraftProducer(state.buildings || [], type, state.humanPlayer))
  }
  // A missing producer shows the baseline estimate, rather than infinity.
  const assemblySpeed = isBuilding ? 1 : getAssemblySpeedMultiplier(type, state.buildings, state.humanPlayer)
  const duration = getProductionDuration(cost || 0, isBuilding, (multiplier || 1) * assemblySpeed,
    ownerProductionRate(state, state.humanPlayer))
  return `Build time: ${Number((duration / 1000).toFixed(1))}s`
}

export function setupProductionHoverCard(button, context, state, queue) {
  if (button.querySelector('.production-hover-sheet')) return
  const name = button.querySelector('.building-name, .unit-name')
  if (!name) return

  const sheet = document.createElement('div')
  sheet.className = 'production-hover-sheet'
  const stats = document.createElement('div')
  stats.className = 'production-hover-stats'
  const cost = button.querySelector('.building-cost, .unit-cost')
  const power = button.querySelector('.building-power')
  if (cost) {
    const value = context.kind === 'building' ? buildingData[context.type]?.cost : UNIT_COSTS[context.type]
    cost.textContent = `Cost: $${value || 0}`
    stats.appendChild(cost)
  }
  if (power) {
    const value = buildingData[context.type]?.power || 0
    power.textContent = `Power: ${value > 0 ? '+' : ''}${value} MW`
    stats.appendChild(power)
  }
  const time = document.createElement('span')
  time.className = 'production-build-time'
  stats.appendChild(time)
  const requirement = document.createElement('span')
  requirement.className = 'production-requirement'
  const refreshDetails = () => {
    time.textContent = getCardBuildTime(context.kind, context.type, state, queue)
    requirement.textContent = button.dataset.requirement?.trim() || ''
    requirement.hidden = !requirement.textContent
    // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
    // keep the civilian volume price and abstract, display-only capacity fresh.
    if (context.kind === 'building' && context.type === 'civilianReceiverStation' && power) {
      power.textContent = describeCivilianReceiverCapacity(state)
    }
    if (context.kind === 'building' && isCivilianOrbitalPayloadType(context.type)) {
      const price = quoteNextCivilianOrbitalPrice(state, context.type, queue?.buildingItems, queue?.currentBuilding)
      // This is the same DOM label owned by the production-card refresh.
      // Pointer entry after re-enabling a card must not replace its current
      // price/capacity format until the next network or economy update.
      if (cost && Number.isFinite(price)) cost.textContent = `$${price}`
      if (power) {
        const holdings = describeCivilianOrbitalHoldings(context.type, state)
        power.textContent = readDedicatedOrbitalView(state) ? `${holdings} · Orbital orders` : holdings
      }
    }
  }
  refreshDetails()

  const unlocks = getProductionUnlocks(context.kind, context.type)
  if (context.kind === 'building') {
    const summary = document.createElement('span')
    summary.className = 'production-unlocks'
    summary.textContent = formatProductionUnlocks(unlocks)
    stats.appendChild(summary)
  }
  stats.appendChild(requirement)

  // Small unlock lists are optional detail. CSS reveals them only on roomy cards.
  const types = [...(unlocks?.units || []), ...(unlocks?.buildings || [])]
  if (types.length > 0 && types.length <= 2) {
    const names = document.createElement('span')
    names.className = 'production-unlock-names'
    names.textContent = types.map(type => {
      const target = document.querySelector(`.production-button[data-unit-type="${type}"] .unit-name`)
      return buildingData[type]?.displayName || target?.textContent.trim() || type
    }).join(', ')
    stats.appendChild(names)
  }

  sheet.append(name, stats)
  button.appendChild(sheet)
  const readyGlow = document.createElement('span')
  readyGlow.className = 'production-ready-glow'
  readyGlow.setAttribute('aria-hidden', 'true')
  button.appendChild(readyGlow)
  button.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return
    const rect = button.getBoundingClientRect()
    // Keep the hit region fixed as the sheet moves away from the bottom label.
    button.classList.toggle('production-label-hover', event.clientY >= rect.bottom - 24)
    button.dataset.stackHover = event.clientY <= rect.top + rect.height / 2 ? 'increase' : 'decrease'
  })
  button.addEventListener('pointerleave', () => {
    button.classList.remove('production-label-hover')
    delete button.dataset.stackHover
  })
  button.addEventListener('pointerenter', refreshDetails)
  button.addEventListener('focus', refreshDetails)
}
