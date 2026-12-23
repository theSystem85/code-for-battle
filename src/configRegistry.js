import { FIRE_DETAIL, setFireDetail } from './config.js'
import { OIL_TRAIL_LIFETIME, setOilTrailLifetime, FIRE_SPREAD_PROBABILITY, FIRE_DAMAGE_PER_SECOND, setFireSpreadProbability, setFireDamagePerSecond } from './config.js'
// configRegistry.js
// Safe runtime configuration system that works with minified builds
// Instead of using eval(), we store direct references to getters/setters

import {
  XP_MULTIPLIER,
  setXpMultiplier,
  BUILDING_KILL_XP_FACTOR,
  setBuildingKillXpFactor,
  ORE_SPREAD_ENABLED,
  setOreSpreadEnabled,
  ENABLE_ENEMY_CONTROL,
  setEnemyControlEnabled,
  ENABLE_ENEMY_SELECTION,
  setEnemySelectionEnabled,
  CREW_KILL_CHANCE,
  setCrewKillChance,
  TARGETING_SPREAD,
  setTargetingSpread,
  HARVESTER_CAPPACITY,
  setHarvesterCapacity,
  HARVESTER_UNLOAD_TIME,
  setHarvesterUnloadTime,
  TANKER_SUPPLY_CAPACITY,
  setTankerSupplyCapacity,
  ORE_SPREAD_INTERVAL,
  setOreSpreadInterval,
  ORE_SPREAD_PROBABILITY,
  setOreSpreadProbability,
  TANK_FIRE_RANGE,
  setTankFireRange,
  SERVICE_DISCOVERY_RANGE,
  setServiceDiscoveryRange,
  SERVICE_SERVING_RANGE,
  setServiceServingRange,
  DEFAULT_ROTATION_SPEED,
  setDefaultRotationSpeed,
  FAST_ROTATION_SPEED,
  setFastRotationSpeed,
  TANK_BULLET_SPEED,
  setTankBulletSpeed,
  TANK_WAGON_ROT,
  setTankWagonRot,
  TANK_TURRET_ROT,
  setTankTurretRot,
  TURRET_AIMING_THRESHOLD,
  setTurretAimingThreshold,
  PATH_CALC_INTERVAL,
  setPathCalcInterval,
  ATTACK_PATH_CALC_INTERVAL,
  setAttackPathCalcInterval,
  AI_DECISION_INTERVAL,
  setAiDecisionInterval,
  RECOVERY_TANK_RATIO,
  setRecoveryTankRatio,
  PATHFINDING_THRESHOLD,
  setPathfindingThreshold,
  MOVE_TARGET_REACHED_THRESHOLD,
  setMoveTargetReachedThreshold,
  STUCK_CHECK_INTERVAL,
  setStuckCheckInterval,
  STUCK_THRESHOLD,
  setStuckThreshold,
  STUCK_HANDLING_COOLDOWN,
  setStuckHandlingCooldown,
  DODGE_ATTEMPT_COOLDOWN,
  setDodgeAttemptCooldown,
  STATIC_COLLISION_BOUNCE_MULT,
  setStaticCollisionBounceMult,
  STATIC_COLLISION_BOUNCE_OVERLAP,
  setStaticCollisionBounceOverlap,
  STATIC_COLLISION_BOUNCE_MIN,
  setStaticCollisionBounceMin,
  STATIC_COLLISION_BOUNCE_MAX,
  setStaticCollisionBounceMax,
  STREET_SPEED_MULTIPLIER,
  setStreetSpeedMultiplier,
  KEYBOARD_SCROLL_SPEED,
  setKeyboardScrollSpeed,
  KEYBOARD_SCROLL_ACCELERATION,
  setKeyboardScrollAcceleration,
  KEYBOARD_SCROLL_DECELERATION,
  setKeyboardScrollDeceleration,
  KEYBOARD_SCROLL_AUTO_BRAKE,
  setKeyboardScrollAutoBrake,
  INVERT_TOUCH_MAP_SCROLL,
  setInvertTouchMapScroll,
  DESKTOP_EDGE_AUTOSCROLL_SPEED,
  setDesktopEdgeAutoscrollSpeed,
  DESKTOP_EDGE_AUTOSCROLL_ENABLED,
  setDesktopEdgeAutoscrollEnabled,
  LONG_PRESS_MS,
  MAP_ACTION_LONG_PRESS_MS,
  setMapActionLongPressMs,
  UNIT_PICKER_VISIBLE_ROWS,
  UNIT_PICKER_SCROLL_SPEED,
  SWIPE_MINI_LIST_SCALE,
  setSwipeMiniListScale,
  setUnitPickerVisibleRows,
  setUnitPickerScrollSpeed,
  setLongPressMs,
  CHEAT_CONSOLE_HISTORY_LIMIT,
  setCheatConsoleHistoryLimit,
  INERTIA_STOP_THRESHOLD,
  setInertiaStopThreshold,
  GAS_REFILL_TIME,
  setGasRefillTime,
  GAS_REFILL_COST,
  setGasRefillCost,
  HELIPAD_FUEL_CAPACITY,
  setHelipadFuelCapacity,
  HELIPAD_RELOAD_TIME,
  setHelipadReloadTime,
  getMobileTankJoystickMapping,
  setMobileTankJoystickMapping,
  getMobileVehicleJoystickMapping,
  setMobileVehicleJoystickMapping,
  getMobileApacheJoystickMapping,
  setMobileApacheJoystickMapping,
  SAFE_RANGE_ENABLED,
  BRIDGE_PILLAR_WAVES, setBridgePillarWaves,
  USE_OCEAN_WATER_RENDERING,
  setUseOceanWaterRendering,
  COASTAL_SHALLOWS_ENABLED,
  setCoastalShallowsEnabled,
  COASTAL_SHALLOWS_LENGTH,
  setCoastalShallowsLength,
  WATER_WAVE_DIRECTION,
  setWaterWaveDirection,
  UNIT_SHADOWS_ENABLED,
  setUnitShadowsEnabled,
  CRYSTAL_GLOW_ENABLED,
  setCrystalGlowEnabled,
  LARGE_EXPLOSION_VISUAL_RADIUS,
  setLargeExplosionVisualRadius,
  UNIT_SHADOW_OFFSET,
  setUnitShadowOffset,
  UNIT_SHADOW_START_STRETCH,
  setUnitShadowStartStretch,
  UNIT_SHADOW_END_STRETCH,
  setUnitShadowEndStretch,
  UNIT_SHADOW_SIZE,
  setUnitShadowSize,
  UNIT_SHADOW_OPACITY,
  setUnitShadowOpacity,
  UNIT_SHADOW_BLUR,
  setUnitShadowBlur,
  UNIT_SHADOW_DIRECTION,
  setUnitShadowDirection,
  TILE_SIZE,
  NAVAL_SHADOWS_ENABLED,
  setNavalShadowsEnabled,
  NAVAL_SHADOW_OFFSET_X,
  setNavalShadowOffsetX,
  NAVAL_SHADOW_OFFSET_Y,
  setNavalShadowOffsetY,
  NAVAL_SHADOW_OPACITY,
  setNavalShadowOpacity,
  WATER_EFFECT_TONE,
  setWaterEffectTone,
  WATER_EFFECT_SATURATION,
  setWaterEffectSaturation,
  WATER_EFFECT_STRENGTH,
  setWaterEffectStrength,
  WATER_EFFECT_SPEED,
  setWaterEffectSpeed,
  WATER_EFFECT_ZOOM,
  setWaterEffectZoom,
  MOBILE_CANVAS_PIXEL_RATIO_CAP,
  setMobileCanvasPixelRatioCap,
  getRendererBackendChoice,
  setRendererBackend,
  SMOKE_PARTICLE_LIFETIME,
  setSmokeParticleLifetime,
  SMOKE_PARTICLE_SIZE,
  setSmokeParticleSize,
  SMOKE_PARTICLE_GROWTH,
  setSmokeParticleGrowth,
  SMOKE_PARTICLE_ALPHA,
  setSmokeParticleAlpha,
  SMOKE_PARTICLE_FADE_EXPONENT,
  setSmokeParticleFadeExponent,
  SMOKE_PARTICLE_RISE_SPEED,
  setSmokeParticleRiseSpeed,
  SMOKE_PARTICLE_SPREAD,
  setSmokeParticleSpread,
  SMOKE_PARTICLE_TURBULENCE,
  setSmokeParticleTurbulence,
  BUILDING_SMOKE_EMIT_INTERVAL,
  setBuildingSmokeEmitInterval,
  BUILDING_SMOKE_PARTICLE_COUNT,
  setBuildingSmokeParticleCount,
  MAX_SMOKE_PARTICLES,
  setMaxSmokeParticles,
  WIND_DIRECTION,
  setWindDirectionX,
  setWindDirectionY,
  WIND_STRENGTH,
  setWindStrength,
  WIND_SWAY_AMPLITUDE,
  setWindSwayAmplitude,
  WIND_SWAY_FREQUENCY,
  setWindSwayFrequency
  , HOWITZER_COST
  , setHowitzerCost
  , HOWITZER_SPEED
  , setHowitzerSpeed
  , HOWITZER_ROTATION_SPEED
  , setHowitzerRotationSpeed
  , HOWITZER_ACCELERATION_MULTIPLIER
  , setHowitzerAccelerationMultiplier
  , HOWITZER_FIRE_RANGE
  , setHowitzerFireRange
  , HOWITZER_MIN_RANGE
  , setHowitzerMinRange
  , HOWITZER_FIREPOWER
  , setHowitzerFirepower
  , HOWITZER_FIRE_COOLDOWN
  , setHowitzerFireCooldown
  , HOWITZER_PROJECTILE_SPEED
  , setHowitzerProjectileSpeed
  , HOWITZER_VISION_RANGE
  , setHowitzerVisionRange
  , HOWITZER_BUILDING_DAMAGE_MULTIPLIER
  , setHowitzerBuildingDamageMultiplier
} from './config.js'

