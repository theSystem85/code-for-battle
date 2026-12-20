// FEAT-39692b58d2f24ed5ada00a055a4de608 — calibrated mobile gyro controls and tilt settings.
import { gameState } from '../gameState.js'
// Bound by the joystick host to avoid importing the gameplay/replay dependency graph.
let clearRemoteControlSource = () => {}
let syncRemoteControlAction = () => {}
export function bindGyroActions(clear, sync) {
  clearRemoteControlSource = clear
  syncRemoteControlAction = sync
}

import { gyroSettings, tiltOffset } from './gyroSettings.js'
export { gyroSettings, tiltOffset } from './gyroSettings.js'
let baseline = null
let latest = null
let active = false
let engaged = false
let initialized = false
let indicator = null
export function angleDelta(value, origin) { return ((value - origin + 540) % 360) - 180 }
export function gyroIntensity(delta) { return Math.sign(delta) * Math.min(1, Math.max(0, (Math.abs(delta) - 3) / 27)) }
function reset() { baseline = latest; clearRemoteControlSource('gyro') }
export function setGyroEngaged(value) {
  if (engaged !== value) { engaged = value; reset() }
  if (!value) clearRemoteControlSource('gyro')
}
function showStatus(message) {
  if (!indicator) return
  indicator.textContent = message ? '⚠ Gyro off' : active ? '◉ Gyro on' : '◎ Gyro off'
  indicator.setAttribute('aria-label', message || indicator.textContent)
  indicator.title = message || indicator.textContent
}
export async function requestGyroPermission() {
  if (!window.DeviceOrientationEvent) throw new Error('unavailable')
  if (typeof window.DeviceOrientationEvent.requestPermission === 'function' && await window.DeviceOrientationEvent.requestPermission() !== 'granted') throw new Error('denied')
}
export async function toggleGyro() {
  if (active) { active = false; reset(); showStatus(); return }
  if (!gyroSettings.enabled) { showStatus('Enable gyro control in Key bindings'); return }
  try {
    await requestGyroPermission()
    active = true
    reset()
    showStatus()
  } catch { active = false; showStatus('Motion permission denied or device orientation unavailable') }
}
export function handleOrientation(event) {
  if (![event.alpha, event.beta, event.gamma].every(Number.isFinite)) return
  const angle = (window.screen?.orientation?.angle || 0) * Math.PI / 180
  const pitch = event.beta * Math.cos(angle) + event.gamma * Math.sin(angle)
  const roll = event.gamma * Math.cos(angle) - event.beta * Math.sin(angle)
  latest = { pitch, roll, yaw: event.alpha }
  if (!baseline) baseline = latest
  tiltOffset.x = Math.max(-1, Math.min(1, angleDelta(roll, baseline.roll) / 30)) * gyroSettings.impact
  tiltOffset.y = Math.max(-1, Math.min(1, angleDelta(pitch, baseline.pitch) / 30)) * gyroSettings.impact
  if (!active || !engaged || !gyroSettings.enabled || document.hidden || gameState.gamePaused) {
    clearRemoteControlSource('gyro')
    return
  }
  const values = { drive: 0, turn: 0, aim: 0, strafe: 0 }
  for (const axis of ['pitch', 'roll', 'yaw']) {
    const mapping = gyroSettings[axis]
    if (Object.hasOwn(values, mapping)) values[mapping] += gyroIntensity(angleDelta(latest[axis], baseline[axis])) * (gyroSettings[axis + 'Invert'] ? -1 : 1)
  }
  // Apache uses the aim mapping for lateral drift.
  if (window.selectedUnitsRef?.[0]?.type === 'apache') {
    values.strafe += values.aim
    values.aim = 0
  }
  const pairs = [[values.drive, 'backward', 'forward'], [values.turn, 'turnRight', 'turnLeft'], [values.aim, 'turretRight', 'turretLeft'], [values.strafe, 'strafeRight', 'strafeLeft']]
  for (const [value, positive, negative] of pairs) {
    syncRemoteControlAction(positive, 'gyro', value > 0, Math.abs(value))
    syncRemoteControlAction(negative, 'gyro', value < 0, Math.abs(value))
  }

}
export function initializeGyro(base) {
  if (base && !base.querySelector('[data-gyro-status]')) {
    indicator = document.createElement('span')
    indicator.dataset.gyroStatus = ''
    indicator.style.cssText = 'position:absolute;bottom:0;pointer-events:none;font-size:11px;white-space:nowrap'
    base.appendChild(indicator)
    showStatus()
  }
  if (initialized || typeof window === 'undefined') return
  initialized = true
  window.addEventListener('deviceorientation', handleOrientation)
  window.addEventListener('blur', () => { active = false; reset(); showStatus() })
  document.addEventListener('visibilitychange', () => { if (document.hidden) { active = false; reset(); showStatus() } })
  window.screen?.orientation?.addEventListener('change', () => { latest = null; reset() })
}
export function renderGyroSettings(container, graphics = false) {
  container.querySelector('[data-gyro-settings]')?.remove()
  const section = document.createElement('fieldset')
  section.dataset.gyroSettings = ''
  const legend = document.createElement('legend')
  legend.textContent = graphics ? 'Tilt parallax' : 'Gyro control — double tap right stick to toggle'
  section.appendChild(legend)
  function input(key, label, options) {
    const row = document.createElement('label')
    row.style.cssText = 'display:block;margin:8px'
    row.append(label + ' ')
    const field = document.createElement(options ? 'select' : 'input')
    if (options) for (const value of options) field.add(new window.Option(value, value))
    else field.type = key === 'impact' ? 'range' : 'checkbox'
    if (key === 'impact') { field.min = '0'; field.max = '24'; field.step = '1' }
    field.value = gyroSettings[key]
    field.checked = gyroSettings[key] === true
    field.onchange = () => {
      gyroSettings[key] = options ? field.value : key === 'impact' ? Number(field.value) : field.checked
      try { localStorage.setItem('gyroSettings', JSON.stringify(gyroSettings)) } catch { /* optional */ }
      if (!gyroSettings.enabled) { active = false; showStatus() }
      reset()
    }
    row.appendChild(field); section.appendChild(row)
  }
  if (graphics) {
    input('air', 'Airborne unit parallax'); input('smoke', 'Smoke parallax'); input('impact', 'Offset impact (0–24 pixels)')
    const permission = document.createElement('button')
    permission.type = 'button'
    permission.textContent = 'Allow device tilt'
    permission.onclick = async() => {
      try { await requestGyroPermission(); permission.textContent = 'Device tilt allowed' }
      catch { permission.textContent = 'Device tilt unavailable or permission denied' }
    }
    section.appendChild(permission)
  }
  else {
    input('enabled', 'Enable gyro control')
    for (const axis of ['pitch', 'roll', 'yaw']) { input(axis, axis, ['drive', 'turn', 'aim', 'strafe', 'none']); input(axis + 'Invert', 'Invert ' + axis) }
  }
  container.appendChild(section)
}
