import { setSidebarCondensed } from './mobileLayout.js'
import { fetchAssetJson } from '../utils/assetLoading.js'
import { computeMapTopologyFingerprint, topologyChangesAllowed } from '../game/mapTopology.js'
import { showNotification } from './notifications.js'
import { gameState } from '../gameState.js'
import { AnimationSheetPreparation } from '../rendering/animationSheetPreparation.js'
import { getMapRenderer, getTextureManager, publishPreparedRuntimeMap } from '../rendering.js'
import { withPreparedRendering } from '../rendering/prepared/runtimeGraphicsPreparation.js'
import { initializeOccupancyMap } from '../units.js'
import { observeMultiplayerSession } from '../network/multiplayerSessionEvents.js'
import {
  activateMapEditMode,
  deactivateMapEditMode,
  describeBrush,
  getMapEditorState,
  handleWheel,
  isMapEditorLocked,
  lockMapEditor,
  unlockMapEditor,
  resetBrush,
  setBrushFromProduction,
  setReliefBrushSize,
  setTileBrushById,
  undoRelief,
  toggleRandomMode
} from '../mapEditor.js'
import { listPartyStates, observePartyOwnershipChange } from '../network/multiplayerStore.js'
import { initSpriteSheetEditor } from './spriteSheetEditor.js'
import { expandCompactSpriteSheetMetadata, hasTaggedSpriteSheetTiles } from '../utils/spriteSheetMetadata.js'
import { getStoredItem, setStoredItem, removeStoredItem, getStoredKeys } from '../storage/indexedDbStorage.js'
import {
  DEFAULT_SSE_SHEETS,
  DISABLED_SHEETS_STORAGE_KEY,
  LEGACY_SELECTED_SHEETS_STORAGE_KEY,
  disabledFromSelection,
  isRetiredSpriteSheetPath,
  parseDisabledSheetPaths,
  purgeRetiredSheetStorage,
  resolveAvailableSheetPaths,
  sanitizeAppliedSheetMetadata,
  selectionFromDisabled
} from './spriteSheetRegistry.js'

let editButton = null
let tileSelect = null
let randomCheckbox = null
let statusEl = null
let integratedSpriteSheetModeCheckbox = null
let integratedSpriteSheetBiomeSelect = null
let integratedSpriteSheetSelectionContainer = null
let integratedSpriteSheetSelectionList = null
let sseImageConverterToggle = null
let sseImageConverterContent = null
let sseImageConverterToggleIcon = null
let sseImageConverterCompressionInput = null
let sseImageConverterWidthInput = null
let sseImageConverterHeightInput = null
let sseImageConverterFilenameSuffixCheckbox = null
let sseImageConverterDropZone = null
let sseImageConverterFileInput = null
let sseImageConverterStatus = null
const runtimeAppliedStaticMetadataBySheetPath = new Map()
const runtimeSheetDisplayLabelByPath = new Map()

const INTEGRATED_MODE_STORAGE_KEY = 'rts-integrated-spritesheet-mode'
const INTEGRATED_BIOME_STORAGE_KEY = 'rts-integrated-spritesheet-biome'
const SSE_APPLIED_METADATA_STORAGE_KEY = 'rts-sse-applied-metadata'
const SSE_APPLIED_ANIMATION_METADATA_STORAGE_KEY = 'rts-sse-applied-animation-metadata'
const SSE_SHEETS_INDEX = 'images/map/sprite_sheets/index.json'
const SSE_METADATA_PREFIX = 'rts-sse-metadata:'
const COMBAT_DECAL_SHEET_PATH = 'images/map/sprite_sheets/debris_craters_tracks.webp'
const COMBAT_DECAL_BLACK_KEY = Object.freeze({
  cutoffBrightness: 8,
  softenBrightness: 24
})
const DEFAULT_ANIMATION_SHEET_PATH = 'images/map/animations/explosion.webp'
const DEFAULT_ANIMATION_METADATA_PATH = 'images/map/animations/explosion.json'
const RETIRED_EXPLOSION_SHEET_PATTERN = /^images\/map\/animations\/\d+x\d+_\d+x\d+_.*explosion\.(webp|png|jpg|jpeg)$/i
const SSE_CONVERTER_DEFAULT_QUALITY = 90
const SSE_CONVERTER_DEFAULT_RESOLUTION = 1024
const SSE_CONVERTER_MAX_RESOLUTION = 2048
const SSE_CONVERTER_ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])
const SSE_CONVERTER_ALLOWED_EXTENSIONS = /\.(png|jpe?g|webp)$/i

function isTransientAnimationSheetPath(sheetPath) {
  return typeof sheetPath === 'string' && (
    sheetPath.startsWith('blob:') ||
    sheetPath.startsWith('data:') ||
    sheetPath.startsWith('local-upload:')
  )
}

function normalizeAnimationMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') return null
  const sheetPath = typeof metadata.sheetPath === 'string' ? metadata.sheetPath : ''
  const normalizedSheetPath = !sheetPath || isTransientAnimationSheetPath(sheetPath) || RETIRED_EXPLOSION_SHEET_PATTERN.test(sheetPath)
    ? DEFAULT_ANIMATION_SHEET_PATH
    : sheetPath
  return {
    ...metadata,
    sheetPath: normalizedSheetPath
  }
}

const animationPreparation = new AnimationSheetPreparation(gameState)

