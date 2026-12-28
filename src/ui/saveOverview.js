import { isCompactSave, readCompactSaveOverview } from '../saveFormat.js'
import { maxRaw, packFile } from '../saveEnvelope.js'

const ownerId = owner => owner === 'player' ? 'player1' : owner
const numberOrNull = value => typeof value === 'number' && Number.isFinite(value) ? value : null

export function summarizeSave(raw) {
  let gameState, owners, hasBuildings
  if (typeof raw === 'string' && isCompactSave(raw)) {
    ({ gameState, owners, hasBuildings } = readCompactSaveOverview(raw))
  } else {
    const wrapper = typeof raw === 'string' ? JSON.parse(raw) : raw
    const state = typeof wrapper?.state === 'string' ? JSON.parse(wrapper.state) : wrapper?.state
    gameState = state?.gameState || {}
    hasBuildings = Array.isArray(state?.buildings)
    owners = hasBuildings ? state.buildings.map(building => building?.owner) : []
  }
  const human = ownerId(gameState.humanPlayer || 'player1')
  const elapsed = numberOrNull(gameState.gameTime)
  const simulationMs = numberOrNull(gameState.simulationTime)
  return {
    playerCount: numberOrNull(gameState.playerCount),
    buildingCount: hasBuildings ? owners.filter(owner => ownerId(owner) === human).length : null,
    money: numberOrNull(gameState.money),
    elapsed: elapsed !== null ? Math.max(0, elapsed) : simulationMs !== null ? Math.max(0, simulationMs / 1000) : null
  }
}

export function formatSaveBytes(bytes, exactSize = true) {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Unavailable'
  const exact = `${bytes.toLocaleString('en-US')} B`
  if (bytes < 1024) return exact
  const units = ['KiB', 'MiB', 'GiB', 'TiB']
  const unitIndex = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)) - 1)
  const rounded = `${(bytes / 1024 ** (unitIndex + 1)).toFixed(2)} ${units[unitIndex]}`
  return exactSize ? `${rounded} (${exact})` : rounded
}

export function formatSaveElapsed(seconds) {
  if (!Number.isFinite(seconds)) return 'Unavailable'
  const whole = Math.max(0, Math.floor(seconds))
  const two = value => String(value).padStart(2, '0')
  return `${two(Math.floor(whole / 3600))}:${two(Math.floor(whole / 60) % 60)}:${two(whole % 60)}`
}

// CFBZ packs the exact same named-save source bytes as the compressed export.
// Measure the actual produced envelope, never label the stored size as CFBZ.
export async function compressedSaveBytes(raw) {
  if (typeof raw !== 'string' || typeof globalThis.CompressionStream !== 'function') return null
  const blob = new Blob([raw])
  if (!blob.size || blob.size > maxRaw || !blob.stream) return null
  try {
    return (await packFile(blob)).size
  } catch {
    return null
  }
}

export function saveOverviewRows(summary, sizeBytes, builtin) {
  return [
    [builtin ? 'Bundled file size' : 'Stored snapshot size', formatSaveBytes(sizeBytes)],
    ['Players', summary.playerCount === null ? 'Unavailable' : String(summary.playerCount)],
    ['Your buildings', summary.buildingCount === null ? 'Unavailable' : String(summary.buildingCount)],
    ['Your money', summary.money === null ? 'Unavailable' : `$${summary.money.toLocaleString('en-US', { maximumFractionDigits: 2 })}`],
    ['Elapsed game time', formatSaveElapsed(summary.elapsed)]
  ]
}
