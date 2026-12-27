import { getRegisteredDecorationLayout } from './game/decorationLayoutRegistry.js'
import { reliefDecorationBounds } from './rendering/decorationLayout.js'
import { ordinary, touchesWater, level, reliefBounds } from './game/landRelief.js'
import { hasRelief, prepareReliefEditedTiles } from './rendering/landRelief.js'
import { TILE_SIZE } from './config.js'
import { gameState } from './gameState.js'
import { initializeOccupancyMap, createUnit, unitCosts } from './units.js'
import { buildingData, canPlaceBuilding, createBuilding, placeBuilding, updatePowerSupply } from './buildings.js'
import { isCivilianOrbitalPayloadType } from './game/civilianOrbitalPayloads.js'
import { updateDangerZoneMaps } from './game/dangerZoneMap.js'
import {
  beginMapMutationTransaction,
  commitMapMutationTransaction,
  notifyResourceTileMutation,
  notifyDecorationLayoutMutation,
  notifySurfaceMutation,
  notifyTopologyTileMutation
} from './rendering/prepared/mapMutationNotifier.js'
const baseTilePalette = [
  { id: 'grass', type: 'land', label: 'Grass', variantGroup: 'passable' },
  { id: 'decor', type: 'land', label: 'Decoration', variantGroup: 'decorative' },
  { id: 'rugged', type: 'land', label: 'Rugged Grass', variantGroup: 'impassable' },
  { id: 'street', type: 'street', label: 'Street' },
  { id: 'rock', type: 'rock', label: 'Rock' },
  { id: 'water', type: 'water', label: 'Water' },
  { id: 'ore', type: 'ore', label: 'Ore' }
]

const mapEditorState = {
  active: false,
  randomMode: true,
  pipetteOverride: false, // When true, pipette picked a tile and random mode is disabled until user picks another tile
  tilePalette: [...baseTilePalette],
  currentTileIndex: 0,
  hoverTile: { x: 0, y: 0 },
  lastPaintedTile: null, // Track last painted tile to prevent redrawing same tile
  dragging: false,
  boxStart: null,
  lastPaintKey: null,
  lowerLand: false,
  reliefBrushSize: 1, // multi-tile elevation brush, 1..5 tiles wide
  brushKind: 'tile', // tile | building | unit | relief
  brushPayload: null,
  pendingOccupancyFrame: null,
  lockReason: null,
  previewKey: null,
  previewVariant: 0,
  imageCache: {} // Cache for building/unit preview images
}

let textureManagerGetter = null
let tileMutationNotifier = null
let renderScheduler = null
let productionControllerRef = null

// Store original tech tree state to restore when leaving edit mode
let savedTechTreeState = null

function currentMapGrid() {
  return gameState.mapGrid || []
}

function currentUnits() {
  return gameState.units || []
}

export function registerMapEditorRendering(getter, notifier) {
  textureManagerGetter = getter
  tileMutationNotifier = notifier
}

export function setMapEditorRenderScheduler(scheduler) {
  renderScheduler = scheduler
}

export function setMapEditorProductionController(controller) {
  productionControllerRef = controller
}

function requestRenderFrame() {
  if (renderScheduler) {
    renderScheduler()
  }
}

function getTextureInfo() {
  const textureManager = textureManagerGetter ? textureManagerGetter() : null
  return { textureManager }
}

function getPaletteEntry() {
  return mapEditorState.tilePalette[mapEditorState.currentTileIndex] || mapEditorState.tilePalette[0]
}

function cycleTile(delta = 1) {
  const total = mapEditorState.tilePalette.length
  if (!total) return
  mapEditorState.currentTileIndex = (mapEditorState.currentTileIndex + delta + total) % total
}