function setActiveAnimationMetadata(metadata) {
  const normalized = normalizeAnimationMetadata(metadata)
  if (!normalized) return null
  const path = normalized.sheetPath || DEFAULT_ANIMATION_SHEET_PATH
  // Keep the currently published sheet until its replacement is ready. An
  // older job finishing later must never overwrite a newer editor selection.
  animationPreparation.stage(normalized, path).catch(error => {
    window.logger?.warn?.('Animation sheet preparation failed; keeping the active sheet', error)
  })
  return normalized
}

function safeParseJson(raw, fallback = null) {
  if (!raw) return fallback
  try {
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

function buildMetaPath(sheetPath) {
  return sheetPath.replace(/\.(webp|png|jpg|jpeg)$/i, '.json')
}

function normalizeBlackKeyForSheet(sheetPath, blackKey) {
  if (blackKey && Number.isFinite(blackKey.cutoffBrightness) && Number.isFinite(blackKey.softenBrightness)) {
    return {
      cutoffBrightness: Math.max(0, Math.floor(blackKey.cutoffBrightness)),
      softenBrightness: Math.max(Math.floor(blackKey.cutoffBrightness) + 1, Math.floor(blackKey.softenBrightness))
    }
  }

  if (sheetPath === COMBAT_DECAL_SHEET_PATH) {
    return { ...COMBAT_DECAL_BLACK_KEY }
  }

  return undefined
}

function normalizeMetadataForSheet(sheetPath, metadata) {
  if (!metadata || typeof metadata !== 'object') return metadata

  const expandedMetadata = expandCompactSpriteSheetMetadata(metadata)

  const blackKey = normalizeBlackKeyForSheet(sheetPath, expandedMetadata.blackKey)
  if (!blackKey) {
    return expandedMetadata
  }

  return {
    ...expandedMetadata,
    blackKey
  }
}

function hasTaggedTiles(metadata) {
  return hasTaggedSpriteSheetTiles(metadata)
}

function cacheRuntimeIntegratedMetadata(metadata) {
  if (!metadata?.sheetPath || !hasTaggedTiles(metadata)) return
  runtimeAppliedStaticMetadataBySheetPath.set(metadata.sheetPath, metadata)
  if (typeof metadata.displayName === 'string' && metadata.displayName.trim()) {
    runtimeSheetDisplayLabelByPath.set(metadata.sheetPath, metadata.displayName.trim())
  }
}

function mergeSheetPaths(baseSheetPaths = [], additionalSheetPaths = []) {
  const merged = []
  const seen = new Set()
  ;[...baseSheetPaths, ...additionalSheetPaths].forEach((sheetPath) => {
    if (
      typeof sheetPath !== 'string' ||
      !sheetPath.trim() ||
      isRetiredSpriteSheetPath(sheetPath) ||
      seen.has(sheetPath)
    ) return
    seen.add(sheetPath)
    merged.push(sheetPath)
  })
  return merged
}

function readDisabledSheetPaths() {
  try {
    return parseDisabledSheetPaths(getStoredItem(DISABLED_SHEETS_STORAGE_KEY))
  } catch {
    return []
  }
}

// Store explicit opt-outs instead of a whitelist, so new default sheets are
// enabled automatically. The legacy whitelist key is dropped once replaced.
function persistIntegratedSheetSelection() {
  try {
    const available = Array.isArray(gameState.availableStaticSpriteSheets) ? gameState.availableStaticSpriteSheets : []
    const selected = Array.isArray(gameState.activeSpriteSheetSelections) ? gameState.activeSpriteSheetSelections : available
    setStoredItem(DISABLED_SHEETS_STORAGE_KEY, JSON.stringify(disabledFromSelection(available, selected, readDisabledSheetPaths())))
    removeStoredItem(LEGACY_SELECTED_SHEETS_STORAGE_KEY)
  } catch (err) {
    window.logger.warn('Failed to persist integrated sprite sheet opt-outs:', err)
  }
}

function ensureIntegratedSheetVisible(sheetPath, { autoSelect = true } = {}) {
  if (typeof sheetPath !== 'string' || !sheetPath.trim()) return
  const available = Array.isArray(gameState.availableStaticSpriteSheets)
    ? gameState.availableStaticSpriteSheets
    : []
  const nextAvailable = mergeSheetPaths(available, [sheetPath])
  gameState.availableStaticSpriteSheets = nextAvailable

  const selected = Array.isArray(gameState.activeSpriteSheetSelections)
    ? gameState.activeSpriteSheetSelections
    : []
  const selectedSet = new Set(selected)
  if (autoSelect) {
    selectedSet.add(sheetPath)
  }
  gameState.activeSpriteSheetSelections = nextAvailable.filter(path => selectedSet.has(path))
  persistIntegratedSheetSelection()

  renderIntegratedSheetSelectionList(nextAvailable)
}

function isMultiplayerSessionActive() {
  const session = gameState.multiplayerSession || {}
  return Boolean(session.isRemote) || session.status === 'connected'
}

function clampInteger(value, min, max, fallback) {
  const normalized = Number.parseInt(value, 10)
  if (!Number.isFinite(normalized)) return fallback
  return Math.max(min, Math.min(max, normalized))
}

function setSseImageConverterStatus(message, tone = 'info') {
  if (!sseImageConverterStatus) return
  sseImageConverterStatus.textContent = message
  if (tone === 'error') sseImageConverterStatus.style.color = '#ff6b6b'
  else if (tone === 'success') sseImageConverterStatus.style.color = '#8fe58a'
  else sseImageConverterStatus.style.color = '#ccc'
}

function getSseConverterConfig() {
  const compression = clampInteger(
    sseImageConverterCompressionInput?.value,
    1,
    100,
    SSE_CONVERTER_DEFAULT_QUALITY
  )
  const width = clampInteger(
    sseImageConverterWidthInput?.value,
    1,
    SSE_CONVERTER_MAX_RESOLUTION,
    SSE_CONVERTER_DEFAULT_RESOLUTION
  )
  const height = clampInteger(
    sseImageConverterHeightInput?.value,
    1,
    SSE_CONVERTER_MAX_RESOLUTION,
    SSE_CONVERTER_DEFAULT_RESOLUTION
  )

  if (sseImageConverterCompressionInput) sseImageConverterCompressionInput.value = String(compression)
  if (sseImageConverterWidthInput) sseImageConverterWidthInput.value = String(width)
  if (sseImageConverterHeightInput) sseImageConverterHeightInput.value = String(height)

  return {
    compression,
    width,
    height,
    includeSuffix: Boolean(sseImageConverterFilenameSuffixCheckbox?.checked)
  }
}

function buildConvertedFilename(fileName, { compression, width, height, includeSuffix }) {
  const sourceName = typeof fileName === 'string' && fileName.trim() ? fileName.trim() : 'converted-image'
  const dotIndex = sourceName.lastIndexOf('.')
  const baseName = dotIndex > 0 ? sourceName.slice(0, dotIndex) : sourceName
  const suffix = includeSuffix ? `_q${compression}_${width}x${height}` : ''
  return `${baseName}${suffix}.webp`
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const objectUrl = URL.createObjectURL(file)
    image.onload = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('Could not decode image file'))
    }
    image.src = objectUrl
  })
}

