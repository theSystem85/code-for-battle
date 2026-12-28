import { isZenModeEnabled } from '../ui/zenMode.js'
import { BATTLESHIP_TURRET_RENDER_SCALE, BATTLESHIP_BARREL_LATERAL_OFFSET, BATTLESHIP_BARREL_ROOT_Y, getNavalHullRotation } from '../utils/navalSpriteGeometry.js'
export { BATTLESHIP_TURRET_RENDER_SCALE } from '../utils/navalSpriteGeometry.js'
import { TILE_SIZE, NAVAL_SHADOWS_ENABLED, NAVAL_SHADOW_OFFSET_X, NAVAL_SHADOW_OFFSET_Y, NAVAL_SHADOW_OPACITY } from '../config.js'
import {
  BATTLESHIP_TURRET_NAMES,
  getBattleshipTurretLocalPoint
} from '../game/battleshipTurrets.js'
import { gameState } from '../gameState.js'
import { getSimulationTime } from '../game/time.js'
import { getNavalRenderLengthTiles, hasNativeNavalSprite, navalUnitTypes, NAVAL_SPRITE_NATIVE_DENSITY } from '../utils/navalUtils.js'
import {
  drawPreparedSpriteCentered,
  drawPreparedSpriteTopLeft,
  getPreparedSprite
} from './prepared/preparedSpritePipeline.js'

import { getRecoilOffset, renderTurretMuzzleFlash } from './turretFiringEffects.js'

const SOUTH_FACING_SOURCE_ANGLE = Math.PI / 2
const PREPARED_SHADOW_IDS = new Map(navalUnitTypes.map(type => [type, `effect:${type}:shadow`]))
const IMAGE_PATHS = Object.freeze({
  hovercraft: 'images/map/units/hovercraft_map.webp',
  vehicleFerry: 'images/map/units/vehicle_ferry_map.webp',
  aircraftCarrier: 'images/map/units/aircraft_carrier_map.webp',
  navalMineLayer: 'images/map/units/naval_mine_layer_map.webp',
  battleship: 'images/map/units/battleship_map.webp',
  battleshipTurret: 'images/map/units/battleship_turret.webp',
  battleshipBarrel: 'images/map/units/battleship_barrel.webp',
  submarine: 'images/map/units/submarine_map.webp'
})

const imageStates = new Map()
const PREPARED_HULL_IDS = Object.freeze({
  hovercraft: 'naval:hovercraft:hull',
  vehicleFerry: 'naval:vehicleFerry:hull',
  aircraftCarrier: 'naval:aircraftCarrier:hull',
  navalMineLayer: 'naval:navalMineLayer:hull',
  battleship: 'naval:battleship:hull',
  submarine: 'naval:submarine:hull'
})
const PREPARED_BATTLESHIP_TURRET_ID = 'naval:battleship:turret'
const PREPARED_BATTLESHIP_BARREL_ID = 'naval:battleship:barrel'
const BATTLESHIP_IMAGE_KEYS = Object.freeze(['battleship', 'battleshipTurret', 'battleshipBarrel'])
// Barrel mounting points measured on the two gun ports of battleship_turret.webp (CSS px,
// turret-local, + y = muzzle direction); see docs/asset-sources/ship-build-assets.py.
export const BATTLESHIP_TURRET_RENDER_ORDER = Object.freeze([
  'foreOuter',
  'aftOuter',
  'foreInner',
  'aftInner'
])

function getImageState(type) {
  if (!imageStates.has(type)) {
    imageStates.set(type, { image: null, loaded: false, loading: false })
  }
  return imageStates.get(type)
}

export function preloadNavalFleetImage(type) {
  const keys = type === 'battleship'
    ? BATTLESHIP_IMAGE_KEYS
    : [type]
  keys.forEach(key => preloadNavalFleetImageLayer(key))
}

function preloadNavalFleetImageLayer(key) {
  const path = IMAGE_PATHS[key]
  if (!path) return
  const state = getImageState(key)
  if (state.loaded || state.loading || typeof Image === 'undefined') return
  state.loading = true
  state.image = new Image()
  state.image.onload = () => {
    state.loaded = true
    state.loading = false
  }
  state.image.onerror = () => {
    state.loaded = false
    state.loading = false
  }
  state.image.src = path
}

