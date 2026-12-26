import { buildingData } from '../data/buildingData.js'
import { getPerk } from '../perks/perkCatalog.js'
import { ownsResearchPerk } from '../perks/perkState.js'
import { hasOperationalBuilding, hasOperationalResearchFacility } from './researchCenterRequirements.js'

export const advancedBuildingTypes = Object.keys(buildingData).filter(type => buildingData[type].researchPerk)

export function hasBuildingBlueprint(type, owner) {
  const perk = buildingData[type]?.researchPerk
  return !perk || ownsResearchPerk(owner, perk)
}

export function getAdvancedBuildingRequirement(type, buildings, owner) {
  const data = buildingData[type]
  if (!data) return ''
  if (data.researchPerk) {
    if (!hasBuildingBlueprint(type, owner)) return `Research ${getPerk(data.researchPerk).name}`
    if (!hasOperationalResearchFacility(buildings, 'technologyResearchCenter', owner)) return 'Requires a Technology Research Center'
  }
  const hasFacility = data.researchPerk ? hasOperationalResearchFacility : hasOperationalBuilding
  if (data.operationalPrerequisite) {
    const alternatives = [data.operationalPrerequisite].flat()
    if (!alternatives.some(required => hasFacility(buildings, required, owner))) {
      return `Requires an operational ${alternatives.map(required => buildingData[required].displayName).join(' or ')}`
    }
  }
  // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
  // civilian orbital payloads require every listed operational building.
  if (data.operationalPrerequisiteAll) {
    const required = [data.operationalPrerequisiteAll].flat()
    const missing = required.filter(type => !hasFacility(buildings, type, owner))
    if (missing.length > 0) {
      return `Requires an operational ${missing.map(type => buildingData[type].displayName).join(' and ')}`
    }
  }
  return ''
}
