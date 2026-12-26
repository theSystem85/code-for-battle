import { pitchSprite, drawTierRing, hasRelief } from './landRelief.js'
const reliefHudTypes = new Set(['tank', 'tank_v1', 'lightTank', 'tank-v2', 'tank-v3', 'rocketTank', 'howitzer'])
import { drawTowStrap } from './towStrapVisual.js'
import { getRescueHelicopterVisual, RESCUE_HELICOPTER_MAP_RENDER_SCALE } from './rescueHelicopterVisual.js'
import { getQuadcopterDisplayOffset } from './quadcopterDisplaySpacing.js'
import { getQuadcopterBattery, getQuadcopterBatteryPercent, QUADCOPTER_BATTERY_DISTANCE } from '../game/quadcopterBattery.js'
import { isQuadcopterType } from '../production/aircraftProductionRules.js'
import { drawQuadcopterRotors, getQuadcopterRenderScale } from './quadcopterRotor.js'
import { getAircraftAltitudeLift } from '../game/aircraftTargeting.js'
import { isCrewlessActive, RETROFIT_DURATION_MS } from '../game/crewlessRetrofits.js'
import { renderC5Airdrop } from './c5AirdropRenderer.js'
import { getC5GalaxyRenderedSize } from './c5GalaxyImageRenderer.js'
import { C5_MAX_PAYLOAD_TONS } from '../config.js'
import { drawPreparedSpriteCentered, getPreparedSprite } from './prepared/preparedSpritePipeline.js'
import { drawZippoMapLayers } from './zippoMapVisual.js'
import { gyroSettings, tiltOffset } from '../input/gyroSettings.js'
// rendering/unitRenderer.js
import { TILE_SIZE, HARVESTER_CAPPACITY, HARVESTER_UNLOAD_TIME, RECOIL_DISTANCE, RECOIL_DURATION, MUZZLE_FLASH_DURATION, MUZZLE_FLASH_SIZE, TANK_FIRE_RANGE, ATTACK_TARGET_INDICATOR_SIZE, ATTACK_TARGET_BOUNCE_SPEED, UNIT_TYPE_COLORS, PARTY_COLORS, TANKER_SUPPLY_CAPACITY, UTILITY_SERVICE_INDICATOR_SIZE, UTILITY_SERVICE_INDICATOR_BOUNCE_SPEED, SERVICE_DISCOVERY_RANGE, SERVICE_SERVING_RANGE, AMMO_TRUCK_RANGE, MINE_DEPLOY_STOP_TIME, VIEW_FRUSTUM_MARGIN, CURSOR_METERS_PER_TILE, BATTLESHIP_FIRE_RANGE, SUBMARINE_TORPEDO_RANGE, UNIT_SHADOWS_ENABLED, UNIT_SHADOW_OFFSET, UNIT_SHADOW_DIRECTION, UNIT_SHADOW_START_STRETCH, UNIT_SHADOW_END_STRETCH, UNIT_SHADOW_SIZE, UNIT_SHADOW_OPACITY, UNIT_SHADOW_BLUR, FIRE_WATER_CAPACITY } from '../config.js'
import { isCityOccludedAtTile } from './cityOcclusionIndex.js'
import { clipShip } from './bridgeRenderer.js'
import { gameState } from '../gameState.js'
import { getEffectiveFireRange } from '../game/unitCombat/fireRange.js'
import { selectedUnits } from '../inputHandler.js'
import { renderTankWithImages, areTankImagesLoaded } from './tankImageRenderer.js'
import { renderHarvesterWithImage, isHarvesterImageLoaded } from './harvesterImageRenderer.js'
import { renderRocketTankWithImage, isRocketTankImageLoaded } from './rocketTankImageRenderer.js'
import { renderHowitzerWithImage, isHowitzerImageLoaded } from './howitzerImageRenderer.js'
import { renderAmbulanceWithImage, isAmbulanceImageLoaded } from './ambulanceImageRenderer.js'
import { renderTankerTruckWithImage, isTankerTruckImageLoaded } from './tankerTruckImageRenderer.js'
import { renderRecoveryTankWithImage, isRecoveryTankImageLoaded } from './recoveryTankImageRenderer.js'
import { renderAmmunitionTruckWithImage, isAmmunitionTruckImageLoaded } from './ammunitionTruckImageRenderer.js'
import { renderMineLayerWithImage, isMineLayerImageLoaded } from './mineLayerImageRenderer.js'
import { renderMineSweeperWithImage, isMineSweeperImageLoaded } from './mineSweeperImageRenderer.js'
import { renderApacheWithImage } from './apacheImageRenderer.js'
import { renderF22WithImage } from './f22ImageRenderer.js'
import { renderF35WithImage } from './f35ImageRenderer.js'
import { renderC5GalaxyWithImage } from './c5GalaxyImageRenderer.js'
import { renderDestroyerWithImage, isDestroyerImageLoaded } from './destroyerImageRenderer.js'
import { renderSupplyShipWithImage, isSupplyShipImageLoaded } from './supplyShipImageRenderer.js'
import { renderNavalFleetUnit, renderNavalUnitShadow } from './navalFleetImageRenderer.js'
import { getNavalRenderLengthTiles, isNavalUnitType } from '../utils/navalUtils.js'
import { getExperienceProgress, initializeUnitLeveling } from '../utils.js'
import { getSimulationTime } from '../game/time.js'
import { getCanvasLogicalSize } from './renderingUtils.js'
import { describeActivePolicies, shouldShowPolicyIndicator } from '../policies/policyActivity.js'
import { drawStatusBar, fillStatusBar, paintStatusBarOutline, paintStatusBarTrack, strokeStatusArc, strokeStatusRailArc } from '../utils/statusBarGradient.js'
import { drawCachedUnitShadow, usesUnitGroundShadow } from './unitShadow.js'
import { DETAILED_SELECTION_HUD_ENABLED } from '../config.js'
import { drawLevelStars } from '../game/veterancy.js'

const QUADCOPTER_SPRITES = { scoutQuadcopter: 'aircraft:scoutQuadcopter:body', supplyQuadcopter: 'aircraft:supplyQuadcopter:body', strikeQuadcopter: 'aircraft:strikeQuadcopter:body' }
const POLICY_ICON_SIZE = 10
const HUD_EDGE_QUARTERS = Object.freeze({ right: 0, bottom: 1, left: 2, top: 3 })
const CREW_COLORS = Object.freeze({ driver: '#00F', gunner: '#F00', loader: '#FFA500', commander: '#006400' })
const CREW_LETTERS = Object.freeze({ driver: 'D', gunner: 'G', loader: 'L', commander: 'C' })
const DONUT_CREW_OFFSETS = [[0, -1], [1, 0], [0, 1], [-1, 0]]
const DONUT_CREW_POSITIONS = Object.freeze({ commander: 0, gunner: 1, loader: 2, driver: 3 })

function getCurrentUnitShadowSettings() {
  return {
    offset: UNIT_SHADOW_OFFSET, direction: UNIT_SHADOW_DIRECTION,
    startStretch: UNIT_SHADOW_START_STRETCH, endStretch: UNIT_SHADOW_END_STRETCH,
    size: UNIT_SHADOW_SIZE, opacity: UNIT_SHADOW_OPACITY, blur: UNIT_SHADOW_BLUR
  }
}

export class UnitRenderer {
  constructor() {
    this.repairIcon = null
    this.aliveCrewRoles = []
    this.policyIconRect = { x: 0, y: 0, width: POLICY_ICON_SIZE, height: POLICY_ICON_SIZE }
    this.donutGlowColorStops = new Map()
    this.donutGlowGradients = new WeakMap()
    this.shadowMaskDrawers = new Map()
    this.quadcopterLiftStarted = new WeakMap()
    this.loadRepairIcon()
  }

  loadRepairIcon() {
    this.repairIcon = new Image()
    this.repairIcon.src = '/cursors/wrench_cursor.svg'
    this.repairIcon.onerror = () => {
      window.logger.warn('Failed to load workshop repair indicator icon')
      this.repairIcon = null
    }
  }

  renderScoutQuadcopter(ctx, unit, centerX, centerY) {
    const center = centerY - getAircraftAltitudeLift(unit)
    const sprite = getPreparedSprite(QUADCOPTER_SPRITES[unit.type])
    const now = getSimulationTime(gameState)
    let liftProgress = 1
    if (unit.flightState === 'airborne') {
      let started = this.quadcopterLiftStarted.get(unit)
      if (started === undefined || started > now) {
        started = now
        this.quadcopterLiftStarted.set(unit, started)
      }
      liftProgress = (now - started) / 220
    } else {
      this.quadcopterLiftStarted.delete(unit)
    }
    const scale = getQuadcopterRenderScale(unit, liftProgress)
    if (sprite) {
      ctx.save()
      ctx.translate(centerX, center)
      ctx.rotate(unit.direction - Math.PI / 2)
      drawPreparedSpriteCentered(ctx, sprite, 0, 0, scale)
      if (unit.flightState !== 'grounded') drawQuadcopterRotors(ctx, unit.type, sprite.logicalWidth * scale, sprite.logicalHeight * scale, now)
      ctx.restore()
    } else {
      ctx.fillStyle = UNIT_TYPE_COLORS[unit.type]
      const size = TILE_SIZE / 2 * scale
      ctx.fillRect(centerX - size / 2, center - size / 2, size, size)
    }
    this.renderSelection(ctx, unit, centerX, center)
  }

  renderRescueHelicopter(ctx, unit, centerX, centerY) {
    const pose = getRescueHelicopterVisual(unit, getSimulationTime(gameState))
    const liftedY = centerY - pose.altitudeLift
    const body = getPreparedSprite('aircraft:rescueHelicopter:body')
    const rotor = getPreparedSprite('aircraft:rescueHelicopter:rotor')
    // IMP-64c22f17a8dc47d9b06e74eb64cee375: render-only enlargement. The constant scales the
    // body and the independent rotor together around the shared pivot; the pose scale, lift,
    // hit testing and every gameplay rule keep their previous values.
    const scale = pose.scale * RESCUE_HELICOPTER_MAP_RENDER_SCALE
    ctx.save()
    ctx.translate(centerX, liftedY)
    ctx.rotate(pose.heading - Math.PI / 2 + pose.fallRotation)
    if (body) drawPreparedSpriteCentered(ctx, body, 0, 0, scale)
    else {
      // Neutral local fallback until prepared assets are available.
      ctx.fillStyle = '#A8B49B'
      ctx.fillRect(-8 * RESCUE_HELICOPTER_MAP_RENDER_SCALE, -14 * RESCUE_HELICOPTER_MAP_RENDER_SCALE,
        16 * RESCUE_HELICOPTER_MAP_RENDER_SCALE, 28 * RESCUE_HELICOPTER_MAP_RENDER_SCALE)
    }
    if (rotor) {
      ctx.translate(0, 0.02 * (body?.logicalHeight || TILE_SIZE * 1.5) * scale)
      ctx.rotate(pose.spin)
      drawPreparedSpriteCentered(ctx, rotor, 0, 0.01 * rotor.logicalHeight * scale, scale)
    }
    ctx.restore()
    this.renderSelection(ctx, unit, centerX, liftedY)
    this.renderAlertMode(ctx, unit, centerX, liftedY)
    if (unit.selected) {
      ctx.fillStyle = unit.rescueSupport?.allotment ? '#63DCA0' : '#E5B15C'
      // Keep the allotment chip at its previous offset relative to the enlarged body.
      ctx.fillRect(centerX - 8, liftedY + 18 * RESCUE_HELICOPTER_MAP_RENDER_SCALE, 16, 3)
    }
  }

  renderUnitBody(ctx, unit, centerX, centerY) {
    if (unit.type === 'flareTank') {
      const sprite = getPreparedSprite('unit:flareTank:base')
      const wagon = getPreparedSprite('unit:flareTank:wagon')
      const turret = getPreparedSprite('unit:flareTank:turret')
      ctx.save()
      ctx.translate(centerX, centerY)
      ctx.rotate(unit.direction - Math.PI / 2)
      if (drawZippoMapLayers(ctx, unit, wagon, turret)) {
        // Both independently prepared visual layers are available.
      } else if (sprite) {
        drawPreparedSpriteCentered(ctx, sprite, 0, 0)
      } else {
        ctx.fillStyle = '#242b2a'
        ctx.fillRect(-10, -14, 6, 28)
        ctx.fillRect(4, -14, 6, 28)
        ctx.fillStyle = '#626c58'
        ctx.fillRect(-7, -13, 14, 26)
        ctx.fillStyle = '#eb792f'
        ctx.fillRect(-6, -4, 12, 8)
        ctx.fillStyle = '#f9d56e'
        ctx.fillRect(-2, -2, 4, 4)
      }
      ctx.restore()
      return
    }
    if (unit.type === 'rescueHelicopter') { this.renderRescueHelicopter(ctx, unit, centerX, centerY); return }
    if (isQuadcopterType(unit.type)) {
      this.renderScoutQuadcopter(ctx, unit, centerX, centerY)
      return
    }
    if (unit.type === 'apache') {
      const rendered = renderApacheWithImage(ctx, unit, centerX, centerY)
      if (rendered) {
        // For Apache, adjust selection position to account for altitude lift
        const altitudeLift = (unit.altitude || 0) * 0.4
        const adjustedCenterY = centerY - altitudeLift
        this.renderUtilityServiceRange(ctx, unit, centerX, adjustedCenterY)
        this.renderSelection(ctx, unit, centerX, adjustedCenterY)
        this.renderAlertMode(ctx, unit, centerX, adjustedCenterY)
        return
      }
    }

    if (unit.type === 'f22Raptor') {
      const rendered = renderF22WithImage(ctx, unit, centerX, centerY)
      if (rendered) {
        const altitudeLift = (unit.altitude || 0) * 0.4
        const adjustedCenterY = centerY - altitudeLift
        this.renderUtilityServiceRange(ctx, unit, centerX, adjustedCenterY)
        this.renderSelection(ctx, unit, centerX, adjustedCenterY)
        this.renderAlertMode(ctx, unit, centerX, adjustedCenterY)
        return
      }
    }

    if (unit.type === 'c5Galaxy' && renderC5GalaxyWithImage(ctx, unit, centerX, centerY)) {
      this.renderSelection(ctx, unit, centerX, centerY - (unit.altitude || 0) * 0.4)
      return
    }

    if (unit.type === 'f35') {
      const rendered = renderF35WithImage(ctx, unit, centerX, centerY)
      if (rendered) {
        const altitudeLift = (unit.altitude || 0) * 0.4
        const adjustedCenterY = centerY - altitudeLift
        this.renderUtilityServiceRange(ctx, unit, centerX, adjustedCenterY)
        this.renderSelection(ctx, unit, centerX, adjustedCenterY)
        this.renderAlertMode(ctx, unit, centerX, adjustedCenterY)
        return
      }
    }

    // Use consistent colors for unit types regardless of owner
    ctx.fillStyle = UNIT_TYPE_COLORS[unit.type] || '#0000FF' // Default to blue if type not found

    // Draw rectangular body instead of circle
    const bodyWidth = TILE_SIZE * 0.7
    const bodyHeight = TILE_SIZE * 0.5

    // Save the current context state
    ctx.save()

    // Translate to center of unit and rotate
    ctx.translate(centerX, centerY)
    ctx.rotate(unit.direction)

    // Draw the rectangular body centered on the unit position
    ctx.fillRect(-bodyWidth / 2, -bodyHeight / 2, bodyWidth, bodyHeight)

    // Draw front direction indicator (triangle) - use party color for this
    ctx.fillStyle = PARTY_COLORS[unit.owner] || PARTY_COLORS.player
    ctx.beginPath()
    ctx.moveTo(bodyWidth / 2, 0)
    ctx.lineTo(bodyWidth / 2 - 8, -8)
    ctx.lineTo(bodyWidth / 2 - 8, 8)
    ctx.closePath()
    ctx.fill()

    // Restore the context to its original state
    ctx.restore()
  }

