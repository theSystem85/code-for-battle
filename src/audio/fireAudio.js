import { TILE_SIZE } from '../config.js'
import { isHeadlessAudioMuted } from '../utils/headlessAudioMute.js'
import { isPositionVisibleToPlayer } from '../game/shadowOfWar.js'
import { getCanvasLogicalSize } from '../rendering/renderingUtils.js'

const MAX_HOSE_VOICES = 2
const MAX_FIRE_GAIN = 0.28
const FIRE_FADE_MS = 180
const HOSE_VOLUME = 0.4
const READY_VOLUME = 0.85
const READY_COOLDOWN_MS = 4500

function createCandidate() {
  return { key: 0, x: 0, y: 0, dist: 0 }
}

function createSlot() {
  return { key: 0, x: 0, y: 0, handle: null, token: 0, keep: false }
}

const hoseBest = Array.from({ length: MAX_HOSE_VOICES }, createCandidate)
const hoseSlots = Array.from({ length: MAX_HOSE_VOICES }, createSlot)
const hoseCount = { value: 0 }
const hoseKeys = new WeakMap()
let nextHoseKey = 1

let ambientHandle = null
let ambientPending = false
let ambientToken = 0
let ambientGain = 0
let ambientLastAt = null
let readyAt = 0
let zippoReadyAt = 0
let zippoCueAt = 0
let soundApi = null
let soundApiPromise = null
let resetRegistered = false

function loadSoundApi() {
  if (soundApi) return Promise.resolve(soundApi)
  if (!soundApiPromise) {
    soundApiPromise = import('../sound.js').then(api => {
      soundApi = api
      if (!resetRegistered && typeof api.onAudioSessionReset === 'function') {
        api.onAudioSessionReset(resetFireAudio)
        resetRegistered = true
      }
      return api
    }).catch(() => null)
  }
  return soundApiPromise
}

function stopHandle(handle) {
  if (!handle) return
  if (soundApi && typeof soundApi.stopFixedSound === 'function') {
    soundApi.stopFixedSound(handle)
    return
  }
  try { handle.source?.stop() } catch { /* already stopped */ }
}

function clearSlot(slot) {
  slot.token += 1
  slot.key = 0
  slot.keep = false
  slot.pending = false
  const handle = slot.handle
  slot.handle = null
  stopHandle(handle)
}

function stopVoices() {
  stopAmbient()
  for (const slot of hoseSlots) if (slot.key || slot.handle || slot.pending) clearSlot(slot)
}

export function resetFireAudio() {
  readyAt = 0
  zippoReadyAt = 0
  zippoCueAt = 0
  stopVoices()
}

function consider(best, count, limit, key, x, y, cameraX, cameraY) {
  const dx = x - cameraX
  const dy = y - cameraY
  const dist = dx * dx + dy * dy
  let index = count.value
  if (index < limit) {
    count.value = index + 1
  } else if (dist >= best[limit - 1].dist) {
    return
  } else {
    index = limit - 1
  }
  const slot = best[index]
  slot.key = key
  slot.x = x
  slot.y = y
  slot.dist = dist
  while (index > 0 && best[index].dist < best[index - 1].dist) {
    const swap = best[index]
    best[index] = best[index - 1]
    best[index - 1] = swap
    index -= 1
  }
}

function cameraCenter(state) {
  const canvas = globalThis.document?.getElementById?.('gameCanvas')
  return {
    x: (state.scrollOffset?.x || 0) + (canvas?.width || 0) / 2,
    y: (state.scrollOffset?.y || 0) + (canvas?.height || 0) / 2
  }
}

function isFriendly(state, owner) {
  if (!owner) return false
  const human = state.humanPlayer || 'player1'
  return owner === human || owner === 'player' || (human === 'player1' && owner === 'player')
}

function isAudible(state, grid, x, y, owner) {
  if (!state.shadowOfWarEnabled || isFriendly(state, owner)) return true
  return isPositionVisibleToPlayer(state, grid, x, y)
}

function assignSlots(slots, best, count, eventName, volume) {
  for (const slot of slots) slot.keep = false
  for (let index = 0; index < count; index += 1) {
    const item = best[index]
    let slot = null
    for (const candidate of slots) {
      if (candidate.key === item.key) {
        slot = candidate
        break
      }
    }
    if (!slot) {
      for (const candidate of slots) {
        if (!candidate.keep) {
          slot = candidate
          break
        }
      }
    }
    if (!slot) continue
    const replaced = slot.key !== item.key
    slot.keep = true
    slot.key = item.key
    slot.x = item.x
    slot.y = item.y
    if (replaced || (!slot.handle && !slot.pending)) startSlot(slot, eventName, volume)
    else if (slot.handle) updateSlot(slot, volume)
  }
  for (const slot of slots) {
    if (!slot.keep && (slot.key || slot.handle)) clearSlot(slot)
  }
}

function startSlot(slot, eventName, volume) {
  const token = slot.token + 1
  slot.token = token
  slot.pending = true
  const previous = slot.handle
  slot.handle = null
  stopHandle(previous)
  const x = slot.x
  const y = slot.y
  loadSoundApi().then(api => {
    if (!api || token !== slot.token || typeof api.playFixedPositionalSound !== 'function') return null
    return api.playFixedPositionalSound(eventName, x, y, volume, { playLoop: true })
  }).then(handle => {
    if (!handle || token !== slot.token) {
      stopHandle(handle)
      if (token === slot.token) slot.pending = false
      return
    }
    slot.pending = false
    slot.handle = handle
    updateSlot(slot, volume)
  }).catch(() => {
    if (token === slot.token) {
      slot.pending = false
      slot.key = 0
    }
  })
}

