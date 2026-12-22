// apacheImageRenderer.js - rendering for Apache helicopter unit
import apacheImageConfig from '../apacheImageConfig.json'
import { TILE_SIZE } from '../config.js'
import { angleDiff } from '../logic.js'
import {
  drawPreparedSpriteCentered,
  drawPreparedSpriteTopLeft,
  getPreparedSprite
} from './prepared/preparedSpritePipeline.js'

let bodyImage = null
let rotorImage = null
let bodyLoaded = false
let rotorLoaded = false
let loading = false

const BODY_TARGET_WIDTH = TILE_SIZE * 0.7 * 1.5 // 50% larger
const ROTOR_TARGET_WIDTH = TILE_SIZE * 1.5 * 0.85 // Decorative rotor art scale, matches prepared sprite — IMP-5742d55133e049ccbbbff8585195a0bd
const ROTOR_ANCHOR = apacheImageConfig.rotorAnchor
// Source-space mast coordinates become logical offsets once, outside the render loop.
const BODY_MAST_X = (apacheImageConfig.rotorMountPoint.x / apacheImageConfig.bodySourceSize - 0.5) * BODY_TARGET_WIDTH
const BODY_MAST_Y = (apacheImageConfig.rotorMountPoint.y / apacheImageConfig.bodySourceSize - 0.5) * BODY_TARGET_WIDTH
const SPRITE_CACHE = new Map()
const ROTATION_BUCKET_SIZE = 7.5
const ROTATION_BUCKET_COUNT = 48
const TILT_STATES = Object.freeze(['neutral', 'forward', 'backward', 'left', 'right'])
const PREPARED_BODY_IDS = Object.freeze(Array.from({ length: ROTATION_BUCKET_COUNT }, (_, index) => {
  const bucket = index * ROTATION_BUCKET_SIZE
  return Object.freeze(Object.fromEntries(
    TILT_STATES.map(tilt => [tilt, `aircraft:apache:body:${bucket}:${tilt}`])
  ))
}))
const PREPARED_ROTOR_ID = 'aircraft:apache:rotor'
const PREPARED_CRASH_BODY_ID = PREPARED_BODY_IDS[90 / ROTATION_BUCKET_SIZE].neutral

function ensureImagesLoaded(callback) {
  if (bodyLoaded && rotorLoaded) {
    if (callback) callback(true)
    return
  }

  if (loading) {
    return
  }

  loading = true
  bodyImage = new Image()
  rotorImage = new Image()

  let loadedCount = 0

  function handleLoaded(success) {
    if (success) {
      loadedCount += 1
    }
    if (loadedCount >= 2) {
      bodyLoaded = Boolean(bodyImage?.complete)
      rotorLoaded = Boolean(rotorImage?.complete)
      loading = false
      if (callback) callback(bodyLoaded && rotorLoaded)
    }
  }

  bodyImage.onload = () => handleLoaded(true)
  bodyImage.onerror = () => {
    console.error('Failed to load Apache body image')
    loading = false
    if (callback) callback(false)
  }
  rotorImage.onload = () => handleLoaded(true)
  rotorImage.onerror = () => {
    console.error('Failed to load Apache rotor image')
    loading = false
    if (callback) callback(false)
  }

  bodyImage.src = 'images/map/units/apache_body_map.webp'
  rotorImage.src = 'images/map/units/apache_rotor_map.webp'
}

export function preloadApacheImages(callback) {
  ensureImagesLoaded(callback)
}

export function isApacheImageLoaded() {
  return bodyLoaded && rotorLoaded && bodyImage?.complete && rotorImage?.complete
}

function getRotationBucket(angle) {
  const normalized = (angle % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2)
  const degrees = normalized * 180 / Math.PI
  return (Math.round(degrees / ROTATION_BUCKET_SIZE) % ROTATION_BUCKET_COUNT) * ROTATION_BUCKET_SIZE
}

function getTiltState(unit) {
  const movement = unit.movement || {}
  const speed = movement.currentSpeed || 0
  if (speed <= 0.01) return 'neutral'

  const velocityAngle = Math.atan2(movement.velocity?.y || 0, movement.velocity?.x || 0)
  const diff = angleDiff(velocityAngle, unit.direction)
  const normalizedSpeed = Math.min(1, speed / (unit.speed || 1))

  const forwardComponent = Math.cos(diff) * normalizedSpeed
  const lateralComponent = Math.sin(diff) * normalizedSpeed

  if (forwardComponent > 0.35) return 'forward'
  if (forwardComponent < -0.35) return 'backward'
  if (lateralComponent > 0.35) return 'right'
  if (lateralComponent < -0.35) return 'left'
  return 'neutral'
}