/**
 * Config registry entry
 * @typedef {Object} ConfigEntry
 * @property {string} name - User-friendly name for display
 * @property {string} description - Description of what the config does
 * @property {string} type - Type of value ('number', 'boolean', 'string')
 * @property {Function} get - Getter function that returns current value
 * @property {Function} [set] - Optional setter function (omit for read-only)
 * @property {number} [min] - Minimum value for numbers
 * @property {number} [max] - Maximum value for numbers
 * @property {number} [step] - Step increment for numbers
 * @property {string} category - Category for grouping settings
 */

/**
 * Registry of all runtime-configurable values
 * Keys are internal IDs, values are ConfigEntry objects
 */
export const configRegistry = {
  fireDetail: { name: 'Fire detail', description: 'High: seamless turbulent flames, smoke and sparks. Low: classic flames.', type: 'string', options: ['low', 'high'], get: () => FIRE_DETAIL, set: setFireDetail, category: 'Graphics' },
  fireSpreadProbability: { name: 'Fire spread probability / 5s', description: 'Chance per neighbouring tile after five seconds without suppression', type: 'number', get: () => FIRE_SPREAD_PROBABILITY, set: setFireSpreadProbability, min: 0, max: 1, step: 0.01, category: 'Gameplay' },
  oilTrailSeconds: { name: 'Oil trail lifetime (seconds)', description: 'Unlit oil after the last spill on a tile', type: 'number', get: () => OIL_TRAIL_LIFETIME / 1000, set: seconds => setOilTrailLifetime(seconds * 1000), min: 5, max: 180, step: 1, category: 'Gameplay' },
  fireDamagePerSecond: { name: 'Fire damage per second per tile', description: 'Building damage from each burning footprint tile', type: 'number', get: () => FIRE_DAMAGE_PER_SECOND, set: setFireDamagePerSecond, min: 0, max: 100, step: 0.5, category: 'Gameplay' },
  // Graphics
  buildingSmokeParticleCount: {
    name: 'Chimney Smoke Particles', description: 'Particles emitted by each chimney puff', type: 'number',
    get: () => BUILDING_SMOKE_PARTICLE_COUNT, set: setBuildingSmokeParticleCount,
    min: 1, max: 12, step: 1, category: 'Graphics'
  },
  buildingSmokeEmitInterval: {
    name: 'Chimney Smoke Interval', description: 'Milliseconds between chimney smoke puffs', type: 'number',
    get: () => BUILDING_SMOKE_EMIT_INTERVAL, set: setBuildingSmokeEmitInterval,
    min: 100, max: 3000, step: 50, category: 'Graphics'
  },
  smokeParticleLifetime: {
    name: 'Smoke Lifetime', description: 'Milliseconds before a smoke particle disappears', type: 'number',
    get: () => SMOKE_PARTICLE_LIFETIME, set: setSmokeParticleLifetime,
    min: 500, max: 15000, step: 250, category: 'Graphics'
  },
  smokeParticleStartSize: {
    name: 'Smoke Start Size', description: 'Starting radius of smoke particles in pixels', type: 'number',
    get: () => SMOKE_PARTICLE_SIZE, set: setSmokeParticleSize,
    min: 1, max: 20, step: 0.5, category: 'Graphics'
  },
  smokeParticleGrowth: {
    name: 'Smoke Growth', description: 'Final smoke size as a multiple of its starting size', type: 'number',
    get: () => SMOKE_PARTICLE_GROWTH, set: setSmokeParticleGrowth,
    min: 1, max: 6, step: 0.1, category: 'Graphics'
  },
  smokeParticleAlpha: {
    name: 'Smoke Start Opacity', description: 'Initial smoke particle opacity', type: 'number',
    get: () => SMOKE_PARTICLE_ALPHA, set: setSmokeParticleAlpha,
    min: 0.05, max: 1, step: 0.05, category: 'Graphics'
  },
  smokeParticleFadeExponent: {
    name: 'Smoke Fade Curve', description: 'Fade exponent; lower values retain smoke longer', type: 'number',
    get: () => SMOKE_PARTICLE_FADE_EXPONENT, set: setSmokeParticleFadeExponent,
    min: 0.2, max: 3, step: 0.1, category: 'Graphics'
  },
  smokeParticleRiseSpeed: {
    name: 'Smoke Rise Speed', description: 'Initial upward speed of smoke particles', type: 'number',
    get: () => SMOKE_PARTICLE_RISE_SPEED, set: setSmokeParticleRiseSpeed,
    min: 0.05, max: 2, step: 0.05, category: 'Graphics'
  },
  smokeParticleSpread: {
    name: 'Smoke Emission Spread', description: 'Random spread around each chimney in pixels', type: 'number',
    get: () => SMOKE_PARTICLE_SPREAD, set: setSmokeParticleSpread,
    min: 0, max: 30, step: 1, category: 'Graphics'
  },
  smokeParticleTurbulence: {
    name: 'Smoke Turbulence', description: 'Random movement applied to smoke each tick', type: 'number',
    get: () => SMOKE_PARTICLE_TURBULENCE, set: setSmokeParticleTurbulence,
    min: 0, max: 0.03, step: 0.001, category: 'Graphics'
  },
  maxSmokeParticles: {
    name: 'Maximum Smoke Particles', description: 'Global smoke particle performance budget', type: 'number',
    get: () => MAX_SMOKE_PARTICLES, set: setMaxSmokeParticles,
    min: 25, max: 1000, step: 25, category: 'Graphics'
  },
  smokeWindDirectionX: {
    name: 'Smoke Wind X', description: 'Horizontal smoke wind direction', type: 'number',
    get: () => WIND_DIRECTION.x, set: setWindDirectionX,
    min: -2, max: 2, step: 0.05, category: 'Graphics'
  },
  smokeWindDirectionY: {
    name: 'Smoke Wind Y', description: 'Vertical smoke wind direction', type: 'number',
    get: () => WIND_DIRECTION.y, set: setWindDirectionY,
    min: -2, max: 2, step: 0.05, category: 'Graphics'
  },
  smokeWindStrength: {
    name: 'Smoke Wind Strength', description: 'Strength of wind-driven smoke movement', type: 'number',
    get: () => WIND_STRENGTH, set: setWindStrength,
    min: 0, max: 0.1, step: 0.001, category: 'Graphics'
  },
  smokeWindSwayAmplitude: {
    name: 'Smoke Wind Sway', description: 'Size of animated horizontal wind gusts', type: 'number',
    get: () => WIND_SWAY_AMPLITUDE, set: setWindSwayAmplitude,
    min: 0, max: 2, step: 0.05, category: 'Graphics'
  },
  smokeWindSwayFrequency: {
    name: 'Smoke Wind Sway Speed', description: 'Frequency of animated wind direction changes', type: 'number',
    get: () => WIND_SWAY_FREQUENCY, set: setWindSwayFrequency,
    min: 0, max: 0.01, step: 0.0001, category: 'Graphics'
  },

  bridgePillarWaves: {
    name: 'Bridge Pillar Waves', description: 'Animate ripples at exposed bridge supports',
    type: 'boolean', category: 'Graphics',
    get: () => BRIDGE_PILLAR_WAVES, set: setBridgePillarWaves
  },
  useOceanWaterRendering: {
    name: 'Ocean Surface Water',
    description: 'Use ocean-inspired water on hardware GPUs; otherwise use classic water',
    type: 'boolean',
    get: () => USE_OCEAN_WATER_RENDERING,
    set: setUseOceanWaterRendering,
    category: 'Graphics'
  },

  coastalShallowsEnabled: {
    name: 'Coastal Shallows', description: 'Reveal sand through water near the coast', type: 'boolean',
    get: () => COASTAL_SHALLOWS_ENABLED, set: setCoastalShallowsEnabled, category: 'Graphics'
  },
  coastalShallowsLength: {
    name: 'Coastal shallows length',
    description: 'Length in meters of the coastal shallows transparency gradient (1 tile is 10 m)',
    type: 'number',
    get: () => COASTAL_SHALLOWS_LENGTH,
    set: setCoastalShallowsLength,
    min: 10,
    max: 100,
    step: 5,
    category: 'Graphics'
  },
  waterWaveDirection: {
    name: 'Wave direction', description: 'Rotate waves clockwise in degrees', type: 'number',
    get: () => WATER_WAVE_DIRECTION, set: setWaterWaveDirection,
    min: 0, max: 360, step: 1, category: 'Graphics'
  },
  unitShadowsEnabled: {
    name: 'Unit shadows', description: 'Draw subtle ground shadows below units', type: 'boolean',
    get: () => UNIT_SHADOWS_ENABLED, set: setUnitShadowsEnabled, category: 'Graphics'
  },
  crystalGlowEnabled: {
    name: 'Crystal glow', description: 'Draw animated color-matched light beneath crystals', type: 'boolean',
    get: () => CRYSTAL_GLOW_ENABLED, set: setCrystalGlowEnabled, category: 'Graphics'
  },
  largeExplosionVisualRadius: {
    name: 'Large explosion visual radius',
    description: 'Visual radius in pixels for fuel and ammo building blasts; normal tank impacts use 50%',
    type: 'number',
    get: () => LARGE_EXPLOSION_VISUAL_RADIUS,
    set: setLargeExplosionVisualRadius,
    min: 16, max: 160, step: 4, category: 'Graphics'
  },
  unitShadowOffset: {
    name: 'Shadow offset', description: 'Cast distance as a fraction of a unit footprint', type: 'number',
    get: () => UNIT_SHADOW_OFFSET, set: setUnitShadowOffset, min: 0, max: 1.5, step: 0.05, category: 'Graphics'
  },
  unitShadowStartStretch: {
    name: 'Shadow start stretch', description: 'Width multiplier at the unit', type: 'number',
    get: () => UNIT_SHADOW_START_STRETCH, set: setUnitShadowStartStretch, min: 0.5, max: 2, step: 0.05, category: 'Graphics'
  },
  unitShadowEndStretch: {
    name: 'Shadow end stretch', description: 'Width multiplier at the cast end', type: 'number',
    get: () => UNIT_SHADOW_END_STRETCH, set: setUnitShadowEndStretch, min: 0.5, max: 3, step: 0.05, category: 'Graphics'
  },
  unitShadowSize: {
    name: 'Shadow overall size', description: 'Overall unit-mask shadow scale', type: 'number',
    get: () => UNIT_SHADOW_SIZE, set: setUnitShadowSize, min: 0.5, max: 2, step: 0.05, category: 'Graphics'
  },
  unitShadowOpacity: {
    name: 'Shadow opacity', description: 'Darkness of unit shadows', type: 'number',
    get: () => UNIT_SHADOW_OPACITY, set: setUnitShadowOpacity, min: 0, max: 1, step: 0.05, category: 'Graphics'
  },
  unitShadowBlur: {
    name: 'Shadow blur', description: 'Softness in pixels', type: 'number',
    get: () => UNIT_SHADOW_BLUR, set: setUnitShadowBlur, min: 0, max: 12, step: 0.5, category: 'Graphics'
  },
  unitShadowDirection: {
    name: 'Shadow direction', description: 'Direction unit shadows are cast, clockwise from east', type: 'number',
    get: () => UNIT_SHADOW_DIRECTION, set: setUnitShadowDirection,
    min: 0, max: 360, step: 1, category: 'Graphics'
  },
  navalShadowsEnabled: {
    name: 'Show ship shadows', description: 'Draw ship shadows when Unit shadows is on', type: 'boolean',
    get: () => NAVAL_SHADOWS_ENABLED, set: setNavalShadowsEnabled, category: 'Graphics'
  },
  navalShadowOffsetX: {
    name: 'Ship shadow horizontal offset', description: 'Horizontal offset from the ship in map pixels', type: 'number',
    get: () => NAVAL_SHADOW_OFFSET_X, set: setNavalShadowOffsetX, min: -TILE_SIZE, max: TILE_SIZE, step: 1, category: 'Graphics'
  },
  navalShadowOffsetY: {
    name: 'Ship shadow vertical offset', description: 'Vertical offset from the ship in map pixels', type: 'number',
    get: () => NAVAL_SHADOW_OFFSET_Y, set: setNavalShadowOffsetY, min: -TILE_SIZE, max: TILE_SIZE, step: 1, category: 'Graphics'
  },
  navalShadowOpacity: {
    name: 'Ship shadow opacity', description: 'Opacity of the ship silhouette', type: 'number',
    get: () => NAVAL_SHADOW_OPACITY, set: setNavalShadowOpacity, min: 0, max: 1, step: 0.05, category: 'Graphics'
  },
  waterEffectTone: {
    name: 'Water Tone',
    description: 'Blend the procedural water palette from cooler blue toward greener teal',
    type: 'number',
    get: () => WATER_EFFECT_TONE,
    set: setWaterEffectTone,
    min: -1,
    max: 1,
    step: 0.05,
    category: 'Graphics'
  },

  waterEffectSaturation: {
    name: 'Water Saturation',
    description: 'Adjust the saturation multiplier applied to procedural water colors',
    type: 'number',
    get: () => WATER_EFFECT_SATURATION,
    set: setWaterEffectSaturation,
    min: 0,
    max: 2,
    step: 0.05,
    category: 'Graphics'
  },

  waterEffectStrength: {
    name: 'Water Wave Strength', description: 'Strength of wave slopes and highlights', type: 'number',
    get: () => WATER_EFFECT_STRENGTH, set: setWaterEffectStrength,
    min: 0, max: 2, step: 0.05, category: 'Graphics'
  },

  waterEffectSpeed: {
    name: 'Water Animation Speed', description: 'Water animation speed multiplier; zero pauses the waves', type: 'number',
    get: () => WATER_EFFECT_SPEED, set: setWaterEffectSpeed,
    min: 0, max: 3, step: 0.05, category: 'Graphics'
  },

  waterEffectZoom: {
    name: 'Water Zoom',
    description: 'Scale of the procedural water pattern in world space',
    type: 'number',
    get: () => WATER_EFFECT_ZOOM,
    set: setWaterEffectZoom,
    min: 0.05,
    max: 2,
    step: 0.05,
    category: 'Graphics'
  },

  mobileCanvasPixelRatioCap: {
    name: 'Mobile Terrain Pixel Density',
    description: 'Maximum mobile terrain DPR. Units, buildings, map labels, and UI always render at native device DPR.',
    type: 'number',
    get: () => MOBILE_CANVAS_PIXEL_RATIO_CAP,
    set: setMobileCanvasPixelRatioCap,
    min: 1,
    max: 3,
    step: 0.25,
    category: 'Graphics'
  },

  rendererBackend: {
    name: 'Terrain Renderer',
    description: 'Automatic uses WebGPU when a device can be created, and WebGL otherwise. WebGL or WebGPU here is an explicit choice and is kept.',
    type: 'string',
    get: () => getRendererBackendChoice(),
    set: setRendererBackend,
    category: 'Graphics'
  },

  // Game Balance
  xpMultiplier: {
    name: 'XP Multiplier',
    description: 'Adjusts how quickly units gain experience',
    type: 'number',
    get: () => XP_MULTIPLIER,
    set: setXpMultiplier,
    min: 0,
    max: 10,
    step: 0.5,
    category: 'Game Balance'
  },
  buildingKillXpFactor: {
    name: 'Building Kill XP Factor',
    description: 'Scales experience awarded for destroying buildings',
    type: 'number',
    get: () => BUILDING_KILL_XP_FACTOR,
    set: setBuildingKillXpFactor,
    min: 0,
    max: 10,
    step: 0.1,
    category: 'Game Balance'
  },

  crewKillChance: {
    name: 'Crew Kill Chance',
    description: 'Probability of killing a crew member on hit',
    type: 'number',
    get: () => CREW_KILL_CHANCE,
    set: setCrewKillChance,
    min: 0,
    max: 1,
    step: 0.05,
    category: 'Game Balance'
  },

  tankFireRange: {
    name: 'Tank Fire Range',
    description: 'Maximum firing range for tanks (in tiles)',
    type: 'number',
    get: () => TANK_FIRE_RANGE,
    set: setTankFireRange,
    min: 1,
    max: 20,
    step: 1,
    category: 'Game Balance'
  },

  serviceDiscoveryRange: {
    name: 'Service Discovery Range',
    description: 'Detection range for service vehicles in alert mode (in tiles)',
    type: 'number',
    get: () => SERVICE_DISCOVERY_RANGE,
    set: setServiceDiscoveryRange,
    min: 1,
    max: 20,
    step: 1,
    category: 'Game Balance'
  },

  serviceServingRange: {
    name: 'Service Serving Range',
    description: 'Effective range for service vehicles to assist nearby units (in tiles)',
    type: 'number',
    get: () => SERVICE_SERVING_RANGE,
    set: setServiceServingRange,
    min: 0.5,
    max: 6,
    step: 0.5,
    category: 'Game Balance'
  },

  safeRangeEnabled: {
    name: 'Safe Range Enabled',
    description: 'Enable safe range mode for units',
    type: 'boolean',
    get: () => SAFE_RANGE_ENABLED,
    set: null, // Read-only const
    category: 'Gameplay'
  },

  // Howitzer Configuration
  howitzerCost: {
    name: 'Howitzer Cost',
    description: 'Production cost for howitzer units',
    type: 'number',
    get: () => HOWITZER_COST,
    set: setHowitzerCost,
    min: 500,
    max: 10000,
    step: 50,
    category: 'Howitzer'
  },

  howitzerSpeed: {
    name: 'Howitzer Speed',
    description: 'Base movement speed for howitzers',
    type: 'number',
    get: () => HOWITZER_SPEED,
    set: setHowitzerSpeed,
    min: 0.05,
    max: 1,
    step: 0.01,
    category: 'Howitzer'
  },

  howitzerRotation: {
    name: 'Howitzer Rotation Speed',
    description: 'Hull rotation speed for howitzers',
    type: 'number',
    get: () => HOWITZER_ROTATION_SPEED,
    set: setHowitzerRotationSpeed,
    min: 0.01,
    max: 0.2,
    step: 0.005,
    category: 'Howitzer'
  },

  howitzerAcceleration: {
    name: 'Howitzer Acceleration Multiplier',
    description: 'Acceleration responsiveness for howitzers',
    type: 'number',
    get: () => HOWITZER_ACCELERATION_MULTIPLIER,
    set: setHowitzerAccelerationMultiplier,
    min: 0.1,
    max: 2,
    step: 0.05,
    category: 'Howitzer'
  },

  howitzerFireRange: {
    name: 'Howitzer Fire Range',
    description: 'Maximum firing range for howitzers (tiles)',
    type: 'number',
    get: () => HOWITZER_FIRE_RANGE,
    set: setHowitzerFireRange,
    min: 6,
    max: 40,
    step: 1,
    category: 'Howitzer'
  },

  howitzerMinRange: {
    name: 'Howitzer Minimum Range',
    description: 'Minimum distance before howitzers can fire (tiles)',
    type: 'number',
    get: () => HOWITZER_MIN_RANGE,
    set: setHowitzerMinRange,
    min: 0,
    max: 20,
    step: 1,
    category: 'Howitzer'
  },

  howitzerFirepower: {
    name: 'Howitzer Firepower',
    description: 'Base explosion damage for howitzers',
    type: 'number',
    get: () => HOWITZER_FIREPOWER,
    set: setHowitzerFirepower,
    min: 10,
    max: 200,
    step: 5,
    category: 'Howitzer'
  },

  howitzerCooldown: {
    name: 'Howitzer Reload Time',
    description: 'Cooldown between howitzer shots (ms)',
    type: 'number',
    get: () => HOWITZER_FIRE_COOLDOWN,
    set: setHowitzerFireCooldown,
    min: 1000,
    max: 15000,
    step: 250,
    category: 'Howitzer'
  },

  howitzerProjectileSpeed: {
    name: 'Howitzer Projectile Speed',
    description: 'Travel speed for howitzer shells',
    type: 'number',
    get: () => HOWITZER_PROJECTILE_SPEED,
    set: setHowitzerProjectileSpeed,
    min: 0.1,
    max: 2,
    step: 0.05,
    category: 'Howitzer'
  },

  howitzerVisionRange: {
    name: 'Howitzer Vision Range',
    description: 'Fog-of-war reveal radius for howitzers (tiles)',
    type: 'number',
    get: () => HOWITZER_VISION_RANGE,
    set: setHowitzerVisionRange,
    min: 1,
    max: 35,
    step: 1,
    category: 'Howitzer'
  },

  howitzerBuildingDamageMultiplier: {
    name: 'Howitzer Building Damage Multiplier',
    description: 'Multiplier applied to howitzer explosion damage against buildings',
    type: 'number',
    get: () => HOWITZER_BUILDING_DAMAGE_MULTIPLIER,
    set: setHowitzerBuildingDamageMultiplier,
    min: 0,
    max: 10,
    step: 0.1,
    category: 'Howitzer'
  },

  // Mobile Controls
  mobileTankJoystickMapping: {
    name: 'Mobile Tank Joystick Mapping',
    description:
      'JSON mapping for mobile joysticks when controlling tanks. Valid actions: forward, backward, turnLeft, turnRight, turretLeft, turretRight, fire, ascend, descend, strafeLeft, strafeRight.',
    type: 'string',
    get: () => JSON.stringify(getMobileTankJoystickMapping(), null, 2),
    set: setMobileTankJoystickMapping,
    category: 'Controls'
  },

  mobileVehicleJoystickMapping: {
    name: 'Mobile Vehicle Joystick Mapping',
    description:
      'JSON mapping for mobile joysticks when controlling non-turret vehicles. Valid actions: forward, backward, turnLeft, turnRight, turretLeft, turretRight, fire, ascend, descend, strafeLeft, strafeRight.',
    type: 'string',
    get: () => JSON.stringify(getMobileVehicleJoystickMapping(), null, 2),
    set: setMobileVehicleJoystickMapping,
    category: 'Controls'
  },

  mobileApacheJoystickMapping: {
    name: 'Mobile Apache Joystick Mapping',
    description:
      'JSON mapping for mobile joysticks when controlling Apache helicopters. Valid actions: forward, backward, turnLeft, turnRight, fire, ascend, descend, strafeLeft, strafeRight.',
    type: 'string',
    get: () => JSON.stringify(getMobileApacheJoystickMapping(), null, 2),
    set: setMobileApacheJoystickMapping,
    category: 'Controls'
  },

  // Enemy Control
  enableEnemyControl: {
    name: 'Enable Enemy Control',
    description: 'Allow issuing commands to enemy units when selected',
    type: 'boolean',
    get: () => ENABLE_ENEMY_CONTROL,
    set: setEnemyControlEnabled,
    category: 'Gameplay'
  },

  enableEnemySelection: {
    name: 'Enable Enemy Selection',
    description: 'Allow selecting enemy units to view their HUD',
    type: 'boolean',
    get: () => ENABLE_ENEMY_SELECTION,
    set: setEnemySelectionEnabled,
    category: 'Gameplay'
  },

  // Ore System
  oreSpreadEnabled: {
    name: 'Ore Spread Enabled',
    description: 'Toggle ore spreading for performance',
    type: 'boolean',
    get: () => ORE_SPREAD_ENABLED,
    set: setOreSpreadEnabled,
    category: 'Resources'
  },

  oreSpreadInterval: {
    name: 'Ore Spread Interval',
    description: 'Time between ore spread attempts (ms)',
    type: 'number',
    get: () => ORE_SPREAD_INTERVAL,
    set: setOreSpreadInterval,
    min: 1000,
    max: 60000,
    step: 1000,
    category: 'Resources'
  },

  oreSpreadProbability: {
    name: 'Ore Spread Probability',
    description: 'Chance of ore spreading to adjacent tile',
    type: 'number',
    get: () => ORE_SPREAD_PROBABILITY,
    set: setOreSpreadProbability,
    min: 0,
    max: 1,
    step: 0.01,
    category: 'Resources'
  },

  // Harvester
  harvesterCapacity: {
    name: 'Harvester Capacity',
    description: 'Amount of ore a harvester can carry',
    type: 'number',
    get: () => HARVESTER_CAPPACITY,
    set: setHarvesterCapacity,
    min: 1,
    max: 10,
    step: 1,
    category: 'Resources'
  },

  harvesterUnloadTime: {
    name: 'Harvester Unload Time',
    description: 'Time to unload ore at refinery (ms)',
    type: 'number',
    get: () => HARVESTER_UNLOAD_TIME,
    set: setHarvesterUnloadTime,
    min: 1000,
    max: 30000,
    step: 1000,
    category: 'Resources'
  },

  // Gas System
  tankerSupplyCapacity: {
    name: 'Tanker Supply Capacity',
    description: 'Fuel capacity of tanker truck',
    type: 'number',
    get: () => TANKER_SUPPLY_CAPACITY,
    set: setTankerSupplyCapacity,
    min: 1000,
    max: 100000,
    step: 1000,
    category: 'Resources'
  },

  gasRefillTime: {
    name: 'Gas Refill Time',
    description: 'Time to fully refill at gas station (ms)',
    type: 'number',
    get: () => GAS_REFILL_TIME,
    set: setGasRefillTime,
    min: 1000,
    max: 30000,
    step: 1000,
    category: 'Resources'
  },

  gasRefillCost: {
    name: 'Gas Refill Cost',
    description: 'Cost to refill fuel at gas station',
    type: 'number',
    get: () => GAS_REFILL_COST,
    set: setGasRefillCost,
    min: 0,
    max: 500,
    step: 10,
    category: 'Resources'
  },

  helipadFuelCapacity: {
    name: 'Helipad Fuel Capacity',
    description: 'Fuel reserve capacity stored at helipad',
    type: 'number',
    get: () => HELIPAD_FUEL_CAPACITY,
    set: setHelipadFuelCapacity,
    min: 100,
    max: 20000,
    step: 100,
    category: 'Resources'
  },

  helipadReloadTime: {
    name: 'Helipad Reload Time',
    description: 'Time to fully reload helipad reserve (ms)',
    type: 'number',
    get: () => HELIPAD_RELOAD_TIME,
    set: setHelipadReloadTime,
    min: 1000,
    max: 60000,
    step: 1000,
    category: 'Resources'
  },

  // Combat
  targetingSpread: {
    name: 'Targeting Spread',
    description: 'Inaccuracy of tank fire (pixels)',
    type: 'number',
    get: () => TARGETING_SPREAD,
    set: setTargetingSpread,
    min: 0,
    max: 64,
    step: 1,
    category: 'Combat'
  },

  tankBulletSpeed: {
    name: 'Tank Bullet Speed',
    description: 'Speed of tank projectiles',
    type: 'number',
    get: () => TANK_BULLET_SPEED,
    set: setTankBulletSpeed,
    min: 1,
    max: 20,
    step: 0.5,
    category: 'Combat'
  },

  // Movement & Rotation
  defaultRotationSpeed: {
    name: 'Default Rotation Speed',
    description: 'Base rotation speed for units (radians/frame)',
    type: 'number',
    get: () => DEFAULT_ROTATION_SPEED,
    set: setDefaultRotationSpeed,
    min: 0.01,
    max: 0.2,
    step: 0.01,
    category: 'Movement'
  },

  fastRotationSpeed: {
    name: 'Fast Rotation Speed',
    description: 'Fast rotation speed for units (radians/frame)',
    type: 'number',
    get: () => FAST_ROTATION_SPEED,
    set: setFastRotationSpeed,
    min: 0.01,
    max: 0.3,
    step: 0.01,
    category: 'Movement'
  },

  tankWagonRotation: {
    name: 'Tank Wagon Rotation',
    description: 'Tank body rotation speed (radians/frame)',
    type: 'number',
    get: () => TANK_WAGON_ROT,
    set: setTankWagonRot,
    min: 0.01,
    max: 0.2,
    step: 0.005,
    category: 'Movement'
  },

  tankTurretRotation: {
    name: 'Tank Turret Rotation',
    description: 'Tank turret rotation speed (radians/frame)',
    type: 'number',
    get: () => TANK_TURRET_ROT,
    set: setTankTurretRot,
    min: 0.01,
    max: 0.2,
    step: 0.005,
    category: 'Movement'
  },

  turretAimingThreshold: {
    name: 'Turret Aiming Threshold',
    description: 'Angle tolerance for turret firing (radians)',
    type: 'number',
    get: () => TURRET_AIMING_THRESHOLD,
    set: setTurretAimingThreshold,
    min: 0.01,
    max: 0.5,
    step: 0.01,
    category: 'Movement'
  },

  streetSpeedMultiplier: {
    name: 'Street Speed Multiplier',
    description: 'Speed boost when moving on streets',
    type: 'number',
    get: () => STREET_SPEED_MULTIPLIER,
    set: setStreetSpeedMultiplier,
    min: 1,
    max: 3,
    step: 0.1,
    category: 'Movement'
  },

  // Collision Physics
  staticCollisionBounceMultiplier: {
    name: 'Static Bounce Velocity Mult',
    description: 'Scales how strongly velocity reflects when hitting walls/rocks',
    type: 'number',
    get: () => STATIC_COLLISION_BOUNCE_MULT,
    set: setStaticCollisionBounceMult,
    min: 0,
    max: 2,
    step: 0.05,
    category: 'Collisions'
  },

  staticCollisionBounceOverlap: {
    name: 'Static Bounce Overlap Bonus',
    description: 'Additional impulse added per pixel of penetration into static obstacles',
    type: 'number',
    get: () => STATIC_COLLISION_BOUNCE_OVERLAP,
    set: setStaticCollisionBounceOverlap,
    min: 0,
    max: 1,
    step: 0.01,
    category: 'Collisions'
  },

  staticCollisionBounceMin: {
    name: 'Static Bounce Minimum Impulse',
    description: 'Minimum impulse applied when bouncing off static obstacles',
    type: 'number',
    get: () => STATIC_COLLISION_BOUNCE_MIN,
    set: setStaticCollisionBounceMin,
    min: 0,
    max: 1,
    step: 0.01,
    category: 'Collisions'
  },

  staticCollisionBounceMax: {
    name: 'Static Bounce Maximum Impulse',
    description: 'Upper clamp for bounce impulse against static obstacles',
    type: 'number',
    get: () => STATIC_COLLISION_BOUNCE_MAX,
    set: setStaticCollisionBounceMax,
    min: 0.5,
    max: 4,
    step: 0.1,
    category: 'Collisions'
  },

  keyboardScrollSpeed: {
    name: 'Keyboard Scroll Maximum Speed',
    description: 'Top arrow-key camera speed (pixels per 60 Hz frame; 32 = 1920 pixels/second)',
    type: 'number',
    get: () => KEYBOARD_SCROLL_SPEED,
    set: setKeyboardScrollSpeed,
    min: 1,
    max: 128,
    step: 1,
    category: 'Controls'
  },

  keyboardScrollAcceleration: {
    name: 'Keyboard Scroll Acceleration',
    description: 'How quickly held direction keys increase camera speed (pixels/second²)',
    type: 'number', get: () => KEYBOARD_SCROLL_ACCELERATION, set: setKeyboardScrollAcceleration,
    min: 60, max: 12000, step: 60, category: 'Controls'
  },

  invertTouchMapScroll: {
    name: 'Invert Touch/Trackpad Map Panning',
    description: 'Reverse two-finger touch pans and trackpad/wheel scrolling. Mouse drag and arrow keys are unchanged. Browsers deliver trackpad and mouse-wheel movement through the same wheel events.',
    type: 'boolean', get: () => INVERT_TOUCH_MAP_SCROLL, set: setInvertTouchMapScroll,
    category: 'Controls'
  },

  keyboardScrollDeceleration: {
    name: 'Keyboard Scroll Reversal Deceleration',
    description: 'Braking before accelerating in the opposite direction (pixels/second²)',
    type: 'number', get: () => KEYBOARD_SCROLL_DECELERATION, set: setKeyboardScrollDeceleration,
    min: 60, max: 12000, step: 60, category: 'Controls'
  },

  keyboardScrollAutoBrake: {
    name: 'Keyboard Scroll Automatic Braking',
    description: 'One-pedal braking when an axis is released; 0 allows coasting (pixels/second²)',
    type: 'number', get: () => KEYBOARD_SCROLL_AUTO_BRAKE, set: setKeyboardScrollAutoBrake,
    min: 0, max: 12000, step: 60, category: 'Controls'
  },

  desktopEdgeAutoscrollEnabled: {
    name: 'Desktop Edge Auto-Scroll',
    description: 'Enable or disable edge-triggered camera scrolling on desktop',
    type: 'boolean',
    get: () => DESKTOP_EDGE_AUTOSCROLL_ENABLED,
    set: setDesktopEdgeAutoscrollEnabled,
    category: 'Controls'
  },

  desktopEdgeAutoscrollSpeed: {
    name: 'Desktop Edge Auto-Scroll Speed',
    description: 'Base camera scroll speed when hovering near desktop edges (pixels/ms)',
    type: 'number',
    get: () => DESKTOP_EDGE_AUTOSCROLL_SPEED,
    set: setDesktopEdgeAutoscrollSpeed,
    min: 0,
    max: 2,
    step: 0.05,
    category: 'Controls'
  },

  mapActionLongPressMs: {
    name: 'Map Action Long-Press Duration',
    description: 'Hold the map to open selected unit actions (ms)',
    type: 'number',
    get: () => MAP_ACTION_LONG_PRESS_MS,
    set: setMapActionLongPressMs,
    min: 300,
    max: 5000,
    step: 50,
    category: 'Controls'
  },

  unitPickerVisibleRows: {
    name: 'Unit Picker Visible Rows',
    description: 'Maximum number of unit rows visible in the Units tab hold menu',
    type: 'number',
    get: () => UNIT_PICKER_VISIBLE_ROWS,
    set: setUnitPickerVisibleRows,
    min: 1,
    max: 15,
    step: 1,
    category: 'Controls'
  },

  unitPickerScrollSpeed: {
    name: 'Unit Picker Scroll Speed',
    description: 'Maximum Units tab hold menu scroll speed in units per second',
    type: 'number',
    get: () => UNIT_PICKER_SCROLL_SPEED,
    set: setUnitPickerScrollSpeed,
    min: 1,
    max: 40,
    step: 1,
    category: 'Controls'
  },

  swipeMiniListScale: {
    name: 'Swipe to Code Mini List Scale',
    description: 'Width and height of the thumb lists relative to the full-size lists',
    type: 'number',
    get: () => SWIPE_MINI_LIST_SCALE,
    set: setSwipeMiniListScale,
    min: 0.25,
    max: 1,
    step: 0.05,
    category: 'Controls'
  },

  longPressMs: {
    name: 'Long-Press Tooltip Delay',
    description: 'Time to hold button before production tooltip shows (ms)',
    type: 'number',
    get: () => LONG_PRESS_MS,
    set: setLongPressMs,
    min: 250,
    max: 2000,
    step: 50,
    category: 'Controls'
  },

  cheatConsoleHistoryLimit: {
    name: 'Cheat Console History Limit',
    description: 'Number of cheat commands remembered for ArrowUp/ArrowDown recall',
    type: 'number',
    get: () => CHEAT_CONSOLE_HISTORY_LIMIT,
    set: setCheatConsoleHistoryLimit,
    min: 1,
    max: 100,
    step: 1,
    category: 'Controls'
  },

  inertiaStopThreshold: {
    name: 'Inertia Stop Threshold',
    description: 'Minimum drag velocity before camera inertia stops completely',
    type: 'number',
    get: () => INERTIA_STOP_THRESHOLD,
    set: setInertiaStopThreshold,
    min: 0,
    max: 10,
    step: 0.1,
    category: 'Controls'
  },

  // Pathfinding & AI
  pathCalcInterval: {
    name: 'Path Calculation Interval',
    description: 'Time between path recalculations (ms)',
    type: 'number',
    get: () => PATH_CALC_INTERVAL,
    set: setPathCalcInterval,
    min: 100,
    max: 10000,
    step: 100,
    category: 'AI & Pathfinding'
  },

  attackPathCalcInterval: {
    name: 'Attack Path Calc Interval',
    description: 'Time between attack path recalculations (ms)',
    type: 'number',
    get: () => ATTACK_PATH_CALC_INTERVAL,
    set: setAttackPathCalcInterval,
    min: 500,
    max: 10000,
    step: 500,
    category: 'AI & Pathfinding'
  },

  aiDecisionInterval: {
    name: 'AI Decision Interval',
    description: 'Time between AI decisions (ms)',
    type: 'number',
    get: () => AI_DECISION_INTERVAL,
    set: setAiDecisionInterval,
    min: 100,
    max: 10000,
    step: 100,
    category: 'AI & Pathfinding'
  },

  recoveryTankRatio: {
    name: 'Recovery Tank Ratio',
    description: 'Number of combat units per recovery tank (1:X ratio)',
    type: 'number',
    get: () => RECOVERY_TANK_RATIO,
    set: setRecoveryTankRatio,
    min: 1,
    max: 20,
    step: 1,
    category: 'AI & Pathfinding'
  },

  pathfindingThreshold: {
    name: 'Pathfinding Threshold',
    description: 'Distance to use occupancy map (tiles)',
    type: 'number',
    get: () => PATHFINDING_THRESHOLD,
    set: setPathfindingThreshold,
    min: 1,
    max: 50,
    step: 1,
    category: 'AI & Pathfinding'
  },

  moveTargetReachedThreshold: {
    name: 'Move Target Threshold',
    description: 'Distance to consider target reached (tiles)',
    type: 'number',
    get: () => MOVE_TARGET_REACHED_THRESHOLD,
    set: setMoveTargetReachedThreshold,
    min: 0.5,
    max: 5,
    step: 0.1,
    category: 'AI & Pathfinding'
  },

  // Stuck Detection
  stuckCheckInterval: {
    name: 'Stuck Check Interval',
    description: 'Time between stuck checks (ms)',
    type: 'number',
    get: () => STUCK_CHECK_INTERVAL,
    set: setStuckCheckInterval,
    min: 100,
    max: 5000,
    step: 100,
    category: 'AI & Pathfinding'
  },

  stuckThreshold: {
    name: 'Stuck Threshold',
    description: 'Time before considering unit stuck (ms)',
    type: 'number',
    get: () => STUCK_THRESHOLD,
    set: setStuckThreshold,
    min: 100,
    max: 5000,
    step: 100,
    category: 'AI & Pathfinding'
  },

  stuckHandlingCooldown: {
    name: 'Stuck Handling Cooldown',
    description: 'Cooldown between stuck handling (ms)',
    type: 'number',
    get: () => STUCK_HANDLING_COOLDOWN,
    set: setStuckHandlingCooldown,
    min: 100,
    max: 5000,
    step: 100,
    category: 'AI & Pathfinding'
  },

  dodgeAttemptCooldown: {
    name: 'Dodge Attempt Cooldown',
    description: 'Cooldown between dodge attempts (ms)',
    type: 'number',
    get: () => DODGE_ATTEMPT_COOLDOWN,
    set: setDodgeAttemptCooldown,
    min: 100,
    max: 5000,
    step: 100,
    category: 'AI & Pathfinding'
  }
}

