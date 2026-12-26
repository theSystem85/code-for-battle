// Reviewed source-pixel ground landmarks, shared by intact and damaged art.
// Rear is the projected back corner (often inferred behind a roof). Keep
// the midpoint of the ground, not the midpoint of the bitmap, on the tile.
// Crop only fully transparent margins shared by both states. Keep a one
// pixel gutter for the offline filter. Source fallbacks use the full box.
function ground(size, left, right, rear, front, bounds = [0, 0, size, size], anchor = null) {
  const span = right - left
  const [x, y, endX, endY] = bounds
  const crop = { left: x, top: y, width: endX - x, height: endY - y }
  const mid = (rear + front) / 2
  // An existing visual landmark may have to remain exactly on its old world
  // position (e.g. a painted landing circle or gate). For square footprints,
  // scale uniformly around that source point, rather than recentering it.
  const offsetX = anchor ? anchor[0] / size - anchor[0] / span : -left / span
  const offsetY = anchor ? anchor[1] / size - anchor[1] / span - 0.5 : -mid / span
  return Object.freeze({
    left, right, rear, front, crop, sourceSize: size,
    anchor: anchor ? Object.freeze(anchor) : null,
    width: size / span, height: size / span, x: offsetX, y: offsetY,
    prepared: Object.freeze({
      width: crop.width / span, height: crop.height / span,
      x: anchor ? offsetX + x / span : (x - left) / span,
      y: anchor ? offsetY + y / span : (y - mid) / span
    })
  })
}

// The optional source anchors preserve prior visual pad/door/center registration;
// smoke uses the same source projection in a presentation-only coordinate cache.
export const buildingPerspective = Object.freeze({
  aiCenter: ground(192, 7, 185, 76, 185, [5, 6, 187, 187]),
  ammunitionFactory: ground(192, 11, 184, 74, 175),
  civilianReceiverStation: ground(192, 12, 180, 12, 182, [9, 9, 183, 186]),
  commandCenter: ground(384, 0, 384, 139, 378),
  constructionYard: ground(192, 18, 175, 82, 175, [6, 10, 192, 178]),
  droneFactory: ground(192, 7, 186, 61, 168, [5, 20, 187, 172], [96, 96]),
  fireDepartment: ground(384, 4, 380, 106, 334, [3, 48, 381, 335]),
  gasStation: ground(192, 0, 192, 20, 192),
  helipad: ground(128, 0, 112, 46, 128, [0, 0, 113, 128], [50, 88]),
  hospital: ground(192, 2, 186, 38, 190, undefined, [55, 43]),
  planeFactory: ground(192, 6, 186, 59, 169, [4, 22, 188, 189], [56.5, 96.5]),
  powerPlant: ground(192, 13, 164, 54, 145),
  oreRefinery: ground(192, 32, 162, 85, 170),
  radarStation: ground(192, 45, 153, 117, 177, [34, 1, 172, 184]),
  rocketLaunchBase: ground(192, 44, 148, 123, 185, [41, 5, 152, 187]),
  shipyard: ground(256, 0, 243, 61, 219, [0, 31, 250, 225], [128, 128]),
  spaceshipFactory: ground(192, 21, 171, 99, 185, [17, 5, 175, 187]),
  technologyResearchCenter: ground(192, 19, 179, 69, 162, [16, 7, 183, 165]),
  vehicleFactory: ground(192, 24, 175, 62, 146, undefined, [78.5, 115]),
  vehicleWorkshop: ground(192, 5, 187, 51, 174, [2, 17, 190, 176], [96, 96])
})

// Convert an authored SOURCE point to its local map-art coordinates. This
// function knows nothing about simulation positions, placement or collision.
export function projectBuildingSourcePoint(type, width, height, sourceX, sourceY) {
  const layout = buildingPerspective[type]
  if (!layout) return null
  const scale = width / (layout.right - layout.left)
  return { x: width * layout.x + sourceX * scale, y: height / 2 + width * layout.y + sourceY * scale }
}
