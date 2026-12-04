const defaults = { air: true, smoke: true, impact: 8, enabled: true, pitch: 'drive', roll: 'turn', yaw: 'aim', pitchInvert: false, rollInvert: false, yawInvert: false }
export const gyroSettings = { ...defaults }
try {
  const saved = JSON.parse(localStorage.getItem('gyroSettings') || '{}')
  for (const key of Object.keys(defaults)) {
    if (typeof saved[key] === typeof defaults[key]) gyroSettings[key] = saved[key]
  }
} catch { /* Storage is optional. */ }
gyroSettings.impact = Math.max(0, Math.min(24, Number(gyroSettings.impact) || 0))
export const tiltOffset = { x: 0, y: 0 }
