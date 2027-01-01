import { isWallGate } from '../game/wallGate.js'
import { isZenModeEnabled } from '../ui/zenMode.js'
import { hasWallPedestal, isWallStructure } from '../game/wallStructureVariant.js'
import { buildingPerspective, buildingHudArtBounds, WALL_PEDESTAL_ART_LIFT } from './buildingPerspective.js'
import { isCrewlessCenterOperational, RETROFIT_DURATION_MS } from '../game/crewlessRetrofits.js'
import { diplomacyOwner, diplomacyPartyIds, diplomacyScore } from '../game/diplomacy.js'
// rendering/buildingRenderer.js
import { TILE_SIZE, TURRET_RECOIL_DISTANCE, RECOIL_DURATION, MUZZLE_FLASH_DURATION, MUZZLE_FLASH_SIZE, ATTACK_TARGET_INDICATOR_SIZE, ATTACK_TARGET_BOUNCE_SPEED, PARTY_COLORS, WIND_DIRECTION, BUILDING_SELL_DURATION, VIEW_FRUSTUM_MARGIN } from '../config.js'
import { getBuildingImage } from '../buildingImageMap.js'
import { isBuildingHeavilyDamagedForCosmetics } from './buildingCosmeticDamage.js'
import { hasLaunchPreview, drawCivilianLaunch, installCivilianLaunchTest, isCivilianLaunchArtworkVisible, registerCivilianLaunchPlayback } from './civilianLaunch.js'
import { gameState } from '../gameState.js'
import { selectedUnits } from '../inputHandler.js'
import { renderTurretWithImages, turretImagesAvailable } from './turretImageRenderer.js'
import { getServiceRadiusPixels, isServiceBuilding } from '../utils/serviceRadius.js'
import { BUILDING_CONSTRUCTION_DURATION_MS, getBuildingConstructionElapsed } from '../game/buildingConstruction.js'
import { ROCKET_TURRET_IMAGE_COORDS_SIZE, ROCKET_TURRET_MUZZLE_OFFSETS } from '../game/turretMuzzleConfig.js'
import { getSimulationTime } from '../game/time.js'
import { getCanvasLogicalSize } from './renderingUtils.js'
import { getShipyardServiceWaterTiles } from '../utils/navalUtils.js'
import { getPreparedBuildingLayer, getPreparedSprite as getPublishedPreparedSprite } from './prepared/preparedSpritePipeline.js'
import { drawStatusBar, fillStatusBar, paintStatusBarOutline, paintStatusBarTrack } from '../utils/statusBarGradient.js'
import { DEFENCE_VETERANCY_TYPES, drawLevelStars } from '../game/veterancy.js'
import { isPowerDisconnectEligible } from '../game/buildingPowerDisconnect.js'
import { getEffectiveFireRange } from '../game/unitCombat/fireRange.js'
import { isCommandPerkActive } from '../perks/perkState.js'
import { CAPSTONE_PERK_ID } from '../perks/perkCatalog.js'

const AMMO_TURRET_TYPES = new Set(['turretGunV1', 'turretGunV2', 'turretGunV3', 'rocketTurret', 'artilleryTurret'])
const VETERAN_TURRET_TYPES = new Set(DEFENCE_VETERANCY_TYPES)

function defensiveBaseRangePx(building) {
  const veteranBonuses = (building.level || 0) > 0 && VETERAN_TURRET_TYPES.has(building.type) &&
    isCommandPerkActive(building.owner, CAPSTONE_PERK_ID)
  const mult = veteranBonuses ? building.rangeMultiplier || 1 : 1
  return building.fireRange * mult * TILE_SIZE
}

function renderDefenceElevationBonus(ctx, building, centerX, centerY, baseMaxPx) {
  if (isZenModeEnabled()) return
  const outer = getEffectiveFireRange(building, building.forcedAttackTarget, gameState.mapGrid, baseMaxPx)
  if (outer <= baseMaxPx) return
  ctx.save()
  ctx.fillStyle = 'rgba(255, 255, 0, 0.2)'
  ctx.beginPath()
  ctx.arc(centerX, centerY, outer, 0, Math.PI * 2)
  ctx.moveTo(centerX + baseMaxPx, centerY)
  ctx.arc(centerX, centerY, baseMaxPx, 0, Math.PI * 2)
  ctx.fill('evenodd')
  ctx.restore()
}

function hasRepairOrder(building) {
  return Boolean(gameState.buildingsUnderRepair?.some(repair => repair.building === building) ||
    gameState.buildingsAwaitingRepair?.some(repair => repair.building === building))
}

if (typeof window !== 'undefined') {
  registerCivilianLaunchPlayback(gameState)
  if (new URLSearchParams(window.location?.search).has('civilianLaunchTest')) installCivilianLaunchTest(gameState)
}

export class BuildingRenderer {
  constructor() {
    // Load the owner-approved Tactical Plate SVGs once; rendering only uses
    // the browser's cached images, never a per-frame decode or colour filter.
    this.repairBadgeImage = this.loadStatusBadge('/icons/building-status/repair.svg')
    this.powerBadgeImage = this.loadStatusBadge('/icons/building-status/power-off.svg')
    this.preparedSpriteRegistry = null
    this.upperSlices = []
    this.upperOrder = []
    this.compareUpperDepth = (a, b) => this.upperSlices[a + 10] - this.upperSlices[b + 10] || this.upperSlices[a + 5] - this.upperSlices[b + 5]
    this.splitBuildings = false
    this.fallbackBuildings = new WeakSet()
  }

  setPreparedSpriteRegistry(registry) {
    this.preparedSpriteRegistry = registry || null
  }

  getPreparedSprite(key) {
    if (this.preparedSpriteRegistry && !this.preparedSpriteRegistry.disposed) {
      try {
        return this.preparedSpriteRegistry.get(key) || null
      } catch {
        return null
      }
    }
    try {
      return getPublishedPreparedSprite(key)
    } catch {
      return null
    }
  }

  getSpriteDescriptor(sprite) {
    if (!sprite) return null
    const image = sprite.image || sprite.canvas || sprite
    if (!image) return null
    const sourceRect = sprite.sourceRect || {
      x: 0,
      y: 0,
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height
    }
    return { image, sourceRect }
  }

  getConcreteWallImageKey(building, mapGrid) {
    const x = building.x
    const y = building.y

    const left = x > 0 && isWallStructure(mapGrid[y][x - 1].building)
    const right = x < mapGrid[0].length - 1 && isWallStructure(mapGrid[y][x + 1].building)
    const up = y > 0 && isWallStructure(mapGrid[y - 1][x].building)
    const down = y < mapGrid.length - 1 && isWallStructure(mapGrid[y + 1][x].building)

    const horizontal = left || right
    const vertical = up || down

    if ((horizontal && vertical) || (!left && !right && !up && !down)) {
      return 'concreteWallCross'
    } else if (horizontal) {
      return 'concreteWallHorizontal'
    } else {
      return 'concreteWallVertical'
    }
  }

  loadStatusBadge(src) {
    const image = new Image()
    image.onerror = () => window.logger?.warn?.(`Failed to load building status badge: ${src}`)
    image.src = src
    return image
  }

  drawStatusBadge(ctx, image, screenX, screenY, width, height, paired = false, side = 0, opacity = 1) {
    if (!image?.complete || !image.naturalWidth) return
    // FEAT-9c1a1d9c6dbf45d3a0682e876792488a: match the approved 32px
    // presentation on a 3x3 building, and keep both badges legible if paired.
    const insetSize = Math.min(32, Math.max(24, Math.round(Math.min(width, height) / 3)))
    const size = paired ? Math.min(insetSize, Math.max(16, Math.floor((width - 4) / 2))) : insetSize
    const centerX = screenX + width / 2 + (paired ? side * (size + 4) / 2 : 0)
    const centerY = screenY + height / 2
    ctx.save()
    ctx.globalAlpha *= opacity
    ctx.drawImage(image, centerX - size / 2, centerY - size / 2, size, size)
    ctx.restore()
  }

  renderWallPedestalLayer(ctx, key, x, y, width, height) {
    const spriteId = `building:${key}:base`
    const sprite = this.getPreparedSprite(spriteId) || getPreparedBuildingLayer(key) ||
      getPublishedPreparedSprite(spriteId) || (key !== 'wallPedestal' ? getBuildingImage(key) : null)
    const descriptor = this.getSpriteDescriptor(sprite)
    if (!descriptor) return
    const { image, sourceRect } = descriptor
    ctx.drawImage(image, sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height,
      x, y, width, height)
  }