function applyTile(tileX, tileY, entry, _options = {}) {
  const grid = currentMapGrid()
  const row = grid[tileY]
  if (!row || !row[tileX]) return
  const tile = row[tileX]
  // A generated deck is one structure. A brush cannot replace one lane.
  if (tile.bridge || tile.bridgeGap) return
  const oldType = tile.type
  const oldCliffLevel = tile.cliffLevel
  const oldAirstripStreet = tile.airstripStreet
  const oldOre = tile.ore
  const oldOreDensity = tile.oreDensity
  const oldSeedCrystal = tile.seedCrystal
  const oldSeedCrystalDensity = tile.seedCrystalDensity

  // Special handling for ore placement
  if (entry.type === 'ore') {
    // Check if ore can be placed on this tile (same rules as ore spreading)
    const tileType = tile.type
    if (tileType !== 'land' && tileType !== 'street') {
      return // Can only place ore on land or street tiles
    }

    // Check for buildings
    const buildings = gameState.buildings || []
    const hasBuilding = buildings.some(building => {
      const bx = building.x, by = building.y
      const bw = building.width || 1, bh = building.height || 1
      return tileX >= bx && tileX < bx + bw && tileY >= by && tileY < by + bh
    })
    if (hasBuilding) return

    // Check for factories
    const factories = gameState.factories || []
    const hasFactory = factories.some(factory => {
      return tileX >= factory.x && tileX < factory.x + factory.width &&
             tileY >= factory.y && tileY < factory.y + factory.height
    })
    if (hasFactory) return

    // Check occupancy
    const occupancyMap = gameState.occupancyMap || []
    if (occupancyMap[tileY]?.[tileX] > 0) return

    // Place ore without changing underlying tile type
    tile.ore = true
    tile.oreDensity = Math.max(1, Number.isFinite(tile.oreDensity) ? tile.oreDensity : 1)
    tile.seedCrystal = false // Remove seed crystal if present
    tile.seedCrystalDensity = 0
    tile.noBuild = 0
  } else {
    // Normal tile placement - change the tile type
    delete tile.cliffLevel
    delete tile.cliffApproach
    tile.type = entry.type
    tile.ore = entry.type === 'ore'
    tile.oreDensity = tile.ore ? 1 : 0
    tile.seedCrystal = entry.type === 'seedCrystal'
    tile.seedCrystalDensity = tile.seedCrystal ? 1 : 0
    tile.noBuild = 0
  }

  if (tileMutationNotifier) {
    tileMutationNotifier(grid, tileX, tileY)
  }
  if (oldType !== tile.type || oldCliffLevel !== tile.cliffLevel || oldAirstripStreet !== tile.airstripStreet) {
    notifyTopologyTileMutation(grid, tileX, tileY)
    if (hasRelief(grid)) prepareReliefEditedTiles(grid, [{ x: tileX, y: tileY }])
  }
  if (
    oldOre !== tile.ore ||
    oldOreDensity !== tile.oreDensity ||
    oldSeedCrystal !== tile.seedCrystal ||
    oldSeedCrystalDensity !== tile.seedCrystalDensity
  ) {
    notifyResourceTileMutation(grid, tileX, tileY)
  }
  mapEditorState.lastPaintKey = `${tileX},${tileY},${entry.id}`
  scheduleOccupancyRefresh()
  // Request render when game is paused so player sees their changes
  requestRenderFrame()
}

function scheduleOccupancyRefresh() {
  if (mapEditorState.pendingOccupancyFrame !== null) return
  mapEditorState.pendingOccupancyFrame = requestAnimationFrame(() => {
    mapEditorState.pendingOccupancyFrame = null
    const textureManager = textureManagerGetter ? textureManagerGetter() : null
    const grid = currentMapGrid()
    const unitList = currentUnits()
    gameState.occupancyMap = initializeOccupancyMap(unitList, grid, textureManager)
  })
}

