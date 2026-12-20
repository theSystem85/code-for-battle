import { parsePatrolRoute } from '../utils/patrolRoute.js'
// Effect vocabulary for unit policies: pure data, no game imports.
//
// A state's `effect` is { type, ...params }. The engine turns every effect into
// calls on the unit command API (src/policies/unitCommandApi.js); an effect never
// moves a unit itself.
//
// repeat: how a held (`while`) effect is re-applied while its state is held.
//   "idle"  once the unit has nothing else to do, at most once per second
//   "tick"  on every policy evaluation (turning, aiming, firing)

export const EFFECT_GROUPS = Object.freeze({
  combat: 'Combat',
  movement: 'Movement',
  air: 'Air',
  service: 'Service and support',
  construction: 'Base construction',
  production: 'Unit production'
})

export const UNIT_BUILDABLE_TYPES = Object.freeze([
  { value: 'tank', label: 'Tank V1' }, { value: 'tank-v2', label: 'Tank V2' }, { value: 'tank-v3', label: 'Tank V3' }, { value: 'lightTank', label: 'Light Tank' },
  { value: 'rocketTank', label: 'Rocket tank' }, { value: 'howitzer', label: 'Howitzer' }, { value: 'harvester', label: 'Harvester' },
  { value: 'fireEngine', label: 'Fire engine' },
  { value: 'ambulance', label: 'Ambulance' }, { value: 'tankerTruck', label: 'Tanker truck' },
  { value: 'ammunitionTruck', label: 'Ammunition truck' }, { value: 'recoveryTank', label: 'Recovery tank' },
  { value: 'mineLayer', label: 'Mine layer' }, { value: 'mineSweeper', label: 'Mine sweeper' },
  { value: 'apache', label: 'Apache' }, { value: 'f22Raptor', label: 'F-22 Raptor' }, { value: 'f35', label: 'F-35' },
  { value: 'destroyer', label: 'Destroyer' }, { value: 'battleship', label: 'Battleship' }, { value: 'submarine', label: 'Submarine' },
  { value: 'aircraftCarrier', label: 'Aircraft carrier' }, { value: 'supplyShip', label: 'Supply ship' },
  { value: 'hovercraft', label: 'Hovercraft' }, { value: 'vehicleFerry', label: 'Vehicle ferry' },
  { value: 'navalMineLayer', label: 'Naval mine layer' }
])

export const UNIT_DELIVERY_ORDERS = Object.freeze([
  { value: 'factoryRally', label: 'Use factory rally point' },
  { value: 'attackNearest', label: 'Attack nearest enemy' },
  { value: 'attackHarvester', label: 'Attack enemy harvester' },
  { value: 'attackBase', label: 'Attack enemy base' },
  { value: 'defendHarvester', label: 'Defend nearest own harvester' },
  { value: 'defendBase', label: 'Defend own base' }
])

/** Buildings a build policy may order. Streets and shipyards need a drag or water placement and are not offered. */
export const BUILDABLE_TYPES = Object.freeze([
  { value: 'powerPlant', label: 'Power plant' },
  { value: 'oreRefinery', label: 'Ore refinery' },
  { value: 'vehicleFactory', label: 'Vehicle factory' },
  { value: 'fireDepartment', label: 'Fire department' },
  { value: 'vehicleWorkshop', label: 'Vehicle workshop' },
  { value: 'constructionYard', label: 'Construction yard' },
  { value: 'radarStation', label: 'Radar station' },
  { value: 'commandCenter', label: 'Command Center' },
  { value: 'hospital', label: 'Hospital' },
  { value: 'gasStation', label: 'Fuel station' },
  { value: 'ammunitionFactory', label: 'Ammo factory' },
  { value: 'helipad', label: 'Helipad' },
  { value: 'airstrip', label: 'Airstrip' },
  { value: 'turretGunV1', label: 'Turret gun V1' },
  { value: 'turretGunV2', label: 'Turret gun V2' },
  { value: 'turretGunV3', label: 'Turret gun V3' },
  { value: 'rocketTurret', label: 'Rocket turret' },
  { value: 'teslaCoil', label: 'Tesla coil' },
  { value: 'artilleryTurret', label: 'Artillery turret' },
  { value: 'concreteWall', label: 'Concrete wall' }
])

const MAINTAINABLE_TYPES = Object.freeze([
  { value: 'any', label: 'Any owned building' },
  ...BUILDABLE_TYPES,
  { value: 'shipyard', label: 'Shipyard' },
  { value: 'aiCenter', label: 'AI Center' },
  { value: 'technologyResearchCenter', label: 'Technology Research Center' },
  { value: 'droneFactory', label: 'Drone Factory' },
  { value: 'rocketLaunchBase', label: 'Rocket Launch Base' },
  { value: 'spaceshipFactory', label: 'Spaceship Factory' },
  { value: 'planeFactory', label: 'Plane Factory' }
])