  renderWallPedestal(ctx, building, mapGrid, x, y, width, height) {
    // The existing connected wall art remains registered at its normal tile
    // baseline. The wider, prepared pedestal preserves the same front height.
    const wallKey = this.getConcreteWallImageKey(building, mapGrid)
    this.renderWallPedestalLayer(ctx, wallKey, x, y, width, height)
    this.renderWallPedestalLayer(ctx, 'wallPedestal', x, y - 8, width, height + 8)
  }

  renderBuildingBase(ctx, building, mapGrid, scrollOffset) {
    const screenX = building.x * TILE_SIZE - scrollOffset.x
    const baseY = building.y * TILE_SIZE - scrollOffset.y
    const width = building.width * TILE_SIZE
    const height = building.height * TILE_SIZE
    if (isWallGate(building)) {
      const horizontal = building.type === 'wallGateHorizontal'
      const lowered = building.gateLowered || 0
      ctx.save()
      ctx.beginPath()
      ctx.rect(screenX, baseY, width, height)
      ctx.clip()
      ctx.fillStyle = '#777269'
      if (horizontal) ctx.fillRect(screenX, baseY + TILE_SIZE * 0.53, width, TILE_SIZE * 0.12)
      else ctx.fillRect(screenX + TILE_SIZE * 0.46, baseY, TILE_SIZE * 0.12, height)
      if (lowered < 1) {
        for (let i = 0; i < 3; i++) {
          const x = screenX + (horizontal ? i * TILE_SIZE : 0)
          const y = baseY + (horizontal ? 0 : i * TILE_SIZE)
          ctx.save()
          // Gate artwork descends into a fixed ground slot rather than sliding sideways.
          const sink = lowered * TILE_SIZE * 0.6
          ctx.beginPath()
          ctx.rect(x, y, TILE_SIZE, horizontal ? TILE_SIZE * 0.65 : TILE_SIZE)
          ctx.clip()
          this.renderWallPedestalLayer(ctx, horizontal ? 'concreteWallHorizontal' : 'concreteWallVertical', x, y + sink, TILE_SIZE, TILE_SIZE)
          ctx.fillStyle = '#a48c44'
          if (horizontal) ctx.fillRect(x, y + TILE_SIZE * 0.54 + sink, TILE_SIZE, 1)
          else ctx.fillRect(x + TILE_SIZE * 0.50, y + sink, 1, TILE_SIZE)
          ctx.restore()
        }
      }
      ctx.restore()
      return
    }
    // Only the artwork registration changes. No simulation position, tile,
    // direction, targeting, collision or other building behavior changes.
    const mounted = hasWallPedestal(building)
    if (mounted) this.renderWallPedestal(ctx, building, mapGrid, screenX, baseY, width, height)
    const screenY = baseY - (mounted ? WALL_PEDESTAL_ART_LIFT : 0)

    let imageKey = building.type
    if (building.type === 'concreteWall') {
      imageKey = this.getConcreteWallImageKey(building, mapGrid)
    }

    const heavilyDamaged = isBuildingHeavilyDamagedForCosmetics(building)
    const spriteType = building.type === 'concreteWall' ? imageKey : building.type
    const layer = heavilyDamaged ? 'damaged' : 'base'
    const layout = buildingPerspective[building.type]
    // Keep the handle (with calibrated crop) if the globally prepared layer
    // is available but the renderer's publication is between generations.
    const prepared = this.getPreparedSprite(`building:${spriteType}:${layer}`)
      || (layout && getPreparedBuildingLayer(spriteType, layer))
    const img = prepared || getBuildingImage(spriteType, heavilyDamaged)

    if (img) {
      this.fallbackBuildings.delete(building)
      const art = prepared ? layout?.prepared : layout
      const x = art ? screenX + width * art.x : screenX
      const y = art ? screenY + height / 2 + width * art.y : screenY
      const w = art ? width * art.width : width
      const h = art ? width * art.height : height
      const split = this.splitBuildings && art ? screenY : y
      if (building.isBeingSold) {
        const progress = Math.min((getSimulationTime(gameState) - building.sellStartTime) / BUILDING_SELL_DURATION, 1)
        const heightProgress = 1 - progress
        this.drawBuildingUnderConstruction(ctx, img, x, y, w, h, heightProgress, 1, split, screenY + height)
        return
      }

      if (building.constructionFinished === false) {
        const elapsed = getBuildingConstructionElapsed(building, getSimulationTime(gameState))
        // Calculate progress for construction animation
        const heightProgress = Math.min(elapsed / 3000, 1)
        const colorProgress = elapsed > 3000 ? Math.min((elapsed - 3000) / (BUILDING_CONSTRUCTION_DURATION_MS - 3000), 1) : 0

        this.drawBuildingUnderConstruction(
          ctx,
          img,
          x, y, w, h, heightProgress, colorProgress, split, screenY + height
        )
      } else {
        if (building.type === 'artilleryTurret') {
          const simulationNow = getSimulationTime(gameState)
          const centerX = screenX + width / 2
          const centerY = screenY + height / 2
          ctx.save()
          ctx.translate(centerX, centerY)
          ctx.rotate((building.turretDirection || 0) + Math.PI * 3 / 4)
          const descriptor = this.getSpriteDescriptor(img)
          if (descriptor) {
            const { image, sourceRect } = descriptor
            ctx.drawImage(
              image,
              sourceRect.x,
              sourceRect.y,
              sourceRect.width,
              sourceRect.height,
              -width / 2,
              -height / 2,
              width,
              height
            )
          }
          // Big muzzle flash when firing
          if (building.muzzleFlashStartTime && simulationNow - building.muzzleFlashStartTime <= MUZZLE_FLASH_DURATION) {
            const progress = (simulationNow - building.muzzleFlashStartTime) / MUZZLE_FLASH_DURATION
            const alpha = 1 - progress
            const size = 24 * (1 - progress * 0.5)
            const fx = 7 - width / 2
            const fy = 13 - height / 2
            ctx.save()
            ctx.globalAlpha = alpha
            const grad = ctx.createRadialGradient(fx, fy, 0, fx, fy, size)
            grad.addColorStop(0, '#FFF')
            grad.addColorStop(0.3, '#FF0')
            grad.addColorStop(1, 'rgba(255,165,0,0)')
            ctx.fillStyle = grad
            ctx.beginPath()
            ctx.arc(fx, fy, size, 0, Math.PI * 2)
            ctx.fill()
            ctx.restore()
          }
          ctx.restore()
        } else if (building.type === 'teslaCoil') {
          this.drawTeslaCoilImage(ctx, img, building, screenX, screenY, width, height)
        } else if (building.type === 'rocketLaunchBase' && this.splitBuildings && hasLaunchPreview(building) &&
          drawCivilianLaunch(ctx, building, gameState, screenX, screenY, 'base-lower')) {
          // Retain pad pixels under ground units; replay only its upper pixels after.
          this.launchBuilding = building
          this.launchX = screenX
          this.launchY = screenY
        } else if (building.type !== 'rocketLaunchBase' || !drawCivilianLaunch(ctx, building, gameState, screenX, screenY, 'base')) {
          this.drawBuildingImageNatural(ctx, img, x, y, w, h, split, 1, '', screenY + height)
        }
      }
    } else {
      // No image available; the HUD must bound the actual fallback rectangle.
      this.fallbackBuildings.add(building)
      this.drawFallbackBuilding(ctx, building, screenX, screenY, width, height)
    }

    this.renderTurret(ctx, building, screenX, screenY, width, height)
    if (isZenModeEnabled()) return
    this.renderServiceRadius(ctx, building, screenX, screenY, width, height, mapGrid, scrollOffset)
    if (building.type !== 'concreteWall') {
      this.renderOwnerIndicator(ctx, building, screenX, screenY)
    }
    const repairOrdered = hasRepairOrder(building)
    this.renderRepairAnimation(ctx, building, screenX, screenY, width, height, repairOrdered)
    this.renderPowerDisconnectedBadge(ctx, building, screenX, screenY, width, height, repairOrdered)
  }

  renderPowerDisconnectedBadge(ctx, building, screenX, screenY, width, height, isUnderRepair = false) {
    if (!building.powerDisconnected || !isPowerDisconnectEligible(building) || building.isBeingSold) return
    this.drawStatusBadge(ctx, this.powerBadgeImage, screenX, screenY, width, height, isUnderRepair, 1)
  }