function applyBuilding(tileX, tileY) {
  if (!mapEditorState.brushPayload) return
  const buildingType = mapEditorState.brushPayload
  const entry = buildingData[buildingType]
  if (!entry) return
  // FEAT-36d89a5c21d244fe85edf2ac2c19b292 / FEAT-c95624c1df0b4e4191cb9a3ac31edec0:
  // civilian orbital payloads are abstract purchases, never editor structures.
  if (isCivilianOrbitalPayloadType(buildingType)) return

  const grid = currentMapGrid()
  const unitList = currentUnits()

  if (!canPlaceBuilding(buildingType, tileX, tileY, grid, unitList, gameState.buildings, [], gameState.humanPlayer)) {
    return
  }

  const building = createBuilding(buildingType, tileX, tileY)
  if (!building) return

  building.owner = gameState.humanPlayer
  building.constructionFinished = true
  building.constructionStartTime = performance.now() - 1000
  building.health = building.maxHealth

  if (!Array.isArray(gameState.buildings)) {
    gameState.buildings = []
  }
  gameState.buildings.push(building)
  placeBuilding(building, grid, gameState.occupancyMap, { recordTransition: false })
  updatePowerSupply(gameState.buildings, gameState)
  updateDangerZoneMaps(gameState)
  scheduleOccupancyRefresh()
  // Request render when game is paused so player sees their changes
  requestRenderFrame()
}

function removeBuildingAtTile(tileX, tileY) {
  if (!gameState.buildings) return

  // Find and remove any building that overlaps with this tile
  for (let i = gameState.buildings.length - 1; i >= 0; i--) {
    const building = gameState.buildings[i]
    const bx = building.x
    const by = building.y
    const bw = building.width || 1
    const bh = building.height || 1

    // Check if the tile is within the building's bounds
    if (tileX >= bx && tileX < bx + bw && tileY >= by && tileY < by + bh) {
      // Remove from buildings array
      gameState.buildings.splice(i, 1)
      notifySurfaceMutation(
        currentMapGrid(),
        { left: bx, top: by, right: bx + bw, bottom: by + bh }
      )

      // Clear occupancy map for this building
      const occupancyMap = gameState.occupancyMap
      if (occupancyMap) {
        for (let y = by; y < by + bh; y++) {
          if (!occupancyMap[y]) continue
          for (let x = bx; x < bx + bw; x++) {
            if (occupancyMap[y][x] > 0) {
              occupancyMap[y][x] = 0
            }
          }
        }
      }

      // Update power supply and danger zones
      updatePowerSupply(gameState.buildings, gameState)
      updateDangerZoneMaps(gameState)
      scheduleOccupancyRefresh()
      requestRenderFrame()
    }
  }
}

function applyUnit(tileX, tileY) {
  if (!mapEditorState.brushPayload) return

  // Check if tile is water or rock - cannot place units on these tiles
  const grid = currentMapGrid()
  if (grid[tileY] && grid[tileY][tileX]) {
    const tile = grid[tileY][tileX]
    if (tile.type === 'water' || tile.type === 'rock') {
      return // Cannot place units on water or rock tiles
    }
  }

  // Remove any existing buildings at this location
  removeBuildingAtTile(tileX, tileY)

  // Remove any existing units at this location
  const unitList = currentUnits()
  if (Array.isArray(unitList)) {
    for (let i = unitList.length - 1; i >= 0; i--) {
      const existingUnit = unitList[i]
      const unitTileX = Math.floor(existingUnit.x / TILE_SIZE)
      const unitTileY = Math.floor(existingUnit.y / TILE_SIZE)
      if (unitTileX === tileX && unitTileY === tileY) {
        unitList.splice(i, 1)
      }
    }
  }

  const unitType = mapEditorState.brushPayload
  const ownerFactory = { owner: gameState.humanPlayer, x: tileX, y: tileY, width: 1, height: 1, type: 'editor' }
  const unit = createUnit(ownerFactory, unitType, tileX, tileY, {
    worldPosition: { x: tileX * TILE_SIZE, y: tileY * TILE_SIZE }
  })
  if (!unit) return
  if (Array.isArray(unitList)) {
    unitList.push(unit)
  } else {
    gameState.units = [unit]
  }
  scheduleOccupancyRefresh()
  // Request render when game is paused so player sees their changes
  requestRenderFrame()
}