/**
 * Get all config categories
 * @returns {string[]} Array of category names
 */
export function getConfigCategories() {
  const categories = new Set()
  Object.values(configRegistry).forEach(entry => {
    categories.add(entry.category)
  })
  return Array.from(categories).sort()
}

/**
 * Get all config entries in a category
 * @param {string} category - Category name
 * @returns {Object} Map of config IDs to entries
 */
export function getConfigsByCategory(category) {
  const result = {}
  Object.entries(configRegistry).forEach(([id, entry]) => {
    if (entry.category === category) {
      result[id] = entry
    }
  })
  return result
}

/**
 * Get current value of a config
 * @param {string} configId - Config ID from registry
 * @returns {*} Current value
 */
export function getConfigValue(configId) {
  const entry = configRegistry[configId]
  if (!entry) {
    window.logger.warn(`Config not found: ${configId}`)
    return null
  }
  return entry.get()
}

/**
 * Set value of a config (if mutable)
 * @param {string} configId - Config ID from registry
 * @param {*} value - New value
 * @returns {boolean} True if successful
 */
export function setConfigValue(configId, value) {
  const entry = configRegistry[configId]
  if (!entry) {
    window.logger.warn(`Config not found: ${configId}`)
    return false
  }

  if (!entry.set) {
    window.logger.warn(`Config is read-only: ${configId}`)
    return false
  }

  try {
    entry.set(value)
    return true
  } catch (error) {
    console.error(`Failed to set config ${configId}:`, error)
    return false
  }
}

/**
 * Check if a config is mutable
 * @param {string} configId - Config ID from registry
 * @returns {boolean} True if config can be modified
 */
export function isConfigMutable(configId) {
  const entry = configRegistry[configId]
  return !!(entry && entry.set !== null && entry.set !== undefined)
}
