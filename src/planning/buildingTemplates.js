// FEAT-37511bb9c7d647cabdae05ddf5f37108 — templates are local preferences.
// Only ordinary production_add commands enter the simulation and replay.
import { buildingData } from '../data/buildingData.js'
import { ORDINARY_CIVILIAN_BUILDING_TYPES } from './ordinaryBlueprintPolicy.js'
import { getMissingBuildingRequirements } from '../production/buildingRequirements.js'
import { getAdvancedBuildingRequirement } from '../production/advancedBuildingAccess.js'

export const maxBuildings = 16
const validOffset = n => Number.isInteger(n) && Math.abs(n) <= 64
export function normalizeTemplate(template) {
  const name = typeof template?.name === 'string' && template.name.trim()
  const items = template?.items
  if (!name || name.length > 40 || !Array.isArray(items) || items.length < 2 || items.length > maxBuildings ||
    !items.every(item => ORDINARY_CIVILIAN_BUILDING_TYPES.includes(item?.type) && validOffset(item.x) && validOffset(item.y))) return null
  return { name, items: items.map(({ type, x, y }) => ({ type, x, y })) }
}

export function readTemplates(raw) {
  try {
    const list = JSON.parse(raw)
    return Array.isArray(list) ? list.map(normalizeTemplate).filter(Boolean) : []
  } catch { return [] }
}

// Include the refinery border and service exits that placeBuilding reserves
// after construction. A preview must protect them in either queue order.
function obstructs(a, b) {
  const data = buildingData[a.type]
  const other = buildingData[b.type]
  if (!data || !other) return false
  const pad = a.type === 'oreRefinery' ? 1 : 0
  const exit = a.type === 'vehicleWorkshop' ? 2 : a.type === 'vehicleFactory' ? 1 : pad
  return a.x - pad < b.x + other.width && a.x + data.width + pad > b.x &&
    a.y - pad < b.y + other.height && a.y + data.height + exit > b.y
}

export function planTemplate(template, anchor, state, queue, checkPlacement, getButton) {
  const owner = state.humanPlayer
  const owned = new Set(state.buildings.filter(b => b.owner === owner && b.health > 0).map(b => b.type))
  const plans = [...(state.blueprints || [])]
  let cost = 0
  const entries = template.items.map(({ type, x, y }) => {
    const bp = { type, x: anchor.x + x, y: anchor.y + y }
    const button = getButton(type)
    const data = buildingData[type]
    cost += data.cost
    const missing = getMissingBuildingRequirements(type, owned)
    let error = getAdvancedBuildingRequirement(type, state.buildings, owner)
    if (missing.length) error = 'Requires ' + missing.join(', ')
    if (!error && (!state.availableBuildingTypes.has(type) || !button || button.disabled || button.classList.contains('disabled'))) error = data.displayName + ' unavailable'
    if (Number.isFinite(data.limit)) {
      const queued = [...queue.buildingItems, ...queue.completedBuildings].filter(item => item.type === type).length
      const requested = template.items.filter(item => item.type === type).length
      if (queue.countOwnedBuildingType(type) + queued + requested > data.limit) error = data.displayName + ' limit exceeded'
    }
    if (!error && (plans.some(p => obstructs(p, bp) || obstructs(bp, p)) || !checkPlacement(bp, plans))) error = 'Blocked or outside build range'
    if (!error) plans.push(bp)
    return { bp, button, error }
  })
  let error = entries.find(entry => entry.error)?.error
  if (!queue.getConstructionYardMultiplier()) error = 'Construction Yard required'
  if (!(state.money >= cost)) error = 'Insufficient funds'
  return { entries, cost, error }
}
