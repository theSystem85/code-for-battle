export const buildingPrerequisites = {
  commandCenter: { requiresRadar: true },
  technologyResearchCenter: { requiresRadar: true, requiresCommandCenter: true },
  droneFactory: { researchPerk: 'tc.autonomy' },
  aiCenter: { researchPerk: 'tc.autonomy' },
  rocketLaunchBase: { researchPerk: 'tc.orbit', operationalPrerequisite: 'radarStation' },
  spaceshipFactory: { researchPerk: 'tc.orbit' },
  planeFactory: { operationalPrerequisite: ['helipad', 'airstrip'] },
  helipad: { requiresRadar: true },
  airstrip: { requiresRadar: true },
  shipyard: { requiresRadar: true, requiresVehicleFactory: true },
  ammunitionFactory: { requiresVehicleFactory: true },
  rocketTurret: { requiresRadar: true },
  teslaCoil: { requiresRadar: true }
}

// Shared requirements used by live production controls and the public Manual.
export function describeBuildingRequirements(type) {
  const metadata = buildingPrerequisites[type] || {}
  const requirements = []
  if (type !== 'street') {
    if (type !== 'constructionYard') requirements.push({ type: 'constructionYard' })
    if (metadata.requiresRadar) requirements.push({ type: 'radarStation' })
    if (metadata.requiresCommandCenter) requirements.push({ type: 'commandCenter' })
    if (metadata.researchPerk) requirements.push({ type: 'technologyResearchCenter' })
    if (metadata.operationalPrerequisite) requirements.push({ type: metadata.operationalPrerequisite })
    if (metadata.requiresVehicleFactory) requirements.push({ type: 'vehicleFactory' })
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
  return requirements
}
