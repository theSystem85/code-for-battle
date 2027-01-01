import { buildingPerspective } from '../src/rendering/buildingPerspective.js'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import tankImageConfigData from '../src/tankImageConfig.json' with { type: 'json' }
import apacheImageConfig from '../src/apacheImageConfig.json' with { type: 'json' }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT_ROOT = path.join(ROOT, 'public/images/prepared')
const TILE_SIZE = 32
const DENSITIES = Object.freeze([1, 2, 3])
const WEBP_QUALITY = 85
// Unit sprites (tanks, vehicles, ships, aircraft) carry thin high-contrast details such as
// camouflage edges and barrels, which q85 4:2:0 chroma subsampling smears. They use q95 with
// sharp-YUV ("smartSubsample") chroma; buildings and other sprites keep q85.
const UNIT_WEBP_QUALITY = 95
const UNIT_SPRITE_PREFIXES = Object.freeze(['unit:', 'naval:', 'aircraft:'])

export function webpOptionsForSprite(id) {
  const unitSprite = !id.endsWith('Quadcopter:body') && UNIT_SPRITE_PREFIXES.some(prefix => id.startsWith(prefix))
  const quality = unitSprite ? UNIT_WEBP_QUALITY : WEBP_QUALITY
  return { quality, alphaQuality: quality, effort: 6, smartSubsample: unitSprite }
}
const APACHE_BUCKET_DEGREES = Object.freeze(Array.from({ length: 48 }, (_, index) => index * 7.5))
const APACHE_TILT_STATES = Object.freeze(['neutral', 'forward', 'backward', 'left', 'right'])

const unitSource = name => `images/map/units/${name}`
const buildingSource = name => `images/map/buildings/${name}`

function damagedBuildingSource(filename) {
  const base = filename.replace(/\.webp$/i, '')
  return `images/map/buildings/damaged/${base}_damaged.webp`
}

const tankMount = (variant, key) => {
  const point = tankImageConfigData.tankImageConfig[variant][key]
  return [point.x, point.y]
}

// The light tank (IFV) hull is shorter than the main battle tanks, so it fills less of the tile.
const tankMaxDimension = variant => (variant === 'lightTank' ? TILE_SIZE * 0.88 : TILE_SIZE)

const HOWITZER_MAX_DIMENSION = 38