  renderBuildingOverlays(ctx, building, scrollOffset, entityIndex = null) {
    if (isZenModeEnabled()) return
    if (building.isBeingSold) {
      return
    }
    const screenX = building.x * TILE_SIZE - scrollOffset.x
    const screenY = building.y * TILE_SIZE - scrollOffset.y
    const width = building.width * TILE_SIZE
    const height = building.height * TILE_SIZE

    const art = buildingHudArtBounds(building, width, height, this.fallbackBuildings.has(building))
    const artX = screenX + art.x
    const artY = screenY + art.y
    const artWidth = art.width
    const artHeight = art.height
    // Draw the building frame after the overhang pass, so raised art can no
    // longer obscure the HUD. Every generic status bar shares this projection.
    this.renderSelection(ctx, building, artX, artY, artWidth, artHeight)
    this.renderHealthBar(ctx, building, artX, artY, artWidth)
    this.renderPendingRepairCountdown(ctx, building, artX, artY, artWidth, artHeight)
    if (building.selected && building.type === 'constructionYard') {
      this.renderDiplomacy(ctx, building.owner || building.id, artX, artY + artHeight + 34, artWidth)
    }
    if (building.level > 0 && VETERAN_TURRET_TYPES.has(building.type)) {
      drawLevelStars(ctx, screenX + width / 2, screenY - 13, building.level)
    }
    if (building.selected && building.level < 3 && building.baseCost > 0 && VETERAN_TURRET_TYPES.has(building.type)) {
      const required = [2, 4, 6][building.level || 0] * building.baseCost
      drawStatusBar(ctx, screenX, screenY - 4, width, 3, Math.min((building.experience || 0) / required, 1), '#FFFF00', 'horizontal')
    }
    this.renderHelipadFuel(ctx, building, artX, artY, artWidth, artHeight)
    this.renderHelipadAmmo(ctx, building, artX, artY, artWidth, artHeight)
    this.renderTurretAmmo(ctx, building, screenX, screenY, width, height)
    this.renderAttackTargetIndicator(ctx, building, screenX, screenY, width, height, entityIndex)
    this.renderFactoryProductionProgress(ctx, building, artX, artY, artWidth, artHeight, entityIndex)
    // FEAT-1ff7f4cea45b4e94b68f91c367c72815: O(1) tick-derived factory HUD.
    if (building.type === 'droneFactory' && building.crewlessRetrofitProgressMs != null) {
      drawStatusBar(ctx, artX, artY + artHeight + 5, artWidth, 4,
        Math.min(1, building.crewlessRetrofitProgressMs / RETROFIT_DURATION_MS), '#7ddbff', 'horizontal')
    }
    if (building.type === 'aiCenter' && building.selected &&
        (building.owner === gameState.humanPlayer || (building.owner === 'player' && gameState.humanPlayer === 'player1'))) {
      const used = building.crewlessUsed ?? 0
      const capacity = building.crewlessCapacity ?? (isCrewlessCenterOperational(building) ? 10 : 0)
      ctx.save()
      ctx.font = 'bold 12px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#7ddbff'
      ctx.fillText(`🤖 ${used}/${capacity}`, artX + artWidth / 2, artY + artHeight + 15)
      ctx.restore()
    }
    this.renderWorkshopRestoration(ctx, building, artX, artY, artWidth, artHeight)
    this.renderHospitalHealing(ctx, building, artX, artY, artWidth, artHeight)
    this.renderPlayerAlias(ctx, building, artX, artY, artWidth, artHeight)
    this.renderFactoryBudget(ctx, building, artX, artY, artWidth, artHeight, entityIndex)
    this.renderFactoryPowerStatus(ctx, building, artX, artY, artWidth, artHeight)
  }

  // Split the prepared bitmap at the footprint's north edge. Queue only
  // its raised pixels, never a second blended copy of the ground artwork.
  drawBuildingImageNatural(ctx, img, x, y, width, height, split = y, visible = 1, filter = '', depth = split) {
    if (visible <= 0) return
    const image = img.image || img.canvas || img
    const rect = img.sourceRect
    const sx = rect?.x || 0
    const sy = rect?.y || 0
    const sw = rect?.width || image.naturalWidth || image.width
    const sh = rect?.height || image.naturalHeight || image.height
    const top = 1 - visible
    const cut = Math.min(1, Math.max(top, (split - y) / height))
    if (cut > top) {
      this.upperOrder.push(this.upperSlices.length)
      this.upperSlices.push(image, sx, sy + sh * top, sw, sh * (cut - top),
        x, y + height * top, width, height * (cut - top), filter, depth)
    }
    if (cut >= 1) return
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    if (filter) ctx.filter = filter
    ctx.drawImage(image, sx, sy + sh * cut, sw, sh * (1 - cut),
      x, y + height * cut, width, height * (1 - cut))
    ctx.restore()
  }

  beginOverhangs() {
    this.upperSlices.length = 0
    this.upperOrder.length = 0
    this.launchBuilding = null
    this.splitBuildings = true
  }

  renderOverhangs(ctx) {
    this.splitBuildings = false
    if (this.launchBuilding) {
      drawCivilianLaunch(ctx, this.launchBuilding, gameState, this.launchX, this.launchY, 'base-upper')
      this.launchBuilding = null
    }
    const q = this.upperSlices
    if (!q.length) return
    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    // Same rear-to-front order as city artwork. Reuse an index list; no
    // per-entity slice objects or per-frame comparator allocations.
    this.upperOrder.sort(this.compareUpperDepth)
    for (const i of this.upperOrder) {
      if (q[i + 9]) ctx.filter = q[i + 9]
      ctx.drawImage(q[i], q[i + 1], q[i + 2], q[i + 3], q[i + 4],
        q[i + 5], q[i + 6], q[i + 7], q[i + 8])
      if (q[i + 9]) ctx.filter = 'none'
    }
    ctx.restore()
    q.length = 0
    this.upperOrder.length = 0
  }

  drawTeslaCoilImage(ctx, img, building, screenX, screenY, maxWidth, maxHeight) {
    const SOURCE_HEIGHT = 192
    const CHARGE_CLIP_START = 51
    const CHARGE_DURATION = 400
    const simulationNow = getSimulationTime(gameState)

    ctx.save()

    let clipY = CHARGE_CLIP_START
    if (building.teslaState === 'charging') {
      const progress = Math.min((simulationNow - (building.teslaChargeStartTime || 0)) / CHARGE_DURATION, 1)
      clipY = CHARGE_CLIP_START * (1 - progress)
    } else if (building.teslaState === 'firing') {
      clipY = 0
    }

    const descriptor = this.getSpriteDescriptor(img)
    if (!descriptor) {
      ctx.restore()
      return
    }
    const { image, sourceRect } = descriptor
    const clipRatio = clipY / SOURCE_HEIGHT
    const croppedSourceY = sourceRect.y + sourceRect.height * clipRatio
    const croppedSourceHeight = sourceRect.height * (1 - clipRatio)
    const destHeight = maxHeight * (1 - clipRatio)
    const destY = screenY + maxHeight - destHeight

    ctx.drawImage(
      image,
      sourceRect.x,
      croppedSourceY,
      sourceRect.width,
      croppedSourceHeight,
      screenX,
      destY,
      maxWidth,
      destHeight
    )
    ctx.restore()
  }

  drawBuildingUnderConstruction(ctx, img, x, y, width, height, progress, color, split, depth) {
    this.drawBuildingImageNatural(ctx, img, x, y, width, height, split, progress, `grayscale(${100 - color * 100}%)`, depth)
  }

  drawFallbackBuilding(ctx, building, screenX, screenY, width, height) {
    // Fallback to the old rectangle rendering if no image is available
    ctx.fillStyle = '#777'
    ctx.fillRect(screenX, screenY, width, height)

    // Draw building outline
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 2
    ctx.strokeRect(screenX, screenY, width, height)

    // Draw building type identifier as text
    ctx.fillStyle = '#fff'
    ctx.font = '10px "Rajdhani", "Arial Narrow", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(building.type, screenX + width / 2, screenY + height / 2)
  }