const TILES_PARAM = Object.freeze({ key: 'tiles', label: 'tiles', min: 1, max: 20, default: 2 })

const RESOURCE_OPTIONS = Object.freeze([
  { value: 'ammo', label: 'ammo' },
  { value: 'health', label: 'health' },
  { value: 'fuel', label: 'fuel' }
])

export const EFFECTS = Object.freeze({
  holdFire: { variant: 'defence', group: 'combat', label: 'Hold fire', command: 'holdFire', repeat: 'idle' },
  resumeFire: { variant: 'defence', group: 'combat', label: 'Resume fire', command: 'resumeFire', repeat: 'idle' },
  attackNearestEnemy: { group: 'combat', label: 'Attack nearest enemy', command: 'attackAndChase', repeat: 'idle', needsEnemy: true },
  autoAttackInRange: { variants: ['unit', 'defence'], group: 'combat', label: 'Attack enemies in range (no chase)', command: 'autoAttackInRange', repeat: 'tick', needsEnemy: true },
  aimNearestEnemy: { variants: ['unit', 'defence'], group: 'combat', label: 'Aim at and lock nearest enemy', command: 'aimAndLock', repeat: 'tick', needsEnemy: true },
  fireAtLocked: { variants: ['unit', 'defence'], group: 'combat', label: 'Fire at the locked target', command: 'fireAtLocked', repeat: 'tick' },
  fireForward: { variants: ['unit', 'defence'], group: 'combat', label: 'Fire in the turret direction', command: 'fireForward', repeat: 'tick' },
  turretLeft: { variants: ['unit', 'defence'], group: 'combat', label: 'Turn turret left', command: 'turretLeft', repeat: 'tick' },
  turretRight: { variants: ['unit', 'defence'], group: 'combat', label: 'Turn turret right', command: 'turretRight', repeat: 'tick' },
  protectNearestFriendly: { group: 'combat', label: 'Protect nearest friendly unit', command: 'protect', repeat: 'idle' },
  hold: { group: 'movement', label: 'Hold position', command: 'stop', repeat: 'idle' },
  patrol: { group: 'movement', label: 'Patrol route', command: 'patrol', repeat: 'idle', params: [
    { key: 'route', label: 'route (tile x,y; x,y)', type: 'route', default: '10,10;20,10', validate: value => Boolean(parsePatrolRoute(value)) }
  ] },
  retreat: { group: 'movement', label: 'Retreat to base', command: 'retreatTo', repeat: 'idle' },
  moveForward: { group: 'movement', label: 'Move forwards', command: 'moveForward', repeat: 'idle', params: [TILES_PARAM] },
  moveBackward: { group: 'movement', label: 'Move backwards', command: 'moveBackward', repeat: 'idle', params: [TILES_PARAM] },
  moveLeft: { group: 'movement', label: 'Move sideways left (heli)', command: 'moveSidewaysLeft', repeat: 'idle', params: [TILES_PARAM] },
  moveRight: { group: 'movement', label: 'Move sideways right (heli)', command: 'moveSidewaysRight', repeat: 'idle', params: [TILES_PARAM] },
  turnLeft: { group: 'movement', label: 'Turn left', command: 'turnLeft', repeat: 'tick' },
  turnRight: { group: 'movement', label: 'Turn right', command: 'turnRight', repeat: 'tick' },
  takeoff: { group: 'air', label: 'Take off (heli, F-35)', command: 'takeoff', repeat: 'idle' },
  land: { group: 'air', label: 'Land (heli, F-35)', command: 'land', repeat: 'idle' },
  requestRefill: {
    group: 'service',
    label: 'Order a service unit to refill',
    command: 'requestRefill',
    repeat: 'idle',
    params: [{ key: 'resource', label: 'refill', options: RESOURCE_OPTIONS, default: 'ammo' }]
  },
  goToWorkshop: { group: 'service', label: 'Go to a workshop', command: 'goToWorkshop', repeat: 'idle' },
  goToHospital: { group: 'service', label: 'Go to a hospital', command: 'goToHospital', repeat: 'idle' },
  goToAmmoFactory: { group: 'service', label: 'Go to an ammo factory', command: 'goToAmmoFactory', repeat: 'idle' },
  serviceNearestFriendly: { group: 'service', label: 'Service the nearest friendly unit (service units)', command: 'serviceTarget', repeat: 'idle' },
  buildBuilding: {
    variant: 'build',
    group: 'construction',
    label: 'Build a building',
    command: 'buildBuilding',
    repeat: 'idle',
    params: [{ key: 'buildingType', label: 'building', options: BUILDABLE_TYPES, default: 'powerPlant' }]
  },
  repairBuilding: {
    variant: 'build', group: 'construction', label: 'Repair a building', command: 'repairBuilding', repeat: 'idle',
    params: [{ key: 'buildingType', label: 'building', options: MAINTAINABLE_TYPES, default: 'any' }]
  },
  sellBuilding: {
    variant: 'build', group: 'construction', label: 'Sell a building', command: 'sellBuilding', repeat: 'idle',
    params: [{ key: 'buildingType', label: 'building', options: MAINTAINABLE_TYPES.filter(({ value }) => value !== 'any'), default: 'powerPlant' }]
  },
  buildUnits: {
    variant: 'unitBuild',
    group: 'production',
    label: 'Build units',
    command: 'buildUnits',
    repeat: 'idle',
    params: [
      { key: 'unitType', label: 'unit', options: UNIT_BUILDABLE_TYPES, default: 'tank' },
      { key: 'quantity', label: 'units', min: 1, max: 20, default: 1 },
      { key: 'delivery', label: 'then', options: UNIT_DELIVERY_ORDERS, default: 'factoryRally' }
    ]
  }
})