function canvasToWebpBlob(canvas, qualityPercent) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Failed to encode WEBP blob'))
    }, 'image/webp', qualityPercent / 100)
  })
}

function triggerBlobDownload(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

async function convertAndDownloadSseFile(file) {
  const isAllowedType = SSE_CONVERTER_ALLOWED_TYPES.has(file?.type)
  const isAllowedExtension = SSE_CONVERTER_ALLOWED_EXTENSIONS.test(file?.name || '')
  if (!file || (!isAllowedType && !isAllowedExtension)) {
    throw new Error('Only PNG, JPEG, and WEBP files are supported')
  }

  const config = getSseConverterConfig()
  const image = await loadImageFromFile(file)
  const canvas = document.createElement('canvas')
  canvas.width = config.width
  canvas.height = config.height
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Canvas 2D context unavailable in this browser')
  }
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, config.width, config.height)

  const blob = await canvasToWebpBlob(canvas, config.compression)
  const outputName = buildConvertedFilename(file.name, config)
  triggerBlobDownload(blob, outputName)
  return outputName
}

async function handleSseConverterFiles(fileList) {
  const files = Array.from(fileList || [])
  if (!files.length) {
    setSseImageConverterStatus('No files selected.', 'error')
    return
  }

  const converted = []
  for (const file of files) {
    try {
      const outputName = await convertAndDownloadSseFile(file)
      converted.push(outputName)
    } catch (err) {
      setSseImageConverterStatus(`${file.name}: ${err.message}`, 'error')
      return
    }
  }

  setSseImageConverterStatus(`Converted ${converted.length} file${converted.length === 1 ? '' : 's'} to WEBP.`, 'success')
}

function initSseImageConverterControls() {
  sseImageConverterToggle = document.getElementById('sseImageConverterToggle')
  sseImageConverterContent = document.getElementById('sseImageConverterContent')
  sseImageConverterToggleIcon = document.getElementById('sseImageConverterToggleIcon')
  sseImageConverterCompressionInput = document.getElementById('sseImageConverterCompression')
  sseImageConverterWidthInput = document.getElementById('sseImageConverterWidth')
  sseImageConverterHeightInput = document.getElementById('sseImageConverterHeight')
  sseImageConverterFilenameSuffixCheckbox = document.getElementById('sseImageConverterFilenameSuffix')
  sseImageConverterDropZone = document.getElementById('sseImageConverterDropZone')
  sseImageConverterFileInput = document.getElementById('sseImageConverterFileInput')
  sseImageConverterStatus = document.getElementById('sseImageConverterStatus')

  if (
    !sseImageConverterToggle
    || !sseImageConverterContent
    || !sseImageConverterToggleIcon
    || !sseImageConverterDropZone
    || !sseImageConverterFileInput
  ) {
    return
  }

  sseImageConverterToggle.addEventListener('click', () => {
    const isExpanded = !sseImageConverterContent.hidden
    sseImageConverterContent.hidden = isExpanded
    sseImageConverterToggle.setAttribute('aria-expanded', isExpanded ? 'false' : 'true')
    sseImageConverterToggleIcon.textContent = isExpanded ? '▼' : '▲'
  })

  const normalizeInput = () => getSseConverterConfig()
  const converterInputs = [
    sseImageConverterCompressionInput,
    sseImageConverterWidthInput,
    sseImageConverterHeightInput
  ]
  converterInputs.forEach((input) => {
    if (input) {
      input.addEventListener('change', normalizeInput)
      input.addEventListener('blur', normalizeInput)
    }
  })
  normalizeInput()

  sseImageConverterFileInput.addEventListener('change', async(e) => {
    await handleSseConverterFiles(e.target.files)
    e.target.value = ''
  })

  const setDragOver = (isDragOver) => {
    sseImageConverterDropZone.classList.toggle('is-dragover', isDragOver)
  }

  sseImageConverterDropZone.addEventListener('dragover', (event) => {
    event.preventDefault()
    setDragOver(true)
  })
  sseImageConverterDropZone.addEventListener('dragenter', (event) => {
    event.preventDefault()
    setDragOver(true)
  })
  sseImageConverterDropZone.addEventListener('dragleave', (event) => {
    if (!sseImageConverterDropZone.contains(event.relatedTarget)) {
      setDragOver(false)
    }
  })
  sseImageConverterDropZone.addEventListener('drop', async(event) => {
    event.preventDefault()
    setDragOver(false)
    const files = event.dataTransfer?.files
    await handleSseConverterFiles(files)
  })
}