function getBodySprite(rotationBucket, tiltState) {
  const key = `${rotationBucket}:${tiltState}`
  if (SPRITE_CACHE.has(key)) {
    return SPRITE_CACHE.get(key)
  }

  const sourceWidth = bodyImage?.naturalWidth || bodyImage?.width || TILE_SIZE
  const sourceHeight = bodyImage?.naturalHeight || bodyImage?.height || TILE_SIZE
  const scale = BODY_TARGET_WIDTH / Math.max(sourceWidth, 1)
  const targetWidth = sourceWidth * scale
  const targetHeight = sourceHeight * scale

  const canvas = document.createElement('canvas')
  const maxDimension = TILE_SIZE * 1.5
  canvas.width = Math.ceil(maxDimension)
  canvas.height = Math.ceil(maxDimension)
  const ctx = canvas.getContext('2d')

  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((rotationBucket * Math.PI) / 180 - Math.PI / 2)

  let tiltX = 1
  let tiltY = 1
  let tiltOffsetY = 0
  switch (tiltState) {
    case 'forward':
      tiltY = 0.9
      tiltOffsetY = TILE_SIZE * 0.08
      break
    case 'backward':
      tiltY = 0.9
      tiltOffsetY = -TILE_SIZE * 0.08
      break
    case 'left':
      tiltX = 0.9
      break
    case 'right':
      tiltX = 0.9
      break
    default:
      break
  }

  ctx.scale(tiltX, tiltY)
  ctx.drawImage(
    bodyImage,
    -targetWidth / 2,
    -targetHeight / 2 + tiltOffsetY,
    targetWidth,
    targetHeight
  )

  SPRITE_CACHE.set(key, canvas)
  return canvas
}