  renderTurret(ctx, building, screenX, screenY, width, height) {
    // Draw turret for defensive buildings
    if (building.type === 'rocketTurret' || building.type.startsWith('turretGun') || building.type === 'teslaCoil' || building.type === 'artilleryTurret') {
      const centerX = screenX + width / 2
      const centerY = screenY + height / 2

      // For Tesla Coil, draw range indicator if selected
      if (building.type === 'teslaCoil') {
        if (building.selected) {
          const basePx = defensiveBaseRangePx(building)
          const displayOuter = getEffectiveFireRange(building, building.forcedAttackTarget, gameState.mapGrid, basePx)
          ctx.save()
          ctx.strokeStyle = 'rgba(255, 255, 0, 0.25)'
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.arc(centerX, centerY, displayOuter, 0, Math.PI * 2)
          ctx.stroke()
          ctx.restore()
          renderDefenceElevationBonus(ctx, building, centerX, centerY, basePx)
        }
      }

      // For Artillery Turret, draw range indicator if selected (similar to Tesla Coil but red)
      if (building.type === 'artilleryTurret') {
        if (building.selected) {
          ctx.save()
          ctx.strokeStyle = 'rgba(255, 0, 0, 0.25)'
          ctx.lineWidth = 2
          const basePx = defensiveBaseRangePx(building)
          const displayOuter = getEffectiveFireRange(building, building.forcedAttackTarget, gameState.mapGrid, basePx)
          const minRange = (building.minFireRange || 0) * TILE_SIZE
          ctx.beginPath()
          ctx.arc(centerX, centerY, displayOuter, 0, Math.PI * 2)
          ctx.stroke()
          if (minRange > 0) {
            ctx.setLineDash([6, 6])
            ctx.beginPath()
            ctx.arc(centerX, centerY, minRange, 0, Math.PI * 2)
            ctx.stroke()
            ctx.setLineDash([])
          }
          ctx.restore()
          renderDefenceElevationBonus(ctx, building, centerX, centerY, basePx)
        }
      }
      // For turret guns, try image-based rendering first
      else if (building.type.startsWith('turretGun')) {
        const preparedTurret = this.getPreparedSprite(`building:${building.type}:turret`)
        if (preparedTurret && this.drawPreparedTurret(ctx, preparedTurret, building, centerX, centerY, width, height)) {
          return
        }
        // Try to render with images first (for turretGunV1) if the toggle is enabled
        if (gameState.useTurretImages && turretImagesAvailable(building.type)) {
          const rendered = renderTurretWithImages(ctx, building, screenX, screenY, width, height)
          if (rendered) {
            return // Successfully rendered with images, skip fallback rendering
          }
        }

        // Fallback to original drawing method
        const now = getSimulationTime(gameState)

        // Calculate recoil offset
        let recoilOffset = 0
        if (building.recoilStartTime && now - building.recoilStartTime <= RECOIL_DURATION) {
          const progress = (now - building.recoilStartTime) / RECOIL_DURATION
          // Use a smooth easing function for recoil
          const easedProgress = 1 - Math.pow(1 - progress, 3)
          recoilOffset = TURRET_RECOIL_DISTANCE * (1 - easedProgress)
        }

        // Draw turret with rotation
        ctx.save()
        ctx.translate(centerX, centerY)
        ctx.rotate(building.turretDirection || 0)

        // Apply recoil offset (move turret backwards)
        ctx.translate(-recoilOffset, 0)

        // Draw the turret barrel with different styles based on turret type
        if (building.type === 'turretGunV1') {
          // V1 - Basic turret
          ctx.strokeStyle = '#00F'
          ctx.lineWidth = 3
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.lineTo(TILE_SIZE * 0.7, 0)
          ctx.stroke()
        } else if (building.type === 'turretGunV2') {
          // V2 - Advanced targeting turret
          ctx.strokeStyle = '#0FF'
          ctx.lineWidth = 3
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.lineTo(TILE_SIZE * 0.8, 0)
          ctx.stroke()

          // Add targeting reticle
          ctx.strokeStyle = '#0FF'
          ctx.beginPath()
          ctx.arc(TILE_SIZE * 0.4, 0, 4, 0, Math.PI * 2)
          ctx.stroke()
        } else if (building.type === 'turretGunV3') {
          // V3 - Heavy burst fire turret
          ctx.strokeStyle = '#FF0'
          ctx.lineWidth = 4
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.lineTo(TILE_SIZE * 0.9, 0)
          ctx.stroke()

          // Draw double barrel
          ctx.strokeStyle = '#FF0'
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.moveTo(TILE_SIZE * 0.3, -3)
          ctx.lineTo(TILE_SIZE * 0.9, -3)
          ctx.moveTo(TILE_SIZE * 0.3, 3)
          ctx.lineTo(TILE_SIZE * 0.9, 3)
          ctx.stroke()
        }

        // Render muzzle flash for turrets
        if (building.muzzleFlashStartTime && now - building.muzzleFlashStartTime <= MUZZLE_FLASH_DURATION) {
          const flashProgress = (now - building.muzzleFlashStartTime) / MUZZLE_FLASH_DURATION
          const flashAlpha = 1 - flashProgress
          const flashSize = MUZZLE_FLASH_SIZE * (1 - flashProgress * 0.5)

          ctx.save()
          ctx.globalAlpha = flashAlpha

          // Create radial gradient for muzzle flash
          const gradient = ctx.createRadialGradient(TILE_SIZE * 0.7, 0, 0, TILE_SIZE * 0.7, 0, flashSize)
          gradient.addColorStop(0, '#FFF')
          gradient.addColorStop(0.3, '#FF0')
          gradient.addColorStop(1, 'rgba(255, 165, 0, 0)')

          ctx.fillStyle = gradient
          ctx.beginPath()
          ctx.arc(TILE_SIZE * 0.7, 0, flashSize, 0, Math.PI * 2)
          ctx.fill()
          ctx.restore()
        }

        // Draw turret base
        ctx.fillStyle = '#222'
        ctx.beginPath()
        ctx.arc(0, 0, 8, 0, Math.PI * 2)
        ctx.fill()

        // Draw ready indicator if the turret can fire
        if (!building.lastShotTime || getSimulationTime(gameState) - building.lastShotTime >= building.fireCooldown) {
          ctx.fillStyle = '#0F0'
          ctx.beginPath()
          ctx.arc(0, 0, 4, 0, Math.PI * 2)
          ctx.fill()
        }

        ctx.restore()
      } else if (building.type === 'rocketTurret') {
        const now = getSimulationTime(gameState)

        if (building.muzzleFlashStartTime && now - building.muzzleFlashStartTime <= MUZZLE_FLASH_DURATION) {
          const flashProgress = (now - building.muzzleFlashStartTime) / MUZZLE_FLASH_DURATION
          const flashAlpha = 1 - flashProgress
          const flashSize = MUZZLE_FLASH_SIZE * 1.5 * (1 - flashProgress * 0.5)
          const muzzleIndex = building.muzzleFlashIndex || 0
          const muzzleOffset = ROCKET_TURRET_MUZZLE_OFFSETS[muzzleIndex % ROCKET_TURRET_MUZZLE_OFFSETS.length]
          const flashX = screenX + (muzzleOffset.x / ROCKET_TURRET_IMAGE_COORDS_SIZE) * width
          const flashY = screenY + (muzzleOffset.y / ROCKET_TURRET_IMAGE_COORDS_SIZE) * height

          ctx.save()
          ctx.globalAlpha = flashAlpha

          const gradient = ctx.createRadialGradient(flashX, flashY, 0, flashX, flashY, flashSize)
          gradient.addColorStop(0, '#FFF')
          gradient.addColorStop(0.2, '#FF0')
          gradient.addColorStop(0.5, '#FF4500')
          gradient.addColorStop(1, 'rgba(255, 69, 0, 0)')

          ctx.fillStyle = gradient
          ctx.beginPath()
          ctx.arc(flashX, flashY, flashSize, 0, Math.PI * 2)
          ctx.fill()
          ctx.restore()
        }
      }

      // Draw range indicator if selected (for non-tesla coil and non-artillery buildings)
      if (building.selected && building.type !== 'teslaCoil' && building.type !== 'artilleryTurret') {
        const basePx = defensiveBaseRangePx(building)
        const displayOuter = getEffectiveFireRange(building, building.forcedAttackTarget, gameState.mapGrid, basePx)
        ctx.strokeStyle = 'rgba(255, 0, 0, 0.3)'
        ctx.beginPath()
        ctx.arc(centerX, centerY, displayOuter, 0, Math.PI * 2)
        ctx.stroke()
        renderDefenceElevationBonus(ctx, building, centerX, centerY, basePx)
      }
    }
  }

  drawPreparedTurret(ctx, sprite, building, centerX, centerY, width, height) {
    const descriptor = this.getSpriteDescriptor(sprite)
    if (!descriptor) return false
    const { image, sourceRect } = descriptor
    const now = getSimulationTime(gameState)
    let recoilOffset = 0
    if (building.recoilStartTime && now - building.recoilStartTime <= RECOIL_DURATION) {
      const progress = (now - building.recoilStartTime) / RECOIL_DURATION
      recoilOffset = TURRET_RECOIL_DISTANCE * (1 - (1 - Math.pow(1 - progress, 3)))
    }
    const logicalWidth = Number.isFinite(sprite.logicalWidth) ? sprite.logicalWidth : width
    const logicalHeight = Number.isFinite(sprite.logicalHeight) ? sprite.logicalHeight : height
    const anchorX = Number.isFinite(sprite.anchorX) ? sprite.anchorX : logicalWidth / 2
    const anchorY = Number.isFinite(sprite.anchorY) ? sprite.anchorY : logicalHeight / 2

    ctx.save()
    ctx.translate(centerX, centerY)
    ctx.rotate(building.turretDirection || 0)
    ctx.translate(-recoilOffset, 0)
    ctx.drawImage(
      image,
      sourceRect.x,
      sourceRect.y,
      sourceRect.width,
      sourceRect.height,
      -anchorX,
      -anchorY,
      logicalWidth,
      logicalHeight
    )
    ctx.restore()
    return true
  }