async function loadStaticSheetPaths() {
  try {
    const parsed = await fetchAssetJson(SSE_SHEETS_INDEX)
    // The bundled registry always wins: a stale (service-worker cached)
    // index.json may only add sheets, never hide shipped ones.
    return resolveAvailableSheetPaths(parsed?.sheets)
  } catch (err) {
    window.logger.warn('Failed to load sprite sheet index:', err)
  }
  return resolveAvailableSheetPaths()
}

async function loadMetadataForSheet(sheetPath, { allowLocalOverride = true } = {}) {
  if (!sheetPath) return null
  if (allowLocalOverride) {
    const local = safeParseJson(getStoredItem(`${SSE_METADATA_PREFIX}${sheetPath}`), null)
    if (local && typeof local === 'object' && sanitizeAppliedSheetMetadata({ ...local, sheetPath })) {
      return normalizeMetadataForSheet(sheetPath, local)
    }
  }

  const sidecarPath = buildMetaPath(sheetPath)
  try {
    return normalizeMetadataForSheet(sheetPath, await fetchAssetJson(sidecarPath))
  } catch {
    // ignored: missing sidecar file
  }
  return null
}

function renderIntegratedSheetSelectionList(sheetPaths = []) {
  if (!integratedSpriteSheetSelectionList) return
  integratedSpriteSheetSelectionList.innerHTML = ''

  const selectedPaths = new Set(Array.isArray(gameState.activeSpriteSheetSelections) ? gameState.activeSpriteSheetSelections : sheetPaths)
  sheetPaths.forEach((sheetPath) => {
    const item = document.createElement('label')
    item.className = 'integrated-sheet-selection-item'
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.dataset.sheetPath = sheetPath
    checkbox.checked = selectedPaths.has(sheetPath)
    checkbox.addEventListener('change', async() => {
      if (!topologyChangesAllowed(gameState)) {
        checkbox.checked = !checkbox.checked
        showNotification('Map sheet changes are controlled by the host before the match starts.')
        return
      }
      const currentSelected = new Set(Array.isArray(gameState.activeSpriteSheetSelections) ? gameState.activeSpriteSheetSelections : sheetPaths)
      if (checkbox.checked) currentSelected.add(sheetPath)
      else currentSelected.delete(sheetPath)
      gameState.activeSpriteSheetSelections = sheetPaths.filter(path => currentSelected.has(path))
      persistIntegratedSheetSelection()
      await applyIntegratedSpriteSheetRuntime()
    })
    const name = document.createElement('span')
    const runtimeLabel = runtimeSheetDisplayLabelByPath.get(sheetPath)
    name.textContent = runtimeLabel || (sheetPath.split('/').pop() || sheetPath)
    item.append(checkbox, name)
    integratedSpriteSheetSelectionList.appendChild(item)
  })
}

function updateIntegratedSheetSelectionVisibility() {
  if (!integratedSpriteSheetSelectionContainer || !integratedSpriteSheetModeCheckbox) return
  integratedSpriteSheetSelectionContainer.hidden = !integratedSpriteSheetModeCheckbox.checked
}

async function loadDefaultAnimationMetadata() {
  try {
    const parsed = await fetchAssetJson(DEFAULT_ANIMATION_METADATA_PATH)
    return normalizeAnimationMetadata(parsed)
  } catch (err) {
    window.logger.warn('Failed to load default explosion animation metadata:', err)
    return null
  }
}

export function applyIntegratedSpriteSheetRuntime(metadata = null, options = {}) {
  return withPreparedRendering(() => applyIntegratedSpriteSheetConfiguration(metadata, options))
}

export async function setIntegratedSpriteSheetMode(enabled, options = {}) {
  if (!topologyChangesAllowed(gameState)) {
    throw new Error('Map sheet changes are controlled by the host before the match starts.')
  }
  const previous = gameState.useIntegratedSpriteSheetMode
  const previousSelections = gameState.activeSpriteSheetSelections
  const resetSelection = enabled && previousSelections?.length === 0 && options.restoreDefaults
  if (previous === enabled && !resetSelection) return
  gameState.useIntegratedSpriteSheetMode = enabled
  if (resetSelection) gameState.activeSpriteSheetSelections = null
  try {
    await applyIntegratedSpriteSheetRuntime(null, options)
  } catch (error) {
    gameState.useIntegratedSpriteSheetMode = previous
    gameState.activeSpriteSheetSelections = previousSelections
    throw error
  } finally {
    if (integratedSpriteSheetModeCheckbox) integratedSpriteSheetModeCheckbox.checked = gameState.useIntegratedSpriteSheetMode
    updateIntegratedSheetSelectionVisibility()
  }
  setStoredItem(INTEGRATED_MODE_STORAGE_KEY, String(enabled))
  if (resetSelection) {
    removeStoredItem(DISABLED_SHEETS_STORAGE_KEY)
    renderIntegratedSheetSelectionList(gameState.availableStaticSpriteSheets)
  }
}