/** Effects offered to a policy of the given variant. Entries without `variant` are unit effects. */
export function effectsForVariant(variant) {
  return Object.keys(EFFECTS).filter(type => (EFFECTS[type].variants || [EFFECTS[type].variant || 'unit']).includes(variant))
}

export const EFFECT_TYPES = Object.freeze(Object.keys(EFFECTS))

const finiteUnitEffects = new Set([
  'moveForward', 'moveBackward', 'moveLeft', 'moveRight', 'retreat',
  'attackNearestEnemy', 'takeoff', 'land', 'goToWorkshop', 'goToHospital', 'goToAmmoFactory'
])

/** Completion waits require a command with a definite, observable objective. */
export function completionWaitKind(type, variant = 'unit') {
  if (variant === 'build' && type === 'buildBuilding' || variant === 'unitBuild' && type === 'buildUnits') return 'produced'
  return variant === 'unit' && finiteUnitEffects.has(type) ? 'done' : null
}

export function isKnownEffect(type, variant = 'unit') {
  return Object.prototype.hasOwnProperty.call(EFFECTS, type) && (EFFECTS[type].variants || [EFFECTS[type].variant || 'unit']).includes(variant)
}

export function effectRepeat(type) {
  const meta = EFFECTS[type]
  return meta ? meta.repeat : 'idle'
}

export function effectLabel(effect) {
  if (!effect) return ''
  const meta = EFFECTS[effect.type]
  return meta ? meta.label : String(effect.type)
}

/** Short sentence for rule summaries, including params. */
export function describeEffect(effect) {
  if (!effect) return 'Nothing (wait)'
  const meta = EFFECTS[effect.type]
  if (!meta) return String(effect.type)
  const parts = []
  ;(meta.params || []).forEach(param => {
    const value = effect[param.key] !== undefined ? effect[param.key] : param.default
    if (param.options) {
      const option = param.options.find(item => item.value === value)
      parts.push(option ? option.label : String(value))
    } else {
      parts.push(`${value} ${param.label}`)
    }
  })
  const description = parts.length ? `${meta.label} (${parts.join(', ')})` : meta.label
  const waitKind = completionWaitKind(effect.type, meta.variant || 'unit')
  return effect.waitForCompletion === true && waitKind ? `${description}; wait until ${waitKind}` : description
}

export function defaultEffectParams(type) {
  const meta = EFFECTS[type]
  const params = {}
  ;(meta && meta.params ? meta.params : []).forEach(param => { params[param.key] = param.default })
  return params
}

/** Problems with an effect's params, as plain sentences. */
export function validateEffectParams(effect, variant = EFFECTS[effect.type]?.variant || 'unit') {
  const meta = EFFECTS[effect.type]
  if (!meta) return []
  const problems = []
  if (effect.waitForCompletion !== undefined && typeof effect.waitForCompletion !== 'boolean') problems.push('Completion wait must be a boolean.')
  if (effect.waitForCompletion === true && !completionWaitKind(effect.type, variant)) problems.push('This action has no finite completion objective.')
  ;(meta.params || []).forEach(param => {
    const value = effect[param.key]
    if (value === undefined) return
    if (param.type === 'route') {
      if (!param.validate(value)) problems.push('Patrol route needs one to 256 tile coordinate pairs, separated by semicolons.')
    } else if (param.options) {
      if (!param.options.some(option => option.value === value)) {
        problems.push(`"${value}" is not valid for "${meta.label}".`)
      }
    } else if (typeof value !== 'number' || !Number.isFinite(value) || value < param.min || value > param.max) {
      problems.push(`"${meta.label}" needs ${param.label} between ${param.min} and ${param.max}.`)
    }
  })
  return problems
}

export function effectNeedsEnemy(effect) {
  const meta = effect ? EFFECTS[effect.type] : null
  return Boolean(meta && meta.needsEnemy)
}
