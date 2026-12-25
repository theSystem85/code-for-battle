// Presentation only: interpolate the existing game state and the generic removal delay.
// A bounded WeakMap keeps one object per visible helicopter, with no simulation mutation.

// IMP-64c22f17a8dc47d9b06e74eb64cee375: render-only enlargement of the map artwork. The unit
// renderer multiplies the body and the independent rotor draw scale by this constant together,
// so both grow around the shared pivot while pose.scale, altitudeLift, hit testing, collision,
// service, movement and combat logic stay untouched. Build button artwork is unaffected.
export const RESCUE_HELICOPTER_MAP_RENDER_SCALE = 1.32

const poses = new WeakMap()
const TRANSITION_MS = 260
const REMOVAL_VISUAL_MS = 2000
const FULL_TURN = Math.PI * 2
const HEADING_RADIANS_PER_MS = Math.PI / 500
const clamp = number => Math.max(0, Math.min(1, number))

export function getRescueHelicopterVisual(unit, now) {
  const heading = Number.isFinite(unit.direction) ? unit.direction : 0
  const target = unit.flightState === 'grounded' ? 0 : 1
  let pose = poses.get(unit)
  if (!pose) {
    pose = { target, from: target, start: now, lift: target, scale: target ? 1 : 0.8, spin: 0, heading, lastTime: now, fallRotation: 0 }
    poses.set(unit, pose)
  }
  if (pose.target !== target || now < pose.start) {
    pose.from = now < pose.start ? target : pose.lift
    pose.target = target
    pose.start = now
  }
  const progress = clamp((now - pose.start) / TRANSITION_MS)
  pose.lift = pose.from + (pose.target - pose.from) * (progress * progress * (3 - 2 * progress))
  const falling = unit.health <= 0 && Number.isFinite(unit.destructionQueuedAt)
  const fall = falling ? clamp((now - unit.destructionQueuedAt) / REMOVAL_VISUAL_MS) : 0
  const remaining = 1 - fall
  pose.scale = 0.8 + pose.lift * remaining * remaining * 0.2
  pose.altitudeLift = (unit.altitude || 0) * 0.4 * (target ? pose.lift * remaining * remaining : 0)
  // The stored logical altitude is zero during landing, but the prior airborne
  // lift is retained visually until the short landing transition completes.
  if (!target && !falling) pose.altitudeLift = 32 * 0.4 * pose.lift
  // FEAT-a01662e901494939b64e1253646f4d20: rate-limit only the displayed heading along the shortest angular arc.
  // This uses the shared simulation clock; repeated overlay reads and paused
  // frames have zero elapsed time, and replay rewind starts at the new pose.
  const dt = Math.max(0, now - pose.lastTime)
  if (now < pose.lastTime) pose.heading = heading
  else if (dt && pose.heading !== heading) {
    const delta = ((heading - pose.heading + Math.PI) % FULL_TURN + FULL_TURN) % FULL_TURN - Math.PI
    const step = dt * HEADING_RADIANS_PER_MS
    pose.heading = Math.abs(delta) <= step ? heading : pose.heading + Math.sign(delta) * step
  }
  pose.lastTime = now
  pose.spin = (pose.spin + dt * 0.025 * pose.lift * remaining) % (Math.PI * 2)
  pose.fallRotation = falling && pose.lift > 0 ? fall * Math.PI * 0.65 : 0
  return pose
}