async function applyIntegratedSpriteSheetConfiguration(metadata, { preserveTopology = false, authoritative = false, sheetsOverride = null }) {
  if (!preserveTopology && !topologyChangesAllowed(gameState, authoritative)) {
    showNotification('Map sheet changes are controlled by the host before the match starts.')
    return
  }
  const previousFingerprint = gameState.mapTopologyFingerprint
  const updateTopology = async() => {
    if (preserveTopology) return false
    const fingerprint = computeMapTopologyFingerprint({
      ...gameState,
      enabled: textureManager.integratedSpriteSheetMode,
      sheets: textureManager.integratedSpriteSheets
    })
    gameState.mapTopologySheets = (textureManager.integratedSpriteSheets || []).map(({ sheetPath, metadata }) => ({ sheetPath, metadata }))
    gameState.mapTopologyFingerprint = fingerprint
    if (previousFingerprint != null && previousFingerprint !== fingerprint) {
      await regenerateTopology?.()
      return Boolean(regenerateTopology)
    }
    return false
  }
  const textureManager = getTextureManager()
  if (!textureManager?.setIntegratedSpriteSheetConfig) return
  metadata = sanitizeAppliedSheetMetadata(metadata)
  cacheRuntimeIntegratedMetadata(metadata)

  if (!gameState.useIntegratedSpriteSheetMode) {
    await textureManager.setIntegratedSpriteSheetConfig({
      enabled: false,
      biomeTag: gameState.activeSpriteSheetBiomeTag || 'grass'
    })
    const mapRenderer = getMapRenderer()
    if (mapRenderer) {
      mapRenderer.invalidateAllChunks()
      if (Array.isArray(gameState.mapGrid)) {
        mapRenderer.computeSOTMask(gameState.mapGrid)
      }
    }

    if (Array.isArray(gameState.units) && Array.isArray(gameState.mapGrid)) {
      gameState.occupancyMap = initializeOccupancyMap(gameState.units, gameState.mapGrid, textureManager)
    }
    const regenerated = await updateTopology()
    if (!regenerated && gameState.mapGrid?.length) await publishPreparedRuntimeMap(gameState.mapGrid)
    return
  }

  const allStaticSheets = Array.isArray(gameState.availableStaticSpriteSheets) && gameState.availableStaticSpriteSheets.length
    ? gameState.availableStaticSpriteSheets
    : await loadStaticSheetPaths()
  gameState.availableStaticSpriteSheets = allStaticSheets
  if (!Array.isArray(gameState.activeSpriteSheetSelections)) {
    gameState.activeSpriteSheetSelections = [...DEFAULT_SSE_SHEETS]
  }

  const selectedSheetPaths = gameState.activeSpriteSheetSelections.filter(path => allStaticSheets.includes(path)).sort()
  const multiplayerActive = isMultiplayerSessionActive()
  const allowLocalOverride = !multiplayerActive
  const resolvedSheets = []
  for (const sheetPath of selectedSheetPaths) {
    const runtimeAppliedMetadata = sanitizeAppliedSheetMetadata(runtimeAppliedStaticMetadataBySheetPath.get(sheetPath))
    const savedMetadata = sanitizeAppliedSheetMetadata(sheetsOverride?.find(entry => entry.sheetPath === sheetPath)?.metadata)
    const resolvedMetadata = savedMetadata || (metadata?.sheetPath === sheetPath
      ? metadata
      : ((!multiplayerActive && runtimeAppliedMetadata) || await loadMetadataForSheet(sheetPath, { allowLocalOverride })))
    if (!hasTaggedTiles(resolvedMetadata)) continue
    resolvedSheets.push({
      sheetPath,
      metadata: resolvedMetadata
    })
  }

  const primarySheet = resolvedSheets[0] || null

  await textureManager.setIntegratedSpriteSheetConfig({
    enabled: Boolean(gameState.useIntegratedSpriteSheetMode),
    preparedTier: 'final',
    sheetPath: primarySheet?.sheetPath || null,
    metadata: primarySheet?.metadata || null,
    sheets: resolvedSheets,
    biomeTag: gameState.activeSpriteSheetBiomeTag || 'grass'
  })
  // A new sheet catalog retires the published decoration layout; republish it
  // for the current map before occupancy and chunks read city/decor cells.
  if (Array.isArray(gameState.mapGrid) && gameState.mapGrid.length) {
    textureManager.ensureDecorationLayout?.(gameState.mapGrid)
  }

  const mapRenderer = getMapRenderer()
  if (mapRenderer) {
    mapRenderer.invalidateAllChunks()
    if (Array.isArray(gameState.mapGrid)) {
      mapRenderer.computeSOTMask(gameState.mapGrid)
    }
  }

  if (Array.isArray(gameState.units) && Array.isArray(gameState.mapGrid)) {
    gameState.occupancyMap = initializeOccupancyMap(gameState.units, gameState.mapGrid, textureManager)
  }
  const regenerated = await updateTopology()
  if (!regenerated && gameState.mapGrid?.length) await publishPreparedRuntimeMap(gameState.mapGrid)
}