  renderTurret(ctx, unit, centerX, centerY) {
    if (isQuadcopterType(unit.type) || unit.type === 'rescueHelicopter' || unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35' || unit.type === 'c5Galaxy') {
      return
    }
    // Harvesters use image rendering. Show mining bar only if image not loaded
    if (unit.type === 'harvester') {
      if (!isHarvesterImageLoaded()) {
        this.renderHarvesterMiningBar(ctx, unit, centerX, centerY)
      }
      return
    }

    // Ambulances don't have turrets
    if (unit.type === 'ambulance') {
      return
    }

    const now = getSimulationTime(gameState)

    // Special handling for rocket tanks - render fallback tubes only if image not loaded
    if (unit.type === 'rocketTank' && !isRocketTankImageLoaded()) {
      this.renderRocketTubes(ctx, unit, centerX, centerY, now)
      return
    }
    if (unit.type === 'recoveryTank' && !isRecoveryTankImageLoaded()) {
      // no special fallback
    }

    if (unit.type === 'howitzer') {
      return
    }

    // Calculate recoil offset
    let recoilOffset = 0
    if (unit.recoilStartTime && now - unit.recoilStartTime <= RECOIL_DURATION) {
      const progress = (now - unit.recoilStartTime) / RECOIL_DURATION
      // Use a smooth easing function for recoil
      const easedProgress = 1 - Math.pow(1 - progress, 3)
      recoilOffset = RECOIL_DISTANCE * (1 - easedProgress)
    }

    // Draw turret for combat units - use the turretDirection for rotation
    ctx.save()
    ctx.translate(centerX, centerY)
    ctx.rotate(unit.turretDirection)

    // Apply recoil offset (move turret backwards)
    ctx.translate(-recoilOffset, 0)

    ctx.strokeStyle = '#000'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(TILE_SIZE / 2, 0)
    ctx.stroke()

    // Render muzzle flash
    if (unit.muzzleFlashStartTime && now - unit.muzzleFlashStartTime <= MUZZLE_FLASH_DURATION) {
      const flashProgress = (now - unit.muzzleFlashStartTime) / MUZZLE_FLASH_DURATION
      const flashAlpha = 1 - flashProgress
      const flashSize = MUZZLE_FLASH_SIZE * (1 - flashProgress * 0.5)

      ctx.save()
      ctx.globalAlpha = flashAlpha

      // Create radial gradient for muzzle flash
      const gradient = ctx.createRadialGradient(TILE_SIZE / 2, 0, 0, TILE_SIZE / 2, 0, flashSize)
      gradient.addColorStop(0, '#FFF')
      gradient.addColorStop(0.3, '#FF0')
      gradient.addColorStop(1, 'rgba(255, 165, 0, 0)')

      ctx.fillStyle = gradient
      ctx.beginPath()
      ctx.arc(TILE_SIZE / 2, 0, flashSize, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    ctx.restore()
  }

  renderHarvesterMiningBar(ctx, unit, centerX, centerY) {
    // Only show mining bar when harvesting
    if (!unit.selected || !unit.harvesting) return

    const now = getSimulationTime(gameState)
    const miningProgress = unit.harvestTimer ?
      Math.sin((now - unit.harvestTimer) / 200) * 0.5 + 0.5 : 0  // Oscillating animation

    const barWidth = TILE_SIZE * 0.6
    const barHeight = 4
    const barExtension = miningProgress * (barWidth * 0.3) // Bar moves back and forth

    ctx.save()
    ctx.translate(centerX, centerY)
    ctx.rotate(unit.direction) // Orient with the unit

    // Draw mining bar base
    ctx.fillStyle = '#444'
    ctx.fillRect(-barWidth / 2, -barHeight / 2, barWidth, barHeight)

    // Draw moving part of the bar
    ctx.fillStyle = '#FFD700'
    ctx.fillRect(-barWidth / 2 + barExtension, -barHeight / 2, 8, barHeight)

    ctx.restore()
  }

  renderSelection(ctx, unit, centerX, centerY) {
    // Cargo under a parachute or walking into the Galaxy is not a selectable unit.
    if (unit.c5Drop || unit.c5Boarding) return
    // Draw selection corner indicators if unit is selected (like buildings)
    if (unit.selected) {
      if (this.isDonutSelectionHud()) {
        this.renderDonutSelectionGlow(ctx, unit, centerX, centerY)
        return
      }

      if (this.getSelectionHudMode() === 'modern-no-border') {
        return
      }

      if (this.getSelectionHudMode() === 'legacy') {
        ctx.strokeStyle = '#FF0'
        ctx.lineWidth = 1

        const cornerSize = 8
        const offset = 2
        const halfTile = this.getHudVisualSize(unit) / 2

        const left = centerX - halfTile - offset
        const right = centerX + halfTile + offset
        const top = centerY - halfTile - offset
        const bottom = centerY + halfTile + offset

        ctx.beginPath()
        ctx.moveTo(left, top + cornerSize)
        ctx.lineTo(left, top)
        ctx.lineTo(left + cornerSize, top)
        ctx.stroke()

        ctx.beginPath()
        ctx.moveTo(right - cornerSize, top)
        ctx.lineTo(right, top)
        ctx.lineTo(right, top + cornerSize)
        ctx.stroke()

        ctx.beginPath()
        ctx.moveTo(left, bottom - cornerSize)
        ctx.lineTo(left, bottom)
        ctx.lineTo(left + cornerSize, bottom)
        ctx.stroke()

        ctx.beginPath()
        ctx.moveTo(right - cornerSize, bottom)
        ctx.lineTo(right, bottom)
        ctx.lineTo(right, bottom - cornerSize)
        ctx.stroke()
        return
      }

      ctx.strokeStyle = '#FF0'
      ctx.lineWidth = 1

      const hudBounds = this.getSelectedHudBounds(centerX, centerY, unit)

      ctx.beginPath()
      ctx.rect(
        hudBounds.left,
        hudBounds.top,
        hudBounds.right - hudBounds.left,
        hudBounds.bottom - hudBounds.top
      )
      ctx.stroke()
    }
  }

  getHudVisualSize(unit) {
    if (unit?.type === 'c5Galaxy') return getC5GalaxyRenderedSize(unit)
    return unit && (unit.isNaval || isNavalUnitType(unit.type))
      ? TILE_SIZE * (getNavalRenderLengthTiles(unit.type) + 0.2)
      : TILE_SIZE
  }

  getSelectedHudBounds(centerX, centerY, unit = null) {
    const hudPadding = 6
    const halfHudSize = (this.getHudVisualSize(unit) / 2) + hudPadding

    return {
      left: centerX - halfHudSize,
      right: centerX + halfHudSize,
      top: centerY - halfHudSize,
      bottom: centerY + halfHudSize,
      width: halfHudSize * 2,
      height: halfHudSize * 2
    }
  }

  isPointInRect(x, y, rect) {
    if (!rect) return false
    return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height
  }

  getHudBarRect(hudBounds, edge) {
    const barThickness = this.getSelectionHudBarThickness()
    const barSpan = TILE_SIZE * 0.75

    if (edge === 'top' || edge === 'bottom') {
      const y = edge === 'top'
        ? hudBounds.top - (barThickness / 2)
        : hudBounds.bottom - (barThickness / 2)
      const x = ((hudBounds.left + hudBounds.right) / 2) - (barSpan / 2)
      return { x, y, width: barSpan, height: barThickness }
    }

    const x = edge === 'left'
      ? hudBounds.left - (barThickness / 2)
      : hudBounds.right - (barThickness / 2)
    const y = ((hudBounds.top + hudBounds.bottom) / 2) - (barSpan / 2)
    return { x, y, width: barThickness, height: barSpan }
  }

  getHudCenter(unit, scrollOffset) {
    const altitudeLift = unit.type === 'rescueHelicopter' ? getRescueHelicopterVisual(unit, getSimulationTime(gameState)).altitudeLift : isQuadcopterType(unit.type) ? getAircraftAltitudeLift(unit) : ((unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35' || unit.type === 'c5Galaxy') && unit.altitude) ? unit.altitude * 0.4 : 0
    const centerX = unit.x + TILE_SIZE / 2 - scrollOffset.x
    const centerY = unit.y + TILE_SIZE / 2 - scrollOffset.y - altitudeLift
    return { centerX, centerY, altitudeLift }
  }

  getLegacyVerticalHudBarRect(unit, scrollOffset, side) {
    const { centerX, centerY } = this.getHudCenter(unit, scrollOffset)
    const halfTile = this.getHudVisualSize(unit) / 2
    const cornerSize = 8
    const offset = 2
    const top = centerY - halfTile - offset
    const bottom = centerY + halfTile + offset
    const barWidth = this.getSelectionHudBarThickness()
    const barHeight = bottom - top - cornerSize * 2
    const barTop = top + cornerSize

    const x = side === 'left'
      ? centerX - halfTile - offset + 1
      : centerX + halfTile + offset - barWidth - 1

    return {
      x,
      y: barTop,
      width: barWidth,
      height: barHeight
    }
  }

  getLegacyTopBarRect(unit, scrollOffset, height = 4) {
    const { altitudeLift } = this.getHudCenter(unit, scrollOffset)
    const width = this.getHudVisualSize(unit) * 0.8
    return {
      x: unit.x + TILE_SIZE / 2 - scrollOffset.x - width / 2,
      y: unit.y - 10 - scrollOffset.y - altitudeLift,
      width,
      height
    }
  }

  getLegacyProgressBarRect(unit, scrollOffset) {
    const { altitudeLift } = this.getHudCenter(unit, scrollOffset)
    const width = this.getHudVisualSize(unit) * 0.8
    const height = unit.selected ? this.getSelectionHudBarThickness() : 3
    return {
      x: unit.x + TILE_SIZE / 2 - scrollOffset.x - width / 2,
      y: unit.y - 5 - scrollOffset.y - altitudeLift,
      width,
      height
    }
  }

  hasHudFuelBar(unit) {
    return unit.selected && (unit.quadcopterBattery !== undefined || typeof unit.maxGas === 'number')
  }

  hasHudAmmoBar(unit) {
    return unit.selected && (
      unit.type === 'harvester' ||
      unit.type === 'fireEngine' ||
      typeof unit.maxAmmunition === 'number' ||
      typeof unit.maxRocketAmmo === 'number' ||
      unit.type === 'mineLayer' ||
      unit.type === 'apache'
    )
  }

  hasHudBottomProgressBar(unit) {
    if (!unit.selected) return false
    if (unit.type === 'hovercraft' || unit.type === 'vehicleFerry' || unit.type === 'c5Galaxy') return true
    if (unit.type === 'harvester') return (Number.isFinite(unit.level) ? unit.level : 0) < 3
    if (unit.type === 'ambulance' || unit.type === 'tankerTruck' || unit.type === 'ammunitionTruck' || unit.type === 'supplyShip') return true
    if (unit.type === 'mineLayer') return Boolean(unit.deployingMine && unit.deployStartTime)

    initializeUnitLeveling(unit)
    return unit.level < 3
  }

  roundHudValue(value) {
    if (!Number.isFinite(value)) return 0
    return Math.max(0, Math.round(value))
  }

  getHudFuelTooltipValue(unit) {
    if (isQuadcopterType(unit.type)) return `battery ${getQuadcopterBatteryPercent(unit)}%`
    if (typeof unit.maxGas !== 'number') return null
    const remainingGas = this.roundHudValue(unit.gas ?? unit.maxGas)
    const meters = this.roundHudValue((remainingGas / TILE_SIZE) * CURSOR_METERS_PER_TILE)
    return `fuel ${meters}m`
  }

  getHudAmmoTooltipValue(unit) {
    if (unit.type === 'fireEngine') {
      const capacity = unit.maxWater ?? FIRE_WATER_CAPACITY
      return `water ${this.roundHudValue(unit.water ?? capacity)}/${this.roundHudValue(capacity)}`
    }

    if (unit.type === 'harvester') {
      return `load ${this.roundHudValue(unit.oreCarried ?? 0)}`
    }

    if (typeof unit.maxAmmunition === 'number') {
      return `ammo ${this.roundHudValue(unit.ammunition ?? 0)}`
    }

    if (typeof unit.maxRocketAmmo === 'number') {
      return `ammo ${this.roundHudValue(unit.rocketAmmo ?? 0)}`
    }

    if (typeof unit.maxAmmoCargo === 'number') {
      return `ammo ${this.roundHudValue(unit.ammoCargo ?? 0)}`
    }

    if (typeof unit.mineCapacity === 'number') {
      return `ammo ${this.roundHudValue(unit.remainingMines ?? 0)}`
    }

    return null
  }

  getHudAbsoluteTooltipText(unit, label, entityIndex = null) {
    switch (label) {
      case 'health':
        return `health ${this.roundHudValue(unit.health)}`
      case 'fuel':
        return this.getHudFuelTooltipValue(unit)
      case 'ammo':
        return this.getHudAmmoTooltipValue(unit)
      case 'supply':
      case 'experience':
        if (unit.type === 'supplyShip') {
          return `crew ${this.roundHudValue(unit.supplyCrew || 0)}/${this.roundHudValue(unit.maxSupplyCrew || 0)} • fuel ${this.roundHudValue(unit.supplyFuel || 0)}/${this.roundHudValue(unit.maxSupplyFuel || 0)} • ammo ${this.roundHudValue(unit.supplyAmmo || 0)}/${this.roundHudValue(unit.maxSupplyAmmo || 0)} • repair tools ${this.roundHudValue(unit.supplyRepairTools || 0)}/${this.roundHudValue(unit.maxSupplyRepairTools || 0)}`
        }
        return label
      case 'cargo': {
        const cargoTypes = Array.isArray(unit.embarkedUnitTypes)
          ? unit.embarkedUnitTypes
          : (unit.embarkedUnitIds || [])
            .map(id => (
              entityIndex?.get(`unit:${id}`) ||
              gameState.units?.find(candidate => candidate.id === id)
            )?.type)
            .filter(Boolean)
        const counts = cargoTypes.reduce((result, type) => {
          result[type] = (result[type] || 0) + 1
          return result
        }, {})
        const manifest = Object.entries(counts)
          .sort(([typeA], [typeB]) => typeA.localeCompare(typeB))
          .map(([type, count]) => `${count}× ${type.replaceAll('_', '-')}`)
          .join('\n')
        const amount = unit.type === 'c5Galaxy'
          ? `${unit.cargoWeight || 0} / ${C5_MAX_PAYLOAD_TONS} t`
          : `${unit.embarkedUnitIds?.length || cargoTypes.length}/${unit.transportCapacity || 0}`
        return `loaded ${amount}${manifest ? `\n${manifest}` : '\nempty'}`
      }
      default:
        return label
    }
  }

  getDonutEdgeLabelAtPoint(unit, scrollOffset, mouseScreenX, mouseScreenY) {
    const { centerX, centerY } = this.getHudCenter(unit, scrollOffset)
    const hudBounds = this.getSelectedHudBounds(centerX, centerY, unit)
    const donutRadius = (Math.min(hudBounds.width, hudBounds.height) / 2) + 2
    const barThickness = this.getSelectionHudBarThickness()
    const ringHalf = Math.max(1, (barThickness - 2) / 2)
    const dx = mouseScreenX - centerX
    const dy = mouseScreenY - centerY
    const distance = Math.hypot(dx, dy)
    if (Math.abs(distance - donutRadius) > ringHalf + 1) {
      return null
    }

    const crewSize = 5
    const crewGap = 3
    const crewHalfSpanAngle = ((crewSize / 2) + crewGap) / donutRadius
    const angle = (Math.atan2(dy, dx) + (Math.PI * 2)) % (Math.PI * 2)
    if (
      this.hasHudAmmoBar(unit) &&
      angle >= Math.PI + crewHalfSpanAngle &&
      angle <= (Math.PI * 1.5) - crewHalfSpanAngle
    ) return 'ammo'
    if (
      angle >= (Math.PI * 1.5) + crewHalfSpanAngle &&
      angle <= (Math.PI * 2) - crewHalfSpanAngle
    ) return 'health'
    if (
      this.hasHudFuelBar(unit) &&
      angle >= crewHalfSpanAngle &&
      angle <= (Math.PI / 2) - crewHalfSpanAngle
    ) return 'fuel'
    if (
      this.hasHudBottomProgressBar(unit) &&
      angle >= (Math.PI / 2) + crewHalfSpanAngle &&
      angle <= Math.PI - crewHalfSpanAngle
    ) {
      if (unit.type === 'supplyShip') return 'supply'
      if (unit.type === 'hovercraft' || unit.type === 'vehicleFerry' || unit.type === 'c5Galaxy') return 'cargo'
      return 'experience'
    }
    return null
  }

  getCrewRects(unit, scrollOffset, hudBounds, centerX, centerY) {
    if (!unit?.crew || unit.crewlessInstalled) return []

    const size = 5
    const rectHeight = size * 2 * 0.7
    const aliveCrew = this.getAliveCrewRoles(unit)
    if (aliveCrew.length === 0) return []

    if (this.isModernCornerCrewHud()) {
      const anchors = {
        driver: { cx: hudBounds.left, cy: hudBounds.top },
        commander: { cx: hudBounds.right, cy: hudBounds.top },
        gunner: { cx: hudBounds.left, cy: hudBounds.bottom },
        loader: { cx: hudBounds.right, cy: hudBounds.bottom }
      }
      return aliveCrew.map((role, idx) => {
        const fallback = [
          { cx: hudBounds.left, cy: hudBounds.top },
          { cx: hudBounds.right, cy: hudBounds.top },
          { cx: hudBounds.left, cy: hudBounds.bottom },
          { cx: hudBounds.right, cy: hudBounds.bottom }
        ][idx % 4]
        const anchor = anchors[role] || fallback
        return {
          role,
          x: anchor.cx - (size / 2),
          y: anchor.cy - (rectHeight / 2),
          width: size,
          height: rectHeight
        }
      })
    }

    if (this.isDonutSelectionHud()) {
      const donutRadius = (Math.min(hudBounds.width, hudBounds.height) / 2) + 2
      const offsets = {
        commander: { x: 0, y: -donutRadius },
        gunner: { x: donutRadius, y: 0 },
        loader: { x: 0, y: donutRadius },
        driver: { x: -donutRadius, y: 0 }
      }
      return aliveCrew.map((role, idx) => {
        const fallback = [
          { x: 0, y: -donutRadius },
          { x: donutRadius, y: 0 },
          { x: 0, y: donutRadius },
          { x: -donutRadius, y: 0 }
        ][idx % 4]
        const offset = offsets[role] || fallback
        const px = centerX + offset.x
        const py = centerY + offset.y
        return {
          role,
          x: px - (size / 2),
          y: py - (rectHeight / 2),
          width: size,
          height: rectHeight
        }
      })
    }

    if (this.isLegacySelectionHud()) {
      const baseX = unit.x - scrollOffset.x
      const baseY = unit.y + TILE_SIZE - scrollOffset.y
      return aliveCrew.map((role, idx) => ({
        role,
        x: baseX + idx * (size + 2),
        y: baseY - rectHeight,
        width: size,
        height: rectHeight
      }))
    }

    const slotSpacing = size + 2
    const totalCrewWidth = (aliveCrew.length * size) + ((aliveCrew.length - 1) * 2)
    const baseX = centerX - (totalCrewWidth / 2)
    const baseY = hudBounds.bottom + 8

    return aliveCrew.map((role, idx) => ({
      role,
      x: baseX + idx * slotSpacing,
      y: baseY - rectHeight,
      width: size,
      height: rectHeight
    }))
  }

  getAliveCrewRoles(unit) {
    const roles = this.aliveCrewRoles
    roles.length = 0
    for (const role in unit?.crew) {
      if (unit.crew[role]) roles.push(role)
    }
    return roles
  }

  getHudHoverLabelForUnit(unit, scrollOffset, mouseScreenX, mouseScreenY) {
    if (!unit?.selected || unit.health <= 0) return null

    const altitudeLift = unit.type === 'rescueHelicopter' ? getRescueHelicopterVisual(unit, getSimulationTime(gameState)).altitudeLift : isQuadcopterType(unit.type) ? getAircraftAltitudeLift(unit) : ((unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35' || unit.type === 'c5Galaxy') && unit.altitude) ? unit.altitude * 0.4 : 0
    const centerX = unit.x + TILE_SIZE / 2 - scrollOffset.x
    const centerY = unit.y + TILE_SIZE / 2 - scrollOffset.y - altitudeLift
    const hudBounds = this.getSelectedHudBounds(centerX, centerY, unit)

    const crewRects = this.getCrewRects(unit, scrollOffset, hudBounds, centerX, centerY)
    for (const crewRect of crewRects) {
      if (this.isPointInRect(mouseScreenX, mouseScreenY, crewRect)) {
        return crewRect.role
      }
    }

    const hasFuel = this.hasHudFuelBar(unit)
    const canShowAmmo = this.hasHudAmmoBar(unit)
    const hasBottomProgress = this.hasHudBottomProgressBar(unit)

    if (this.isDonutSelectionHud()) {
      const donutLabel = this.getDonutEdgeLabelAtPoint(unit, scrollOffset, mouseScreenX, mouseScreenY)
      if (donutLabel) return donutLabel
    } else if (this.isLegacySelectionHud()) {
      if (this.isPointInRect(mouseScreenX, mouseScreenY, this.getLegacyTopBarRect(unit, scrollOffset))) {
        return 'health'
      }
      if (hasFuel && this.isPointInRect(mouseScreenX, mouseScreenY, this.getLegacyVerticalHudBarRect(unit, scrollOffset, 'right'))) {
        return 'fuel'
      }
      if (canShowAmmo && this.isPointInRect(mouseScreenX, mouseScreenY, this.getLegacyVerticalHudBarRect(unit, scrollOffset, 'left'))) {
        return 'ammo'
      }
      if (hasBottomProgress && this.isPointInRect(mouseScreenX, mouseScreenY, this.getLegacyProgressBarRect(unit, scrollOffset))) {
        if (unit.type === 'supplyShip') return 'supply'
        return unit.type === 'hovercraft' || unit.type === 'vehicleFerry' || unit.type === 'c5Galaxy' ? 'cargo' : 'experience'
      }
    } else {
      if (this.isPointInRect(mouseScreenX, mouseScreenY, this.getHudBarRect(hudBounds, 'top'))) return 'health'
      if (hasFuel && this.isPointInRect(mouseScreenX, mouseScreenY, this.getHudBarRect(hudBounds, 'right'))) return 'fuel'
      if (canShowAmmo && this.isPointInRect(mouseScreenX, mouseScreenY, this.getHudBarRect(hudBounds, 'left'))) return 'ammo'
      if (hasBottomProgress && this.isPointInRect(mouseScreenX, mouseScreenY, this.getHudBarRect(hudBounds, 'bottom'))) {
        if (unit.type === 'supplyShip') return 'supply'
        return unit.type === 'hovercraft' || unit.type === 'vehicleFerry' || unit.type === 'c5Galaxy' ? 'cargo' : 'experience'
      }
    }

    if (unit.level > 0) {
      const starSize = 6
      const starSpacing = 8
      const totalWidth = (unit.level * starSpacing) - (starSpacing - starSize)
      const startX = (centerX - totalWidth / 2) + (this.isDonutSelectionHud() ? 2 : 0)
      const starY = this.isLegacySelectionHud()
        ? unit.y - 20 - scrollOffset.y
        : this.isDonutSelectionHud()
          ? hudBounds.top - 12
          : hudBounds.top - 3
      const starsRect = {
        x: startX - 1,
        y: starY - (starSize / 2) - 1,
        width: totalWidth + 2,
        height: starSize + 2
      }
      if (this.isPointInRect(mouseScreenX, mouseScreenY, starsRect)) {
        return 'rank stars'
      }
    }

    return null
  }

  renderHudHoverTooltip(ctx, units, scrollOffset, entityIndex = null) {
    if (!gameState?.desktopEdgeScroll?.overCanvas) return

    const mouseScreenX = gameState.cursorX - scrollOffset.x
    const mouseScreenY = gameState.cursorY - scrollOffset.y

    let tooltipText = null
    for (const unit of units) {
      if (this.showsPolicyIcon(unit)) {
        const iconRect = this.getPolicyIconRect(unit, scrollOffset)
        if (this.isPointInRect(mouseScreenX, mouseScreenY, iconRect)) {
          tooltipText = describeActivePolicies(unit)
          break
        }
      }
      if (!unit?.selected) continue
      const label = this.getHudHoverLabelForUnit(unit, scrollOffset, mouseScreenX, mouseScreenY)
      if (!label) continue

      tooltipText = this.getHudAbsoluteTooltipText(unit, label, entityIndex)
      if (tooltipText) break
    }
    if (!tooltipText) return

    const fontSize = 9
    ctx.save()
    ctx.font = `${fontSize}px "Rajdhani", "Arial Narrow", sans-serif`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'

    const paddingX = 4
    const paddingY = 2
    const tooltipLines = String(tooltipText).split('\n')
    const lineHeight = fontSize + 2
    const textWidth = Math.max(...tooltipLines.map(line => ctx.measureText(line).width))
    const boxWidth = textWidth + paddingX * 2
    const boxHeight = tooltipLines.length * lineHeight + paddingY * 2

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
    tooltipLines.forEach((line, index) => {
      ctx.fillText(line, boxX + paddingX, boxY + paddingY + (lineHeight / 2) + index * lineHeight)
    })
    ctx.restore()
  }

  drawHudEdgeBar(ctx, hudBounds, edge, ratio, color) {
    const clampedRatio = Math.max(0, Math.min(1, ratio))
    const barThickness = this.getSelectionHudBarThickness()
    const barSpan = TILE_SIZE * 0.75

    if (this.isDonutSelectionHud()) {
      const donutBarThickness = Math.max(1, barThickness - 2)
      const centerX = (hudBounds.left + hudBounds.right) / 2
      const centerY = (hudBounds.top + hudBounds.bottom) / 2
      const donutRadius = (Math.min(hudBounds.width, hudBounds.height) / 2) + 2
      const crewSize = 5
      const crewGap = 3
      const crewHalfSpanAngle = ((crewSize / 2) + crewGap) / donutRadius

      const quarter = HUD_EDGE_QUARTERS[edge]
      if (quarter === undefined) return
      const startAngle = quarter * (Math.PI / 2) + crewHalfSpanAngle
      const endAngle = (quarter + 1) * (Math.PI / 2) - crewHalfSpanAngle
      const sweep = endAngle - startAngle

      ctx.save()
      ctx.lineCap = 'round'
      ctx.lineWidth = donutBarThickness
      strokeStatusRailArc(ctx, centerX, centerY, donutRadius, startAngle, endAngle)

      if (clampedRatio > 0) {
        strokeStatusArc(
          ctx,
          centerX,
          centerY,
          donutRadius,
          startAngle,
          startAngle + (sweep * clampedRatio),
          color
        )
      }

      ctx.restore()
      return
    }

    if (edge === 'top' || edge === 'bottom') {
      const y = edge === 'top'
        ? hudBounds.top - (barThickness / 2)
        : hudBounds.bottom - (barThickness / 2)
      const barX = ((hudBounds.left + hudBounds.right) / 2) - (barSpan / 2)
      drawStatusBar(ctx, barX, y, barSpan, barThickness, clampedRatio, color, 'horizontal')
      return
    }

    const x = edge === 'left'
      ? hudBounds.left - (barThickness / 2)
      : hudBounds.right - (barThickness / 2)
    const barY = ((hudBounds.top + hudBounds.bottom) / 2) - (barSpan / 2)
    drawStatusBar(ctx, x, barY, barThickness, barSpan, clampedRatio, color, 'vertical')
  }

  getSelectionHudMode() {
    return DETAILED_SELECTION_HUD_ENABLED ? gameState.selectionHudMode || 'modern-donut' : 'legacy'
  }

  getSelectionHudBarThickness() {
    const parsed = parseInt(gameState.selectionHudBarThickness, 10)
    if (!Number.isFinite(parsed)) {
      return 4
    }
    return Math.max(1, Math.min(8, parsed))
  }

  isLegacySelectionHud() {
    return this.getSelectionHudMode() === 'legacy'
  }

  isModernCornerCrewHud() {
    return this.getSelectionHudMode() === 'modern-no-border'
  }

  isDonutSelectionHud() {
    return this.getSelectionHudMode() === 'modern-donut'
  }

  parsePartyGlowColor(color) {
    const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim())
    if (!match) {
      return { r: 0, g: 255, b: 0 }
    }

    let digits = match[1]
    if (digits.length === 3) {
      digits = digits.split('').map(channel => channel + channel).join('')
    }

    return {
      r: Number.parseInt(digits.slice(0, 2), 16),
      g: Number.parseInt(digits.slice(2, 4), 16),
      b: Number.parseInt(digits.slice(4, 6), 16)
    }
  }

  getDonutGlowColorStops(color) {
    const key = color || ''
    const cached = this.donutGlowColorStops.get(key)
    if (cached) return cached

    const { r, g, b } = this.parsePartyGlowColor(key)
    const rgba = alpha => `rgba(${r}, ${g}, ${b}, ${alpha})`
    const stops = [
      [0, rgba(0)],
      [0.18, rgba(0.02)],
      [0.42, rgba(0.07)],
      [0.66, rgba(0.18)],
      [0.88, rgba(0.46)],
      [1, rgba(0.12)]
    ]
    this.donutGlowColorStops.set(key, stops)
    return stops
  }

  renderDonutSelectionGlow(ctx, unit, centerX, centerY) {
    const hudBounds = this.getSelectedHudBounds(centerX, centerY, unit)
    const outerRadius = (Math.min(hudBounds.width, hudBounds.height) / 2) + 2
    if (!(outerRadius > 1)) return

    // Leave the unit's center clear and fade the party color inward from the donut ring.
    const innerRadius = outerRadius * 0.36
    const partyColor = PARTY_COLORS[unit.owner] || PARTY_COLORS.player
    let gradients = this.donutGlowGradients.get(ctx)
    if (!gradients) {
      gradients = new Map()
      this.donutGlowGradients.set(ctx, gradients)
    }
    const key = `${outerRadius}:${partyColor}`
    let gradient = gradients.get(key)
    if (!gradient) {
      gradient = ctx.createRadialGradient(0, 0, innerRadius, 0, 0, outerRadius)
      for (const [offset, color] of this.getDonutGlowColorStops(partyColor)) gradient.addColorStop(offset, color)
      if (gradients.size < 64) gradients.set(key, gradient)
    }

    ctx.save()
    ctx.translate(centerX, centerY)
    ctx.beginPath()
    ctx.arc(0, 0, outerRadius, 0, Math.PI * 2)
    ctx.arc(0, 0, innerRadius, 0, Math.PI * 2, true)
    ctx.fillStyle = gradient
    ctx.fill('evenodd')
    ctx.restore()
  }

  renderUtilityServiceRange(ctx, unit, centerX, centerY) {
    if (!unit?.selected) return

    let rangeInTiles
    if (unit.type === 'supplyShip') rangeInTiles = unit.supplyRadiusTiles || 2.66
    else if (unit.type === 'ammunitionTruck') rangeInTiles = AMMO_TRUCK_RANGE
    else if (unit.type === 'fireEngine') rangeInTiles = SERVICE_SERVING_RANGE / 1.25
    else if (unit.isUtilityUnit) rangeInTiles = SERVICE_SERVING_RANGE
    if (!rangeInTiles) return

    const radius = rangeInTiles * TILE_SIZE
    if (hasRelief(gameState.mapGrid) && !unit.isNaval) {
      const view = getCanvasLogicalSize(ctx.canvas)
      const visibleTiles = gameState.shadowOfWarEnabled ? (gameState.visibilityMap || []) : null
      if (drawTierRing(ctx, gameState.mapGrid, unit, centerX, centerY, radius, view.width, view.height, visibleTiles)) return
    }

    ctx.save()
    ctx.strokeStyle = 'rgba(255, 215, 0, 0.6)'
    ctx.lineWidth = 2
    ctx.setLineDash([6, 6])
    ctx.beginPath()
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.restore()
  }

  // FEAT-625588329f874b449e6f4cd0bd7c24c4
  // Preview against level ground until a target supplies its actual elevation.
  renderElevationBonus(ctx, unit, centerX, centerY) {
    if (!unit.selected || unit.c5Drop || unit.c5Boarding) return
    const base = getEffectiveFireRange(unit)
    const outer = getEffectiveFireRange(unit, unit.target, gameState.mapGrid)
    if (hasRelief(gameState.mapGrid) && reliefHudTypes.has(unit.type)) {
      const view = getCanvasLogicalSize(ctx.canvas)
      // Until independent authored per-sector display values are available,
      // retain the established radius semantics and never colour hidden land.
      const visibleTiles = gameState.shadowOfWarEnabled ? (gameState.visibilityMap || []) : null
      const innerDrawn = drawTierRing(ctx, gameState.mapGrid, unit, centerX, centerY, base, view.width, view.height, visibleTiles)
      const outerDrawn = outer !== base && drawTierRing(ctx, gameState.mapGrid, unit, centerX, centerY, outer, view.width, view.height, visibleTiles)
      if (innerDrawn || outerDrawn) return
    }
    if (outer <= base) return
    ctx.save()
    ctx.fillStyle = 'rgba(255, 255, 0, 0.2)'
    ctx.beginPath()
    ctx.arc(centerX, centerY, outer, 0, Math.PI * 2)
    ctx.moveTo(centerX + base, centerY)
    ctx.arc(centerX, centerY, base, 0, Math.PI * 2)
    ctx.fill('evenodd')
    ctx.restore()
  }

  renderNavalWeaponRange(ctx, unit, centerX, centerY) {
    if (!unit?.selected || !unit.isNaval) return
    const range = unit.type === 'battleship'
      ? BATTLESHIP_FIRE_RANGE
      : unit.type === 'submarine'
        ? SUBMARINE_TORPEDO_RANGE
        : 18 * TILE_SIZE
    if (!range) return

    const { width: viewportWidth, height: viewportHeight } = getCanvasLogicalSize(ctx.canvas)
    if (viewportWidth > 0 && viewportHeight > 0) {
      const nearestX = Math.max(0, Math.min(viewportWidth, centerX))
      const nearestY = Math.max(0, Math.min(viewportHeight, centerY))
      const nearestDistance = Math.hypot(centerX - nearestX, centerY - nearestY)
      const farthestDistance = Math.max(
        Math.hypot(centerX, centerY),
        Math.hypot(centerX - viewportWidth, centerY),
        Math.hypot(centerX, centerY - viewportHeight),
        Math.hypot(centerX - viewportWidth, centerY - viewportHeight)
      )
      if (nearestDistance > range + 2 || farthestDistance < range - 2) return
    }

    ctx.save()
    ctx.strokeStyle = 'rgba(255, 105, 90, 0.48)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(centerX, centerY, range, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  renderAlertMode(ctx, unit, centerX, centerY) {
    if (!unit.alertMode || (unit.type !== 'tank-v2' && !unit.isUtilityUnit)) {
      return
    }

    const now = getSimulationTime(gameState)
    const pulse = Math.sin(now * 0.005) * 0.3 + 0.7 // Pulsing effect between 0.4 and 1.0

    // Tank-v2 alert should only show the larger range indicator ring (no inner tile-sized ring).
    if (unit.type === 'tank-v2') {
      ctx.strokeStyle = `rgba(255, 100, 100, ${pulse * 0.35})`
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(centerX, centerY, TANK_FIRE_RANGE * TILE_SIZE, 0, 2 * Math.PI)
      ctx.stroke()
      return
    }

    // Utility units keep both the tile pulse and their larger discovery ring.
    ctx.strokeStyle = `rgba(255, 0, 0, ${pulse})`
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(centerX, centerY, TILE_SIZE / 2, 0, 2 * Math.PI)
    ctx.stroke()

    ctx.strokeStyle = `rgba(255, 100, 100, ${pulse * 0.3})`
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(centerX, centerY, SERVICE_DISCOVERY_RANGE * TILE_SIZE, 0, 2 * Math.PI)
    ctx.stroke()
  }

  renderHealthBar(ctx, unit, scrollOffset) {
    if (!unit.selected || this.isPendingDestructionFreeze(unit)) {
      return
    }

    // Apply altitude adjustment for Apache helicopters to align with selection markers
    const altitudeLift = unit.type === 'rescueHelicopter' ? getRescueHelicopterVisual(unit, getSimulationTime(gameState)).altitudeLift : isQuadcopterType(unit.type) ? getAircraftAltitudeLift(unit) : ((unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35' || unit.type === 'c5Galaxy') && unit.altitude) ? unit.altitude * 0.4 : 0

    // Draw health bar with party colors for owner distinction
    const unitHealthRatio = unit.health / unit.maxHealth

    if (unit.selected && !this.isLegacySelectionHud()) {
      const centerX = unit.x + TILE_SIZE / 2 - scrollOffset.x
      const centerY = unit.y + TILE_SIZE / 2 - scrollOffset.y - altitudeLift
      const hudBounds = this.getSelectedHudBounds(centerX, centerY, unit)

      const healthColor = unitHealthRatio < 0.25
        ? '#FF0000'
        : (PARTY_COLORS[unit.owner] || PARTY_COLORS.player)

      this.drawHudEdgeBar(ctx, hudBounds, 'top', unitHealthRatio, healthColor)
      return
    }

    const healthBarWidth = TILE_SIZE * 0.8
    const healthBarHeight = 4
    const healthBarX = unit.x + TILE_SIZE / 2 - scrollOffset.x - healthBarWidth / 2
    const healthBarY = unit.y - 10 - scrollOffset.y - altitudeLift

    // Use red color for critically damaged units (below 25% health when speed penalty kicks in)
    // Otherwise use party colors for health bar fill
    const healthColor = unitHealthRatio < 0.25
      ? '#FF0000'
      : (PARTY_COLORS[unit.owner] || PARTY_COLORS.player)
    drawStatusBar(
      ctx,
      healthBarX,
      healthBarY,
      healthBarWidth,
      healthBarHeight,
      unitHealthRatio,
      healthColor,
      'horizontal'
    )
  }

  renderHarvesterProgress(ctx, unit, scrollOffset) {
    if (!unit.selected) return
    // Handle harvester progress, ambulance crew, and experience progress for combat units
    let progress = 0
    let barColor = '#FFD700' // Default gold
    let shouldShowBar = false

    if (unit.type === 'harvester') {
      if (unit.unloadingAtRefinery && unit.unloadStartTime) {
        // Show unloading progress (reverse direction)
        shouldShowBar = true
        const unloadProgress = Math.min(
          Math.max((getSimulationTime(gameState) - unit.unloadStartTime) / HARVESTER_UNLOAD_TIME, 0),
          1
        )
        progress = 1 - unloadProgress // Reverse the progress
        barColor = '#FF6B6B' // Red-ish for unloading
      } else if (unit.harvesting && unit.harvestTimer) {
        // Show harvesting progress
        shouldShowBar = true
        progress = Math.min(
          Math.max((getSimulationTime(gameState) - unit.harvestTimer) / 10000, 0),
          1
        )
        barColor = '#32CD32' // Green for harvesting
      } else if (unit.selected) {
        if (unit.level >= 3) {
          return
        }

        shouldShowBar = true
        progress = getExperienceProgress(unit)
        barColor = '#FFFF00' // Bright yellow for experience
      } else {
        return
      }
    } else if (unit.type === 'ambulance') {
      // Ambulance crew loading bar
      shouldShowBar = true
      progress = (unit.medics || 0) / (unit.maxMedics || 10)
      barColor = '#00FFFF' // Cyan for ambulance crew
    } else if (unit.type === 'tankerTruck') {
      shouldShowBar = true
      progress = (unit.supplyGas || 0) / (unit.maxSupplyGas || TANKER_SUPPLY_CAPACITY)
      barColor = '#4A90E2'
    } else if (unit.type === 'ammunitionTruck') {
      shouldShowBar = true
      progress = (unit.ammoCargo || 0) / (unit.maxAmmoCargo || 500)
      barColor = '#FFA500' // Orange for ammunition
    } else if (unit.type === 'supplyShip') {
      shouldShowBar = true
      progress = 1
      barColor = '#FFFFFF'
    } else if (unit.type === 'hovercraft' || unit.type === 'vehicleFerry' || unit.type === 'c5Galaxy') {
      shouldShowBar = true
      progress = unit.type === 'c5Galaxy'
        ? (unit.cargoWeight || 0) / C5_MAX_PAYLOAD_TONS
        : (unit.embarkedUnitIds?.length || 0) / Math.max(1, unit.transportCapacity || 1)
      barColor = '#66D9FF'
    } else if (unit.type === 'mineLayer') {
      // Mine Layer - show deployment progress when deploying
      if (unit.deployingMine && unit.deployStartTime) {
        shouldShowBar = true
        progress = Math.min(
          Math.max((getSimulationTime(gameState) - unit.deployStartTime) / MINE_DEPLOY_STOP_TIME, 0),
          1
        )
        barColor = '#FFFF00' // Yellow for deployment progress
      }
      // Don't show mine capacity here - it's on the left ammunition bar
    } else {
      // Combat unit experience progress
      initializeUnitLeveling(unit)
      const expProgress = getExperienceProgress(unit)

      // Only show experience bar for selected combat units below max level
      if (unit.level < 3 && unit.selected) {
        shouldShowBar = true
        progress = expProgress
        barColor = '#FFFF00' // Bright yellow for experience
      }
    }

    if (shouldShowBar) {
      if (unit.selected && !this.isLegacySelectionHud()) {
        const altitudeLift = unit.type === 'rescueHelicopter' ? getRescueHelicopterVisual(unit, getSimulationTime(gameState)).altitudeLift : isQuadcopterType(unit.type) ? getAircraftAltitudeLift(unit) : ((unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35' || unit.type === 'c5Galaxy') && unit.altitude) ? unit.altitude * 0.4 : 0
        const centerX = unit.x + TILE_SIZE / 2 - scrollOffset.x
        const centerY = unit.y + TILE_SIZE / 2 - scrollOffset.y - altitudeLift
        const hudBounds = this.getSelectedHudBounds(centerX, centerY, unit)

        if (unit.type === 'supplyShip') {
          this.drawSupplyShipHudBar(ctx, hudBounds, unit)
        } else {
          this.drawHudEdgeBar(ctx, hudBounds, 'bottom', progress, barColor)
        }
        return
      }

      // Apply altitude adjustment for Apache helicopters to align with health bar
      const altitudeLift = unit.type === 'rescueHelicopter' ? getRescueHelicopterVisual(unit, getSimulationTime(gameState)).altitudeLift : isQuadcopterType(unit.type) ? getAircraftAltitudeLift(unit) : ((unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35' || unit.type === 'c5Galaxy') && unit.altitude) ? unit.altitude * 0.4 : 0

      const progressBarWidth = TILE_SIZE * 0.8
      const progressBarHeight = unit.selected ? this.getSelectionHudBarThickness() : 3
      const progressBarX = unit.x + TILE_SIZE / 2 - scrollOffset.x - progressBarWidth / 2
      const progressBarY = unit.y - 5 - scrollOffset.y - altitudeLift

      paintStatusBarTrack(ctx, progressBarX, progressBarY, progressBarWidth, progressBarHeight)
      if (unit.type === 'supplyShip') {
        this.drawSupplyShipLinearBar(ctx, unit, progressBarX, progressBarY, progressBarWidth, progressBarHeight)
      } else {
        fillStatusBar(
          ctx,
          progressBarX,
          progressBarY,
          progressBarWidth * progress,
          progressBarHeight,
          barColor,
          'horizontal'
        )
      }
      paintStatusBarOutline(ctx, progressBarX, progressBarY, progressBarWidth, progressBarHeight)
    }
  }


  drawSupplyShipLinearBar(ctx, unit, x, y, width, height) {
    const segments = [
      { value: unit.supplyAmmo || 0, max: unit.maxSupplyAmmo || 1, color: '#FFA500' },
      { value: unit.supplyFuel || 0, max: unit.maxSupplyFuel || 1, color: '#4A90E2' },
      { value: unit.supplyRepairTools || 0, max: unit.maxSupplyRepairTools || 1, color: '#32CD32' }
    ]
    const segmentWidth = width / segments.length
    segments.forEach((segment, index) => {
      const fill = Math.max(0, Math.min(1, segment.value / segment.max))
      fillStatusBar(ctx, x + index * segmentWidth, y, segmentWidth * fill, height, segment.color, 'horizontal')
    })
  }

  drawSupplyShipHudBar(ctx, hudBounds, unit) {
    if (this.isDonutSelectionHud()) {
      const centerX = (hudBounds.left + hudBounds.right) / 2
      const centerY = (hudBounds.top + hudBounds.bottom) / 2
      const donutRadius = (Math.min(hudBounds.width, hudBounds.height) / 2) + 2
      const barThickness = Math.max(1, this.getSelectionHudBarThickness() - 2)
      const crewHalfSpanAngle = ((5 / 2) + 3) / donutRadius
      const quarterStart = (Math.PI / 2) + crewHalfSpanAngle
      const quarterEnd = Math.PI - crewHalfSpanAngle
      const segmentSweep = (quarterEnd - quarterStart) / 3
      const segmentGap = Math.min(0.025, segmentSweep * 0.08)
      const supplies = [
        { value: unit.supplyAmmo || 0, max: unit.maxSupplyAmmo || 1, color: '#FFA500' },
        { value: unit.supplyFuel || 0, max: unit.maxSupplyFuel || 1, color: '#4A90E2' },
        { value: unit.supplyRepairTools || 0, max: unit.maxSupplyRepairTools || 1, color: '#32CD32' }
      ]

      ctx.save()
      ctx.lineCap = 'butt'
      ctx.lineWidth = barThickness
      supplies.forEach((supply, index) => {
        const start = quarterStart + index * segmentSweep + segmentGap
        const end = quarterStart + (index + 1) * segmentSweep - segmentGap
        const ratio = Math.max(0, Math.min(1, supply.value / supply.max))
        strokeStatusRailArc(ctx, centerX, centerY, donutRadius, start, end)
        if (ratio > 0) {
          strokeStatusArc(ctx, centerX, centerY, donutRadius, start, start + ((end - start) * ratio), supply.color)
        }
      })
      ctx.restore()
      return
    }

    const rect = this.getHudBarRect(hudBounds, 'bottom')
    paintStatusBarTrack(ctx, rect.x, rect.y, rect.width, rect.height)
    this.drawSupplyShipLinearBar(ctx, unit, rect.x, rect.y, rect.width, rect.height)
    paintStatusBarOutline(ctx, rect.x, rect.y, rect.width, rect.height)
  }

  renderGasBar(ctx, unit, scrollOffset) {
    const battery = isQuadcopterType(unit.type)
    if (!unit.selected || (!battery && typeof unit.maxGas !== 'number')) return

    const ratio = battery ? getQuadcopterBattery(unit) / QUADCOPTER_BATTERY_DISTANCE : unit.gas / unit.maxGas
    const color = battery ? '#A997F9' : '#4A90E2'

    // Apply altitude adjustment for Apache helicopters to align with selection
    const altitudeLift = unit.type === 'rescueHelicopter' ? getRescueHelicopterVisual(unit, getSimulationTime(gameState)).altitudeLift : isQuadcopterType(unit.type) ? getAircraftAltitudeLift(unit) : ((unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35' || unit.type === 'c5Galaxy') && unit.altitude) ? unit.altitude * 0.4 : 0

    const centerX = unit.x + TILE_SIZE / 2 - scrollOffset.x
    const centerY = unit.y + TILE_SIZE / 2 - scrollOffset.y - altitudeLift
    if (this.isLegacySelectionHud()) {
      const halfTile = TILE_SIZE / 2
      const cornerSize = 8
      const offset = 2

      const right = centerX + halfTile + offset
      const top = centerY - halfTile - offset
      const bottom = centerY + halfTile + offset

      const barWidth = this.getSelectionHudBarThickness()
      const barHeight = bottom - top - cornerSize * 2
      const barX = right - barWidth - 1
      const barTop = top + cornerSize

      drawStatusBar(ctx, barX, barTop, barWidth, barHeight, ratio, color, 'vertical')
      return
    }

    const hudBounds = this.getSelectedHudBounds(centerX, centerY, unit)
    this.drawHudEdgeBar(ctx, hudBounds, 'right', ratio, color)
  }

  renderAmmunitionBar(ctx, unit, scrollOffset) {
    if (!unit.selected) return

    let ratio = 0
    let hasAmmo = false
    let barColor = '#FFA500' // Default orange color for ammunition
    let reloadRatio = null // Additional reload indicator for rocket tanks

    if (unit.type === 'fireEngine') {
      const capacity = unit.maxWater ?? FIRE_WATER_CAPACITY
      ratio = Math.max(0, Math.min(1, (unit.water ?? capacity) / Math.max(1, capacity)))
      hasAmmo = true
      barColor = '#45c9ed'
    } else if (unit.type === 'harvester') {
      const cargoCapacity = Math.max(1, Number.isFinite(unit.cargoCapacity) ? unit.cargoCapacity : HARVESTER_CAPPACITY)
      ratio = Math.max(0, Math.min(1, (unit.oreCarried ?? 0) / cargoCapacity))
      hasAmmo = true
      barColor = '#FFD700'
    } else if (unit.type === 'rocketTank') {
      // Special handling for rocket tanks - show ammunition with reload overlay
      // Show ammunition as main bar fill
      if (typeof unit.maxAmmunition === 'number') {
        ratio = unit.ammunition / unit.maxAmmunition
        hasAmmo = true
      }
      barColor = '#FFA500' // Orange for ammunition

      // Calculate reload progress as overlay indicator
      const now = getSimulationTime(gameState)
      const fireRate = 12000 // COMBAT_CONFIG.FIRE_RATES.ROCKET
      const timeSinceLastShot = unit.lastShotTime ? now - unit.lastShotTime : fireRate

      if (unit.burstState) {
        reloadRatio = 0 // Reloading (0%)
      } else {
        reloadRatio = Math.min(1, timeSinceLastShot / fireRate) // Progress toward next shot
      }
    } else if (unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35' || unit.type === 'c5Galaxy') {
      if (typeof unit.maxRocketAmmo === 'number') {
        ratio = Math.max(0, Math.min(1, (unit.rocketAmmo ?? 0) / unit.maxRocketAmmo))
        hasAmmo = true
      }

      if (unit.type === 'f22Raptor') {
        const now = getSimulationTime(gameState)
        const fireRate = 8400 // COMBAT_CONFIG.APACHE.FIRE_RATE
        const timeSinceLastShot = unit.lastShotTime ? now - unit.lastShotTime : fireRate

        if (unit.volleyState) {
          reloadRatio = 0
        } else {
          reloadRatio = Math.min(1, timeSinceLastShot / fireRate)
        }
      }
    } else if (typeof unit.maxAmmunition === 'number') {
      // Regular units
      ratio = unit.ammunition / unit.maxAmmunition
      hasAmmo = true
    } else if (unit.type === 'mineLayer' && typeof unit.mineCapacity === 'number') {
      // Mine Layer - show mine capacity on left bar
      ratio = (unit.remainingMines || 0) / unit.mineCapacity
      hasAmmo = true
    }

    if (!hasAmmo) return

    // Apply altitude adjustment for Apache helicopters to align with selection
    const altitudeLift = unit.type === 'rescueHelicopter' ? getRescueHelicopterVisual(unit, getSimulationTime(gameState)).altitudeLift : isQuadcopterType(unit.type) ? getAircraftAltitudeLift(unit) : ((unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35' || unit.type === 'c5Galaxy') && unit.altitude) ? unit.altitude * 0.4 : 0
    const centerX = unit.x + TILE_SIZE / 2 - scrollOffset.x
    const centerY = unit.y + TILE_SIZE / 2 - scrollOffset.y - altitudeLift

    if (this.isLegacySelectionHud()) {
      const halfTile = TILE_SIZE / 2
      const cornerSize = 8
      const offset = 2

      const left = centerX - halfTile - offset
      const top = centerY - halfTile - offset
      const bottom = centerY + halfTile + offset

      const barWidth = this.getSelectionHudBarThickness()
      const barHeight = bottom - top - cornerSize * 2
      const barX = left + 1
      const barTop = top + cornerSize

      paintStatusBarTrack(ctx, barX, barTop, barWidth, barHeight)
      const fillHeight = barHeight * ratio
      fillStatusBar(ctx, barX, barTop + barHeight - fillHeight, barWidth, fillHeight, barColor, 'vertical')
      paintStatusBarOutline(ctx, barX, barTop, barWidth, barHeight)

      if (reloadRatio !== null) {
        const reloadLineY = barTop + barHeight - (barHeight * reloadRatio)
        ctx.strokeStyle = '#FF0000'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(barX, reloadLineY)
        ctx.lineTo(barX + barWidth, reloadLineY)
        ctx.stroke()
      }

      return
    }

    const hudBounds = this.getSelectedHudBounds(centerX, centerY, unit)
    this.drawHudEdgeBar(ctx, hudBounds, 'left', ratio, barColor)

    // Draw reload indicator overlay for rocket tanks (red 1px line)
    if (reloadRatio !== null && !this.isDonutSelectionHud()) {
      const barThickness = this.getSelectionHudBarThickness()
      const barSpan = TILE_SIZE * 0.75
      const barY = ((hudBounds.top + hudBounds.bottom) / 2) - (barSpan / 2)
      const barX = hudBounds.left - (barThickness / 2)
      const reloadLineY = barY + barSpan - (barSpan * reloadRatio)
      ctx.strokeStyle = '#FF0000' // Light blue
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(barX, reloadLineY)
      ctx.lineTo(barX + barThickness, reloadLineY)
      ctx.stroke()
    }
  }

  renderQueueNumber(_ctx, _unit, _scrollOffset) {
    // Queue numbers are now handled by the HarvesterHUD overlay
    // This function is kept for compatibility but no longer renders anything
  }

  renderGroupNumber(ctx, unit, scrollOffset) {
    // Draw group number if assigned.
    if (unit.groupNumber) {
      // Use green color if formation mode is active, else default white.
      ctx.fillStyle = unit.formationActive ? 'green' : '#FFF'
      ctx.font = '10px "Rajdhani", "Arial Narrow", sans-serif'
      ctx.textAlign = 'left'
      // Position at bottom left of unit rectangle.
      ctx.fillText(
        unit.groupNumber,
        unit.x + 2 - scrollOffset.x,
        unit.y + TILE_SIZE - 2 - scrollOffset.y
      )
    }
  }
  showsPolicyIcon(unit) {
    return shouldShowPolicyIndicator(unit, gameState.humanPlayer || 'player1')
  }

  getPolicyIconRect(unit, scrollOffset) {
    const rect = this.policyIconRect
    const lift = unit.type === 'rescueHelicopter' ? getRescueHelicopterVisual(unit, getSimulationTime(gameState)).altitudeLift : isQuadcopterType(unit.type) ? getAircraftAltitudeLift(unit) : ((unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35' || unit.type === 'c5Galaxy') && unit.altitude) ? unit.altitude * 0.4 : 0
    rect.width = POLICY_ICON_SIZE
    rect.height = POLICY_ICON_SIZE
    rect.x = unit.x + TILE_SIZE - POLICY_ICON_SIZE + 2 - scrollOffset.x
    rect.y = unit.y - 3 - scrollOffset.y - lift
    return rect
  }

  renderPolicyActiveIcon(ctx, unit, scrollOffset) {
    if (!this.showsPolicyIcon(unit)) return
    const rect = this.getPolicyIconRect(unit, scrollOffset)
    const cx = rect.x + rect.width / 2
    const cy = rect.y + rect.height / 2
    ctx.fillStyle = 'rgba(12, 24, 38, 0.9)'
    ctx.strokeStyle = '#4fc3f7'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(cx, cy, rect.width / 2, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#ffd54f'
    ctx.beginPath()
    ctx.moveTo(cx + 1, cy - 4)
    ctx.lineTo(cx - 2.5, cy + 0.5)
    ctx.lineTo(cx - 0.2, cy + 0.5)
    ctx.lineTo(cx - 1, cy + 4)
    ctx.lineTo(cx + 2.5, cy - 0.5)
    ctx.lineTo(cx + 0.2, cy - 0.5)
    ctx.closePath()
    ctx.fill()
  }

  renderCrewStatus(ctx, unit, scrollOffset) {
    if (!unit.selected || (!unit.crew && !unit.crewlessInstalled)) return

    const centerX = unit.x + TILE_SIZE / 2 - scrollOffset.x
    const centerY = unit.y + TILE_SIZE / 2 - scrollOffset.y
    const hudBounds = this.getSelectedHudBounds(centerX, centerY, unit)
    if (unit.crewlessInstalled) {
      ctx.save()
      const offline = !isCrewlessActive(unit)
      const opacity = ctx.globalAlpha
      ctx.globalAlpha *= offline ? 0.45 : 1
      ctx.font = '12px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('🤖', centerX, hudBounds.top)
      if (offline) {
        ctx.globalAlpha = opacity
        ctx.strokeStyle = '#ff746e'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(centerX - 6, hudBounds.top + 6)
        ctx.lineTo(centerX + 6, hudBounds.top - 6)
        ctx.stroke()
      }
      ctx.restore()
      return
    }
    const size = 5
    const aliveCrew = this.getAliveCrewRoles(unit)
    if (aliveCrew.length === 0) return

    if (this.isModernCornerCrewHud()) {
      const rectHeight = size * 2 * 0.7
      const centerAnchors = {
        driver: { cx: hudBounds.left, cy: hudBounds.top },
        commander: { cx: hudBounds.right, cy: hudBounds.top },
        gunner: { cx: hudBounds.left, cy: hudBounds.bottom },
        loader: { cx: hudBounds.right, cy: hudBounds.bottom }
      }

      const fallbackAnchors = [
        { cx: hudBounds.left, cy: hudBounds.top },
        { cx: hudBounds.right, cy: hudBounds.top },
        { cx: hudBounds.left, cy: hudBounds.bottom },
        { cx: hudBounds.right, cy: hudBounds.bottom }
      ]

      ctx.save()
      aliveCrew.forEach((role, idx) => {
        const anchor = centerAnchors[role] || fallbackAnchors[idx % fallbackAnchors.length]
        const x = anchor.cx - (size / 2)
        const y = anchor.cy + (rectHeight / 2)

        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)'
        ctx.fillRect(x - 1, y - rectHeight - 1, size + 2, rectHeight + 2)

        ctx.fillStyle = CREW_COLORS[role]
        ctx.fillRect(x, y - rectHeight, size, rectHeight)

        ctx.fillStyle = '#FFF'
        ctx.font = '4px "Rajdhani", "Arial Narrow", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(CREW_LETTERS[role], x + size / 2, y - rectHeight / 2)
      })
      ctx.restore()
      return
    }

    if (this.isDonutSelectionHud()) {
      const rectHeight = size * 2 * 0.7
      const donutRadius = (Math.min(hudBounds.width, hudBounds.height) / 2) + 2
      ctx.save()
      ctx.font = '4px "Rajdhani", "Arial Narrow", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      aliveCrew.forEach((role, idx) => {
        const offset = DONUT_CREW_OFFSETS[DONUT_CREW_POSITIONS[role] ?? (idx % DONUT_CREW_OFFSETS.length)]
        const centerPx = centerX + offset[0] * donutRadius
        const centerPy = centerY + offset[1] * donutRadius
        const x = centerPx - (size / 2)
        const y = centerPy + (rectHeight / 2)

        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)'
        ctx.fillRect(x - 1, y - rectHeight - 1, size + 2, rectHeight + 2)

        ctx.fillStyle = CREW_COLORS[role]
        ctx.fillRect(x, y - rectHeight, size, rectHeight)

        ctx.fillStyle = '#FFF'
        ctx.fillText(CREW_LETTERS[role], x + size / 2, y - rectHeight / 2)
      })
      ctx.restore()
      return
    }

    if (this.isLegacySelectionHud()) {
      const baseX = unit.x - scrollOffset.x
      const baseY = unit.y + TILE_SIZE - scrollOffset.y

      ctx.save()
      let idx = 0
      aliveCrew.forEach(role => {
        const x = baseX + idx * (size + 2)
        const y = baseY
        const rectHeight = size * 2 * 0.7

        ctx.fillStyle = CREW_COLORS[role]
        ctx.fillRect(x, y - rectHeight, size, rectHeight)

        ctx.fillStyle = '#FFF'
        ctx.font = '4px "Rajdhani", "Arial Narrow", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(CREW_LETTERS[role], x + size / 2, y - rectHeight / 2)

        idx++
      })
      ctx.restore()
      return
    }

    const baseY = hudBounds.bottom + 8
    const slotSpacing = size + 2
    const totalCrewWidth = (aliveCrew.length * size) + ((aliveCrew.length - 1) * 2)
    const baseX = centerX - (totalCrewWidth / 2)

    ctx.save()
    aliveCrew.forEach((role, idx) => {
      const x = baseX + idx * slotSpacing
      const y = baseY

      const rectHeight = size * 2 * 0.7

      ctx.fillStyle = CREW_COLORS[role]
      ctx.fillRect(x, y - rectHeight, size, rectHeight)

      ctx.fillStyle = '#FFF'
      ctx.font = '4px "Rajdhani", "Arial Narrow", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(CREW_LETTERS[role], x + size / 2, y - rectHeight / 2)
    })
    ctx.restore()
  }

  getBuildingForcedAttackQueuePosition(selectedBuilding, targetUnit) {
    if (!selectedBuilding || !selectedBuilding.isBuilding || !targetUnit) {
      return null
    }

    if (selectedBuilding.forcedAttackTarget?.id === targetUnit.id) {
      return 1
    }

    if (!Array.isArray(selectedBuilding.forcedAttackQueue)) {
      return null
    }

    const index = selectedBuilding.forcedAttackQueue.findIndex(target => target?.id === targetUnit.id)
    if (index === -1) {
      return null
    }

    return (selectedBuilding.forcedAttackTarget ? 2 : 1) + index
  }

  renderAttackTargetIndicator(ctx, unit, centerX, centerY, entityIndex = null) {
    if (entityIndex) {
      const forcedAttackQueuePosition = entityIndex.get(`forcedAttackPosition:${unit.id}`) ?? null
      const shouldShowAttackIndicator =
        entityIndex.has(`attackIndicator:${unit.id}`) ||
        forcedAttackQueuePosition !== null
      this.drawAttackTargetIndicator(
        ctx,
        centerX,
        centerY - TILE_SIZE / 2 - 15,
        shouldShowAttackIndicator,
        forcedAttackQueuePosition
      )
      return
    }

    // Check if this unit is in the attack group targets OR if it's currently being targeted by selected units
    const isInAttackGroupTargets = gameState.attackGroupTargets &&
                                   gameState.attackGroupTargets.some(target => target === unit)

    // Check if any selected unit is targeting this unit (for normal attacks and to show after reselection)
    const isTargetedBySelectedUnit = selectedUnits &&
                                     selectedUnits.some(selectedUnit =>
                                       (selectedUnit.target && selectedUnit.target.id === unit.id) ||
                                       (selectedUnit.attackQueue && selectedUnit.attackQueue.some(target => target.id === unit.id))
                                     )

    let forcedAttackQueuePosition = null
    if (Array.isArray(selectedUnits) && selectedUnits.length > 0) {
      selectedUnits.forEach(selectedUnit => {
        if (!selectedUnit?.selected || !selectedUnit?.isBuilding || selectedUnit.owner !== gameState.humanPlayer) {
          return
        }
        const position = this.getBuildingForcedAttackQueuePosition(selectedUnit, unit)
        if (position !== null) {
          forcedAttackQueuePosition = forcedAttackQueuePosition === null ? position : Math.min(forcedAttackQueuePosition, position)
        }
      })
    }

    // Show red indicator if: unit is in AGF targets OR being targeted by a selected unit OR queued by selected defense buildings
    const shouldShowAttackIndicator = isInAttackGroupTargets || isTargetedBySelectedUnit || forcedAttackQueuePosition !== null

    this.drawAttackTargetIndicator(
      ctx,
      centerX,
      centerY - TILE_SIZE / 2 - 15,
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

  getUtilityQueuePosition(selectedUnit, targetUnit, overrideType = null) {
    if (!selectedUnit || !targetUnit || selectedUnit.id === targetUnit.id) {
      return null
    }

    const queue = selectedUnit.utilityQueue
    if (queue) {
      const targetType = overrideType || 'unit'
      const currentType = queue.currentTargetType || 'unit'
      if (queue.currentTargetId === targetUnit.id && currentType === targetType) {
        return 1
      }
      if (Array.isArray(queue.targets)) {
        const index = queue.targets.findIndex(entry => {
          if (!entry) return false
          if (typeof entry === 'object') {
            const entryType = entry.type || 'unit'
            return entry.id === targetUnit.id && entryType === targetType
          }
          return entry === targetUnit.id && targetType === 'unit'
        })
        if (index !== -1) {
          return (queue.currentTargetId ? 2 : 1) + index
        }
      }
    }

    switch (selectedUnit.type) {
      case 'recoveryTank':
        if (selectedUnit.repairTarget?.id === targetUnit.id) return 1
        if (selectedUnit.repairTargetUnit?.id === targetUnit.id) return 1
        if (selectedUnit.towedUnit?.id === targetUnit.id) return 1
        return null
      case 'ambulance':
        return selectedUnit.healingTarget?.id === targetUnit.id ? 1 : null
      case 'tankerTruck':
        if (selectedUnit.refuelTarget?.id === targetUnit.id) return 1
        if (selectedUnit.emergencyTarget?.id === targetUnit.id) return 1
        return null
      default:
        return null
    }
  }

  renderUtilityServiceIndicator(ctx, unit, centerX, centerY, entityIndex = null) {
    const isBeingServedByAmbulance = Boolean(unit?.beingServedByAmbulance)

    let queuePosition = null
    const hasSelectedUnits = Array.isArray(selectedUnits) && selectedUnits.length > 0

    // Avoid drawing duplicate utility indicators while path planning mode (Alt) is active.
    // However, still show active service indicators even when path planning is enabled.
    if (entityIndex && !gameState.altKeyDown) {
      queuePosition = entityIndex.get(`utilityPosition:unit:${unit.id}`) ?? null
    } else if (hasSelectedUnits && !gameState.altKeyDown) {
      selectedUnits.forEach(selectedUnit => {
        if (!selectedUnit?.selected) return
        if (!selectedUnit.type || (selectedUnit.type !== 'ambulance' && selectedUnit.type !== 'tankerTruck' && selectedUnit.type !== 'recoveryTank')) {
          return
        }
        const position = this.getUtilityQueuePosition(selectedUnit, unit)
        if (position !== null) {
          queuePosition = queuePosition === null ? position : Math.min(queuePosition, position)
        }
      })
    }

    if (!isBeingServedByAmbulance) {
      if (!hasSelectedUnits || gameState.altKeyDown || queuePosition === null) {
        return
      }
    }

    const now = getSimulationTime(gameState)
    const bounceOffset = Math.sin(now * UTILITY_SERVICE_INDICATOR_BOUNCE_SPEED) * 3
    const baseIndicatorY = centerY - TILE_SIZE / 2 - 15 + bounceOffset
    const indicatorX = centerX
    const indicatorY = baseIndicatorY - UTILITY_SERVICE_INDICATOR_SIZE - 4
    const halfSize = UTILITY_SERVICE_INDICATOR_SIZE / 2

    ctx.save()
    ctx.fillStyle = 'rgba(255, 215, 0, 0.45)'
    ctx.strokeStyle = 'rgba(255, 215, 0, 0.85)'
    ctx.lineWidth = 1

    ctx.beginPath()
    ctx.moveTo(indicatorX, indicatorY + halfSize)
    ctx.lineTo(indicatorX - halfSize, indicatorY - halfSize)
    ctx.lineTo(indicatorX + halfSize, indicatorY - halfSize)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    if (queuePosition !== null) {
      ctx.fillStyle = '#000'
      ctx.font = '10px "Rajdhani", "Arial Narrow", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(queuePosition), indicatorX, indicatorY - halfSize / 3 + 2)
    }

    ctx.restore()
  }

  renderWorkshopRepairIndicator(ctx, unit, centerX, centerY) {
    if (!unit?.repairingAtWorkshop) {
      return
    }

    const iconSize = TILE_SIZE * 0.75
    const bounce = Math.sin(getSimulationTime(gameState) / 250) * 3
    const iconX = centerX - iconSize / 2
    const iconY = centerY - TILE_SIZE / 2 - iconSize - 6 + bounce

    ctx.save()
    if (this.repairIcon) {
      ctx.globalAlpha = 0.9
      ctx.drawImage(this.repairIcon, iconX, iconY, iconSize, iconSize)
    } else {
      ctx.fillStyle = 'rgba(255, 215, 0, 0.85)'
      ctx.strokeStyle = 'rgba(255, 165, 0, 0.9)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(centerX, iconY + iconSize / 2, iconSize / 2, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
  }

  renderLevelStars(ctx, unit, scrollOffset) {
    if (!unit.level || unit.level <= 0) {
      return
    }

    if (unit.type !== 'harvester') {
      initializeUnitLeveling(unit)
    }

    const altitudeLift = unit.type === 'rescueHelicopter' ? getRescueHelicopterVisual(unit, getSimulationTime(gameState)).altitudeLift : isQuadcopterType(unit.type) ? getAircraftAltitudeLift(unit) : ((unit.type === 'apache' || unit.type === 'f22Raptor' || unit.type === 'f35' || unit.type === 'c5Galaxy') && unit.altitude) ? unit.altitude * 0.4 : 0
    const centerX = unit.x + TILE_SIZE / 2 - scrollOffset.x
    const centerY = unit.y + TILE_SIZE / 2 - scrollOffset.y - altitudeLift
    const hudBounds = this.getSelectedHudBounds(centerX, centerY, unit)

    // Position stars directly over the health bar with slight overlap
    const starY = this.isLegacySelectionHud()
      ? unit.y - 20 - scrollOffset.y
      : this.isDonutSelectionHud()
        ? hudBounds.top - 12
        : hudBounds.top - 3
    drawLevelStars(ctx, centerX + (this.isDonutSelectionHud() ? 2 : 0), starY, unit.level)
  }

  renderUnitShadow(ctx, unit, scrollOffset) {
    if (!UNIT_SHADOWS_ENABLED) return
    const offset = getQuadcopterDisplayOffset(unit)
    const centerX = offset.x + unit.x + TILE_SIZE / 2 - scrollOffset.x
    const centerY = offset.y + unit.y + TILE_SIZE / 2 - scrollOffset.y
    if (!usesUnitGroundShadow(unit)) {
      renderNavalUnitShadow(ctx, unit, centerX, centerY)
      return
    }

    let drawMask = this.shadowMaskDrawers.get(unit.type)
    if (!drawMask) {
      const maskUnit = { ...unit, selected: false, showSelection: false }
      drawMask = (maskCtx, maskX, maskY) => this.renderUnitBody(maskCtx, maskUnit, maskX, maskY)
      this.shadowMaskDrawers.set(unit.type, drawMask)
    }
    drawCachedUnitShadow(ctx, unit.type, centerX, centerY, TILE_SIZE, drawMask, getCurrentUnitShadowSettings)
  }

  renderUnitBase(ctx, unit, scrollOffset, viewportWidth, viewportHeight, alreadyVisible = false) {
    if (!alreadyVisible && !this.shouldRenderUnit(unit, scrollOffset, viewportWidth, viewportHeight)) return

    const parallax = gyroSettings.air && unit.altitude > 0
    const offset = getQuadcopterDisplayOffset(unit)
    const centerX = offset.x + (parallax ? tiltOffset.x : 0) + unit.x + TILE_SIZE / 2 - scrollOffset.x
    let centerY = offset.y + (parallax ? tiltOffset.y : 0) + unit.y + TILE_SIZE / 2 - scrollOffset.y
    if (unit.c5Drop) centerY -= (unit.altitude || 0) * 0.4

    this.renderElevationBonus(ctx, unit, centerX, centerY)

    // Check if this is a tank type and if image rendering is enabled
    const isTank = ['tank_v1', 'tank-v2', 'tank-v3', 'tank_v2', 'tank_v3', 'lightTank'].includes(unit.type)
    const useTankImage = gameState.useTankImages && isTank && areTankImagesLoaded(unit.type)

    if (unit.type === 'harvester' && isHarvesterImageLoaded()) {
      const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
      const ok = renderHarvesterWithImage(ctx, unit, centerX, centerY)
      if (pitched) ctx.restore()
      if (ok) {
        this.renderUtilityServiceRange(ctx, unit, centerX, centerY)
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (unit.type === 'rocketTank' && isRocketTankImageLoaded()) {
      const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
      const ok = renderRocketTankWithImage(ctx, unit, centerX, centerY)
      if (pitched) ctx.restore()
      if (ok) {
        this.renderUtilityServiceRange(ctx, unit, centerX, centerY)
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (unit.type === 'recoveryTank' && isRecoveryTankImageLoaded()) {
      const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
      const ok = renderRecoveryTankWithImage(ctx, unit, centerX, centerY)
      if (pitched) ctx.restore()
      if (ok) {
        this.renderUtilityServiceRange(ctx, unit, centerX, centerY)
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (unit.type === 'ambulance' && isAmbulanceImageLoaded()) {
      const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
      const ok = renderAmbulanceWithImage(ctx, unit, centerX, centerY)
      if (pitched) ctx.restore()
      if (ok) {
        this.renderUtilityServiceRange(ctx, unit, centerX, centerY)
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (unit.type === 'flareTank') {
      this.renderUnitBody(ctx, unit, centerX, centerY)
      this.renderSelection(ctx, unit, centerX, centerY)
      return
    }

    if (unit.type === 'fireEngine') {
      const sprite = getPreparedSprite('unit:fireEngine:base')
      if (sprite) {
        ctx.save()
        const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
        ctx.translate(centerX, centerY)
        ctx.rotate(unit.direction - Math.PI / 2)
        drawPreparedSpriteCentered(ctx, sprite, 0, 0)
        if (pitched) ctx.restore()
        ctx.restore()
        this.renderSelection(ctx, unit, centerX, centerY)
        return
      }
    }
    if (unit.type === 'tankerTruck' && isTankerTruckImageLoaded()) {
      const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
      const ok = renderTankerTruckWithImage(ctx, unit, centerX, centerY)
      if (pitched) ctx.restore()
      if (ok) {
        this.renderUtilityServiceRange(ctx, unit, centerX, centerY)
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (unit.type === 'ammunitionTruck' && isAmmunitionTruckImageLoaded()) {
      const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
      const ok = renderAmmunitionTruckWithImage(ctx, unit, centerX, centerY)
      if (pitched) ctx.restore()
      if (ok) {
        this.renderUtilityServiceRange(ctx, unit, centerX, centerY)
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (unit.type === 'mineLayer' && isMineLayerImageLoaded()) {
      const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
      const ok = renderMineLayerWithImage(ctx, unit, centerX, centerY)
      if (pitched) ctx.restore()
      if (ok) {
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (unit.type === 'mineSweeper' && isMineSweeperImageLoaded()) {
      const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
      const ok = renderMineSweeperWithImage(ctx, unit, centerX, centerY)
      if (pitched) ctx.restore()
      if (ok) {
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (unit.type === 'supplyShip' && isSupplyShipImageLoaded()) {
      const ok = renderSupplyShipWithImage(ctx, unit, centerX, centerY)
      if (ok) {
        this.renderUtilityServiceRange(ctx, unit, centerX, centerY)
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (['hovercraft', 'vehicleFerry', 'aircraftCarrier', 'navalMineLayer', 'battleship', 'submarine'].includes(unit.type)) {
      const ok = renderNavalFleetUnit(ctx, unit, centerX, centerY, gameState.humanPlayer)
      if (ok) {
        if (unit.type === 'battleship' || unit.type === 'submarine') {
          this.renderNavalWeaponRange(ctx, unit, centerX, centerY)
        }
        if (unit.type !== 'battleship' || !unit.selectedTurret) {
          this.renderSelection(ctx, unit, centerX, centerY)
        }
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (unit.type === 'destroyer' && isDestroyerImageLoaded()) {
      const ok = renderDestroyerWithImage(ctx, unit, centerX, centerY)
      if (ok) {
        this.renderNavalWeaponRange(ctx, unit, centerX, centerY)
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (useTankImage) {
      // Try to render with images
      const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
      const imageRenderSuccess = renderTankWithImages(ctx, unit, centerX, centerY)
      if (pitched) ctx.restore()

      if (imageRenderSuccess) {
        // Image rendering successful, still render other components
        this.renderUtilityServiceRange(ctx, unit, centerX, centerY)
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
      // If image rendering failed, fall through to original rendering
    }

    if (unit.type === 'howitzer' && isHowitzerImageLoaded()) {
      const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
      const ok = renderHowitzerWithImage(ctx, unit, centerX, centerY)
      if (pitched) ctx.restore()
      if (ok) {
        this.renderUtilityServiceRange(ctx, unit, centerX, centerY)
        this.renderSelection(ctx, unit, centerX, centerY)
        this.renderAlertMode(ctx, unit, centerX, centerY)
        return
      }
    }

    if (isQuadcopterType(unit.type)) {
      this.renderScoutQuadcopter(ctx, unit, centerX, centerY)
      return
    }

    if (unit.type === 'rescueHelicopter') { this.renderRescueHelicopter(ctx, unit, centerX, centerY); return }

    // Handle Apache helicopter (always uses image rendering when available)
    if (unit.type === 'apache') {
      const ok = renderApacheWithImage(ctx, unit, centerX, centerY)
      if (ok) {
        // For Apache, adjust selection position to account for altitude lift
        const altitudeLift = (unit.altitude || 0) * 0.4
        const adjustedCenterY = centerY - altitudeLift
        this.renderUtilityServiceRange(ctx, unit, centerX, adjustedCenterY)
        this.renderSelection(ctx, unit, centerX, adjustedCenterY)
        this.renderAlertMode(ctx, unit, centerX, adjustedCenterY)
        return
      }
    }

    // Handle F22 Raptor (always uses image rendering when available)
    if (unit.type === 'f22Raptor') {
      const ok = renderF22WithImage(ctx, unit, centerX, centerY)
      if (ok) {
        const altitudeLift = (unit.altitude || 0) * 0.4
        const adjustedCenterY = centerY - altitudeLift
        this.renderUtilityServiceRange(ctx, unit, centerX, adjustedCenterY)
        this.renderSelection(ctx, unit, centerX, adjustedCenterY)
        this.renderAlertMode(ctx, unit, centerX, adjustedCenterY)
        return
      }
    }

    if (unit.type === 'c5Galaxy') {
      const rendered = renderC5GalaxyWithImage(ctx, unit, centerX, centerY)
      if (rendered) {
        const adjustedCenterY = centerY - (unit.altitude || 0) * 0.4
        this.renderSelection(ctx, unit, centerX, adjustedCenterY)
        return
      }
    }

    if (unit.type === 'f35') {
      const ok = renderF35WithImage(ctx, unit, centerX, centerY)
      if (ok) {
        const altitudeLift = (unit.altitude || 0) * 0.4
        const adjustedCenterY = centerY - altitudeLift
        this.renderUtilityServiceRange(ctx, unit, centerX, adjustedCenterY)
        this.renderSelection(ctx, unit, centerX, adjustedCenterY)
        this.renderAlertMode(ctx, unit, centerX, adjustedCenterY)
        return
      }
    }

    // Original rendering method (for non-tanks or when image rendering is disabled/failed)
    const pitched = pitchSprite(ctx, gameState.mapGrid, unit, centerX, centerY)
    this.renderUnitBody(ctx, unit, centerX, centerY)
    if (pitched) ctx.restore()
    this.renderUtilityServiceRange(ctx, unit, centerX, centerY)
    this.renderSelection(ctx, unit, centerX, centerY)
    this.renderAlertMode(ctx, unit, centerX, centerY)
    this.renderTurret(ctx, unit, centerX, centerY)
  }

  renderUnitOverlay(ctx, unit, scrollOffset, viewportWidth, viewportHeight, alreadyVisible = false, entityIndex = null) {
    if (!alreadyVisible && !this.shouldRenderUnit(unit, scrollOffset, viewportWidth, viewportHeight)) return

    if (isQuadcopterType(unit.type)) {
      const offset = getQuadcopterDisplayOffset(unit)
      const parallax = gyroSettings.air && unit.altitude > 0
      scrollOffset = { x: scrollOffset.x - offset.x - (parallax ? tiltOffset.x : 0),
        y: scrollOffset.y - offset.y - (parallax ? tiltOffset.y : 0) }
    }
    const centerX = unit.x + TILE_SIZE / 2 - scrollOffset.x
    const centerY = unit.y + TILE_SIZE / 2 - scrollOffset.y

    // IMP-2811b3ab24b940bbadbb394a85d000c4: unit map bars share the same selection gate, regardless of type or health.
    // City-overhang hit testing and selection redraw are retained without forcing bars.
    if (unit.selected) {
      if (isCityOccludedAtTile(gameState.mapGrid, Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE), Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE))) {
        this.renderSelection(ctx, unit, centerX, centerY)
      }
      this.renderHealthBar(ctx, unit, scrollOffset)
      if (DETAILED_SELECTION_HUD_ENABLED) {
        this.renderGasBar(ctx, unit, scrollOffset)
        this.renderAmmunitionBar(ctx, unit, scrollOffset)
        this.renderCrewStatus(ctx, unit, scrollOffset)
      }
      const retrofitProgress = unit.crewlessRetrofit?.progressMs
      if (retrofitProgress > 0) {
        ctx.save()
        ctx.fillStyle = '#162033'
        ctx.fillRect(centerX - TILE_SIZE / 2, centerY + TILE_SIZE / 2 + 5, TILE_SIZE, 4)
        ctx.fillStyle = '#7ddbff'
        ctx.fillRect(centerX - TILE_SIZE / 2, centerY + TILE_SIZE / 2 + 5,
          TILE_SIZE * Math.min(1, retrofitProgress / RETROFIT_DURATION_MS), 4)
        ctx.restore()
      }
      this.renderLevelStars(ctx, unit, scrollOffset)
      this.renderHarvesterProgress(ctx, unit, scrollOffset)
    } else {
      this.renderLevelStars(ctx, unit, scrollOffset)
    }
    this.renderQueueNumber(ctx, unit, scrollOffset)
    this.renderGroupNumber(ctx, unit, scrollOffset)
    this.renderPolicyActiveIcon(ctx, unit, scrollOffset)
    this.renderAttackTargetIndicator(ctx, unit, centerX, centerY, entityIndex)
    this.renderUtilityServiceIndicator(ctx, unit, centerX, centerY, entityIndex)
    this.renderWorkshopRepairIndicator(ctx, unit, centerX, centerY)
    if (unit.selected) this.renderRecoveryProgressBar(ctx, unit, scrollOffset)
  }

  collectVisibleUnits(ctx, units, scrollOffset, output = []) {
    output.length = 0
    const { width: viewportWidth, height: viewportHeight } = getCanvasLogicalSize(ctx.canvas)
    for (const unit of units || []) {
      if (this.shouldRenderUnit(unit, scrollOffset, viewportWidth, viewportHeight)) output.push(unit)
    }
    return output
  }

  renderC5Canopies(ctx, units, scrollOffset) {
    for (const unit of units) {
      if (!unit.c5Drop) continue
      const centerX = unit.x + TILE_SIZE / 2 - scrollOffset.x
      const centerY = unit.y + TILE_SIZE / 2 - scrollOffset.y - (unit.altitude || 0) * 0.4
      renderC5Airdrop(ctx, unit, centerX, centerY)
    }
  }

  renderBases(ctx, units, scrollOffset, alreadyVisible = false) {
    const { width: viewportWidth, height: viewportHeight } = getCanvasLogicalSize(ctx.canvas)
    units.forEach(unit => {
      const clipped = unit.isNaval && clipShip(ctx, gameState.mapGrid, unit, scrollOffset)
      this.renderUnitBase(ctx, unit, scrollOffset, viewportWidth, viewportHeight, alreadyVisible)
      if (clipped) ctx.restore()
    })
  }

  renderOverlays(ctx, units, scrollOffset, entityIndex = null, connectionUnits = units, alreadyVisible = false) {
    for (const unit of connectionUnits) {
      this.renderTowCable(ctx, unit, scrollOffset)
      this.renderFuelHose(ctx, unit, entityIndex, scrollOffset)
      this.renderAmmoHose(ctx, unit, entityIndex, scrollOffset)
    }

    const { width: viewportWidth, height: viewportHeight } = getCanvasLogicalSize(ctx.canvas)
    units.forEach(unit => {
      this.renderUnitOverlay(ctx, unit, scrollOffset, viewportWidth, viewportHeight, alreadyVisible, entityIndex)
      this.renderApacheRemoteReticle(ctx, unit, scrollOffset)
    })
    if (DETAILED_SELECTION_HUD_ENABLED) this.renderHudHoverTooltip(ctx, units, scrollOffset, entityIndex)
  }

  renderApacheRemoteReticle(ctx, unit, scrollOffset) {
    // Handle both Apache and Rocket Tank reticles
    if (!unit || (unit.type !== 'apache' && unit.type !== 'rocketTank')) {
      return
    }

    if (!unit.remoteReticleVisible || !unit.remoteRocketTarget) {
      return
    }

    const target = unit.remoteRocketTarget
    if (typeof target.x !== 'number' || typeof target.y !== 'number') {
      return
    }

    const screenX = target.x - scrollOffset.x
    const screenY = target.y - scrollOffset.y
    const size = 10

    ctx.save()
    ctx.strokeStyle = '#ff3b30'
    ctx.lineWidth = 2

    // For rocket tanks, rotate crosshair with unit direction
    if (unit.type === 'rocketTank') {
      ctx.translate(screenX, screenY)
      const direction = unit.turretDirection !== undefined ? unit.turretDirection : (unit.movement?.rotation || unit.direction || 0)
      ctx.rotate(direction)
      ctx.translate(-screenX, -screenY)
    }

    ctx.beginPath()
    ctx.moveTo(screenX - size, screenY)
    ctx.lineTo(screenX + size, screenY)
    ctx.moveTo(screenX, screenY - size)
    ctx.lineTo(screenX, screenY + size)
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(screenX, screenY, size * 0.6, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  renderFuelHose(ctx, unit, entityIndex, scrollOffset) {
    if (!unit || unit.type !== 'tankerTruck' || !unit.refuelTarget) {
      return
    }

    const targetInfo = unit.refuelTarget
    const target = (targetInfo && targetInfo.id !== undefined)
      ? entityIndex?.get(`unit:${targetInfo.id}`) || targetInfo
      : targetInfo

    if (!target || target.health <= 0) {
      return
    }

    if (typeof target.tileX !== 'number' || typeof target.tileY !== 'number') {
      return
    }

    const dx = Math.abs(target.tileX - unit.tileX)
    const dy = Math.abs(target.tileY - unit.tileY)

    if (dx > 1 || dy > 1) {
      return
    }

    if ((unit.movement && unit.movement.isMoving) || (target.movement && target.movement.isMoving)) {
      return
    }

    const startX = unit.x + TILE_SIZE / 2 - scrollOffset.x
    const startY = unit.y + TILE_SIZE / 2 - scrollOffset.y
    const targetX = (typeof target.x === 'number') ? target.x : target.tileX * TILE_SIZE
    const targetY = (typeof target.y === 'number') ? target.y : target.tileY * TILE_SIZE
    const endX = targetX + TILE_SIZE / 2 - scrollOffset.x
    const endY = targetY + TILE_SIZE / 2 - scrollOffset.y

    ctx.save()
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(startX, startY)
    ctx.lineTo(endX, endY)
    ctx.stroke()
    ctx.restore()
  }

  renderAmmoHose(ctx, unit, entityIndex, scrollOffset) {
    if (!unit || unit.type !== 'ammunitionTruck' || !unit.ammoResupplyTarget) {
      return
    }

    const targetInfo = unit.ammoResupplyTarget
    const target = (targetInfo && targetInfo.id !== undefined)
      ? entityIndex?.get(`unit:${targetInfo.id}`) || targetInfo
      : targetInfo

    if (!target || (target.health !== undefined && target.health <= 0)) {
      return
    }

    if (typeof target.tileX !== 'number' || typeof target.tileY !== 'number') {
      return
    }

    const dx = Math.abs(target.tileX - unit.tileX)
    const dy = Math.abs(target.tileY - unit.tileY)

    if (dx > 1 || dy > 1) {
      return
    }

    if ((unit.movement && unit.movement.isMoving) || (target.movement && target.movement.isMoving)) {
      return
    }

    const startX = unit.x + TILE_SIZE / 2 - scrollOffset.x
    const startY = unit.y + TILE_SIZE / 2 - scrollOffset.y
    const targetX = (typeof target.x === 'number') ? target.x : target.tileX * TILE_SIZE
    const targetY = (typeof target.y === 'number') ? target.y : target.tileY * TILE_SIZE
    const endX = targetX + TILE_SIZE / 2 - scrollOffset.x
    const endY = targetY + TILE_SIZE / 2 - scrollOffset.y

    ctx.save()
    ctx.strokeStyle = '#8B4513' // Brown color for ammo hose
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(startX, startY)
    ctx.lineTo(endX, endY)
    ctx.stroke()
    ctx.restore()
  }

  renderTowCable(ctx, unit, scrollOffset) {
    if (!unit || !unit.towedWreck) return
    const wreck = unit.towedWreck
    const startX = unit.x + TILE_SIZE / 2 - scrollOffset.x
    const startY = unit.y + TILE_SIZE / 2 - scrollOffset.y
    const endX = wreck.x + TILE_SIZE / 2 - scrollOffset.x
    const endY = wreck.y + TILE_SIZE / 2 - scrollOffset.y

    drawTowStrap(ctx, startX, startY, endX, endY, TILE_SIZE)
  }

  renderRecoveryProgressBar(ctx, unit, scrollOffset) {
    if (!unit?.selected || !unit.recoveryTask || (unit.recoveryTask.state !== 'repairing' && unit.recoveryTask.state !== 'recycling')) {
      return
    }

    const progress = Math.max(0, Math.min(1, unit.recoveryProgress || 0))
    const barWidth = TILE_SIZE
    const barHeight = 4
    const x = unit.x - scrollOffset.x
    const y = unit.y - scrollOffset.y - 6

    ctx.save()
    drawStatusBar(ctx, x, y, barWidth, barHeight, progress, '#4BA6FF', 'horizontal')
    ctx.restore()
  }

  shouldRenderUnit(unit, scrollOffset, viewportWidth, viewportHeight) {
    if (!unit) return false
    if (unit.embarkedOnId) return false
    const isFriendlySubmarine = unit.owner === gameState.humanPlayer || (gameState.humanPlayer === 'player1' && unit.owner === 'player')
    if (unit.type === 'submarine' && unit.depthState === 'submerged' && !isFriendlySubmarine) return false

    const pendingDestructionFreeze = this.isPendingDestructionFreeze(unit)

    if (unit.health <= 0 && !pendingDestructionFreeze) return false

    // View frustum culling - skip units outside the visible viewport
    // This is the first check as it's the cheapest and most frequently eliminates entities
    if (scrollOffset && viewportWidth && viewportHeight) {
      const screenX = unit.x - scrollOffset.x
      const screenY = unit.y - scrollOffset.y
      const margin = VIEW_FRUSTUM_MARGIN

      if (
        screenX + TILE_SIZE < -margin ||
        screenY + TILE_SIZE < -margin ||
        screenX > viewportWidth + margin ||
        screenY > viewportHeight + margin
      ) {
        return false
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
      unit.owner === gameState.humanPlayer ||
      unit.owner === 'player' ||
      (gameState.humanPlayer === 'player1' && unit.owner === 'player1')
    ) {
      return true
    }

    const tileX = Math.floor((unit.x + TILE_SIZE / 2) / TILE_SIZE)
    const tileY = Math.floor((unit.y + TILE_SIZE / 2) / TILE_SIZE)

    if (
      tileY < 0 ||
      tileY >= visibilityMap.length ||
      tileX < 0 ||
      tileX >= (visibilityMap[tileY]?.length || 0)
    ) {
      return false
    }

    const visibility = visibilityMap[tileY]?.[tileX]
    return Boolean(visibility && visibility.visible)
  }

  isPendingDestructionFreeze(unit) {
    return Boolean(
      unit &&
      unit.health <= 0 &&
      Number.isFinite(unit.destructionQueuedAt) &&
      unit.destructionExplosionSpawned !== true
    )
  }

  renderRocketTubes(ctx, unit, centerX, centerY, now) {
    // Draw 3 static rocket tubes on top of the tank
    ctx.save()
    ctx.translate(centerX, centerY)
    ctx.rotate(unit.direction) // Use body direction instead of turret direction

    // Calculate recoil offset for rocket tubes
    let recoilOffset = 0
    if (unit.recoilStartTime && now - unit.recoilStartTime <= RECOIL_DURATION) {
      const progress = (now - unit.recoilStartTime) / RECOIL_DURATION
      const easedProgress = 1 - Math.pow(1 - progress, 3)
      recoilOffset = RECOIL_DISTANCE * 0.5 * (1 - easedProgress) // Smaller recoil for rockets
    }

    // Apply recoil offset
    ctx.translate(-recoilOffset, 0)

    // Draw 3 rocket tubes in a row
    const tubeWidth = 3
    const tubeLength = TILE_SIZE * 0.4
    const tubeSpacing = 6

    for (let i = 0; i < 3; i++) {
      const tubeY = (i - 1) * tubeSpacing // Center tube at 0, others at +/- spacing

      ctx.fillStyle = '#444'
      ctx.fillRect(0, tubeY - tubeWidth / 2, tubeLength, tubeWidth)

      // Add tube caps
      ctx.fillStyle = '#222'
      ctx.fillRect(tubeLength - 2, tubeY - tubeWidth / 2, 2, tubeWidth)
    }

    // Render muzzle flash for rocket tubes
    if (unit.muzzleFlashStartTime && now - unit.muzzleFlashStartTime <= MUZZLE_FLASH_DURATION) {
      const flashProgress = (now - unit.muzzleFlashStartTime) / MUZZLE_FLASH_DURATION
      const flashAlpha = 1 - flashProgress
      const flashSize = MUZZLE_FLASH_SIZE * 0.8 * (1 - flashProgress * 0.5)

      ctx.save()
      ctx.globalAlpha = flashAlpha

      // Create muzzle flash for each tube
      for (let i = 0; i < 3; i++) {
        const tubeY = (i - 1) * tubeSpacing

        const gradient = ctx.createRadialGradient(tubeLength, tubeY, 0, tubeLength, tubeY, flashSize)
        gradient.addColorStop(0, '#FFF')
        gradient.addColorStop(0.3, '#FF0')
        gradient.addColorStop(0.7, '#FF4500')
        gradient.addColorStop(1, 'rgba(255, 69, 0, 0)')

        ctx.fillStyle = gradient
        ctx.beginPath()
        ctx.arc(tubeLength, tubeY, flashSize, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }

    ctx.restore()
  }
}
