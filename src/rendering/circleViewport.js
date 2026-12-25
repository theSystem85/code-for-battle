// BUG-e820b6ba1d634342bdad4f1158c8c7cc
// Generic viewport culling for circular display overlays.
//
// Circular display overlays (neutral markers or ordinary service rings) must remain visible whenever their visual bounds intersect the
// visible viewport, even when the associated sprite center is offscreen. They
// are culled only once the circle itself lies outside the viewport.
//
// This module is the single generic geometry helper for that decision. It is
// pure screen-space arithmetic in canvas logical (CSS) pixels: O(1) per call,
// no allocation, no retained state, no scene or gameplay dependencies.
// Callers pass scroll-adjusted centers and the logical viewport size. An
// unknown or non-positive viewport, or invalid circle values, never culls.

/**
 * True while the bounds of a filled circle can intersect the viewport
 * rectangle (0, 0, viewportWidth, viewportHeight).
 *
 * Rejects only when the whole circle, expanded by `margin`, lies outside the
 * viewport. Use this for filled overlays (for example filled neutral markers): a circle
 * that merely contains part of the viewport still paints visible pixels.
 *
 * @param {number} centerX Circle center in canvas logical pixels.
 * @param {number} centerY Circle center in canvas logical pixels.
 * @param {number} radius Circle radius in canvas logical pixels.
 * @param {number} viewportWidth Logical viewport width in pixels.
 * @param {number} viewportHeight Logical viewport height in pixels.
 * @param {number} [margin] Extra radius, e.g. half a stroke width plus
 *   antialiasing. Defaults to 0.
 * @returns {boolean} True when the circle bounds intersect the viewport.
 */
export function circleDiscIntersectsViewport(centerX, centerY, radius, viewportWidth, viewportHeight, margin = 0) {
  if (!Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight) || !(viewportWidth > 0) || !(viewportHeight > 0)) return true
  if (!Number.isFinite(centerX) || !Number.isFinite(centerY) || !Number.isFinite(radius) || radius < 0 || !Number.isFinite(margin) || margin < 0) return true
  const reach = radius + margin
  // Nearest point of the viewport rectangle to the circle center; the circle
  // intersects the rectangle exactly when that point is within the reach.
  const nearestX = centerX < 0 ? 0 : (centerX > viewportWidth ? viewportWidth : centerX)
  const nearestY = centerY < 0 ? 0 : (centerY > viewportHeight ? viewportHeight : centerY)
  const dx = centerX - nearestX
  const dy = centerY - nearestY
  return dx * dx + dy * dy <= reach * reach
}

/**
 * True while a stroked ring at `radius` can place pixels inside the viewport
 * rectangle.
 *
 * Rejects when the ring lies wholly outside the viewport, and also when the
 * viewport lies wholly inside the ring, because the ring's pixels are then all
 * offscreen. `margin` is the stroke half-width plus antialiasing. Use this for
 * stroked display rings; filled overlays use circleDiscIntersectsViewport.
 *
 * @param {number} centerX Ring center in canvas logical pixels.
 * @param {number} centerY Ring center in canvas logical pixels.
 * @param {number} radius Ring radius in canvas logical pixels.
 * @param {number} viewportWidth Logical viewport width in pixels.
 * @param {number} viewportHeight Logical viewport height in pixels.
 * @param {number} [margin] Stroke half-width plus antialiasing. Defaults to 0.
 * @returns {boolean} True when the ring can paint visible pixels.
 */
export function circleRingIntersectsViewport(centerX, centerY, radius, viewportWidth, viewportHeight, margin = 0) {
  if (!circleDiscIntersectsViewport(centerX, centerY, radius, viewportWidth, viewportHeight, margin)) return false
  if (!Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight) || !(viewportWidth > 0) || !(viewportHeight > 0)) return true
  if (!Number.isFinite(centerX) || !Number.isFinite(centerY) || !Number.isFinite(radius) || radius < 0 || !Number.isFinite(margin) || margin < 0) return true
  const hole = radius - margin
  if (!(hole > 0)) return true
  // Farthest viewport corner from the ring center; when even that corner lies
  // inside the ring's hole, the whole viewport is ring-free and the ring is
  // entirely offscreen.
  const farX = centerX < viewportWidth / 2 ? viewportWidth : 0
  const farY = centerY < viewportHeight / 2 ? viewportHeight : 0
  const dx = centerX - farX
  const dy = centerY - farY
  return dx * dx + dy * dy >= hole * hole
}