  renderServiceRadius(ctx, building, screenX, screenY, width, height, mapGrid = null, scrollOffset = { x: 0, y: 0 }) {
    if (!building?.selected) {
      return
    }

    if (building.type === 'shipyard') {
      const serviceTiles = getShipyardServiceWaterTiles(building, mapGrid)
      ctx.save()
      ctx.fillStyle = 'rgba(80, 205, 255, 0.16)'
      ctx.strokeStyle = 'rgba(130, 225, 255, 0.72)'
      ctx.lineWidth = 1.5
      ctx.setLineDash([5, 4])
      serviceTiles.forEach(tile => {
        const x = tile.x * TILE_SIZE - scrollOffset.x
        const y = tile.y * TILE_SIZE - scrollOffset.y
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE)
        ctx.strokeRect(x + 1, y + 1, TILE_SIZE - 2, TILE_SIZE - 2)
      })
      ctx.restore()
      return
    }

    if (!isServiceBuilding(building)) return

    const radius = getServiceRadiusPixels(building)
    if (!radius) {
      return
    }

    const centerX = screenX + width / 2
    const centerY = screenY + height / 2

    ctx.save()
    ctx.strokeStyle = 'rgba(255, 215, 0, 0.45)'
    ctx.lineWidth = 2
    ctx.setLineDash([8, 6])
    ctx.beginPath()
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.restore()
  }

  renderSelection(ctx, building, screenX, screenY, width, height) {
    // Draw selection corner indicators if building is selected
    if (building.selected) {
      ctx.strokeStyle = '#FF0'
      ctx.lineWidth = 2

      const cornerSize = 12 // Size of corner brackets
      const offset = 2 // Offset from building edge

      // Top-left corner
      ctx.beginPath()
      ctx.moveTo(screenX - offset, screenY - offset + cornerSize)
      ctx.lineTo(screenX - offset, screenY - offset)
      ctx.lineTo(screenX - offset + cornerSize, screenY - offset)
      ctx.stroke()

      // Top-right corner
      ctx.beginPath()
      ctx.moveTo(screenX + width + offset - cornerSize, screenY - offset)
      ctx.lineTo(screenX + width + offset, screenY - offset)
      ctx.lineTo(screenX + width + offset, screenY - offset + cornerSize)
      ctx.stroke()

      // Bottom-left corner
      ctx.beginPath()
      ctx.moveTo(screenX - offset, screenY + height + offset - cornerSize)
      ctx.lineTo(screenX - offset, screenY + height + offset)
      ctx.lineTo(screenX - offset + cornerSize, screenY + height + offset)
      ctx.stroke()

      // Bottom-right corner
      ctx.beginPath()
      ctx.moveTo(screenX + width + offset - cornerSize, screenY + height + offset)
      ctx.lineTo(screenX + width + offset, screenY + height + offset)
      ctx.lineTo(screenX + width + offset, screenY + height + offset - cornerSize)
      ctx.stroke()
    }
  }

  renderHealthBar(ctx, building, screenX, screenY, width) {
    // Only show health bar if building is damaged or selected
    const isDamaged = building.health < building.maxHealth
    const isSelected = building.selected

    if (!isDamaged && !isSelected) {
      return
    }

    // Draw health bar
    const healthBarWidth = width
    const healthBarHeight = 5
    const healthPercentage = building.health / building.maxHealth

    const healthColor = healthPercentage > 0.6 ? '#0f0' :
      healthPercentage > 0.3 ? '#ff0' : '#f00'
    drawStatusBar(
      ctx,
      screenX,
      screenY - 10,
      healthBarWidth,
      healthBarHeight,
      healthPercentage,
      healthColor,
      'horizontal'
    )
  }

  renderDiplomacy(ctx, owner, x, y, width) {
    owner = diplomacyOwner(owner)
    if (this.diplomacyParties !== gameState.partyStates || this.diplomacyPartyCount !== gameState.playerCount) {
      this.diplomacyParties = gameState.partyStates
      this.diplomacyPartyCount = gameState.playerCount
      this.diplomacyPartyIds = diplomacyPartyIds(gameState)
    }
    ctx.save()
    ctx.font = '10px sans-serif'
    ctx.textAlign = 'left'
    ctx.fillStyle = '#fff'
    ctx.fillText('Diplomacy', x + 2, y + 6)
    y += 9
    for (const other of this.diplomacyPartyIds) {
      if (other === owner) continue
      const score = diplomacyScore(gameState, owner, other)
      drawStatusBar(ctx, x + 2, y, width - 34, 5, score / 100, PARTY_COLORS[other], 'horizontal')
      ctx.fillStyle = '#fff'
      ctx.fillText(Math.floor(score) + '%', x + width - 28, y + 6)
      y += 9
    }
    ctx.restore()
  }

  renderHelipadFuel(ctx, building, screenX, screenY, width, height) {
    if (building.type !== 'helipad' && building.type !== 'airstrip') {
      return
    }

    if (!building.selected || typeof building.maxFuel !== 'number' || building.maxFuel <= 0) {
      return
    }

    const margin = 4
    const barWidth = 5
    const barHeight = Math.max(0, height - margin * 2)
    if (barHeight <= 0) {
      return
    }

    const ratio = Math.max(0, Math.min(1, (building.fuel ?? building.maxFuel) / building.maxFuel))
    const barX = screenX + width + margin / 2
    const barY = screenY + margin

    drawStatusBar(ctx, barX, barY, barWidth, barHeight, ratio, '#4A90E2', 'vertical')
  }

  renderHelipadAmmo(ctx, building, screenX, screenY, width, height) {
    if (building.type !== 'helipad' && building.type !== 'airstrip') {
      return
    }

    if (!building.selected || typeof building.maxAmmo !== 'number' || building.maxAmmo <= 0) {
      return
    }

    const margin = 4
    const barWidth = 5
    const barHeight = Math.max(0, height - margin * 2)
    if (barHeight <= 0) {
      return
    }

    const ratio = Math.max(0, Math.min(1, (building.ammo ?? building.maxAmmo) / building.maxAmmo))
    const barX = screenX - barWidth - margin / 2
    const barY = screenY + margin

    drawStatusBar(ctx, barX, barY, barWidth, barHeight, ratio, '#FFA500', 'vertical')
  }


  renderTurretAmmo(ctx, building, screenX, screenY, width, height) {
    if (!AMMO_TURRET_TYPES.has(building.type)) {
      return
    }

    if (!building.selected || typeof building.maxAmmo !== 'number' || building.maxAmmo <= 0) {
      return
    }

    const margin = 4
    const barWidth = 5
    const barHeight = Math.max(0, height - margin * 2)
    if (barHeight <= 0) {
      return
    }

    const ratio = Math.max(0, Math.min(1, (building.ammo ?? 0) / building.maxAmmo))
    const barX = screenX + margin / 2
    const barY = screenY + margin

    paintStatusBarTrack(ctx, barX, barY, barWidth, barHeight)
    const fillHeight = barHeight * ratio
    fillStatusBar(ctx, barX, barY + barHeight - fillHeight, barWidth, fillHeight, '#FFA500', 'vertical')
    paintStatusBarOutline(ctx, barX, barY, barWidth, barHeight)

    const cooldown = Math.max(1, building.fireCooldown || 1)
    const now = getSimulationTime(gameState)
    const elapsed = building.lastShotTime ? now - building.lastShotTime : cooldown
    const reloadRatio = building.currentBurst > 0 ? 0 : Math.max(0, Math.min(1, elapsed / cooldown))
    const reloadLineY = barY + barHeight - (barHeight * reloadRatio)
    ctx.strokeStyle = '#FF0000'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(barX, reloadLineY)
    ctx.lineTo(barX + barWidth, reloadLineY)
    ctx.stroke()
  }

  renderOwnerIndicator(ctx, building, screenX, screenY) {
    // Draw a small flag instead of a filled square
    const partyColor = PARTY_COLORS[building.owner] || PARTY_COLORS.player

    const _width = building.width * TILE_SIZE
    const height = building.height * TILE_SIZE

    // Position the flag pole at ground level in the top left corner
    const baseX = screenX + 2
    const baseY = building.type === 'shipyard'
      ? screenY + 12
      : screenY + height - 2

    const poleHeight = 10
    const poleWidth = 2
    const flagWidth = 6 // Should not exceed previous indicator width
    const flagHeight = 4

    // Draw pole
    ctx.fillStyle = '#777' // Dark silver
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 1
    ctx.fillRect(baseX - poleWidth / 2, baseY - poleHeight, poleWidth, poleHeight)
    ctx.strokeRect(baseX - poleWidth / 2, baseY - poleHeight, poleWidth, poleHeight)

    // Calculate waving flag polygon
    const topX = baseX + poleWidth / 2
    const topY = baseY - poleHeight + 1

    const time = getSimulationTime(gameState)
    const amplitude = 1.5
    const segments = 3

    ctx.fillStyle = partyColor
    ctx.beginPath()
    ctx.moveTo(topX, topY)

    for (let i = 1; i <= segments; i++) {
      const t = i / segments
      const x = topX + t * flagWidth
      const wave = Math.sin(time / 200 + t * 3) * amplitude
      const y = topY + WIND_DIRECTION.y * flagWidth * t + wave
      ctx.lineTo(x, y)
    }
    for (let i = segments; i >= 0; i--) {
      const t = i / segments
      const x = topX + t * flagWidth
      const wave = Math.sin(time / 200 + t * 3 + 0.5) * amplitude
      const y = topY + flagHeight + WIND_DIRECTION.y * flagWidth * t + wave
      ctx.lineTo(x, y)
    }

    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }

  getForcedAttackQueuePosition(selectedBuilding, targetBuilding) {
    if (!selectedBuilding || !selectedBuilding.isBuilding || !targetBuilding) {
      return null
    }

    if (selectedBuilding.forcedAttackTarget?.id === targetBuilding.id) {
      return 1
    }

    if (!Array.isArray(selectedBuilding.forcedAttackQueue)) {
      return null
    }

    const index = selectedBuilding.forcedAttackQueue.findIndex(target => target?.id === targetBuilding.id)
    if (index === -1) {
      return null
    }

    return (selectedBuilding.forcedAttackTarget ? 2 : 1) + index
  }

  renderAttackTargetIndicator(ctx, building, screenX, screenY, width, _height, entityIndex = null) {
    if (entityIndex) {
      const forcedAttackQueuePosition = entityIndex.get(`forcedAttackPosition:${building.id}`) ?? null
      const shouldShowAttackIndicator =
        entityIndex.has(`attackIndicator:${building.id}`) ||
        forcedAttackQueuePosition !== null
      this.drawAttackTargetIndicator(
        ctx,
        screenX + width / 2,
        screenY - 15,
        shouldShowAttackIndicator,
        forcedAttackQueuePosition
      )
      return
    }

    // Check if this building is in the attack group targets OR if it's currently being targeted by selected units
    const isInAttackGroupTargets = gameState.attackGroupTargets &&
                                   gameState.attackGroupTargets.some(target => target === building)

    // Check if any selected unit is targeting this building (for normal attacks and to show after reselection)
    const isTargetedBySelectedUnit = selectedUnits &&
                                     selectedUnits.some(selectedUnit =>
                                       selectedUnit.target === building ||
                                       (selectedUnit.attackQueue && selectedUnit.attackQueue.includes(building))
                                     )

    let forcedAttackQueuePosition = null
    if (Array.isArray(selectedUnits) && selectedUnits.length > 0) {
      selectedUnits.forEach(selectedUnit => {
        if (!selectedUnit?.selected || !selectedUnit?.isBuilding || selectedUnit.owner !== gameState.humanPlayer) {
          return
        }
        const position = this.getForcedAttackQueuePosition(selectedUnit, building)
        if (position !== null) {
          forcedAttackQueuePosition = forcedAttackQueuePosition === null ? position : Math.min(forcedAttackQueuePosition, position)
        }
      })
    }

    // Show red indicator if: building is in AGF targets OR being targeted by a selected unit OR queued by selected defense buildings
    const shouldShowAttackIndicator = isInAttackGroupTargets || isTargetedBySelectedUnit || forcedAttackQueuePosition !== null

    this.drawAttackTargetIndicator(
      ctx,
      screenX + width / 2,
      screenY - 15,
      shouldShowAttackIndicator,
      forcedAttackQueuePosition
    )
  }

  drawAttackTargetIndicator(ctx, indicatorX, indicatorBaseY, shouldShowAttackIndicator, forcedAttackQueuePosition) {
    if (shouldShowAttackIndicator) {
      const indicatorY = indicatorBaseY + Math.sin(getSimulationTime(gameState) * ATTACK_TARGET_BOUNCE_SPEED) * 3

      // Draw semi-transparent red triangle (50% transparency, half size)
      ctx.save()
      ctx.fillStyle = 'rgba(255, 0, 0, 0.35)' // Reduced from 0.7 to 0.35
      ctx.strokeStyle = 'rgba(255, 0, 0, 0.5)' // Reduced from 1.0 to 0.5
      ctx.lineWidth = 1

      const halfSize = ATTACK_TARGET_INDICATOR_SIZE / 2 // Half the original size

      // Draw triangle pointing down
      ctx.beginPath()
      ctx.moveTo(indicatorX, indicatorY + halfSize)
      ctx.lineTo(indicatorX - halfSize, indicatorY - halfSize)
      ctx.lineTo(indicatorX + halfSize, indicatorY - halfSize)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      if (forcedAttackQueuePosition !== null) {
        ctx.fillStyle = '#fff'
        ctx.font = '10px "Rajdhani", "Arial Narrow", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(String(forcedAttackQueuePosition), indicatorX, indicatorY - halfSize / 3 + 2)
      }

      ctx.restore()
    }
  }

  renderRepairAnimation(ctx, building, screenX, screenY, width, height, repairOrdered = hasRepairOrder(building)) {
    if (!repairOrdered) return
    const hasOfflineBadge = Boolean(building.powerDisconnected && isPowerDisconnectEligible(building) && !building.isBeingSold)
    const now = getSimulationTime(gameState)
    // Keep the existing simulation-timed repair pulse, but maintain contrast
    // at its lowest point so the compact approved frame stays readable.
    const opacity = 0.82 + 0.18 * (Math.sin((now % 4000) / 4000 * Math.PI * 2) * 0.5 + 0.5)
    this.drawStatusBadge(ctx, this.repairBadgeImage, screenX, screenY, width, height, hasOfflineBadge, -1, opacity)
  }

  renderPendingRepairCountdown(ctx, building, screenX, screenY, width, _height) {
    // Check if this building has a pending repair with countdown
    const pendingRepair = gameState.buildingsAwaitingRepair &&
                         gameState.buildingsAwaitingRepair.find(repair => repair.building === building)

    if (!pendingRepair) {
      return
    }

    // Use the pre-computed countdown from the awaiting repair system
    const secondsRemaining = pendingRepair.remainingCooldown

    if (secondsRemaining <= 0) {
      return // Countdown is over
    }

    // Calculate progress (reverse progress bar: 100% to 0%)
    // Saved/remote repair state can occasionally contain a cooldown above the
    // normal ten-second duration. Keep that bad state from drawing beyond the
    // building HUD while the repair system brings it back into range.
    const progress = Math.min(secondsRemaining / 10, 1) // 10 seconds total

    // Position above the health bar to avoid overlap with selection markers
    // Health bar is at screenY - 10, so we place this at screenY - 13 (3px height)
    const progressBarWidth = width // Same width as health bar
    const progressBarHeight = 3 // Same height as harvester loading bars
    const progressBarX = screenX
    const progressBarY = screenY - 13

    ctx.save()

    drawStatusBar(ctx, progressBarX, progressBarY, progressBarWidth, progressBarHeight, progress, '#ff4444', 'horizontal')

    ctx.restore()
  }

  renderFactoryProductionProgress(ctx, building, screenX, screenY, width, _height, entityIndex = null) {
    // Check if this is a factory (construction yard or vehicle factory) that's currently building something
    let factory = null
    let isFactory = false
    let currentlyBuilding = null
    let buildStartTime = null
    let buildDuration = null

    if (Number.isFinite(building.productionProgress)) {
      const progress = Math.max(0, Math.min(building.productionProgress, 1))
      if (progress < 1) {
        drawStatusBar(ctx, screenX, screenY - 16, width, 3, progress, '#2196F3', 'horizontal')
      }
      return
    }

    // Check if it's a construction yard factory
    if (building.type === 'constructionYard' && building.id && gameState.factories) {
      factory = entityIndex?.get(`factory:${building.owner}`) ||
        gameState.factories.find(f => f.id === building.owner)
      if (factory && factory.currentlyBuilding) {
        isFactory = true
        currentlyBuilding = factory.currentlyBuilding
        buildStartTime = factory.buildStartTime
        buildDuration = factory.buildDuration
      }
    }
    // Check if it's a vehicle factory building (AI can use these for unit production)
    else if (building.type === 'vehicleFactory' && building.owner && building.owner !== gameState.humanPlayer) {
      // For enemy vehicle factories, we need to check if they're producing something
      // We can use the factory system to track this
      factory = entityIndex?.get(`factory:${building.owner}`) ||
        gameState.factories?.find(f => f.id === building.owner)
      if (factory && factory.currentlyProducingUnit &&
          ['harvester', 'tank_v1', 'tank-v2', 'tank-v3', 'lightTank', 'rocketTank', 'tankerTruck', 'howitzer'].includes(factory.currentlyProducingUnit)) {
        isFactory = true
        currentlyBuilding = factory.currentlyProducingUnit
        buildStartTime = factory.unitBuildStartTime
        buildDuration = factory.unitBuildDuration
      }
    }

    if (!isFactory || !currentlyBuilding) {
      return
    }

    const now = getSimulationTime(gameState)
    const elapsed = now - (buildStartTime || 0)
    const progress = Math.min(elapsed / (buildDuration || 5000), 1)

    if (progress <= 0 || progress >= 1) {
      return // No progress to show
    }

    // Position the progress bar below the health bar to avoid overlap
    // Health bar is at screenY - 10, so we place this at screenY - 16 (6px gap + 3px height)
    const progressBarWidth = width
    const progressBarHeight = 3
    const progressBarX = screenX
    const progressBarY = screenY - 16

    ctx.save()

    const productionColor = ['harvester', 'tank_v1', 'tank-v2', 'tank-v3', 'lightTank', 'rocketTank', 'tankerTruck', 'howitzer'].includes(currentlyBuilding)
      ? '#2196F3'
      : '#4CAF50'
    drawStatusBar(ctx, progressBarX, progressBarY, progressBarWidth, progressBarHeight, progress, productionColor, 'horizontal')

    // Show what's being built (text above the progress bar)
    if (building.owner !== gameState.humanPlayer) { // Only show for enemy factories
      ctx.fillStyle = '#FFF'
      ctx.font = '10px "Rajdhani", "Arial Narrow", sans-serif'
      ctx.textAlign = 'center'
      ctx.strokeStyle = '#000'
      ctx.lineWidth = 2

      // Create more readable building names
      let displayName = currentlyBuilding
      if (currentlyBuilding === 'tank_v1') displayName = 'Tank'
      else if (currentlyBuilding === 'tank-v2') displayName = 'Tank V2'
      else if (currentlyBuilding === 'tank-v3') displayName = 'Tank V3'
      else if (currentlyBuilding === 'lightTank') displayName = 'Light Tank'
      else if (currentlyBuilding === 'rocketTank') displayName = 'Rocket Tank'
      else if (currentlyBuilding === 'howitzer') displayName = 'Howitzer'
      else if (currentlyBuilding === 'tankerTruck') displayName = 'Tanker Truck'
      else if (currentlyBuilding === 'oreRefinery') displayName = 'Refinery'
      else if (currentlyBuilding === 'vehicleFactory') displayName = 'Vehicle Factory'
      else if (currentlyBuilding === 'powerPlant') displayName = 'Power Plant'
      else if (currentlyBuilding === 'turretGunV1') displayName = 'Turret'
      else if (currentlyBuilding === 'turretGunV2') displayName = 'Turret V2'
      else if (currentlyBuilding === 'turretGunV3') displayName = 'Turret V3'
      else if (currentlyBuilding === 'rocketTurret') displayName = 'Rocket Turret'
      else if (currentlyBuilding === 'radarStation') displayName = 'Radar'
      else if (currentlyBuilding === 'teslaCoil') displayName = 'Tesla Coil'
      else if (currentlyBuilding === 'harvester') displayName = 'Harvester'

      // Add black outline for better readability
      ctx.strokeText(displayName, screenX + width / 2, screenY - 18)
      ctx.fillText(displayName, screenX + width / 2, screenY - 18)
    }

    ctx.restore()
  }

  renderWorkshopRestoration(ctx, building, screenX, screenY, width, height) {
    // Only render for vehicle workshops
    if (building.type !== 'vehicleWorkshop') {
      return
    }

    // Check if workshop is currently restoring something
    if (!building.currentRestoration || !building.restorationProgress) {
      return
    }

    const progress = building.restorationProgress

    // Render progress bar below the building (small bar, always visible)
    const progressBarWidth = width * 0.8
    const progressBarHeight = 3
    const progressBarX = screenX + (width - progressBarWidth) / 2
    const progressBarY = screenY + height + 2 // Just below the building

    ctx.save()

    drawStatusBar(ctx, progressBarX, progressBarY, progressBarWidth, progressBarHeight, progress, '#FFD700', 'horizontal')

    ctx.restore()
  }

  renderHospitalHealing(ctx, building, screenX, screenY, width, height) {
    // Only render for hospitals
    if (building.type !== 'hospital') {
      return
    }

    // Check if hospital is currently healing units
    if (!building.healingUnits || building.healingUnits.length === 0) {
      return
    }

    // Render progress bars for each healing unit
    building.healingUnits.forEach((healing, index) => {
      const progress = healing.progress / healing.totalProgress

      // Position bars below the building, stacked vertically
      const progressBarWidth = width * 0.8
      const progressBarHeight = 3
      const progressBarX = screenX + (width - progressBarWidth) / 2
      const progressBarY = screenY + height + 2 + (index * (progressBarHeight + 1)) // Stack bars

      ctx.save()

      drawStatusBar(ctx, progressBarX, progressBarY, progressBarWidth, progressBarHeight, progress, '#00FF00', 'horizontal')

      ctx.restore()
    })
  }

  renderFactoryBudget(ctx, building, screenX, screenY, width, height, entityIndex = null) {
    // Show enemy budget only when their construction yard is selected AND showEnemyResources is enabled
    if (
      building.type === 'constructionYard' &&
      building.owner !== gameState.humanPlayer &&
      building.selected &&
      gameState.factories &&
      gameState.showEnemyResources
    ) {
      const factory = entityIndex?.get(`factory:${building.owner}`) ||
        gameState.factories.find(f => f.id === building.owner)
      if (factory && typeof factory.budget === 'number') {
        const budgetText = `$${Math.round(factory.budget)}`
        ctx.save()
        ctx.fillStyle = '#FFF'
        ctx.font = '12px "Rajdhani", "Arial Narrow", sans-serif'
        ctx.textAlign = 'center'
        ctx.strokeStyle = '#000'
        ctx.lineWidth = 2
        const textX = screenX + width / 2
        const textY = screenY + height + 12 // below the artwork
        ctx.strokeText(budgetText, textX, textY)
        ctx.fillText(budgetText, textX, textY)
        ctx.restore()
      }
    }
  }

  renderFactoryPowerStatus(ctx, building, screenX, screenY, width, height) {
    // Show power status when an enemy construction yard is selected AND showEnemyResources is enabled
    if (
      building.type === 'constructionYard' &&
      building.owner !== gameState.humanPlayer &&
      building.selected &&
      gameState.showEnemyResources
    ) {
      const ownerPower = gameState.powerSupplyByOwner?.[building.owner]
      const powerText = `Power: ${Number.isFinite(ownerPower) ? ownerPower : 0}`
      ctx.save()
      ctx.fillStyle = '#FFF'
      ctx.font = '12px "Rajdhani", "Arial Narrow", sans-serif'
      ctx.textAlign = 'center'
      ctx.strokeStyle = '#000'
      ctx.lineWidth = 2
      const textX = screenX + width / 2
      // Display power below the budget text
      const textY = screenY + height + 24
      ctx.strokeText(powerText, textX, textY)
      ctx.fillText(powerText, textX, textY)
      ctx.restore()
    }
  }

  renderPlayerAlias(ctx, building, screenX, screenY, width, _height) {
    // Only show alias above construction yards in multiplayer mode
    if (building.type !== 'constructionYard') {
      return
    }

    // Check if we're in multiplayer mode
    const isMultiplayer = gameState.multiplayerSession?.isRemote ||
      (gameState.partyStates && gameState.partyStates.some(p => !p.aiActive))

    if (!isMultiplayer) {
      return
    }

    // Find the party state for this building's owner
    const partyState = gameState.partyStates?.find(p => p.partyId === building.owner)
    if (!partyState) {
      return
    }

    // Get the alias (owner field contains "AI", "You (Host)", or player's alias)
    const alias = partyState.owner || 'Unknown'

    // Don't show "AI" - only show human player aliases
    if (alias === 'AI') {
      return
    }

    ctx.save()
    ctx.font = 'bold 11px "Rajdhani", "Arial Narrow", sans-serif'
    ctx.textAlign = 'center'
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 2

    // Use party color for the text
    const partyColor = partyState.color || '#fff'
    ctx.fillStyle = partyColor

    const textX = screenX + width / 2
    // Position above the health bar (which is at screenY - 10)
    const textY = screenY - 18

    ctx.strokeText(alias, textX, textY)
    ctx.fillText(alias, textX, textY)
    ctx.restore()
  }

  isPointInRect(x, y, rect) {
    if (!rect) return false
    return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height
  }

  getBuildingHudHoverLabel(building, scrollOffset, mouseScreenX, mouseScreenY) {
    if (!building?.selected || building.health <= 0) {
      return null
    }

    const art = buildingHudArtBounds(building, building.width * TILE_SIZE, building.height * TILE_SIZE, this.fallbackBuildings.has(building))
    const screenX = building.x * TILE_SIZE - scrollOffset.x + art.x
    const screenY = building.y * TILE_SIZE - scrollOffset.y + art.y
    const width = art.width
    const height = art.height

    const healthRect = { x: screenX, y: screenY - 10, width, height: 5 }
    if (this.isPointInRect(mouseScreenX, mouseScreenY, healthRect)) {
      return 'health'
    }

    const margin = 4
    const barWidth = 5
    const barHeight = Math.max(0, height - margin * 2)
    if (barHeight <= 0) {
      return null
    }

    const hasFuelBar =
      (building.type === 'helipad' || building.type === 'airstrip') &&
      typeof building.maxFuel === 'number' &&
      building.maxFuel > 0
    if (hasFuelBar) {
      const fuelRect = {
        x: screenX + width + margin / 2,
        y: screenY + margin,
        width: barWidth,
        height: barHeight
      }
      if (this.isPointInRect(mouseScreenX, mouseScreenY, fuelRect)) {
        return 'fuel'
      }
    }

    const isAmmoTurret = AMMO_TURRET_TYPES.has(building.type)
    const hasAmmoBar = (
      ((building.type === 'helipad' || building.type === 'airstrip') || isAmmoTurret) &&
      typeof building.maxAmmo === 'number' &&
      building.maxAmmo > 0
    )
    if (hasAmmoBar) {
      const ammoRect = {
        x: isAmmoTurret ? screenX + margin / 2 : screenX - barWidth - margin / 2,
        y: screenY + margin,
        width: barWidth,
        height: barHeight
      }
      if (this.isPointInRect(mouseScreenX, mouseScreenY, ammoRect)) {
        return 'ammo'
      }
    }

    return null
  }

  renderHudHoverTooltip(ctx, buildings, scrollOffset, additionalBuildings = null) {
    if (!gameState?.desktopEdgeScroll?.overCanvas || !Array.isArray(buildings) || buildings.length === 0) {
      return
    }

    const mouseScreenX = gameState.cursorX - scrollOffset.x
    const mouseScreenY = gameState.cursorY - scrollOffset.y

    let label = null
    for (const building of buildings) {
      label = this.getBuildingHudHoverLabel(building, scrollOffset, mouseScreenX, mouseScreenY)
      if (label) {
        break
      }
    }
    if (!label && additionalBuildings) {
      for (const building of additionalBuildings) {
        label = this.getBuildingHudHoverLabel(building, scrollOffset, mouseScreenX, mouseScreenY)
        if (label) break
      }
    }

    if (!label) {
      return
    }

    const fontSize = 9
    const tooltipText = label

    ctx.save()
    ctx.font = `${fontSize}px "Rajdhani", "Arial Narrow", sans-serif`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'

    const paddingX = 4
    const paddingY = 2
    const textWidth = ctx.measureText(tooltipText).width
    const boxWidth = textWidth + paddingX * 2
    const boxHeight = fontSize + paddingY * 2

    let boxX = mouseScreenX + 8
    let boxY = mouseScreenY - boxHeight - 8
    const { width: viewportWidth } = getCanvasLogicalSize(ctx.canvas)
    if (boxX + boxWidth > viewportWidth - 2) {
      boxX = mouseScreenX - boxWidth - 8
    }
    if (boxY < 2) {
      boxY = mouseScreenY + 8
    }

    ctx.fillStyle = 'rgba(0, 0, 0, 0.8)'
    ctx.fillRect(boxX, boxY, boxWidth, boxHeight)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)'
    ctx.lineWidth = 1
    ctx.strokeRect(boxX, boxY, boxWidth, boxHeight)
    ctx.fillStyle = '#FFF'
    ctx.fillText(tooltipText, boxX + paddingX, boxY + boxHeight / 2)
    ctx.restore()
  }

  collectVisibleBuildings(ctx, buildings, scrollOffset, output = []) {
    output.length = 0
    const { width: viewportWidth, height: viewportHeight } = getCanvasLogicalSize(ctx.canvas)
    for (const building of buildings || []) {
      if (this.shouldRenderBuilding(building, scrollOffset, viewportWidth, viewportHeight)) output.push(building)
    }
    return output
  }

  renderBases(ctx, buildings, mapGrid, scrollOffset, alreadyVisible = false) {
    if (buildings && buildings.length > 0) {
      const { width: viewportWidth, height: viewportHeight } = getCanvasLogicalSize(ctx.canvas)
      buildings.forEach(building => {
        if (!alreadyVisible && !this.shouldRenderBuilding(building, scrollOffset, viewportWidth, viewportHeight)) return
        this.renderBuildingBase(ctx, building, mapGrid, scrollOffset)
      })
    }
  }

  renderOverlays(ctx, buildings, scrollOffset, alreadyVisible = false, entityIndex = null) {
    if (buildings && buildings.length > 0) {
      const { width: viewportWidth, height: viewportHeight } = getCanvasLogicalSize(ctx.canvas)
      buildings.forEach(building => {
        if (!alreadyVisible && !this.shouldRenderBuilding(building, scrollOffset, viewportWidth, viewportHeight)) return
        this.renderBuildingOverlays(ctx, building, scrollOffset, entityIndex)
      })
    }
  }

  shouldRenderBuilding(building, scrollOffset, viewportWidth, viewportHeight) {
    if (!building || building.health <= 0 || building.type === 'street') {
      return false
    }

    // View frustum culling - skip buildings outside the visible viewport
    // This is the first check as it's the cheapest and most frequently eliminates entities
    if (scrollOffset && viewportWidth && viewportHeight) {
      const buildingWidthPx = (building.width || 1) * TILE_SIZE
      const buildingHeightPx = (building.height || 1) * TILE_SIZE
      const screenX = building.x * TILE_SIZE - scrollOffset.x
      const screenY = building.y * TILE_SIZE - scrollOffset.y
      const art = buildingPerspective[building.type]
      const artX = art ? screenX + art.x * buildingWidthPx : screenX
      const artY = art ? screenY + buildingHeightPx / 2 + art.y * buildingWidthPx : screenY
      const artWidth = art ? art.width * buildingWidthPx : buildingWidthPx
      const artHeight = art ? art.height * buildingWidthPx : buildingHeightPx
      const margin = VIEW_FRUSTUM_MARGIN

      if (
        Math.max(screenX + buildingWidthPx, artX + artWidth) < -margin ||
        Math.max(screenY + buildingHeightPx, artY + artHeight) < -margin ||
        Math.min(screenX, artX) > viewportWidth + margin ||
        Math.min(screenY, artY) > viewportHeight + margin
      ) {
        if (building.type !== 'rocketLaunchBase' ||
          !isCivilianLaunchArtworkVisible(building, gameState, scrollOffset, viewportWidth, viewportHeight)) return false
      }
    }

    if (!gameState.shadowOfWarEnabled) {
      return true
    }

    const visibilityMap = gameState.visibilityMap
    if (!visibilityMap || !visibilityMap.length) {
      return true
    }

    if (
      building.owner === gameState.humanPlayer ||
      building.owner === 'player' ||
      (gameState.humanPlayer === 'player1' && building.owner === 'player1')
    ) {
      return true
    }

    const width = Math.max(1, Math.round(building.width || 1))
    const height = Math.max(1, Math.round(building.height || 1))
    const startTileX = Math.floor(building.x)
    const startTileY = Math.floor(building.y)

    let discovered = false
    let visible = false

    for (let offsetY = 0; offsetY < height; offsetY++) {
      const tileY = startTileY + offsetY
      if (tileY < 0 || tileY >= visibilityMap.length) {
        continue
      }

      const row = visibilityMap[tileY]
      if (!row || !row.length) {
        continue
      }

      for (let offsetX = 0; offsetX < width; offsetX++) {
        const tileX = startTileX + offsetX
        if (tileX < 0 || tileX >= row.length) {
          continue
        }

        const cell = row[tileX]
        if (!cell) {
          continue
        }

        if (cell.discovered) {
          discovered = true
        }

        if (cell.visible) {
          visible = true
        }

        if (discovered && visible) {
          break
        }
      }

      if (discovered && visible) {
        break
      }
    }

    if (!discovered) {
      return false
    }

    return visible
  }
}
