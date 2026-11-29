// Shared by drawing and alpha hit testing of independently rotating ship parts.
export const BATTLESHIP_TURRET_RENDER_SCALE = 0.7
export const BATTLESHIP_BARREL_LATERAL_OFFSET = 1.31
export const BATTLESHIP_BARREL_ROOT_Y = 4.5

export function getNavalHullRotation(unit) {
  return (unit.direction || unit.rotation || 0) - Math.PI / 2
}