export function isNavalFleetImageLoaded(type) {
  if (type !== 'battleship') {
    const state = getImageState(type)
    return Boolean(state.loaded && state.image?.complete)
  }
  for (const key of BATTLESHIP_IMAGE_KEYS) {
    const state = getImageState(key)
    if (!state.loaded || !state.image?.complete) return false
  }
  return true
}

export function getNavalFleetBaseImage(type) {
  return isNavalFleetImageLoaded(type) ? getImageState(type).image : null
}

function renderBattleshipLayers(ctx, unit, centerX, centerY, opacity) {
  const turretImage = getImageState('battleshipTurret').image
  const barrelImage = getImageState('battleshipBarrel').image
  const preparedTurret = getPreparedSprite(PREPARED_BATTLESHIP_TURRET_ID)
  const preparedBarrel = getPreparedSprite(PREPARED_BATTLESHIP_BARREL_ID)
  const now = getSimulationTime(gameState)
  const direction = unit.direction || unit.rotation || 0

  for (const name of BATTLESHIP_TURRET_RENDER_ORDER) {
    const turret = unit.batteries?.[name]
    if (!turret || turret.enabled === false) continue
    const localPoint = getBattleshipTurretLocalPoint(name)
    const x = centerX + Math.cos(direction) * localPoint.y
    const y = centerY + Math.sin(direction) * localPoint.y
    const turretDirection = Number.isFinite(turret.direction) ? turret.direction : direction
    const turretWidth = preparedTurret?.logicalWidth || (turretImage.naturalWidth || turretImage.width) / NAVAL_SPRITE_NATIVE_DENSITY
    const turretHeight = preparedTurret?.logicalHeight || (turretImage.naturalHeight || turretImage.height) / NAVAL_SPRITE_NATIVE_DENSITY
    const barrelWidth = preparedBarrel?.logicalWidth || (barrelImage.naturalWidth || barrelImage.width) / NAVAL_SPRITE_NATIVE_DENSITY
    const barrelHeight = preparedBarrel?.logicalHeight || (barrelImage.naturalHeight || barrelImage.height) / NAVAL_SPRITE_NATIVE_DENSITY

    ctx.save()
    ctx.globalAlpha *= opacity
    ctx.translate(x, y)
    ctx.rotate(turretDirection - SOUTH_FACING_SOURCE_ANGLE)
    if (preparedTurret) {
      drawPreparedSpriteCentered(ctx, preparedTurret, 0, 0)
    } else {
      ctx.drawImage(turretImage, -turretWidth / 2, -turretHeight / 2, turretWidth, turretHeight)
    }
    for (let barrelIndex = 0; barrelIndex < 2; barrelIndex++) {
      const side = barrelIndex === 0 ? -1 : 1
      const recoil = getRecoilOffset(turret.barrelRecoilStartTimes?.[barrelIndex], now) * BATTLESHIP_TURRET_RENDER_SCALE
      const barrelX = side * BATTLESHIP_BARREL_LATERAL_OFFSET
      const barrelY = BATTLESHIP_BARREL_ROOT_Y - recoil
      if (preparedBarrel) {
        drawPreparedSpriteTopLeft(ctx, preparedBarrel, barrelX - barrelWidth / 2, barrelY)
      } else {
        ctx.drawImage(barrelImage, barrelX - barrelWidth / 2, barrelY, barrelWidth, barrelHeight)
      }
      renderTurretMuzzleFlash(
        ctx,
        barrelX,
        barrelY + barrelHeight * 0.96,
        turret.muzzleFlashStartTimes?.[barrelIndex],
        now
      )
    }
    ctx.restore()
  }

  const selectedTurret = !isZenModeEnabled() && unit.selected && BATTLESHIP_TURRET_NAMES.includes(unit.selectedTurret)
    ? unit.selectedTurret
    : null
  if (!selectedTurret || unit.batteries?.[selectedTurret]?.enabled === false) return
  const point = getBattleshipTurretLocalPoint(selectedTurret)
  const x = centerX + Math.cos(direction) * point.y
  const y = centerY + Math.sin(direction) * point.y
  ctx.save()
  ctx.strokeStyle = '#ffe46a'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.arc(x, y, TILE_SIZE * 0.42, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

function getSubmarineOpacity(unit, viewerOwner) {
  if (unit.type !== 'submarine') return 1
  if (unit.depthState === 'submerged') {
    return unit.owner === viewerOwner || (viewerOwner === 'player1' && unit.owner === 'player') ? 0.3 : 0
  }
  if (unit.depthState === 'surfacing') {
    return Math.max(0.3, Math.min(1, unit.depthTransitionProgress || 0))
  }
  if (unit.depthState === 'submerging') {
    return Math.max(0.3, 1 - (unit.depthTransitionProgress || 0) * 0.7)
  }
  return 1
}

function clipSubmarineHull(ctx, unit, width, height) {
  if (unit.type !== 'submarine' || (unit.depthState !== 'surfacing' && unit.depthState !== 'submerging')) return
  const progress = unit.depthTransitionProgress || 0
  const visibleFraction = Math.max(0.05, unit.depthState === 'surfacing' ? progress : 1 - progress)
  ctx.beginPath()
  ctx.rect(-width / 2, -height / 2, width, height * visibleFraction)
  ctx.clip()
}

// FEAT-b11da14071e242fbadc7ae7be1ff8723 — one prepared hull mask shared by every ship of its type.
export function renderNavalUnitShadow(ctx, unit, centerX, centerY) {
  if (!NAVAL_SHADOWS_ENABLED || NAVAL_SHADOW_OPACITY <= 0) return
  if (unit.type === 'submarine' && unit.depthState === 'submerged') return
  const id = PREPARED_SHADOW_IDS.get(unit.type)
  const mask = id && getPreparedSprite(id)
  if (!mask) return

  const { logicalWidth: width, logicalHeight: height } = mask
  ctx.save()
  ctx.globalAlpha *= NAVAL_SHADOW_OPACITY * getSubmarineOpacity(unit)
  ctx.translate(centerX + NAVAL_SHADOW_OFFSET_X, centerY + NAVAL_SHADOW_OFFSET_Y)
  ctx.rotate(getNavalHullRotation(unit))
  clipSubmarineHull(ctx, unit, width, height)
  ctx.scale(width / mask.backingWidth, height / mask.backingHeight)
  ctx.drawImage(mask.image, -mask.backingWidth / 2, -mask.backingHeight / 2)
  ctx.restore()
}

export function renderNavalFleetUnit(ctx, unit, centerX, centerY, viewerOwner) {
  if (!IMAGE_PATHS[unit?.type]) return false
  const prepared = getPreparedSprite(PREPARED_HULL_IDS[unit.type])
  if (!prepared && !isNavalFleetImageLoaded(unit.type)) {
    preloadNavalFleetImage(unit.type)
    return false
  }

  const state = getImageState(unit.type)
  const image = state.image
  const sourceWidth = prepared?.sourceWidth || image.naturalWidth || image.width
  const sourceHeight = prepared?.sourceHeight || image.naturalHeight || image.height
  const scale = prepared
    ? prepared.logicalWidth / sourceWidth
    : hasNativeNavalSprite(unit.type)
      ? 1 / NAVAL_SPRITE_NATIVE_DENSITY
      : (TILE_SIZE * getNavalRenderLengthTiles(unit.type)) / Math.max(sourceWidth, sourceHeight)
  const width = prepared?.logicalWidth || sourceWidth * scale
  const height = prepared?.logicalHeight || sourceHeight * scale
  const opacity = getSubmarineOpacity(unit, viewerOwner)
  if (opacity <= 0) return true

  ctx.save()
  ctx.globalAlpha *= opacity
  ctx.translate(centerX, centerY)
  ctx.rotate(getNavalHullRotation(unit))
  clipSubmarineHull(ctx, unit, width, height)

  if (prepared) {
    drawPreparedSpriteCentered(ctx, prepared, 0, 0)
  } else {
    ctx.drawImage(image, -width / 2, -height / 2, width, height)
  }

  ctx.restore()
  if (unit.type === 'battleship') renderBattleshipLayers(ctx, unit, centerX, centerY, opacity)
  return true
}