const reliefHistory = []
let stroke
const paintedLand = new Set()

function editableLand(grid,x,y) {
  const tile = grid[y]?.[x]
  if (!ordinary(tile) || touchesWater(grid,x,y) || tile.building || tile.buildOnlyOccupied) return false
  for (const list of [gameState.buildings, gameState.factories, gameState.blueprints]) {
    if (list?.some(b => x >= b.x - 1 && x <= b.x + (b.width || buildingData[b.type]?.width || 1) &&
      y >= b.y - 1 && y <= b.y + (b.height || buildingData[b.type]?.height || 1))) return false
  }
  for (let j = y - 1; j <= y + 1; j++) for (let i = x - 1; i <= x + 1; i++) {
    if (grid[j]?.[i]?.building && level(grid,i,j)) return false
  }
  return true
}

function writeLevels(grid, changes, field) {
  if (!changes.length) return
  for (const change of changes) {
    const { x, y } = change
    const z = change[field]
    if (z) grid[y][x].landLevel = z
    else delete grid[y][x].landLevel
  }
  prepareReliefEditedTiles(grid, changes)
  notifyDecorationLayoutMutation(grid, reliefDecorationBounds(
    getRegisteredDecorationLayout(grid), changes, grid[0].length, grid.length
  ))
  for (const { x,y } of changes) {
    notifyTopologyTileMutation(grid,x,y)
    tileMutationNotifier?.(grid,x,y)
  }
  requestRenderFrame()
}

export function undoRelief() {
  const grid = currentMapGrid()
  if (!mapEditorState.active || mapEditorState.dragging || !reliefHistory.length) return
  const last = reliefHistory.pop()
  if (last.some(({ x,y,tile,next }) => grid[y]?.[x] !== tile || level(grid,x,y) !== next || !editableLand(grid,x,y))) return
  writeLevels(grid,last,'old')
}

function applyBrush(tileX, tileY, { button = 0, shiftKey = false, metaKey = false } = {}) {
  // Check if this is the same tile we just painted (prevent redraw flickering)
  const tileKey = `${tileX},${tileY}`
  if (mapEditorState.lastPaintedTile === tileKey) {
    return
  }
  mapEditorState.lastPaintedTile = tileKey

  const grid = currentMapGrid()
  if (mapEditorState.brushKind === 'relief') {
    if (button !== 0) return
    // Independent highest/deepest bounds keep the brush inside the configured
    // relief range; the footprint validates every tile like a single stroke.
    const { max, deep } = reliefBounds(gameState)
    const delta = shiftKey || mapEditorState.lowerLand ? -1 : 1
    const size = mapEditorState.reliefBrushSize
    const offset = size >> 1
    const changes = []
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
      const x = tileX - offset + dx, y = tileY - offset + dy
      if (!editableLand(grid,x,y)) continue
      const tile = grid[y][x]
      if (paintedLand.has(tile)) continue
      const old = level(grid,x,y)
      const next = old + delta
      if (next > max || next < -deep) continue
      const change = { x,y,old,next,tile }
      paintedLand.add(tile)
      stroke.push(change)
      changes.push(change)
    }
    writeLevels(grid,changes,'next')
    return
  }
  // Shift + right-click or Command/Ctrl + left-click = eraser (draw grass)
  if ((button === 2 && shiftKey) || (button === 0 && metaKey)) {
    // Remove any buildings at this location
    removeBuildingAtTile(tileX, tileY)
    applyTile(tileX, tileY, baseTilePalette[0], { randomize: true })
    return
  }

  if (mapEditorState.brushKind === 'tile') {
    const type = getPaletteEntry().type
    if (type !== 'land' && type !== 'ore' && level(grid,tileX,tileY)) return
    if (type === 'water') {
      for (let j = tileY - 1; j <= tileY + 1; j++) for (let i = tileX - 1; i <= tileX + 1; i++) {
        if (level(grid,i,j)) return
      }
    }
  }

  if (mapEditorState.brushKind === 'building') {
    applyBuilding(tileX, tileY)
    return
  }

  if (mapEditorState.brushKind === 'unit') {
    applyUnit(tileX, tileY)
    return
  }

  // When drawing tiles, remove any buildings at this location
  removeBuildingAtTile(tileX, tileY)

  const entry = getPaletteEntry()
  // Use random mode unless pipette override is active
  const useRandom = mapEditorState.randomMode && !mapEditorState.pipetteOverride
  applyTile(tileX, tileY, entry, { randomize: useRandom })
}