const definitions = [
  ...['tankV1', 'tankV2', 'tankV3', 'lightTank'].flatMap(variant => [
    {
      id: `unit:${variant}:wagon`,
      source: unitSource(`${variant}_wagon.webp`),
      target: { reference: unitSource(`${variant}_wagon.webp`), maxDimension: tankMaxDimension(variant) },
      anchors: { center: [0.5, 0.5], turretMountSource: tankMount(variant, 'turretMountPoint') },
      states: ['base']
    },
    {
      id: `unit:${variant}:turret`,
      source: unitSource(`${variant}_turret.webp`),
      target: { reference: unitSource(`${variant}_wagon.webp`), maxDimension: tankMaxDimension(variant) },
      anchors: { center: [0.5, 0.5], barrelMountSource: tankMount(variant, 'barrelMountPoint') },
      states: ['base']
    },
    {
      id: `unit:${variant}:barrel`,
      source: unitSource(`${variant}_barrel.webp`),
      target: { reference: unitSource(`${variant}_wagon.webp`), maxDimension: tankMaxDimension(variant) },
      anchors: { center: [0.5, 0.5], muzzleSource: tankMount(variant, 'muzzleFlashOffset') },
      states: ['base', 'recoil']
    }
  ]),
  ...[
    ['harvester', 'harvester.webp'],
    ['rocketTank', 'rocket_tank.webp'],
    ['ambulance', 'ambulance.webp'],
    ['fireEngine', 'fire_engine.webp'],
    ['flareTank', 'flare_tank.webp'],
    ['tankerTruck', 'tanker_truck.webp'],
    ['recoveryTank', 'recovery_tank.webp'],
    ['ammunitionTruck', 'ammunition_truck_map.webp'],
    ['mineLayer', 'mine_layer_map.webp'],
    ['mineSweeper', 'minesweeper_map.webp']
  ].map(([type, filename]) => ({
    id: `unit:${type}:base`,
    source: unitSource(filename),
    target: { maxDimension: TILE_SIZE },
    anchors: type === 'rocketTank'
      ? { center: [0.5, 0.5], muzzleSource: [42, 10] }
      : { center: [0.5, 0.5] },
    states: type === 'harvester' ? ['idle', 'harvesting'] : ['base']
  })),
  {
    id: 'unit:flareTank:wagon',
    source: unitSource('flare_tank_wagon.webp'),
    target: { maxDimension: TILE_SIZE },
    anchors: { center: [0.5, 0.5], upperArtworkMount: [0.5, 0.435] },
    states: ['base']
  },
  {
    id: 'unit:flareTank:turret',
    source: unitSource('flare_tank_turret.webp'),
    target: { reference: unitSource('flare_tank_wagon.webp'), maxDimension: TILE_SIZE },
    anchors: { artworkPivot: [0.5, 0.42] },
    states: ['base']
  },
  {
    id: 'unit:howitzer:base',
    source: unitSource('howitzer_map.webp'),
    // PzH 2000-style hull is ~1.2 tiles long so it keeps natural proportions at ~18 CSS px width
    target: { maxDimension: HOWITZER_MAX_DIMENSION },
    anchors: { center: [0.5, 0.5], barrelMountSource: [119.7, 86.3] },
    states: ['base']
  },
  {
    id: 'unit:howitzer:barrel',
    source: unitSource('howitzer_barrel.webp'),
    target: { reference: unitSource('howitzer_map.webp'), maxDimension: HOWITZER_MAX_DIMENSION },
    anchors: { mountSource: [7, 0], muzzleSource: [7, 150] },
    states: ['base', 'recoil']
  },
  ...[
    ['supplyShip', 'supply_ship_map.webp', 3.3],
    ['hovercraft', 'hovercraft_map.webp', 3.3],
    ['vehicleFerry', 'vehicle_ferry_map.webp', 4.8],
    ['navalMineLayer', 'naval_mine_layer_map.webp', 4.05],
    ['submarine', 'submarine_map.webp', 2.8]
  ].map(([type, filename, tiles]) => ({
    id: `naval:${type}:hull`,
    source: unitSource(filename),
    target: { maxDimension: TILE_SIZE * tiles },
    anchors: { center: [0.5, 0.5] },
    states: type === 'submarine'
      ? ['surfaced', 'surfacing-clip', 'submerging-clip', 'submerged']
      : ['base']
  })),
  // Destroyer, battleship and aircraft carrier sources are authored at the exact DPR 3
  // backing size (docs/asset-sources/ship-build-assets.py), so 3x is 1:1 and nothing is upscaled.
  ...[
    ['destroyer', 'destroyer_map.webp', { center: [0.5, 0.5], gunSource: [29.4, 272.8] }],
    ['aircraftCarrier', 'aircraft_carrier_map.webp', { center: [0.5, 0.5] }],
    ['battleship', 'battleship_map.webp', { center: [0.5, 0.5] }]
  ].map(([type, filename, anchors]) => ({
    id: `naval:${type}:hull`,
    source: unitSource(filename),
    target: { nativeDensity: 3 },
    anchors,
    states: ['base']
  })),
  {
    id: 'naval:battleship:turret',
    source: unitSource('battleship_turret.webp'),
    target: { nativeDensity: 3 },
    anchors: { center: [0.5, 0.5] },
    states: ['base']
  },
  {
    id: 'naval:battleship:barrel',
    source: unitSource('battleship_barrel.webp'),
    target: { nativeDensity: 3 },
    anchors: { center: [0.5, 0.5], muzzle: [0.5, 0.96] },
    states: ['base', 'recoil']
  },
  ...[
    ['scoutQuadcopter', 'scout_quadcopter_map.webp'],
    ['supplyQuadcopter', 'supply_quadcopter_map.webp'],
    ['strikeQuadcopter', 'strike_quadcopter_map.webp']
  ].map(([type, filename]) => ({
    id: `aircraft:${type}:body`,
    source: unitSource(filename),
    target: { width: TILE_SIZE / 2, preserveAspect: true },
    anchors: { center: [0.5, 0.5] },
    states: ['airborne']
  })),
  {
    id: 'aircraft:rescueHelicopter:body',
    source: unitSource('rescue_helicopter_body_map.webp'),
    target: { width: TILE_SIZE * 1.5, preserveAspect: true },
    anchors: { center: [0.5, 0.5] },
    states: ['base']
  },
  {
    id: 'aircraft:rescueHelicopter:rotor',
    source: unitSource('rescue_helicopter_rotor_map.webp'),
    target: { width: 42, preserveAspect: true },
    anchors: { center: [0.5, 0.5] },
    states: ['rotating']
  },
  {
    id: 'aircraft:apache:rotor',
    source: unitSource('apache_rotor_map.webp'),
    target: { width: TILE_SIZE * 1.5 * 0.85, preserveAspect: true },
    anchors: { rotorSource: [apacheImageConfig.rotorAnchor.x, apacheImageConfig.rotorAnchor.y] },
    states: ['rotating']
  },
  ...[
    ['f22', 'f22_raptor_map.webp', TILE_SIZE * 1.4, { rocketSource: [32, 39.68] }],
    ['f35', 'f35_map.webp', TILE_SIZE * 1.32, { bombSource: [32, 35.2] }],
    ['c5Galaxy', 'c5_galaxy_map.webp', TILE_SIZE * 3.5, {}]
  ].flatMap(([type, filename, flightWidth, anchors]) => [
    {
      id: `aircraft:${type}:ground`,
      source: unitSource(filename),
      target: { width: flightWidth * 0.75, preserveAspect: true },
      anchors: { center: [0.5, 0.5], ...anchors },
      states: ['grounded', 'taxi']
    },
    {
      id: `aircraft:${type}:flight`,
      source: unitSource(filename),
      target: { width: flightWidth, preserveAspect: true },
      anchors: { center: [0.5, 0.5], ...anchors },
      states: ['airborne', 'takeoff-resize', 'landing-resize']
    }
  ]),
  ...[0.69, 0.87, 0.85, 0.83, 0.81].map((scale, band) => ({
    id: `effect:c5:shadow:${band}`,
    source: unitSource('c5_galaxy_map.webp'),
    target: { width: TILE_SIZE * 3.5 * scale, preserveAspect: true },
    alphaMask: true,
    states: ['shadow']
  })),
  {
    id: 'effect:c5:parachute',
    source: 'images/effects/c5_parachute_canopy.webp',
    target: { width: 18, preserveAspect: true },
    anchors: { center: [0.5, 0.5] },
    states: ['descending']
  },
  ...[
    ['powerPlant', 'power_plant.webp', 3, 3],
    ['oreRefinery', 'refinery.webp', 3, 3],
    ['vehicleFactory', 'vehicle_factory.webp', 3, 3],
    ['fireDepartment', 'fire_department.webp', 3, 3],
    ['vehicleWorkshop', 'vehicle_workshop.webp', 3, 3],
    ['constructionYard', 'construction_yard.webp', 3, 3],
    ['radarStation', 'radar_station.webp', 2, 2],
    ['commandCenter', 'command_center.webp', 3, 3],
    ['hospital', 'hospital.webp', 3, 3],
    ['helipad', 'helipad_map.webp', 2, 2],
    ['airstrip', 'airstrip_map.webp', 12, 6],
    ['shipyard', 'shipyard_map.webp', 5, 5],
    ['gasStation', 'gas_station.webp', 3, 3],
    ['ammunitionFactory', 'ammunition_factory_map.webp', 3, 3],
    ['sulfurSilo', 'sulfur_silo_map.webp', 3, 3],
    ['ammunitionDepot', 'ammunition_depot_map.webp', 3, 3],
    ['turretGunV1', 'turret01_base.webp', 1, 1],
    ['turretGunV2', 'turret02_base.webp', 1, 1],
    ['turretGunV3', 'turret03_base.webp', 1, 1],
    ['rocketTurret', 'rocket_gun.webp', 2, 2],
    ['teslaCoil', 'teslacoil.webp', 2, 2],
    ['artilleryTurret', 'artillery_turret.webp', 2, 2],
    ['concreteWallCross', 'concrete_wall_cross.webp', 1, 1],
    ['concreteWallHorizontal', 'concrete_wall_horizontal.webp', 1, 1],
    ['concreteWallVertical', 'concrete_wall_vertical.webp', 1, 1],
    ['mineClearance', 'mineclearance_map.webp', 1, 1],
    ['technologyResearchCenter', 'technology_research_center_map.webp', 3, 3],
    ['planeFactory', 'plane_factory_open_hangar_map.webp', 3, 3],
    ['spaceshipFactory', 'spaceship_factory_map.webp', 3, 3],
    ['rocketLaunchBase', 'rocket_launch_base_map.webp', 3, 3],
    ['aiCenter', 'ai_center_map.webp', 3, 3],
    ['droneFactory', 'drone_factory_map.webp', 3, 3],
    ['civilianReceiverStation', 'civilian_receiver_station_map.webp', 3, 3]
  ].flatMap(([type, filename, widthTiles, heightTiles]) => {
    const art = buildingPerspective[type]?.prepared
    const target = art
      ? { width: widthTiles * TILE_SIZE * art.width, height: widthTiles * TILE_SIZE * art.height, crop: buildingPerspective[type].crop }
      : { width: widthTiles * TILE_SIZE, height: heightTiles * TILE_SIZE }
    const anchors = { topLeft: [0, 0], center: [0.5, 0.5] }
  const baseStates = type === 'teslaCoil'
      ? ['base', 'charging-clip', 'firing']
      : ['base', 'construction-clip', 'selling-clip']
    return [
      {
        id: `building:${type}:base`,
        source: buildingSource(filename),
        target,
        anchors,
        states: baseStates
      },
      {
        id: `building:${type}:damaged`,
        source: damagedBuildingSource(filename),
        target,
        anchors,
        states: ['damaged']
      }
    ]
  }),
  {
    id: 'building:wallPedestal:base',
    source: buildingSource('wall_pedestal.webp'),
    target: { width: TILE_SIZE, height: TILE_SIZE * 1.25 },
    anchors: { topLeft: [0, 0], center: [0.5, 0.5] },
    states: ['base']
  },
  ...['turretGunV1', 'turretGunV2', 'turretGunV3'].map((type, index) => ({
    id: `building:${type}:barrel`,
    source: buildingSource(`turret0${index + 1}_barrel.webp`),
    target: { reference: buildingSource(`turret0${index + 1}_base.webp`), maxDimension: TILE_SIZE },
    anchors: { muzzle: [0.5, 1] },
    states: ['base', 'recoil', 'firing']
  })),
  ...['turretGunV1', 'turretGunV2', 'turretGunV3'].map((type, index) => ({
    id: `building:${type}:top`,
    source: buildingSource(`turret0${index + 1}_top.webp`),
    target: { width: TILE_SIZE, height: TILE_SIZE },
    anchors: { center: [0.5, 0.5] },
    states: ['base', 'rotating', 'firing']
  }))
]

