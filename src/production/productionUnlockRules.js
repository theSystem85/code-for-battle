import { PLANE_FACTORY_AIRCRAFT, QUADCOPTER_TYPES, HANGAR_PREREQUISITES } from './aircraftProductionRules.js'

// A requirement is a building type, or a group of alternative building types.
// These rules drive both gameplay unlocks and the cached build-card summaries.
export const productionUnlockRules = [
  { requires: ['radarStation', 'commandCenter'], buildings: ['technologyResearchCenter'], operational: true },
  { requires: ['vehicleFactory', 'fireDepartment'], units: ['fireEngine', 'flareTank'] },
  // IMP-3615a36f89cc4002b05823a3ef2f4252
  { requires: ['vehicleFactory'], units: ['tank', 'lightTank'], buildings: ['ammunitionFactory', 'sulfurSilo', 'fireDepartment'] },
  { requires: ['vehicleFactory', 'ammunitionFactory'], buildings: ['ammunitionDepot'] },
  { requires: ['vehicleFactory', 'oreRefinery'], units: ['harvester'] },
  { requires: ['vehicleFactory', 'gasStation'], units: ['tankerTruck'] },
  { requires: ['vehicleFactory', 'ammunitionFactory'], units: ['ammunitionTruck'] },
  { requires: ['hospital'], units: ['ambulance'] },
  { requires: ['vehicleFactory', 'vehicleWorkshop'], units: ['recoveryTank', 'mineSweeper'] },
  { requires: ['vehicleFactory', 'vehicleWorkshop', 'ammunitionFactory'], units: ['mineLayer'] },
  { requires: [HANGAR_PREREQUISITES], buildings: ['planeFactory'], operational: true },
  { requires: ['helipad'], units: ['apache'], operational: true },
  { requires: ['helipad', 'hospital'], units: ['rescueHelicopter'], operational: true },
  { requires: ['airstrip'], units: ['apache', 'f22Raptor'], operational: true },
  { requires: ['droneFactory'], units: QUADCOPTER_TYPES, operational: true },
  { requires: ['planeFactory'], units: PLANE_FACTORY_AIRCRAFT, operational: true },
  { requires: ['vehicleFactory'], count: 2, units: ['tank-v3'] },
  { requires: ['shipyard'], units: ['destroyer', 'hovercraft', 'vehicleFerry', 'aircraftCarrier', 'navalMineLayer', 'battleship', 'submarine'] },
  { requires: ['shipyard', ['gasStation', 'hospital', 'ammunitionFactory', 'vehicleWorkshop']], units: ['supplyShip'] },
  { requires: ['rocketTurret'], units: ['rocketTank'] },
  { requires: ['radarStation'], units: ['tank-v2'], buildings: ['commandCenter', 'airstrip', 'turretGunV2', 'turretGunV3', 'rocketTurret', 'teslaCoil', 'artilleryTurret'] },
  { requires: ['radarStation', 'vehicleFactory'], buildings: ['shipyard'] },
  { requires: ['radarStation', 'vehicleFactory', 'artilleryTurret'], units: ['howitzer'] }
]


export const VEHICLE_FACTORY_UNIT_TYPES = ['tank', 'tank-v2', 'tank-v3', 'lightTank', 'rocketTank', 'howitzer', 'ambulance', 'fireEngine', 'flareTank', 'tankerTruck', 'recoveryTank', 'mineLayer', 'mineSweeper']