function renderShadow(ctx, unit, centerX, centerY) {
  const shadow = unit.shadow || { offset: 0, scale: 1 }
  const baseRadius = TILE_SIZE * 0.35
  const offsetY = shadow.offset || 0
  const scale = shadow.scale || 1

  ctx.save()
  ctx.translate(centerX, centerY + offsetY)
  ctx.scale(scale, Math.max(0.5, scale * 0.7))
  const gradient = ctx.createRadialGradient(0, 0, baseRadius * 0.3, 0, 0, baseRadius)
  gradient.addColorStop(0, 'rgba(0,0,0,0.25)')
  gradient.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.ellipse(0, 0, baseRadius, baseRadius * 0.6, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function getPreparedBodySprite(rotationBucket, tiltState) {
  return getPreparedSprite(PREPARED_BODY_IDS[rotationBucket / ROTATION_BUCKET_SIZE][tiltState])
}

function renderBody(ctx, centerX, liftedY, preparedBody, rotationBucket, tiltState) {
  if (preparedBody) {
    drawPreparedSpriteCentered(ctx, preparedBody, centerX, liftedY)
  } else {
    const sprite = getBodySprite(rotationBucket, tiltState)
    const drawX = centerX - sprite.width / 2
    const drawY = liftedY - sprite.height / 2
    ctx.drawImage(sprite, drawX, drawY)
  }
}

function renderRotor(ctx, unit, centerX, centerY, preparedRotor, tiltState) {
  if (!preparedRotor && !isApacheImageLoaded()) return
  const altitudeLift = (unit.altitude || 0) * 0.4
  const sourceWidth = preparedRotor?.sourceWidth || rotorImage?.naturalWidth || rotorImage?.width || TILE_SIZE
  const sourceHeight = preparedRotor?.sourceHeight || rotorImage?.naturalHeight || rotorImage?.height || TILE_SIZE
  const scale = preparedRotor
    ? preparedRotor.logicalWidth / sourceWidth
    : ROTOR_TARGET_WIDTH / Math.max(sourceWidth, 1)
  const targetWidth = preparedRotor?.logicalWidth || sourceWidth * scale
  const targetHeight = preparedRotor?.logicalHeight || sourceHeight * scale
  const anchorX = preparedRotor?.anchors.rotor.x ?? ROTOR_ANCHOR.x * scale
  const anchorY = preparedRotor?.anchors.rotor.y ?? ROTOR_ANCHOR.y * scale

  ctx.save()
  ctx.translate(centerX, centerY - altitudeLift)
  ctx.rotate((unit.direction || 0) - Math.PI / 2)
  const tiltX = tiltState === 'left' || tiltState === 'right' ? 0.9 : 1
  const tiltY = tiltState === 'forward' || tiltState === 'backward' ? 0.9 : 1
  const tiltOffset = tiltState === 'forward' ? TILE_SIZE * 0.08
    : tiltState === 'backward' ? -TILE_SIZE * 0.08 : 0
  ctx.translate(BODY_MAST_X * tiltX, (BODY_MAST_Y + tiltOffset) * tiltY)
  ctx.rotate(unit.rotor?.angle || 0)
  if (preparedRotor) {
    drawPreparedSpriteTopLeft(ctx, preparedRotor, -anchorX, -anchorY)
  } else {
    ctx.drawImage(rotorImage, -anchorX, -anchorY, targetWidth, targetHeight)
  }
  ctx.restore()
}

export function renderApacheWithImage(ctx, unit, centerX, centerY) {
  const direction = unit.direction || 0
  const isCrashing = unit.health <= 0 && Number.isFinite(unit.destructionQueuedAt)
  // The 90° neutral atlas entry is the unrotated body. Rotate it continuously during the fall.
  const crashBody = isCrashing ? getPreparedSprite(PREPARED_CRASH_BODY_ID) : null
  const rotationBucket = crashBody ? 90 : getRotationBucket(direction)
  const tiltState = crashBody ? 'neutral' : getTiltState(unit)
  const preparedBody = crashBody || getPreparedBodySprite(rotationBucket, tiltState)
  const preparedRotor = getPreparedSprite(PREPARED_ROTOR_ID)
  if (!preparedBody && !isApacheImageLoaded()) {
    preloadApacheImages()
    return false
  }

  renderShadow(ctx, unit, centerX, centerY)
  const liftedY = centerY - (unit.altitude || 0) * 0.4
  if (crashBody) {
    ctx.save()
    ctx.translate(centerX, liftedY)
    ctx.rotate(direction - Math.PI / 2)
    renderBody(ctx, 0, 0, preparedBody, rotationBucket, tiltState)
    ctx.restore()
  } else {
    renderBody(ctx, centerX, liftedY, preparedBody, rotationBucket, tiltState)
  }
  renderRotor(ctx, unit, centerX, centerY, preparedRotor, tiltState)
  return true
}

export function getApacheRocketSpawnPoints(unit, centerX, centerY) {
  const preparedBody = getPreparedBodySprite(
    getRotationBucket(unit.direction || 0),
    getTiltState(unit)
  )
  if (!preparedBody && !isApacheImageLoaded()) {
    const offsetForward = TILE_SIZE * 0.4
    const offsetSide = TILE_SIZE * 0.25
    const cos = Math.cos(unit.direction || 0)
    const sin = Math.sin(unit.direction || 0)
    return {
      left: {
        x: centerX + cos * offsetForward - sin * offsetSide,
        y: centerY + sin * offsetForward + cos * offsetSide
      },
      right: {
        x: centerX + cos * offsetForward + sin * offsetSide,
        y: centerY + sin * offsetForward - cos * offsetSide
      }
    }
  }

  const bodyWidth = preparedBody?.sourceWidth || bodyImage?.naturalWidth || bodyImage?.width || TILE_SIZE
  const bodyHeight = preparedBody?.sourceHeight || bodyImage?.naturalHeight || bodyImage?.height || TILE_SIZE
  const scale = BODY_TARGET_WIDTH / Math.max(bodyWidth, 1)
  const hardpoints = apacheImageConfig.rocketHardpoints
  const coordinateScale = bodyWidth / apacheImageConfig.bodySourceSize
  const tiltState = getTiltState(unit)
  const tiltX = tiltState === 'left' || tiltState === 'right' ? 0.9 : 1
  const tiltY = tiltState === 'forward' || tiltState === 'backward' ? 0.9 : 1
  const tiltOffset = tiltState === 'forward' ? TILE_SIZE * 0.08
    : tiltState === 'backward' ? -TILE_SIZE * 0.08 : 0

  const results = {}
  const rotation = (unit.direction || 0) - Math.PI / 2
  Object.entries(hardpoints).forEach(([key, point]) => {
    const localX = (point.x * coordinateScale - bodyWidth / 2) * scale * tiltX
    const localY = ((point.y * coordinateScale - bodyHeight / 2) * scale + tiltOffset) * tiltY
    const rotatedX = localX * Math.cos(rotation) - localY * Math.sin(rotation)
    const rotatedY = localX * Math.sin(rotation) + localY * Math.cos(rotation)
    const altitudeLift = (unit.altitude || 0) * 0.4
    results[key] = {
      x: centerX + rotatedX,
      y: centerY + rotatedY - altitudeLift
    }
  })

  return results
}

