// Presentation only: interpolate the existing game state and the generic removal delay.
// A bounded WeakMap keeps one object per visible helicopter, with no simulation mutation.
const poses = new WeakMap()
const TRANSITION_MS = 260
const REMOVAL_VISUAL_MS = 2000
const clamp = number => Math.max(0, Math.min(1, number))

export function getRescueHelicopterVisual(unit, now) {
  const target = unit.flightState === 'grounded' ? 0 : 1
  let pose = poses.get(unit)
  if (!pose) {
    pose = { target, from: target, start: now, lift: target, scale: target ? 1 : 0.8, spin: 0, lastTime: now, fallRotation: 0 }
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
  const dt = Math.max(0, now - pose.lastTime)
  pose.lastTime = now
  pose.spin = (pose.spin + dt * 0.025 * pose.lift * remaining) % (Math.PI * 2)
  pose.fallRotation = falling && pose.lift > 0 ? fall * Math.PI * 0.65 : 0
  return pose
}