const navalHullDefinitions = definitions.filter(({ id }) => id.startsWith('naval:') && id.endsWith(':hull'))
for (const { id, source, target } of navalHullDefinitions) {
  const type = id.split(':')[1]
  definitions.push({
    id: `effect:${type}:shadow`,
    source,
    target,
    alphaMask: true,
    states: ['shadow']
  })
}

function absolutePublicPath(publicPath) {
  return path.join(ROOT, 'public', publicPath)
}

function densityName(density) {
  return Number.isInteger(density) ? String(density) : String(density).replace('.', '_')
}

function outputName(id, density) {
  return `${id.replaceAll(':', '/') }@${densityName(density)}x.webp`
}

function roundBacking(value, density) {
  return Math.max(1, Math.round(value * density))
}

async function inspectSources() {
  const sourcePaths = [...new Set(definitions.flatMap(definition => [
    definition.source,
    definition.target.reference
  ].filter(Boolean)).concat([
    unitSource('apache_body_map.webp')
  ]))].sort()
  const result = new Map()
  for (const source of sourcePaths) {
    const file = absolutePublicPath(source)
    const [metadata, contents] = await Promise.all([sharp(file).metadata(), readFile(file)])
    result.set(source, {
      width: metadata.width,
      height: metadata.height,
      hasAlpha: Boolean(metadata.hasAlpha),
      sha256: createHash('sha256').update(contents).digest('hex')
    })
  }
  return result
}