function fillBox(toX, toY, button = 0, shiftKey = false, metaKey = false) {
  if (!mapEditorState.boxStart) return
  const startX = Math.min(mapEditorState.boxStart.x, toX)
  const startY = Math.min(mapEditorState.boxStart.y, toY)
  const endX = Math.max(mapEditorState.boxStart.x, toX)
  const endY = Math.max(mapEditorState.boxStart.y, toY)

  const transaction = beginMapMutationTransaction(currentMapGrid())
  try {
    for (let y = startY; y <= endY; y++) {
      for (let x = startX; x <= endX; x++) {
        // Clear lastPaintedTile for each tile in the box so all tiles get painted
        mapEditorState.lastPaintedTile = null
        applyBrush(x, y, { button, shiftKey, metaKey })
      }
    }
  } finally {
    commitMapMutationTransaction(transaction)
  }
}

export function setBrushFromProduction(kind, payload) {
  mapEditorState.brushKind = kind
  mapEditorState.brushPayload = payload
  mapEditorState.previewKey = null
}

export function setTileBrushById(id) {
  const idx = mapEditorState.tilePalette.findIndex(p => p.id === id)
  if (idx >= 0) {
    mapEditorState.currentTileIndex = idx
    mapEditorState.brushKind = 'tile'
    mapEditorState.brushPayload = null
    mapEditorState.previewKey = null
    mapEditorState.pipetteOverride = false // User selected a tile, disable pipette override
  }
}

/**
 * Pipette tool: sample a tile from the map and use it as the current brush
 * This enables pipette override mode which disables random variations until user picks another tile
 */
export function pipetteTile(tileX, tileY) {
  const grid = currentMapGrid()
  const row = grid[tileY]
  if (!row || !row[tileX]) return false
  const tile = row[tileX]

  // Find the matching palette entry based on tile properties
  let matchedId = 'grass' // default
  if (tile.ore) {
    matchedId = 'ore'
  } else if (tile.seedCrystal) {
    matchedId = 'seedCrystal'
  } else if (tile.type === 'land') {
    // SSE land tags are intentionally not persisted in map tiles; the active
    // sprite-sheet metadata determines the visual classification at render time.
  } else if (tile.type === 'street') {
    matchedId = 'street'
  } else if (tile.type === 'rock') {
    matchedId = 'rock'
  } else if (tile.type === 'water') {
    matchedId = 'water'
  }

  const idx = mapEditorState.tilePalette.findIndex(p => p.id === matchedId)
  if (idx >= 0) {
    mapEditorState.currentTileIndex = idx
    mapEditorState.brushKind = 'tile'
    mapEditorState.brushPayload = null
    mapEditorState.previewKey = null
    mapEditorState.pipetteOverride = true // Enable pipette mode to disable random variations
    return true
  }
  return false
}

export function toggleRandomMode(enabled) {
  mapEditorState.randomMode = enabled
  gameState.mapEditRandomMode = enabled
}

