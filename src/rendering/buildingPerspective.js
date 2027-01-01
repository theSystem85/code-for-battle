import { hasWallPedestal } from '../game/wallStructureVariant.js'

// Reviewed source-pixel ground landmarks, shared by intact and damaged art.
// Rear is the projected back corner (often inferred behind a roof). Keep
// the midpoint of the ground, not the midpoint of the bitmap, on the tile.
// Crop only fully transparent margins shared by both states. Keep a one
// pixel gutter for the offline filter. Source fallbacks use the full box.
export const BUILDING_SIDE_MARGIN = 6
// The mounted artwork is registered above the original tile; the front
// pedestal face and connected wall remain at their unshifted baseline.
export const WALL_PEDESTAL_ART_LIFT = 18

function ground(size, left, right, rear, front, bounds = [0, 0, size, size], anchor = null, marginWidth = 96) {
  const originalSpan = right - left
  const [x, y, endX, endY] = bounds
  const crop = { left: x, top: y, width: endX - x, height: endY - y }
  const mid = (rear + front) / 2
  // Preserve the registered landmark in both axes; otherwise center the
  // full prepared artwork horizontally and keep the calibrated ground centre.
  const oldX = anchor ? anchor[0] / size - anchor[0] / originalSpan : -left / originalSpan
  const oldY = anchor ? anchor[1] / size - anchor[1] / originalSpan - 0.5 : -mid / originalSpan
  let sourceScale = 1 / originalSpan
  let offsetX = oldX
  let offsetY = oldY
  if (marginWidth) {
    const inset = BUILDING_SIDE_MARGIN / marginWidth
    const horizontalAnchor = anchor ? anchor[0] : (x + endX) / 2
    const horizontalWorldAnchor = anchor ? anchor[0] / size : 0.5
    const leftScale = horizontalAnchor > x ? (horizontalWorldAnchor - inset) / (horizontalAnchor - x) : Infinity
    const rightScale = endX > horizontalAnchor ? (1 - inset - horizontalWorldAnchor) / (endX - horizontalAnchor) : Infinity
    sourceScale = Math.min(sourceScale, leftScale, rightScale)
    offsetX = horizontalWorldAnchor - horizontalAnchor * sourceScale
    offsetY = anchor ? anchor[1] / size - anchor[1] * sourceScale - 0.5 : -mid * sourceScale
  }
  return Object.freeze({
    left, right, rear, front, crop, sourceSize: size, sourceScale,
    marginWidth,
    anchor: anchor ? Object.freeze(anchor) : null,
    width: size * sourceScale, height: size * sourceScale, x: offsetX, y: offsetY,
    prepared: Object.freeze({
      width: crop.width * sourceScale, height: crop.height * sourceScale,
      x: offsetX + x * sourceScale, y: offsetY + y * sourceScale
    })
  })
}

// The optional source anchors preserve prior visual pad/door/center registration;
// smoke uses the same source projection in a presentation-only coordinate cache.
export const buildingPerspective = Object.freeze({
  aiCenter: ground(192, 7, 185, 76, 185, [5, 6, 187, 187]),
  ammunitionFactory: ground(192, 11, 184, 74, 175),
  sulfurSilo: ground(192, 11, 184, 74, 175),
  ammunitionDepot: ground(192, 11, 184, 74, 175),
  civilianReceiverStation: ground(192, 12, 180, 12, 182, [9, 9, 183, 186]),
  commandCenter: ground(384, 0, 384, 139, 378),
  constructionYard: ground(192, 18, 175, 82, 175, [6, 10, 192, 178]),
  droneFactory: ground(192, 7, 186, 61, 168, [5, 20, 187, 172], [96, 96]),
  fireDepartment: ground(384, 4, 380, 106, 334, [3, 48, 381, 335]),
  gasStation: ground(192, 0, 192, 20, 192),
  helipad: ground(128, 0, 112, 46, 128, [0, 0, 113, 128], [50, 88], 64),
  hospital: ground(192, 2, 186, 38, 190, undefined, [55, 43]),
  planeFactory: ground(192, 6, 186, 59, 169, [4, 22, 188, 189], [56.5, 96.5]),
  powerPlant: ground(192, 13, 164, 54, 145),
  oreRefinery: ground(192, 32, 162, 85, 170),
  radarStation: ground(192, 45, 153, 117, 177, [34, 1, 172, 184], null, 64),
  // Leave the launch sequence atlas registration exactly as authored.
  rocketLaunchBase: ground(192, 44, 148, 123, 185, [41, 5, 152, 187], null, 0),
  // Dock/service artwork has multi-point registration; do not resize it.
  shipyard: ground(256, 0, 243, 61, 219, [0, 31, 250, 225], [128, 128], 0),
  spaceshipFactory: ground(192, 21, 171, 99, 185, [17, 5, 175, 187]),
  technologyResearchCenter: ground(192, 19, 179, 69, 162, [16, 7, 183, 165]),
  vehicleFactory: ground(192, 24, 175, 62, 146, undefined, [78.5, 115]),
  // The same source projection is used for the real lift and entry route.
  vehicleWorkshop: ground(192, 5, 187, 51, 174, [2, 17, 190, 176], [96, 96], 0)
})

// Convert an authored SOURCE point to its local map-art coordinates. This
// function knows nothing about simulation positions, placement or collision.
export function projectBuildingSourcePoint(type, width, height, sourceX, sourceY) {
  const layout = buildingPerspective[type]
  if (!layout) return null
  const scale = width * layout.sourceScale
  return { x: width * layout.x + sourceX * scale, y: height / 2 + width * layout.y + sourceY * scale }
}

// Prepared and raw art share the exact same crop projection. Cache immutable
// local bounds once per ordinary building/size, not per frame or backing DPR.
const hudBoundsCache = new WeakMap()
export function buildingHudArtBounds(building, width, height, fallback = false) {
  const mounted = hasWallPedestal(building)
  const cached = hudBoundsCache.get(building)
  if (cached?.type === building.type && cached.width === width && cached.height === height && cached.fallback === fallback && cached.mounted === mounted) return cached.result
  const art = fallback ? null : buildingPerspective[building.type]?.prepared
  const result = mounted ? { x: 0, y: -WALL_PEDESTAL_ART_LIFT, width, height: height + WALL_PEDESTAL_ART_LIFT }
    : art ? { x: width * art.x, y: height / 2 + width * art.y, width: width * art.width, height: width * art.height }
      : { x: 0, y: 0, width, height }
  hudBoundsCache.set(building, { type: building.type, width, height, fallback, mounted, result })
  return result
}