function resolveLogicalSize(definition, sourceInventory) {
  const source = sourceInventory.get(definition.source)
  const target = definition.target
  if (target.reference) {
    const reference = sourceInventory.get(target.reference)
    const scale = target.maxDimension / Math.max(reference.width, reference.height)
    return { width: source.width * scale, height: source.height * scale }
  }
  if (target.nativeDensity) {
    return { width: source.width / target.nativeDensity, height: source.height / target.nativeDensity }
  }
  if (target.maxDimension) {
    const scale = target.maxDimension / Math.max(source.width, source.height)
    return { width: source.width * scale, height: source.height * scale }
  }
  if (target.preserveAspect && target.width) {
    return { width: target.width, height: source.height * (target.width / source.width) }
  }
  if (target.preserveAspect && target.height) {
    return { width: source.width * (target.height / source.height), height: target.height }
  }
  return { width: target.width, height: target.height }
}

function resolveAnchors(definition, sourceInventory, logicalSize) {
  const source = sourceInventory.get(definition.source)
  const scaleX = logicalSize.width / source.width
  const scaleY = logicalSize.height / source.height
  return Object.fromEntries(Object.entries(definition.anchors || {}).map(([name, value]) => {
    if (name.endsWith('Source')) {
      return [name.slice(0, -6), {
        x: value[0] * scaleX,
        y: value[1] * scaleY,
        sourceX: value[0],
        sourceY: value[1]
      }]
    }
    return [name, { x: value[0] * logicalSize.width, y: value[1] * logicalSize.height }]
  }))
}

