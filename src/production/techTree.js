import { AIRCRAFT_TYPES, HANGAR_PREREQUISITES } from './aircraftProduction.js'
import { advancedBuildingTypes, hasBuildingBlueprint } from './advancedBuildingAccess.js'

// A requirement is a building type, or a group of alternative building types.
// These rules drive both gameplay unlocks and the cached build-card summaries.
export const productionUnlockRules = [
  { requires: ['radarStation', 'commandCenter'], buildings: ['technologyResearchCenter'], operational: true },
  { requires: ['vehicleFactory', 'fireDepartment'], units: ['fireEngine'] },
  // IMP-3615a36f89cc4002b05823a3ef2f4252
  { requires: ['vehicleFactory'], units: ['tank', 'lightTank'], buildings: ['ammunitionFactory', 'fireDepartment'] },
  { requires: ['vehicleFactory', 'oreRefinery'], units: ['harvester'] },
  { requires: ['vehicleFactory', 'gasStation'], units: ['tankerTruck'] },
  { requires: ['vehicleFactory', 'ammunitionFactory'], units: ['ammunitionTruck'] },
  { requires: ['hospital'], units: ['ambulance'] },
  { requires: ['vehicleFactory', 'vehicleWorkshop'], units: ['recoveryTank', 'mineSweeper'] },
  { requires: ['vehicleFactory', 'vehicleWorkshop', 'ammunitionFactory'], units: ['mineLayer'] },
  { requires: [HANGAR_PREREQUISITES], buildings: ['planeFactory'], operational: true },
  { requires: ['helipad'], units: ['apache'], operational: true },
  { requires: ['airstrip'], units: ['apache', 'f22Raptor'], operational: true },
  { requires: ['planeFactory'], units: AIRCRAFT_TYPES, operational: true },
  { requires: ['vehicleFactory'], count: 2, units: ['tank-v3'] },
  { requires: ['shipyard'], units: ['destroyer', 'hovercraft', 'vehicleFerry', 'aircraftCarrier', 'navalMineLayer', 'battleship', 'submarine'] },
  { requires: ['shipyard', ['gasStation', 'hospital', 'ammunitionFactory', 'vehicleWorkshop']], units: ['supplyShip'] },
  { requires: ['rocketTurret'], units: ['rocketTank'] },
  { requires: ['radarStation'], units: ['tank-v2'], buildings: ['commandCenter', 'airstrip', 'turretGunV2', 'turretGunV3', 'rocketTurret', 'teslaCoil', 'artilleryTurret'] },
  { requires: ['radarStation', 'vehicleFactory'], buildings: ['shipyard'] },
  { requires: ['radarStation', 'vehicleFactory', 'artilleryTurret'], units: ['howitzer'] }
]

/** Event-driven tech-tree sync; never called by rendering or simulation updates. */
export function visitProductionUnlocks(playerBuildings, owner, controller) {
  for (const type of advancedBuildingTypes) {
    if (hasBuildingBlueprint(type, owner)) controller.forceUnlockBuildingType(type)
  }
  const counts = Object.create(null)
  const operationalCounts = Object.create(null)
  for (const building of playerBuildings) {
    if (building.owner !== owner || (building.type === 'airstrip' && !(building.health > 0))) continue
    counts[building.type] = (counts[building.type] || 0) + 1
    if (building.health > 0 && !building.isBeingSold) {
      operationalCounts[building.type] = (operationalCounts[building.type] || 0) + 1
    }
  }
  for (const rule of productionUnlockRules) {
    const availableCounts = rule.operational ? operationalCounts : counts
    if (!rule.requires.every(requirement => Array.isArray(requirement)
      ? requirement.some(type => availableCounts[type] > 0)
      : availableCounts[requirement] >= (rule.count || 1))) continue
    if (rule.units) {
      for (const type of rule.units) controller.forceUnlockUnitType(type)
    }
    if (rule.buildings) {
      for (const type of rule.buildings) controller.forceUnlockBuildingType(type)
    }
  }
}
