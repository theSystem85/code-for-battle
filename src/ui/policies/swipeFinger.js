// IMP-ce38a88ea8564f479e9d077611eae70d — phone stick velocity for the Swipe to Code fingertip.
export const SWIPE_FINGER_SIZE = 40
export const SWIPE_FINGER_DEAD_ZONE = 0.2
export const SWIPE_FINGER_MAX_SPEED = 160
export const SWIPE_FINGER_IDLE_MS = 700
export const SWIPE_FINGER_POINTER_ID = 7

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

function axis(value) {
  return Number.isFinite(value) ? value : 0
}

// Radial dead zone, then a quadratic curve so a small tilt barely moves the finger.
export function stickDeflectionVelocity(
  normalizedX,
  normalizedY,
  deadZone = SWIPE_FINGER_DEAD_ZONE,
  maxSpeed = SWIPE_FINGER_MAX_SPEED
) {
  if (!Number.isFinite(normalizedX) || !Number.isFinite(normalizedY)) return { x: 0, y: 0 }
  const nx = axis(normalizedX)
  const ny = axis(normalizedY)
  const magnitude = Math.min(1, Math.hypot(nx, ny))
  if (!(magnitude > deadZone) || deadZone >= 1) return { x: 0, y: 0 }
  const curve = (magnitude - deadZone) / (1 - deadZone)
  const speed = curve * curve * maxSpeed
  const scale = speed / magnitude
  return { x: nx * scale, y: ny * scale }
}

export function clampFingerCenter(x, y, bounds, size = SWIPE_FINGER_SIZE) {
  const radius = size / 2
  const minX = bounds.left + radius
  const maxX = bounds.right - radius
  const minY = bounds.top + radius
  const maxY = bounds.bottom - radius
  return {
    x: minX > maxX ? (bounds.left + bounds.right) / 2 : clamp(axis(x), minX, maxX),
    y: minY > maxY ? (bounds.top + bounds.bottom) / 2 : clamp(axis(y), minY, maxY)
  }
}

export function moveFinger(position, velocity, dt, bounds, size = SWIPE_FINGER_SIZE) {
  const step = Number.isFinite(dt) ? clamp(dt, 0, 0.05) : 0
  return clampFingerCenter(
    position.x + axis(velocity?.x) * step,
    position.y + axis(velocity?.y) * step,
    bounds,
    size
  )
}

// Reveal is pointer-events:none in normal use so a real touch still misses the lists.
export function elementUnderFinger(doc, x, y, reveal) {
  const nodes = (Array.isArray(reveal) ? reveal : [reveal]).filter(Boolean)
  const previous = nodes.map(node => [node, node.style.pointerEvents])
  for (const node of nodes) node.style.pointerEvents = 'auto'
  try {
    return doc.elementFromPoint(x, y)
  } finally {
    for (const [node, value] of previous) node.style.pointerEvents = value
  }
}

export function fingerContactTarget(hit) {
  if (!hit || typeof hit.closest !== 'function') return { row: null, button: null, target: hit || null }
  const slot = hit.closest('[data-row]')
  const button = hit.closest('button')
  return {
    row: slot && slot.dataset.row !== '' ? Number(slot.dataset.row) : null,
    button,
    target: slot || hit
  }
}

// `drag` commits a swipe through the same tracker a real pointermove uses. `tap` activates the button.
export function deliverFingerContact(hit, phase, point, handlers) {
  const contact = fingerContactTarget(hit)
  if (phase === 'tap') {
    if (contact.button) handlers.activate(contact.button, point)
    return { ...contact, type: 'tap' }
  }
  handlers.track({
    clientX: point.x,
    clientY: point.y,
    target: contact.target,
    buttons: phase === 'drag' ? 1 : 0
  }, { commitSwipe: phase === 'drag' })
  return { ...contact, type: phase === 'drag' ? 'drag' : 'hover' }
}