async function buildSpriteVariant(definition, logicalSize, density) {
  const width = roundBacking(logicalSize.width, density)
  const height = roundBacking(logicalSize.height, density)
  const relativeOutput = outputName(definition.id, density)
  const output = path.join(OUTPUT_ROOT, relativeOutput)
  await mkdir(path.dirname(output), { recursive: true })
  const pipeline = sharp(absolutePublicPath(definition.source))
  if (definition.target.crop) pipeline.extract(definition.target.crop)
  pipeline.resize(width, height, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
  if (definition.alphaMask) pipeline.recomb([[0, 0, 0], [0, 0, 0], [0, 0, 0]])
  await pipeline.webp(webpOptionsForSprite(definition.id))
    .toFile(output)
  return {
    density,
    path: `/images/prepared/${relativeOutput}`,
    backingWidth: width,
    backingHeight: height,
    decodedBytes: width * height * 4
  }
}

function apacheTilt(tiltState) {
  switch (tiltState) {
    case 'forward': return { scaleX: 1, scaleY: 0.9, offsetY: TILE_SIZE * 0.08 }
    case 'backward': return { scaleX: 1, scaleY: 0.9, offsetY: -TILE_SIZE * 0.08 }
    case 'left':
    case 'right': return { scaleX: 0.9, scaleY: 1, offsetY: 0 }
    default: return { scaleX: 1, scaleY: 1, offsetY: 0 }
  }
}

async function buildApacheAtlas(density) {
  const cell = roundBacking(TILE_SIZE * 1.5, density)
  const atlasWidth = cell * APACHE_BUCKET_DEGREES.length
  const atlasHeight = cell * APACHE_TILT_STATES.length
  const composites = []
  const source = absolutePublicPath(unitSource('apache_body_map.webp'))
  const sourceMetadata = await sharp(source).metadata()
  const bodyScale = (TILE_SIZE * 0.7 * 1.5 * density) / sourceMetadata.width
  const bodyWidth = Math.max(1, Math.round(sourceMetadata.width * bodyScale))
  const bodyHeight = Math.max(1, Math.round(sourceMetadata.height * bodyScale))

  for (let row = 0; row < APACHE_TILT_STATES.length; row++) {
    const tilt = apacheTilt(APACHE_TILT_STATES[row])
    const tiltedWidth = Math.max(1, Math.round(bodyWidth * tilt.scaleX))
    const tiltedHeight = Math.max(1, Math.round(bodyHeight * tilt.scaleY))
    const body = await sharp(source)
      .resize(tiltedWidth, tiltedHeight, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
      .png()
      .toBuffer()
    const localSize = Math.max(cell * 3, Math.ceil(Math.hypot(bodyWidth, bodyHeight)) + cell)
    const bodyLeft = Math.round((localSize - tiltedWidth) / 2)
    const bodyTop = Math.round((localSize - tiltedHeight) / 2 + tilt.offsetY * tilt.scaleY * density)
    const local = await sharp({
      create: { width: localSize, height: localSize, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
    })
      .composite([{ input: body, left: bodyLeft, top: bodyTop }])
      .png()
      .toBuffer()

    for (let column = 0; column < APACHE_BUCKET_DEGREES.length; column++) {
      const angle = APACHE_BUCKET_DEGREES[column] - 90
      const rotated = await sharp(local)
        .rotate(angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer()
      const rotatedMetadata = await sharp(rotated).metadata()
      const extracted = await sharp(rotated)
        .extract({
          left: Math.floor((rotatedMetadata.width - cell) / 2),
          top: Math.floor((rotatedMetadata.height - cell) / 2),
          width: cell,
          height: cell
        })
        .png()
        .toBuffer()
      composites.push({ input: extracted, left: column * cell, top: row * cell })
    }
  }

  const relativeOutput = `aircraft/apache/body-atlas@${densityName(density)}x.webp`
  const output = path.join(OUTPUT_ROOT, relativeOutput)
  await mkdir(path.dirname(output), { recursive: true })
  await sharp({
    create: { width: atlasWidth, height: atlasHeight, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
  })
    .composite(composites)
    .webp(webpOptionsForSprite('aircraft:apache:body-atlas'))
    .toFile(output)
  return {
    density,
    path: `/images/prepared/${relativeOutput}`,
    backingWidth: atlasWidth,
    backingHeight: atlasHeight,
    cellWidth: cell,
    cellHeight: cell,
    decodedBytes: atlasWidth * atlasHeight * 4
  }
}

async function main() {
  const sourceInventory = await inspectSources()
  const versionHash = createHash('sha256')
  versionHash.update(JSON.stringify({ definitions, densities: DENSITIES, quality: WEBP_QUALITY, unitQuality: UNIT_WEBP_QUALITY, unitSmartSubsample: true }))
  for (const [source, metadata] of sourceInventory) versionHash.update(`${source}:${metadata.sha256}`)
  const assetVersion = versionHash.digest('hex').slice(0, 16)

  await rm(OUTPUT_ROOT, { recursive: true, force: true })
  await mkdir(OUTPUT_ROOT, { recursive: true })

  const entries = []
  for (const definition of definitions) {
    const source = sourceInventory.get(definition.source)
    const logicalSize = resolveLogicalSize(definition, sourceInventory)
    const variants = []
    for (const density of DENSITIES) {
      variants.push(await buildSpriteVariant(definition, logicalSize, density))
    }
    entries.push({
      id: definition.id,
      category: definition.id.split(':', 1)[0],
      source: `/${definition.source}`,
      sourceWidth: source.width,
      sourceHeight: source.height,
      logicalWidth: logicalSize.width,
      logicalHeight: logicalSize.height,
      hasAlpha: source.hasAlpha,
      alphaMode: 'straight',
      anchorSpace: 'logical-pixels',
      anchors: resolveAnchors(definition, sourceInventory, logicalSize),
      states: definition.states,
      variants
    })
  }

  const apacheSource = sourceInventory.get(unitSource('apache_body_map.webp'))
  const apacheAtlases = []
  for (const density of DENSITIES) apacheAtlases.push(await buildApacheAtlas(density))
  for (let row = 0; row < APACHE_TILT_STATES.length; row++) {
    for (let column = 0; column < APACHE_BUCKET_DEGREES.length; column++) {
      entries.push({
        id: `aircraft:apache:body:${APACHE_BUCKET_DEGREES[column]}:${APACHE_TILT_STATES[row]}`,
        category: 'aircraft',
        source: `/${unitSource('apache_body_map.webp')}`,
        sourceWidth: apacheSource.width,
        sourceHeight: apacheSource.height,
        logicalWidth: TILE_SIZE * 1.5,
        logicalHeight: TILE_SIZE * 1.5,
        hasAlpha: true,
        alphaMode: 'straight',
        anchorSpace: 'logical-pixels',
        anchors: { center: { x: TILE_SIZE * 0.75, y: TILE_SIZE * 0.75 } },
        states: [APACHE_TILT_STATES[row]],
        variants: apacheAtlases.map(atlas => ({
          density: atlas.density,
          path: atlas.path,
          backingWidth: atlas.cellWidth,
          backingHeight: atlas.cellHeight,
          decodedBytes: atlas.cellWidth * atlas.cellHeight * 4,
          sourceRect: {
            x: column * atlas.cellWidth,
            y: row * atlas.cellHeight,
            width: atlas.cellWidth,
            height: atlas.cellHeight
          }
        }))
      })
    }
  }

  entries.sort((left, right) => left.id.localeCompare(right.id))
  const manifest = {
    schemaVersion: 1,
    assetVersion,
    generatedBy: 'scripts/build-prepared-sprites.mjs',
    webpQuality: WEBP_QUALITY,
    unitWebpQuality: UNIT_WEBP_QUALITY,
    densities: DENSITIES,
    inventory: {
      entryCount: entries.length,
      sourceCount: sourceInventory.size,
      generatedVariantCount: entries.reduce((sum, entry) => sum + entry.variants.length, 0),
      decodedVariantBytes: entries.reduce((sum, entry) =>
        sum + entry.variants.reduce((variantSum, variant) => variantSum + variant.decodedBytes, 0), 0)
    },
    entries
  }
  await writeFile(path.join(OUTPUT_ROOT, 'sprite-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  process.stdout.write(`Prepared ${manifest.inventory.generatedVariantCount} variants (${entries.length} entries), version ${assetVersion}\n`)
}

await main()