export function getMapEditorState() {
  return mapEditorState
}

export function activateMapEditMode() {
  mapEditorState.active = true
  gameState.mapEditMode = true
  gameState.gamePaused = true
  mapEditorState.randomMode = gameState.mapEditRandomMode !== false
  mapEditorState.brushKind = mapEditorState.brushKind || 'tile'

  // Save current tech tree state and unlock everything
  if (productionControllerRef) {
    savedTechTreeState = {
      units: new Set(gameState.availableUnitTypes),
      buildings: new Set(gameState.availableBuildingTypes)
    }

    // Unlock all unit types
    const allUnitTypes = Object.keys(unitCosts)
    allUnitTypes.forEach(type => productionControllerRef.forceUnlockUnitType(type))

    // Unlock all building types
    const allBuildingTypes = Object.keys(buildingData)
    allBuildingTypes.forEach(type => productionControllerRef.forceUnlockBuildingType(type))

    // Update UI to enable all buttons in edit mode
    productionControllerRef.updateVehicleButtonStates()
    productionControllerRef.updateBuildingButtonStates()
    productionControllerRef.updateTabStates()
  }
}

export function deactivateMapEditMode() {
  stroke = null
  paintedLand.clear()
  reliefHistory.length = 0
  mapEditorState.lowerLand = false
  mapEditorState.reliefBrushSize = 1
  mapEditorState.active = false
  gameState.mapEditMode = false
  mapEditorState.boxStart = null
  mapEditorState.dragging = false
  mapEditorState.brushKind = 'tile'
  mapEditorState.brushPayload = null
  mapEditorState.previewKey = null

  // Restore original tech tree state
  if (productionControllerRef && savedTechTreeState) {
    // Clear all unlocks first
    gameState.availableUnitTypes.clear()
    gameState.availableBuildingTypes.clear()

    // Restore saved units
    savedTechTreeState.units.forEach(type => {
      gameState.availableUnitTypes.add(type)
    })

    // Restore saved buildings
    savedTechTreeState.buildings.forEach(type => {
      gameState.availableBuildingTypes.add(type)
    })

    // Update UI to reflect restored state
    productionControllerRef.updateVehicleButtonStates()
    productionControllerRef.updateBuildingButtonStates()
    productionControllerRef.updateTabStates()

    savedTechTreeState = null
  }
}

export function handlePointerDown(tileX, tileY, { button = 0, shiftKey = false, metaKey = false } = {}) {
  if (!mapEditorState.active) return
  mapEditorState.dragging = true
  mapEditorState.lastPaintKey = null
  mapEditorState.lastPaintedTile = null // Reset on new stroke
  mapEditorState.hoverTile = { x: tileX, y: tileY }
  paintedLand.clear()
  stroke = []
  if (mapEditorState.brushKind !== 'relief' && shiftKey && (button === 0 || button === 2)) {
    mapEditorState.boxStart = { x: tileX, y: tileY }
  } else {
    applyBrush(tileX, tileY, { button, shiftKey, metaKey })
    mapEditorState.boxStart = null
  }
}

export function handlePointerMove(tileX, tileY, buttons = 0, shiftKey = false, metaKey = false) {
  if (!mapEditorState.active) return
  mapEditorState.hoverTile = { x: tileX, y: tileY }
  if (!mapEditorState.dragging || mapEditorState.boxStart) return
  if (!buttons) return

  const paintKey = `${tileX},${tileY},${mapEditorState.brushKind}:${mapEditorState.brushPayload}`
  if (paintKey === mapEditorState.lastPaintKey) return
  const button = (buttons & 2) === 2 ? 2 : 0
  applyBrush(tileX, tileY, { button, shiftKey, metaKey })
}

