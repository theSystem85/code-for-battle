import { buildingData } from '../data/buildingData.js'

// Preserve the sidebar's conditional checks and their requirement-message order.
// Prepared once; both button availability and hover unlock attribution use these.
const requirementsByType = new Map(Object.keys(buildingData).map(type => {
  const requirements = []
  if (type !== 'street') {
    if (type !== 'constructionYard') requirements.push({ type: 'constructionYard' })
    if (buildingData[type].requiresRadar) requirements.push({ type: 'radarStation' })
    if (buildingData[type].requiresCommandCenter) requirements.push({ type: 'commandCenter' })
    if (buildingData[type].researchPerk) requirements.push({ type: 'technologyResearchCenter' })
    if (buildingData[type].operationalPrerequisite) requirements.push({ type: buildingData[type].operationalPrerequisite })
    if (buildingData[type].requiresVehicleFactory) requirements.push({ type: 'vehicleFactory' })
    if (type !== 'powerPlant' && type !== 'constructionYard') {
      requirements.push({ type: 'powerPlant' })
      if (type !== 'oreRefinery') {
        requirements.push({ type: 'oreRefinery', after: ['powerPlant'] })
        if (type !== 'vehicleFactory') {
          requirements.push({ type: 'vehicleFactory', after: ['powerPlant', 'oreRefinery'] })
        }
      }
    }
    if (type === 'constructionYard') requirements.push({ type: 'vehicleWorkshop' })
  }
  return [type, requirements]
}))

export function getBuildingRequirements(type) {
  return requirementsByType.get(type) || []
}

/** Event-driven availability checks, including the original conditional build order. */
export function getMissingBuildingRequirements(type, ownedTypes) {
  const missing = []
  for (const requirement of getBuildingRequirements(type)) {
    const alternatives = [requirement.type].flat()
    if (alternatives.some(type => ownedTypes.has(type))) continue
    if (requirement.after && !requirement.after.every(prerequisite => ownedTypes.has(prerequisite))) continue
    const name = alternatives.map(type => buildingData[type].displayName).join(' or ')
    if (!missing.includes(name)) missing.push(name)
  }
  return missing
}