function updateSlot(slot, volume) {
  if (!soundApi || typeof soundApi.updateFixedPositionalGain !== 'function' || !slot.handle) return
  soundApi.updateFixedPositionalGain(slot.handle, slot.x, slot.y, volume)
}

// FEAT-ab812e8e21be481eb8d04867a3f084db — one quiet shared fire bed, scaled
// by visible board tiles, not one audio source per flame. Use renderer logical
// dimensions (not backing pixels) and visibility, with no simulation mutation.
function visibleFireTile(state, x, y, left, top, right, bottom) {
  return x * TILE_SIZE < right && (x + 1) * TILE_SIZE > left &&
    y * TILE_SIZE < bottom && (y + 1) * TILE_SIZE > top &&
    (!state.shadowOfWarEnabled || state.visibilityMap?.[y]?.[x]?.visible === true)
}

export function visibleFireTileCount(state, grid, canvas) {
  const { width, height } = getCanvasLogicalSize(canvas)
  if (!(width > 0) || !(height > 0)) return 0
  const left = state.scrollOffset?.x || 0
  const top = state.scrollOffset?.y || 0
  const right = left + width
  const bottom = top + height
  let count = 0
  const fires = state.fires
  if (fires) for (const fire of fires) if (visibleFireTile(state, fire.x, fire.y, left, top, right, bottom)) count++
  const trails = state.oilTrails
  const now = state.simulationTime || 0
  if (trails) for (const trail of trails) {
    if (trail.expiresAt <= now) continue
    if (trail.litAt != null && !grid?.[trail.y]?.[trail.x]?.fire && visibleFireTile(state, trail.x, trail.y, left, top, right, bottom)) count++
  }
  return count
}

export function fireAmbientTargetGain(count) {
  return count > 0 ? Math.min(MAX_FIRE_GAIN, 0.065 + 0.075 * Math.log1p(count)) : 0
}

function stopAmbient() {
  ambientToken++
  ambientPending = false
  const handle = ambientHandle
  ambientHandle = null
  ambientGain = 0
  ambientLastAt = null
  stopHandle(handle)
}

function syncAmbient(count) {
  const target = fireAmbientTargetGain(count)
  const now = globalThis.performance?.now?.() || Date.now()
  const dt = ambientLastAt === null ? 16.7 : Math.min(1000, Math.max(0, now - ambientLastAt))
  ambientLastAt = now
  ambientGain += (target - ambientGain) * (1 - Math.exp(-dt / FIRE_FADE_MS))
  if (target === 0 && ambientGain < 0.003) {
    if (ambientHandle || ambientPending) stopAmbient()
    return
  }
  if (ambientHandle) {
    soundApi?.updateFixedGain?.(ambientHandle, ambientGain)
  } else if (target > 0 && !ambientPending) {
    const token = ++ambientToken
    ambientPending = true
    loadSoundApi().then(api => {
      if (!api || token !== ambientToken || typeof api.playFixedLoop !== 'function') return null
      return api.playFixedLoop('zippoFireAmbience', ambientGain)
    }).then(handle => {
      if (token !== ambientToken) {
        stopHandle(handle)
        return
      }
      ambientPending = false
      ambientHandle = handle || null
      if (ambientHandle) soundApi?.updateFixedGain?.(ambientHandle, ambientGain)
    }).catch(() => {
      if (token === ambientToken) ambientPending = false
    })
  }
}

export function syncFireAudio(units, state, grid) {
  if (isHeadlessAudioMuted() || !state) return
  if (state.gamePaused) {
    stopVoices()
    return
  }
  const canvas = globalThis.document?.getElementById?.('gameCanvas')
  syncAmbient(visibleFireTileCount(state, grid, canvas))
  const camera = cameraCenter(state)
  hoseCount.value = 0
  if (units) {
    for (const unit of units) {
      if (unit?.type !== 'fireEngine' || !(unit.health > 0) || !unit.extinguishing) continue
      const x = unit.x + TILE_SIZE / 2
      const y = unit.y + TILE_SIZE / 2
      if (!isAudible(state, grid, x, y, unit.owner)) continue
      let key = hoseKeys.get(unit)
      if (!key) {
        key = nextHoseKey
        nextHoseKey += 1
        hoseKeys.set(unit, key)
      }
      consider(hoseBest, hoseCount, MAX_HOSE_VOICES, key, x, y, camera.x, camera.y)
    }
  }
  assignSlots(hoseSlots, hoseBest, hoseCount.value, 'fireHoseLoop', HOSE_VOLUME)
}

export function playFireEngineReady() {
  if (isHeadlessAudioMuted()) return
  const now = globalThis.performance?.now?.() || Date.now()
  if (now < readyAt) return
  readyAt = now + READY_COOLDOWN_MS
  loadSoundApi().then(api => {
    if (typeof api?.playFixedSound === 'function') api.playFixedSound('fireEngineReady', READY_VOLUME)
  }).catch(() => {})
}

// These are local presentation acknowledgements; never read gameRandom and
// never change simulation, network command receipts or replay state.
export function playZippoReady() {
  if (isHeadlessAudioMuted()) return
  const now = globalThis.performance?.now?.() || Date.now()
  if (now < zippoReadyAt) return
  zippoReadyAt = now + READY_COOLDOWN_MS
  loadSoundApi().then(api => {
    if (typeof api?.playFixedSound === 'function') api.playFixedSound('zippoReady', READY_VOLUME)
  }).catch(() => {})
}

export function playZippoFireCue() {
  if (isHeadlessAudioMuted()) return
  const now = globalThis.performance?.now?.() || Date.now()
  if (now < zippoCueAt) return
  zippoCueAt = now + 900
  loadSoundApi().then(api => {
    if (typeof api?.playFixedSound === 'function') api.playFixedSound('zippoFireCue', 0.58)
  }).catch(() => {})
}