export function handlePointerUp(tileX, tileY, { button = 0, shiftKey = false, metaKey = false } = {}) {
  if (!mapEditorState.active) return
  mapEditorState.hoverTile = { x: tileX, y: tileY }
  if (mapEditorState.boxStart) {
    fillBox(tileX, tileY, button, shiftKey, metaKey)
  }
  if (stroke?.length) {
    reliefHistory.push(stroke)
    if (reliefHistory.length > 64) reliefHistory.shift()
  }
  paintedLand.clear()
  stroke = null
  mapEditorState.dragging = false
  mapEditorState.boxStart = null
  mapEditorState.lastPaintKey = null
  mapEditorState.lastPaintedTile = null // Reset after stroke ends
}

export function renderMapEditorOverlay(ctx, scrollOffset) {
  if (!mapEditorState.active) return

  const { x, y } = mapEditorState.hoverTile
  const screenX = x * TILE_SIZE - scrollOffset.x
  const screenY = y * TILE_SIZE - scrollOffset.y

  if (mapEditorState.brushKind === 'relief') {
    ctx.save()
    ctx.strokeStyle = mapEditorState.lowerLand ? '#ff9e44' : '#ffe174'
    ctx.lineWidth = 2
    const size = mapEditorState.reliefBrushSize
    const offset = size >> 1
    ctx.strokeRect(
      (x - offset) * TILE_SIZE - scrollOffset.x + 1,
      (y - offset) * TILE_SIZE - scrollOffset.y + 1,
      size * TILE_SIZE - 2,
      size * TILE_SIZE - 2
    )
    ctx.restore()
    return
  }
  // Handle building preview
  if (mapEditorState.brushKind === 'building' && mapEditorState.brushPayload) {
    const buildingType = mapEditorState.brushPayload
    const entry = buildingData[buildingType]
    if (entry) {
      const width = entry.width || 1
      const height = entry.height || 1

      ctx.save()

      // Try to get preloaded building image
      const imageName = entry.imageName || buildingType
      const imgPath = `/images/map/buildings/${imageName}.webp`

      // Cache images in mapEditorState
      if (!mapEditorState.imageCache) {
        mapEditorState.imageCache = {}
      }

      if (!mapEditorState.imageCache[imgPath]) {
        const img = new Image()
        img.onload = () => {
          // Trigger re-render when image loads
          requestRenderFrame()
        }
        img.src = imgPath
        mapEditorState.imageCache[imgPath] = img
      }

      const img = mapEditorState.imageCache[imgPath]

      ctx.globalAlpha = 0.7

      // Check if image is loaded
      if (img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, screenX, screenY, width * TILE_SIZE, height * TILE_SIZE)
      } else {
        // Fallback to colored rectangle if image not loaded
        ctx.fillStyle = 'rgba(0, 183, 255, 0.25)'
        ctx.fillRect(screenX, screenY, width * TILE_SIZE, height * TILE_SIZE)
      }

      ctx.globalAlpha = 1.0
      ctx.strokeStyle = '#00b7ff'
      ctx.lineWidth = 2
      ctx.strokeRect(screenX, screenY, width * TILE_SIZE, height * TILE_SIZE)
      ctx.fillStyle = '#fff'
      ctx.font = '12px "Rajdhani", "Arial Narrow", sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(entry.displayName || buildingType, screenX + (width * TILE_SIZE) / 2, screenY - 4)
      ctx.restore()
    }
    return
  }

  // Handle unit preview
  if (mapEditorState.brushKind === 'unit' && mapEditorState.brushPayload) {
    const unitType = mapEditorState.brushPayload

    // Try to get preloaded unit image
    const imgPath = `/images/map/units/${unitType}.webp`

    // Cache images in mapEditorState
    if (!mapEditorState.imageCache) {
      mapEditorState.imageCache = {}
    }

    if (!mapEditorState.imageCache[imgPath]) {
      const img = new Image()
      img.onload = () => {
        // Trigger re-render when image loads
        requestRenderFrame()
      }
      img.src = imgPath
      mapEditorState.imageCache[imgPath] = img
    }

    const img = mapEditorState.imageCache[imgPath]

    ctx.save()
    ctx.globalAlpha = 0.7

    // Check if image is loaded
    if (img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, screenX, screenY, TILE_SIZE, TILE_SIZE)
    } else {
      // Fallback to colored rectangle if image not loaded
      ctx.fillStyle = 'rgba(0, 255, 183, 0.25)'
      ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE)
    }

    ctx.globalAlpha = 1.0
    ctx.strokeStyle = '#00ffb7'
    ctx.lineWidth = 2
    ctx.strokeRect(screenX, screenY, TILE_SIZE, TILE_SIZE)
    ctx.fillStyle = '#fff'
    ctx.font = '12px "Rajdhani", "Arial Narrow", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(unitType, screenX + TILE_SIZE / 2, screenY - 4)
    ctx.restore()
    return
  }

  // Handle tile preview
  if (mapEditorState.brushKind !== 'tile') return

  const entry = getPaletteEntry()
  const { textureManager } = getTextureInfo()

  const integratedTile = textureManager?.getIntegratedTileForMapTile(entry.type, x, y, { mapGrid: currentMapGrid() })
  if (integratedTile?.image && integratedTile?.rect) {
    ctx.save()
    ctx.globalAlpha = 0.7
    ctx.drawImage(integratedTile.image, integratedTile.rect.x, integratedTile.rect.y, integratedTile.rect.width, integratedTile.rect.height, screenX, screenY, TILE_SIZE + 1, TILE_SIZE + 1)
    ctx.restore()
  }

  if (mapEditorState.boxStart) {
    const startX = Math.min(mapEditorState.boxStart.x, x)
    const startY = Math.min(mapEditorState.boxStart.y, y)
    const endX = Math.max(mapEditorState.boxStart.x, x)
    const endY = Math.max(mapEditorState.boxStart.y, y)
    ctx.save()
    ctx.strokeStyle = '#00b7ff'
    ctx.lineWidth = 2
    ctx.strokeRect(
      startX * TILE_SIZE - scrollOffset.x,
      startY * TILE_SIZE - scrollOffset.y,
      (endX - startX + 1) * TILE_SIZE,
      (endY - startY + 1) * TILE_SIZE
    )
    ctx.restore()
  }
}

