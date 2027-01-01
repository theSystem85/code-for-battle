import { loadPreparedImage } from './rendering/prepared/imagePreparation.js'
import { getPreparedBuildingLayer } from './rendering/prepared/preparedSpritePipeline.js'
import { getBuildingDamagedImagePath } from './buildingDamagedPaths.js'
const buildingImageLoads = new Map()

// buildingImageMap.js
// Maps building types to their image assets

// Building image cache to store loaded images
const buildingImageCache = {}

// Map building types to their image paths
export const buildingImageMap = {
  powerPlant: 'images/map/buildings/power_plant.webp',
  oreRefinery: 'images/map/buildings/refinery.webp',
  vehicleFactory: 'images/map/buildings/vehicle_factory.webp',
  fireDepartment: 'images/map/buildings/fire_department.webp',
  vehicleWorkshop: 'images/map/buildings/vehicle_workshop.webp',
  radarStation: 'images/map/buildings/radar_station.webp',
  technologyResearchCenter: 'images/map/buildings/technology_research_center_map.webp',
  droneFactory: 'images/map/buildings/drone_factory_map.webp',
  aiCenter: 'images/map/buildings/ai_center_map.webp',
  rocketLaunchBase: 'images/map/buildings/rocket_launch_base_map.webp',
  spaceshipFactory: 'images/map/buildings/spaceship_factory_map.webp',
  civilianReceiverStation: 'images/map/buildings/civilian_receiver_station_map.webp',
  planeFactory: 'images/map/buildings/plane_factory_open_hangar_map.webp',
  commandCenter: 'images/map/buildings/command_center.webp',
  hospital: 'images/map/buildings/hospital.webp',
  helipad: 'images/map/buildings/helipad_map.webp',
  airstrip: 'images/map/buildings/airstrip_map.webp',
  gasStation: 'images/map/buildings/gas_station.webp',
  turretGunV1: 'images/map/buildings/turret01_base.webp', // Use base image as fallback when turret images are disabled
  turretGunV2: 'images/map/buildings/turret02_base.webp',
  turretGunV3: 'images/map/buildings/turret03_base.webp',
  rocketTurret: 'images/map/buildings/rocket_gun.webp',
  teslaCoil: 'images/map/buildings/teslacoil.webp',
  constructionYard: 'images/map/buildings/construction_yard.webp',
  concreteWallCross: 'images/map/buildings/concrete_wall_cross.webp',
  concreteWallHorizontal: 'images/map/buildings/concrete_wall_horizontal.webp',
  concreteWallVertical: 'images/map/buildings/concrete_wall_vertical.webp',
  // Default wall entry kept for backward compatibility
  concreteWall: 'images/map/buildings/concrete_wall_cross.webp',
  artilleryTurret: 'images/map/buildings/artillery_turret.webp',
  ammunitionFactory: 'images/map/buildings/ammunition_factory_map.webp',
  sulfurSilo: 'images/map/buildings/sulfur_silo_map.webp',
  ammunitionDepot: 'images/map/buildings/ammunition_depot_map.webp',
  shipyard: 'images/map/buildings/shipyard_map.webp'
}

// Track loading state
let buildingImagesPreloaded = false
let buildingImagesLoading = false

function resolveBuildingImagePath(buildingType, preferDamaged) {
  if (preferDamaged) {
    return getBuildingDamagedImagePath(buildingType, buildingImageMap) || buildingImageMap[buildingType]
  }
  return buildingImageMap[buildingType]
}

// Get cached building image or load and cache it
export function getBuildingImage(buildingType, preferDamaged = false, callback = null) {
  if (buildingType === 'wallGateHorizontal') buildingType = 'concreteWallHorizontal'
  if (buildingType === 'wallGateVertical') buildingType = 'concreteWallVertical'
  if (typeof preferDamaged === 'function') {
    callback = preferDamaged
    preferDamaged = false
  }

  const cacheKey = preferDamaged ? `${buildingType}:damaged` : buildingType
  if (buildingImageCache[cacheKey]) {
    callback?.(buildingImageCache[cacheKey])
    return buildingImageCache[cacheKey]
  }

  const preparedLayer = preferDamaged ? 'damaged' : 'base'
  const prepared = getPreparedBuildingLayer(buildingType, preparedLayer)
    || (!preferDamaged ? getPreparedBuildingLayer(buildingType) : null)
  if (prepared) {
    callback?.(prepared.image)
    return prepared.image
  }

  const imagePath = resolveBuildingImagePath(buildingType, preferDamaged)
  if (!imagePath) {
    window.logger.warn(`No image mapping found for building type: ${buildingType}`)
    callback?.(null)
    return null
  }

  let pending = buildingImageLoads.get(cacheKey)
  if (!pending) {
    pending = loadPreparedImage(imagePath).then(img => {
      buildingImageCache[cacheKey] = img
      return img
    }, () => null)
    buildingImageLoads.set(cacheKey, pending)
  }
  pending.then(img => callback?.(img))
  return null
}

// Preload all building images
export function preloadBuildingImages(callback, onProgress) {
  const reportProgress = (fraction) => {
    if (typeof onProgress === 'function') onProgress(fraction)
  }

  // Don't reload if already loaded or loading
  if (buildingImagesPreloaded || buildingImagesLoading) {
    if (callback && buildingImagesPreloaded) {
      reportProgress(1)
      callback()
    }
    return
  }

  buildingImagesLoading = true

  // Count total images to preload
  const buildingTypes = Object.keys(buildingImageMap)
  const damagedTypes = buildingTypes
    .filter(type => type !== 'concreteWall' && getBuildingDamagedImagePath(type, buildingImageMap))
  const totalImages = buildingTypes.length + damagedTypes.length
  let loadedImages = 0

  const tick = () => {
    loadedImages++
    reportProgress(totalImages === 0 ? 1 : loadedImages / totalImages)
    if (loadedImages === totalImages) {
      buildingImagesPreloaded = true
      buildingImagesLoading = false
      callback?.()
    }
  }

  for (const buildingType of buildingTypes) {
    getBuildingImage(buildingType, () => tick())
  }
  for (const buildingType of damagedTypes) {
    getBuildingImage(buildingType, true, () => tick())
  }
}

// Clear the cache (useful for memory management or testing)
export function clearBuildingImageCache() {
  for (const key in buildingImageCache) {
    delete buildingImageCache[key]
  }
  buildingImagesPreloaded = false
  buildingImageLoads.clear()
}

// Get cache stats for debugging
export function getBuildingImageCacheStats() {
  return {
    size: Object.keys(buildingImageCache).length,
    keys: Object.keys(buildingImageCache),
    preloaded: buildingImagesPreloaded
  }
}