let regenerateTopology = null
export function setTopologyRegenerator(callback) {
  regenerateTopology = callback
}

function updatePauseIcon() {
  const pauseBtn = document.getElementById('pauseBtn')
  const playPauseIcon = pauseBtn?.querySelector('.play-pause-icon')
  if (playPauseIcon) {
    playPauseIcon.textContent = gameState.gamePaused ? '▶' : '⏸'
  }
}

function updateLockState() {
  const isHost = !gameState.multiplayerSession?.isRemote || gameState.multiplayerSession?.localRole === 'host'
  const remoteHuman = listPartyStates().some(
    (party) => !party.aiActive && party.partyId !== gameState.humanPlayer
  )
  if (!isHost) {
    lockMapEditor('host-only')
  } else if (remoteHuman) {
    lockMapEditor('human-connected')
  } else {
    unlockMapEditor()
  }
  if (isMapEditorLocked() && getMapEditorState().active) {
    endMapEditOnPlay()
  }
  if (editButton) {
    editButton.disabled = isMapEditorLocked()
    editButton.title = isMapEditorLocked()
      ? 'Only available to host before other humans join'
      : 'Toggle map edit mode'
  }
  syncControlsFromState()
}

function syncControlsFromState() {
  const state = getMapEditorState()
  const relief = state.brushKind === 'relief'
  const toggle = document.getElementById('mapEditRelief')
  if (toggle) {
    document.getElementById('landTools').hidden = !state.active || !relief
    document.getElementById('landRaise').setAttribute('aria-pressed',String(!state.lowerLand))
    document.getElementById('landLower').setAttribute('aria-pressed',String(state.lowerLand))
    // The elevation tool may enter Map Edit mode itself, so it stays available
    // whenever editing is permitted, not only while edit mode is already on.
    toggle.disabled = isMapEditorLocked()
    toggle.setAttribute('aria-pressed',String(relief))
    document.getElementById('mapEditReliefTools').hidden = !relief
    document.getElementById('mapEditLower').checked = state.lowerLand
    const size = String(state.reliefBrushSize || 1)
    const sidebarSize = document.getElementById('mapEditBrushSize')
    if (sidebarSize && sidebarSize.value !== size) sidebarSize.value = size
    const floatSize = document.getElementById('landBrushSize')
    if (floatSize && floatSize.value !== size) floatSize.value = size
  }
  if (randomCheckbox) {
    randomCheckbox.checked = state.randomMode
  }
  const entry = state.tilePalette[state.currentTileIndex] || state.tilePalette[0]
  if (!state.pipetteEntry && tileSelect && entry) {
    tileSelect.value = entry.id
  }
  if (statusEl) {
    statusEl.textContent = describeBrush()
  }
}

function toggleEditMode() {
  const state = getMapEditorState()
  if (state.active) {
    deactivateMapEditMode()
    resetBrush()
    if (editButton) editButton.textContent = 'Edit Mode'
  } else {
    activateMapEditMode()
    if (editButton) editButton.textContent = 'Exit Edit Mode'
  }
  syncControlsFromState()
  updatePauseIcon()
}