export function lockMapEditor(reason) {
  mapEditorState.lockReason = reason
}

export function unlockMapEditor() {
  mapEditorState.lockReason = null
}

export function isMapEditorLocked() {
  return Boolean(mapEditorState.lockReason)
}

export function resetBrush() {
  mapEditorState.brushKind = 'tile'
  mapEditorState.brushPayload = null
  mapEditorState.previewKey = null
}

export function handleWheel(deltaY) {
  if (!mapEditorState.active) return
  cycleTile(deltaY < 0 ? 1 : -1)
}

export function setReliefBrushSize(size) {
  const n = Math.round(Number(size))
  mapEditorState.reliefBrushSize = Number.isFinite(n) ? Math.max(1, Math.min(5, n)) : 1
}

export function describeBrush() {
  if (mapEditorState.brushKind === 'relief') {
    const size = mapEditorState.reliefBrushSize
    const suffix = size > 1 ? ` ${size}×${size}` : ''
    return (mapEditorState.lowerLand ? 'Lower land' : 'Raise land') + suffix + ' · Shift to lower'
  }
  if (mapEditorState.brushKind === 'building') {
    return `Building: ${mapEditorState.brushPayload || ''}`
  }
  if (mapEditorState.brushKind === 'unit') {
    return `Unit: ${mapEditorState.brushPayload || ''}`
  }
  const entry = getPaletteEntry()
  return `${entry.label}${mapEditorState.randomMode ? ' (Random)' : ''}`
}

export function ensureMapEditPaused() {
  if (mapEditorState.active) {
    gameState.gamePaused = true
  }
}
