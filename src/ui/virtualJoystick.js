export function createVirtualJoystick(doc) {
  const base = doc.createElement('div')
  base.className = 'joystick-base'
  const thumb = doc.createElement('div')
  thumb.className = 'joystick-thumb'
  base.append(thumb)
  return { base, thumb }
}

export function positionJoystickThumb(thumb, dx = 0, dy = 0, radius = 0, active = false) {
  if (!thumb) {
    return
  }

  if (!active || !radius) {
    thumb.style.transform = 'translate(-50%, -50%)'
    thumb.classList.remove('active')
    return
  }

  const distance = Math.hypot(dx, dy) || 1
  const maxRadius = radius * 0.85
  const clampedDistance = Math.min(distance, maxRadius)
  const scale = clampedDistance / distance
  const finalX = dx * scale
  const finalY = dy * scale
  thumb.style.transform = `translate(calc(-50% + ${finalX}px), calc(-50% + ${finalY}px))`
  thumb.classList.add('active')
}

export function vectorFromJoystickCenter(rect, clientX, clientY) {
  const width = Number(rect?.width) || 0
  const height = Number(rect?.height) || 0
  const left = Number(rect?.left) || 0
  const top = Number(rect?.top) || 0
  const centerX = left + width / 2
  const centerY = top + height / 2
  const dx = clientX - centerX
  const dy = clientY - centerY
  const radius = width / 2
  const normalizedX = radius ? Math.max(-1, Math.min(dx / radius, 1)) : 0
  const normalizedY = radius ? Math.max(-1, Math.min(dy / radius, 1)) : 0
  const distance = Math.min(Math.hypot(normalizedX, normalizedY), 1)
  return { dx, dy, radius, normalizedX, normalizedY, distance }
}
