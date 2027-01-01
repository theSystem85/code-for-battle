export const buildingPrerequisites = {
  commandCenter: { requiresRadar: true },
  technologyResearchCenter: { requiresRadar: true, requiresCommandCenter: true },
  droneFactory: { researchPerk: 'tc.autonomy' },
  aiCenter: { researchPerk: 'tc.autonomy' },
  rocketLaunchBase: { researchPerk: 'tc.orbit', operationalPrerequisite: 'radarStation' },
  spaceshipFactory: { researchPerk: 'tc.orbit' },
  // FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405) / FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406):
  // purely abstract civilian orbital payloads. Each unlocks individually under
  // Orbital Engineering and additionally requires an existing own operational
  // Rocket Launch Base AND Spaceship Factory (ordinary civilian prerequisites).
  civilianReceiverStation: { researchPerk: 'tc.orbit.solar' },
  civilianSolarArray: { researchPerk: 'tc.orbit.solar', operationalPrerequisiteAll: ['rocketLaunchBase', 'spaceshipFactory'] },
  civilianComputeStation: { researchPerk: 'tc.orbit.compute', operationalPrerequisiteAll: ['rocketLaunchBase', 'spaceshipFactory'] },
  civilianEarthObservation: { researchPerk: 'tc.orbit.observation', operationalPrerequisiteAll: ['rocketLaunchBase', 'spaceshipFactory'] },
  civilianBroadbandRelay: { researchPerk: 'tc.orbit.broadband', operationalPrerequisiteAll: ['rocketLaunchBase', 'spaceshipFactory'] },
  planeFactory: { operationalPrerequisite: ['helipad', 'airstrip'] },
  helipad: { requiresRadar: true },
  airstrip: { requiresRadar: true },
  shipyard: { requiresRadar: true, requiresVehicleFactory: true },
  ammunitionFactory: { requiresVehicleFactory: true },
  sulfurSilo: { requiresVehicleFactory: true },
  ammunitionDepot: { requiresVehicleFactory: true },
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
    // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
    // civilian orbital payloads need every listed operational building (AND),
    // unlike the alternative (OR) operationalPrerequisite above.
    if (metadata.operationalPrerequisiteAll) requirements.push({ type: metadata.operationalPrerequisiteAll, requireAll: true })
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
