import { buildingData } from '../data/buildingData.js'
import { getAdvancedBuildingRequirement } from './advancedBuildingAccess.js'

// A deterministic ordinary construction fallback, offered only after the
// existing scheduler has no other construction to start. These are existing
// placed facilities, never orbital ledger purchases or new operational effects.
export const ORDINARY_RESEARCH_INFRASTRUCTURE = Object.freeze(['aiCenter', 'rocketLaunchBase', 'spaceshipFactory'])

export function nextOrdinaryResearchInfrastructure(buildings, owner, budget) {
  if (!Number.isFinite(budget)) return null
  for (const type of ORDINARY_RESEARCH_INFRASTRUCTURE) {
    const data = buildingData[type]
    // This fallback fills the first slot; it does not change construction
    // limits or make additional ordinary capacity unavailable elsewhere.
    const present = (buildings || []).some(building =>
      building.type === type && building.owner === owner && building.health > 0 && !building.isBeingSold)
    if (present || budget < data.cost + buildingData.powerPlant.cost) continue
    if (!getAdvancedBuildingRequirement(type, buildings, owner)) return type
  }
  return null
}
