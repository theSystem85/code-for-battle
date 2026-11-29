// Quadratic edge acceleration keeps small pointer movements precise.
export function pointerScrollRate(relativePosition, deadZone, maxSpeed) {
  const edge = Math.max(0, Math.min(1, (Math.abs(relativePosition) - deadZone) / (1 - deadZone)))
  return Math.sign(relativePosition) * edge ** 2 * maxSpeed
}
