import { TILE_SIZE } from '../config.js'
import { getAircraftAltitudeLift } from '../game/aircraftTargeting.js'
import { gyroSettings, tiltOffset } from '../input/gyroSettings.js'
import { isQuadcopterType } from '../production/aircraftProductionRules.js'

// A 16px sprite can reach almost 23px across when rotated. Leave room for
// all headings. These positions never enter the simulation or saved state.
export const QUADCOPTER_DISPLAY_GAP = 24
const NO_OFFSET = Object.freeze({ x: 0, y: 0 })
const isFlyingQuadcopter = unit => isQuadcopterType(unit.type) && unit.flightState !== 'grounded' &&
  unit.health > 0 && !unit.embarkedOnId && !unit.factoryExit

// A common rally uses an identical origin. Reuse its candidate index for a
// full group instead of retrying occupied slots for every drone each frame.
const slots = [[0, 0]]
let builtRings = 0

function slotAt(index) {
  while (slots.length <= index) {
    const ring = ++builtRings
    slots.push([ring, 0], [-ring, 0], [0, ring], [0, -ring])
    for (let i = 1; i < ring; i++) {
      slots.push([ring, i], [ring, -i], [-ring, i], [-ring, -i],
        [i, ring], [i, -ring], [-i, ring], [-i, -ring])
    }
    slots.push([ring, ring], [-ring, ring], [ring, -ring], [-ring, -ring])
  }
  return slots[index]
}

let offsets = new WeakMap()

export function getQuadcopterDisplayOffset(unit) {
  const offset = offsets.get(unit)
  return offset && isFlyingQuadcopter(unit) ? offset : NO_OFFSET
}

export function getQuadcopterDisplayCenter(unit) {
  const offset = getQuadcopterDisplayOffset(unit)
  const parallax = gyroSettings.air && unit.altitude > 0
  return {
    x: unit.x + TILE_SIZE / 2 + offset.x + (parallax ? tiltOffset.x : 0),
    y: unit.y + TILE_SIZE / 2 + offset.y + (parallax ? tiltOffset.y : 0) - getAircraftAltitudeLift(unit)
  }
}

export function prepareQuadcopterDisplaySpacing(...visibleLayers) {
  offsets = new WeakMap()
  const quads = []
  for (const layer of visibleLayers) {
    for (const unit of layer) if (isFlyingQuadcopter(unit)) quads.push(unit)
  }
  if (quads.length < 2) return
  quads.sort((a, b) => String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0)
  const cells = new Map()
  const nextAtOrigin = new Map()
  const step = QUADCOPTER_DISPLAY_GAP
  const gridKey = (x, y) => `${x},${y}`
  const squareGap = step * step

  for (const unit of quads) {
    const center = getQuadcopterDisplayCenter(unit)
    if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) continue
    const claim = (x, y) => {
      const col = Math.floor(x / step)
      const row = Math.floor(y / step)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const bucket = cells.get(gridKey(col + dx, row + dy))
          if (bucket?.some(other => (x - other.x) ** 2 + (y - other.y) ** 2 < squareGap)) return false
        }
      }
      const key = gridKey(col, row)
      const bucket = cells.get(key)
      if (bucket) bucket.push({ x, y })
      else cells.set(key, [{ x, y }])
      if (x !== center.x || y !== center.y) offsets.set(unit, { x: x - center.x, y: y - center.y })
      return true
    }

    const origin = gridKey(center.x, center.y)
    // Each occupied center can block at most nine points on this lattice.
    // Previously failed candidates never become available later in the frame.
    for (let index = nextAtOrigin.get(origin) ?? 0; index <= 9 * quads.length; index++) {
      const [x, y] = slotAt(index)
      if (claim(center.x + x * step, center.y + y * step)) {
        nextAtOrigin.set(origin, index + 1)
        break
      }
    }
  }
}
