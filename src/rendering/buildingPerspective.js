// Reviewed source-pixel ground landmarks, shared by intact and damaged art.
// Rear is the projected back corner (often inferred behind a roof). Keep
// the midpoint of the ground, not the midpoint of the bitmap, on the tile.
// Crop only fully transparent margins shared by both states. Keep a one
// pixel gutter for the offline filter. Source fallbacks use the full box.
function ground(size, left, right, rear, front, bounds = [0, 0, size, size]) {
  const span = right - left
  const [x, y, endX, endY] = bounds
  const crop = { left: x, top: y, width: endX - x, height: endY - y }
  const mid = (rear + front) / 2
  return Object.freeze({
    left, right, rear, front, crop,
    width: size / span, height: size / span, x: -left / span, y: -mid / span,
    prepared: Object.freeze({
      width: crop.width / span, height: crop.height / span,
      x: (x - left) / span, y: (y - mid) / span
    })
  })
}

// Preserve existing exact sprite registration for facilities whose smoke, landing,
// service, spawn, exit-mask or pivots use original image-space coordinates.
export const buildingPerspective = Object.freeze({
  aiCenter: ground(192, 7, 185, 76, 185, [5, 6, 187, 187]),
  ammunitionFactory: ground(192, 11, 184, 74, 175),
  civilianReceiverStation: ground(192, 12, 180, 12, 182, [9, 9, 183, 186]),
  commandCenter: ground(384, 0, 384, 139, 378),
  constructionYard: ground(192, 18, 175, 82, 175, [6, 10, 192, 178]),
  gasStation: ground(192, 0, 192, 20, 192),
  radarStation: ground(192, 45, 153, 117, 177, [34, 1, 172, 184]),
  rocketLaunchBase: ground(192, 44, 148, 123, 185, [41, 5, 152, 187]),
  spaceshipFactory: ground(192, 21, 171, 99, 185, [17, 5, 175, 187]),
  technologyResearchCenter: ground(192, 19, 179, 69, 162, [16, 7, 183, 165])
})
