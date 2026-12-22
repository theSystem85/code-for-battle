export const PLANE_FACTORY_AIRCRAFT = Object.freeze(['apache', 'f22Raptor', 'f35', 'c5Galaxy'])
export const QUADCOPTER_TYPES = Object.freeze(['scoutQuadcopter', 'supplyQuadcopter', 'strikeQuadcopter'])
export const AIRCRAFT_TYPES = Object.freeze([...PLANE_FACTORY_AIRCRAFT, ...QUADCOPTER_TYPES, 'rescueHelicopter'])
export function isQuadcopterType(type) { return QUADCOPTER_TYPES.includes(type) }

// FEAT-4bf584a2341b80cf57d44d426138b599
export const HANGAR_PREREQUISITES = Object.freeze(['helipad', 'airstrip'])
export const aircraftProductionSites = {
  rescueHelicopter: ['helipad'],
  apache: ['planeFactory', 'helipad', 'airstrip'],
  f22Raptor: ['planeFactory', 'airstrip'],
  f35: ['planeFactory'],
  c5Galaxy: ['planeFactory'],
  scoutQuadcopter: ['droneFactory'],
  supplyQuadcopter: ['droneFactory'],
  strikeQuadcopter: ['droneFactory']
}