export async function initMapEditorControls() {
  editButton = document.getElementById('mapEditModeBtn')
  tileSelect = document.getElementById('mapEditTileSelect')
  randomCheckbox = document.getElementById('mapEditRandomToggle')
  statusEl = document.getElementById('mapEditStatus')
  document.getElementById('mapEditRelief')?.addEventListener('click', () => {
    if (isMapEditorLocked()) return
    const state = getMapEditorState()
    if (!state.active) {
      // Selecting Terrain elevation enables Map Edit mode automatically.
      activateMapEditMode()
      if (editButton) editButton.textContent = 'Exit Edit Mode'
      updatePauseIcon()
    }
    state.lowerLand = false
    if (state.brushKind === 'relief') resetBrush()
    else setBrushFromProduction('relief', null)
    syncControlsFromState()
  })
  for (const id of ['mapEditBrushSize','landBrushSize']) {
    document.getElementById(id)?.addEventListener('change', event => {
      setReliefBrushSize(event.target.value)
      syncControlsFromState()
    })
  }
  document.getElementById('mapEditLower')?.addEventListener('change', event => {
    getMapEditorState().lowerLand = event.target.checked
    syncControlsFromState()
  })
  // Rapid taps on these controls are separate editor commands, not a
  // viewport double-tap. Keep the existing viewport protection everywhere
  // else, including the battlefield.
  for (const id of ['mapEditRelief','mapEditReliefTools','landTools']) {
    document.getElementById(id)?.addEventListener('touchend', event => event.stopPropagation())
  }
  for (const id of ['landRaise','landLower']) {
    document.getElementById(id)?.addEventListener('click', () => {
      getMapEditorState().lowerLand = id === 'landLower'
      syncControlsFromState()
    })
  }
  document.getElementById('landUndo')?.addEventListener('click', undoRelief)
  document.getElementById('mapEditDraw')?.addEventListener('click', () => setSidebarCondensed(true))
  document.getElementById('mapEditUndoRelief')?.addEventListener('click', undoRelief)
  integratedSpriteSheetModeCheckbox = document.getElementById('integratedSpriteSheetModeCheckbox')
  integratedSpriteSheetBiomeSelect = document.getElementById('integratedSpriteSheetBiomeSelect')
  integratedSpriteSheetSelectionContainer = document.getElementById('integratedSpriteSheetSelectionContainer')
  integratedSpriteSheetSelectionList = document.getElementById('integratedSpriteSheetSelectionList')
  initSseImageConverterControls()

  gameState.useIntegratedSpriteSheetMode = Boolean(gameState.useIntegratedSpriteSheetMode)
  try {
    const storedMode = getStoredItem(INTEGRATED_MODE_STORAGE_KEY)
    // The bundled biome sheets render by default: without a stored choice the
    // custom sprite sheet mode starts enabled; an explicit 'false' opts out.
    gameState.useIntegratedSpriteSheetMode = storedMode === null || storedMode === undefined ? true : storedMode === 'true'
  } catch (err) {
    window.logger.warn('Failed to load integrated sprite sheet mode:', err)
  }

  gameState.activeSpriteSheetBiomeTag = gameState.activeSpriteSheetBiomeTag || 'grass'
  try {
    const storedBiome = getStoredItem(INTEGRATED_BIOME_STORAGE_KEY)
    if (storedBiome && ['soil', 'sand', 'grass', 'snow', 'mixed'].includes(storedBiome)) {
      gameState.activeSpriteSheetBiomeTag = storedBiome
    }
  } catch (err) {
    window.logger.warn('Failed to load integrated sprite sheet biome:', err)
  }
  purgeRetiredSheetStorage({ getStoredItem, setStoredItem, removeStoredItem, getStoredKeys })
  if (isRetiredSpriteSheetPath(gameState.activeSpriteSheetPath)) gameState.activeSpriteSheetPath = null
  gameState.activeSpriteSheetMetadata = sanitizeAppliedSheetMetadata(gameState.activeSpriteSheetMetadata)
  try {
    const storedAppliedMetadata = getStoredItem(SSE_APPLIED_METADATA_STORAGE_KEY)
    if (storedAppliedMetadata) {
      const parsed = sanitizeAppliedSheetMetadata(JSON.parse(storedAppliedMetadata))
      if (parsed && typeof parsed === 'object' && hasTaggedTiles(parsed) &&
        typeof parsed.sheetPath === 'string' && DEFAULT_SSE_SHEETS.includes(parsed.sheetPath)) {
        gameState.activeSpriteSheetMetadata = parsed
        gameState.activeSpriteSheetPath = parsed.sheetPath || gameState.activeSpriteSheetPath || null
        cacheRuntimeIntegratedMetadata(parsed)
      }
    }
  } catch (err) {
    window.logger.warn('Failed to load applied SSE metadata from IndexedDB:', err)
  }

  gameState.availableStaticSpriteSheets = resolveAvailableSheetPaths([],
    [gameState.activeSpriteSheetMetadata?.sheetPath, gameState.activeSpriteSheetPath])

  // Enabled sheets = everything offered minus explicit opt-outs. A legacy
  // whitelist from older builds is migrated: retired sheets are dropped and
  // every default sheet is enabled (nothing was explicitly unchecked yet).
  let disabledSheets = readDisabledSheetPaths()
  try {
    if (getStoredItem(DISABLED_SHEETS_STORAGE_KEY) === null && getStoredItem(LEGACY_SELECTED_SHEETS_STORAGE_KEY) !== null) {
      disabledSheets = []
      setStoredItem(DISABLED_SHEETS_STORAGE_KEY, '[]')
      removeStoredItem(LEGACY_SELECTED_SHEETS_STORAGE_KEY)
    }
  } catch (err) {
    window.logger.warn('Failed to migrate selected integrated sprite sheets:', err)
  }
  gameState.activeSpriteSheetSelections = selectionFromDisabled(gameState.availableStaticSpriteSheets, disabledSheets)
  renderIntegratedSheetSelectionList(gameState.availableStaticSpriteSheets)
  const runtimeReady = loadStaticSheetPaths().then(async(sheetPaths) => {
    gameState.availableStaticSpriteSheets = resolveAvailableSheetPaths(sheetPaths,
      [...gameState.availableStaticSpriteSheets, gameState.activeSpriteSheetMetadata?.sheetPath, gameState.activeSpriteSheetPath])
    const availablePaths = gameState.availableStaticSpriteSheets
    gameState.activeSpriteSheetSelections = selectionFromDisabled(availablePaths, readDisabledSheetPaths())
    renderIntegratedSheetSelectionList(availablePaths)
    if (gameState.useIntegratedSpriteSheetMode) {
      await applyIntegratedSpriteSheetRuntime()
    }
  }).catch((err) => {
    window.logger.warn('Failed to hydrate static sprite sheet list:', err)
  })

  try {
    const storedAnimationMetadata = getStoredItem(SSE_APPLIED_ANIMATION_METADATA_STORAGE_KEY)
    if (storedAnimationMetadata) {
      const parsed = JSON.parse(storedAnimationMetadata)
      const normalized = setActiveAnimationMetadata(parsed)
      if (normalized) {
        setStoredItem(SSE_APPLIED_ANIMATION_METADATA_STORAGE_KEY, JSON.stringify(normalized))
      }
    }
  } catch (err) {
    window.logger.warn('Failed to load applied SSE animation metadata from IndexedDB:', err)
  }

  if (!gameState.activeAnimationSpriteSheetMetadata && !animationPreparation.pending) {
    loadDefaultAnimationMetadata().then((metadata) => {
      if (!metadata || gameState.activeAnimationSpriteSheetMetadata || animationPreparation.pending) return
      setActiveAnimationMetadata(metadata)
    })
  }

  if (editButton) {
    editButton.addEventListener('click', () => {
      if (isMapEditorLocked()) return
      toggleEditMode()
    })
  }

  if (tileSelect) {
    tileSelect.addEventListener('change', (e) => {
      const value = e.target.value
      setTileBrushById(value)
      syncControlsFromState()
    })
  }

  if (randomCheckbox) {
    randomCheckbox.addEventListener('change', (e) => {
      toggleRandomMode(e.target.checked)
      gameState.mapEditRandomMode = e.target.checked
      syncControlsFromState()
    })
  }

  if (integratedSpriteSheetModeCheckbox) {
    integratedSpriteSheetModeCheckbox.checked = gameState.useIntegratedSpriteSheetMode
    updateIntegratedSheetSelectionVisibility()
    integratedSpriteSheetModeCheckbox.addEventListener('change', async(e) => {
      if (!topologyChangesAllowed(gameState)) {
        e.target.checked = gameState.useIntegratedSpriteSheetMode
        showNotification('Map sheet changes are controlled by the host before the match starts.')
        return
      }
      const enabled = Boolean(e.target.checked)
      gameState.useIntegratedSpriteSheetMode = enabled
      updateIntegratedSheetSelectionVisibility()
      try {
        setStoredItem(INTEGRATED_MODE_STORAGE_KEY, enabled ? 'true' : 'false')
      } catch (err) {
        window.logger.warn('Failed to persist integrated sprite sheet mode:', err)
      }
      await applyIntegratedSpriteSheetRuntime()
    })
  }

  if (integratedSpriteSheetBiomeSelect) {
    integratedSpriteSheetBiomeSelect.value = gameState.activeSpriteSheetBiomeTag
    integratedSpriteSheetBiomeSelect.addEventListener('change', async(e) => {
      const biome = e.target.value
      gameState.activeSpriteSheetBiomeTag = ['soil', 'sand', 'grass', 'snow', 'mixed'].includes(biome) ? biome : 'grass'
      try {
        setStoredItem(INTEGRATED_BIOME_STORAGE_KEY, gameState.activeSpriteSheetBiomeTag)
      } catch (err) {
        window.logger.warn('Failed to persist integrated sprite sheet biome:', err)
      }
      await applyIntegratedSpriteSheetRuntime()
    })
  }

  initSpriteSheetEditor({
    initialSheetPath: gameState.activeSpriteSheetPath,
    onClose: () => applyIntegratedSpriteSheetRuntime(),
    onSheetDataChange: (metadata) => {
      gameState.activeSpriteSheetPath = metadata?.sheetPath || gameState.activeSpriteSheetPath || null
      gameState.activeSpriteSheetMetadata = metadata
      cacheRuntimeIntegratedMetadata(metadata)
      if (metadata?.sheetPath && hasTaggedTiles(metadata)) {
        ensureIntegratedSheetVisible(metadata.sheetPath, { autoSelect: false })
      }
    },
    onAnimationSheetDataChange: (metadata) => {
      setActiveAnimationMetadata(metadata)
    },
    onApply: async(metadata) => {
      gameState.activeSpriteSheetPath = metadata?.sheetPath || gameState.activeSpriteSheetPath || null
      gameState.activeSpriteSheetMetadata = metadata
      cacheRuntimeIntegratedMetadata(metadata)
      if (!topologyChangesAllowed(gameState)) {
        showNotification('Map sheet changes are controlled by the host before the match starts.')
        return
      }
      if (metadata?.sheetPath && hasTaggedTiles(metadata)) {
        ensureIntegratedSheetVisible(metadata.sheetPath, { autoSelect: true })
      }
      try {
        setStoredItem(SSE_APPLIED_METADATA_STORAGE_KEY, JSON.stringify(metadata))
      } catch (err) {
        window.logger.warn('Failed to persist applied SSE metadata:', err)
      }
      await applyIntegratedSpriteSheetRuntime(metadata)
    },
    onApplyAnimation: async(metadata) => {
      const normalized = setActiveAnimationMetadata(metadata)
      try {
        setStoredItem(SSE_APPLIED_ANIMATION_METADATA_STORAGE_KEY, JSON.stringify(normalized))
      } catch (err) {
        window.logger.warn('Failed to persist applied SSE animation metadata:', err)
      }
    }
  }).catch((err) => {
    window.logger.warn('Failed to initialize Sprite Sheet Editor:', err)
  })

  observePartyOwnershipChange(updateLockState)
  observeMultiplayerSession(() => {
    applyIntegratedSpriteSheetRuntime()
  })
  updateLockState()
  syncControlsFromState()
  updatePauseIcon()
  await runtimeReady
}

export function applyProductionBrush(kind, payload) {
  setBrushFromProduction(kind, payload)
  syncControlsFromState()
}

export function notifyMapEditorWheel(deltaY) {
  handleWheel(deltaY)
  syncControlsFromState()
}

export function endMapEditOnPlay() {
  const state = getMapEditorState()
  if (state.active) {
    deactivateMapEditMode()
    resetBrush()
    if (editButton) {
      editButton.textContent = 'Edit Mode'
    }
  }
  syncControlsFromState()
}
