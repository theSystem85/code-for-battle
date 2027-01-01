// FEAT-e6a3c5c043fb65f9e0bc75478224f3d7 armed platform mapping
// Every armed unit and armed building maps to one or more of the eleven ammo types.

export const AMMO_PLATFORM_MAP = Object.freeze({
  tank_v1: [{ type: 'tankShell120', capacity: 42 }],
  'tank-v2': [{ type: 'tankShell120', capacity: 42 }],
  'tank-v3': [{ type: 'tankShell120', capacity: 50 }],
  lightTank: [{ type: 'm919', capacity: 195 }],
  rocketTank: [{ type: 'sam', capacity: 24 }],
  howitzer: [{ type: 'artilleryShell', capacity: 40 }],
  apache: [{ type: 'hellfire', capacity: 38 }],
  f22Raptor: [
    { type: 'aim120', capacity: 6 },
    { type: 'gbu32', capacity: 2 }
  ],
  f35: [{ type: 'gbu32', capacity: 6 }],
  destroyer: [
    { type: 'tankShell120', capacity: 40 },
    { type: 'sam', capacity: 20 }
  ],
  battleship: [{ type: 'artilleryShell', capacity: 160 }],
  submarine: [{ type: 'submarineTorpedo', capacity: 24 }],
  mineLayer: [{ type: 'landMine', capacity: 20 }],
  navalMineLayer: [{ type: 'seaMine', capacity: 20 }],
  strikeQuadcopter: [{ type: 'droneExplosives', capacity: 1 }],
  flareTank: [{ type: 'm919', capacity: 12 }],
  hovercraft: [{ type: 'm919', capacity: 40 }],
  turretGunV1: [{ type: 'tankShell120', capacity: 168 }],
  turretGunV2: [{ type: 'tankShell120', capacity: 168 }],
  turretGunV3: [{ type: 'tankShell120', capacity: 168 }],
  rocketTurret: [{ type: 'sam', capacity: 96 }],
  artilleryTurret: [{ type: 'artilleryShell', capacity: 160 }]
})

export const UNARMED_OR_ENERGY_PLATFORMS = Object.freeze({
  teslaCoil: 'Energy weapon; no produced ammunition.',
  aircraftCarrier: 'Launches aircraft; no onboard gun magazine.',
  supplyShip: 'Support ship; no combat magazine.',
  rocketLaunchBase: 'Civilian/orbital launch site; no combat magazine.',
  scoutQuadcopter: 'Unarmed reconnaissance.',
  supplyQuadcopter: 'Carries generic supply stock, not produced combat ammo.',
  c5Galaxy: 'Transport aircraft.',
  rescueHelicopter: 'Unarmed rescue aircraft.'
})

export function getPlatformAmmoLoadout(entityType) {
  return AMMO_PLATFORM_MAP[entityType] || null
}

export function primaryAmmoType(entityType) {
  const loadout = getPlatformAmmoLoadout(entityType)
  return loadout ? loadout[0].type : null
}
