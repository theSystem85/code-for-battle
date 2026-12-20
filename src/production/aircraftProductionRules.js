export const AIRCRAFT_TYPES = Object.freeze(['apache', 'f22Raptor', 'f35', 'c5Galaxy'])

// FEAT-4bf584a2341b80cf57d44d426138b599
export const HANGAR_PREREQUISITES = Object.freeze(['helipad', 'airstrip'])
export const aircraftProductionSites = {
  apache: ['planeFactory', 'helipad', 'airstrip'],
  f22Raptor: ['planeFactory', 'airstrip'],
  f35: ['planeFactory'],
  c5Galaxy: ['planeFactory']
}
