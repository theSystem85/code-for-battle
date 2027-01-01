import { setGamePauseIcon } from './pauseButtonIcon.js'
import { recordScopedProductionCompletion } from '../game/scopedProductionLedger.js'
import { isCivilianOrbitalPayloadType } from '../game/civilianOrbitalPayloads.js'
import { isRoundTransitionActive } from '../network/roundTransitionGuard.js'
import { isResumableHostActive, startResumableHost } from '../network/resumableGameRuntime.js'
import { getHangarStreetPreview, setHangarStreetPreview } from '../planning/hangarStreetPreview.js'
import { planHangarStreet } from '../planning/hangarStreet.js'
import { offerHangarStreet } from './hangarStreetPrompt.js'
import { isHost } from '../network/gameCommandSync.js'
import { completeProductionItem } from '../policies/completionReceipts.js'
// eventHandlers.js
// Handle game control and building placement event handlers

import { clearChainBuildState, gameState } from '../gameState.js'
import { productionQueue } from '../productionQueue.js'
import { setupMusicControls } from './musicControls.js'
import { initMasterVolumeControl } from './volumeControl.js'
import { buildingRepairHandler } from '../buildingRepairHandler.js'
import { buildingSellHandler } from '../buildingSellHandler.js'
import { buildingPowerDisconnectHandler } from '../buildingPowerDisconnectHandler.js'
import { refreshGameCursor } from '../inputHandler.js'
import { showNotification } from './notifications.js'
import { milestoneSystem } from '../game/milestoneSystem.js'
import { isInputFieldFocused } from '../utils/inputUtils.js'
import { getCurrentGame } from '../main.js'
import { broadcastBuildingPlace } from '../network/gameCommandSync.js'
import {
  canPlaceBuilding,
  createBuilding,
  placeBuilding,
  updatePowerSupply,
  buildingData,
  isTileValid
} from '../buildings.js'
import { updateDangerZoneMaps } from '../game/dangerZoneMap.js'
import { playSound } from '../sound.js'
import { savePlayerBuildPatterns } from '../savePlayerBuildPatterns.js'
import { TILE_SIZE, MAX_BUILDING_GAP_TILES } from '../config.js'
import { GAME_DEFAULT_CURSOR } from '../input/cursorStyles.js'
import { endMapEditOnPlay } from './mapEditorControls.js'
import { getPlayableViewportHeight, getPlayableViewportWidth } from '../utils/layoutMetrics.js'
import { getValidShipyardChainLength, mapBlueprintsToFootprints } from '../planning/blueprintPlanning.js'
import { isLocalPartyAutomationLocked } from '../network/multiplayerStore.js'
import {
  completeFinishedReplaySession,
  isReplayFinishedPaused,
  isReplayInteractionLocked,
  isReplayModeActive,
  recordReplayCommand
} from '../replaySystem.js'
import { runWithLoadingScreen } from './loadingScreen.js'

export class EventHandlers {
  constructor(canvasManager, factories, units, mapGrid, moneyEl, gameInstance = null) {
    this.canvasManager = canvasManager
    this.factories = factories
    this.units = units
    this.mapGrid = mapGrid
    this.moneyEl = moneyEl
    this.gameInstance = gameInstance
    this.mobileChainBuildGesture = null
    this.mobileChainBuildSuppressClickUntil = 0

    this.setupGameControls()
    this.setupBuildingPlacement()
    this.setupRepairAndSellModes()
    this.setupVolumeControl()
    this.setupMobileDropListeners()
  }

  setupGameControls() {
    const pauseBtn = document.getElementById('pauseBtn')
    const restartBtn = document.getElementById('restartBtn')

    // Pause/resume functionality
    pauseBtn.addEventListener('click', () => {
      if (isRoundTransitionActive()) return
      if (isResumableHostActive() && gameState.gamePaused) {
        void startResumableHost().catch(() => showNotification('Waiting for original participants to be ready.'))
        return
      }
      if (gameState.mapEditMode) {
        endMapEditOnPlay()
      }

      if (isReplayFinishedPaused()) {
        completeFinishedReplaySession()

        productionQueue.resumeProductionAfterUnpause()

        if (this.gameInstance && this.gameInstance.gameLoop && typeof this.gameInstance.gameLoop.resumeFromPause === 'function') {
          this.gameInstance.gameLoop.resumeFromPause()
        }
        return
      }

      gameState.gamePaused = !gameState.gamePaused

      // Update button icon based on game state
      setGamePauseIcon(gameState.gamePaused)

      // If the game was just unpaused, resume any pending productions
      if (!gameState.gamePaused) {
        productionQueue.resumeProductionAfterUnpause()

        if (this.gameInstance && this.gameInstance.gameLoop && typeof this.gameInstance.gameLoop.resumeFromPause === 'function') {
          this.gameInstance.gameLoop.resumeFromPause()
        }
      }
    })

    // Note: Initial button state is set in main.js setupUI() after gameState is initialized

    // Restart functionality
    restartBtn.addEventListener('click', async() => {
      if (isResumableHostActive()) { showNotification('Save this match and use the explicit saved-match resume controls.'); return }
      try {
        // Use the stored game instance first, fallback to dynamic import, then window
        let gameInstance = this.gameInstance

        if (!gameInstance) {
          // Fallback 1: Get the current game instance via static import
          gameInstance = getCurrentGame()
        }

        if (!gameInstance) {
          // Fallback 2: Try window.gameInstance
          gameInstance = window.gameInstance
        }

        if (gameInstance && typeof gameInstance.resetGame === 'function') {
          const result = await runWithLoadingScreen(() => gameInstance.resetGame(), {
            phase: 'restart',
            kicker: 'NEW BATTLE',
            detail: 'Rebuilding the battlefield',
            progress: null
          })
          if (result !== false) showNotification('Game restarted while preserving win/loss statistics')
        } else {
          window.logger.warn('Game instance not found or resetGame method missing, falling back to page reload')
          window.location.reload()
        }
      } catch (err) {
        console.error('Error in restart handler, falling back to page reload:', err)
        window.location.reload()
      }
    })

    // Background music toggle, next-song button and title tooltip
    setupMusicControls()

    // Handle escape key to exit building placement mode (without canceling the building)
    document.addEventListener('keydown', (e) => {
      // Don't handle keyboard shortcuts if an input field is focused
      if (isInputFieldFocused()) {
        return
      }

      if (e.key === 'Escape' && gameState.buildingPlacementMode) {
        e.preventDefault()
        e.stopPropagation()
        productionQueue.exitBuildingPlacementMode()
      }
    })
  }

  setupBuildingPlacement() {
    const gameCanvas = this.canvasManager.getGameCanvas()

    this.setupMobileChainBuildGesture(gameCanvas)
    const templates = document.getElementById('buildingTemplates')
    if (templates) templates.onclick = async() => {
      const { openTemplates } = await import('./buildingTemplateDialog.js')
      openTemplates(gameCanvas)
    }

    // Add building placement handling to the canvas click event
    gameCanvas.addEventListener('click', (e) => {
      if (gameState.mapEditMode) return
      if (performance.now() < this.mobileChainBuildSuppressClickUntil) {
        return
      }
      if (gameState.chainBuildMode) {
        this.handleChainBuildingPlacement(e)
      } else {
        this.handleBuildingPlacement(e)
      }
    })

    // Add mousemove event to show building placement overlay
    gameCanvas.addEventListener('mousemove', (e) => {
      if (gameState.mapEditMode) return
      if (gameState.chainBuildMode) {
        this.handleChainBuildingOverlay(e)
      } else {
        this.handleBuildingPlacementOverlay(e)
      }
    })

    // Drag and drop placement
    gameCanvas.addEventListener('dragover', (e) => {
      if (gameState.mapEditMode) return
      if (isReplayModeActive()) return
      if (gameState.draggedBuildingType) {
        e.preventDefault()
        gameState.buildingPlacementMode = true
        gameState.currentBuildingType = gameState.draggedBuildingType
        this.handleBuildingPlacementOverlay(e)
      } else if (gameState.draggedUnitType) {
        e.preventDefault()
      }
    })

    gameCanvas.addEventListener('dragleave', () => {
      if (gameState.mapEditMode) return
      if (gameState.draggedBuildingType) {
        gameState.buildingPlacementMode = false
      }
    })

    gameCanvas.addEventListener('drop', (e) => {
      if (gameState.mapEditMode) return
      if (isReplayModeActive()) return
      if (gameState.draggedBuildingType) {
        e.preventDefault()
        this.handleDragDropPlacement({
          kind: 'building',
          type: gameState.draggedBuildingType,
          button: gameState.draggedBuildingButton,
          clientX: e.clientX,
          clientY: e.clientY,
          shiftKey: Boolean(e.shiftKey)
        })
      } else if (gameState.draggedUnitType) {
        e.preventDefault()
        this.handleDragDropPlacement({
          kind: 'unit',
          type: gameState.draggedUnitType,
          button: gameState.draggedUnitButton,
          clientX: e.clientX,
          clientY: e.clientY
        })
      }
    })

    // Add building repair handling to the canvas click event
    gameCanvas.addEventListener('click', (e) => {
      if (gameState.mapEditMode || isReplayInteractionLocked()) return
      if (gameState.repairMode) buildingRepairHandler(e, gameState, gameCanvas, gameState.mapGrid, this.units, this.factories, productionQueue, this.moneyEl)
    })

    // Add building sell handling to the canvas click event
    gameCanvas.addEventListener('click', (e) => {
      if (gameState.mapEditMode || isReplayInteractionLocked()) return
      const sold = buildingSellHandler(e, gameState, gameCanvas, this.mapGrid, this.units, this.factories, this.moneyEl)
      if (sold) {
        refreshGameCursor(this.units)
        this.productionController?.updateVehicleButtonStates()
        this.productionController?.updateBuildingButtonStates()
      }
    })

    gameCanvas.addEventListener('click', (e) => {
      if (gameState.mapEditMode || isReplayInteractionLocked()) return
      buildingPowerDisconnectHandler(e, gameState, gameCanvas)
    })
  }

  setupMobileChainBuildGesture(gameCanvas) {
    if (!window.PointerEvent) {
      return
    }

    const HOLD_DELAY_MS = 220
    const EDGE_THRESHOLD = 28
    const EDGE_SCROLL_SPEED = 4

    const resetGestureState = () => {
      if (this.mobileChainBuildGesture?.holdTimer) {
        clearTimeout(this.mobileChainBuildGesture.holdTimer)
      }
      this.mobileChainBuildGesture = null
    }

    const clearMobilePaintMode = () => {
      gameState.mobileBuildPaintMode = false
      gameState.mobileBuildPaintType = null
      gameState.mobileBuildPaintButton = null
      gameState.mobileBuildPaintTiles = []
    }

    const toWorld = (event) => {
      const gameRect = gameCanvas.getBoundingClientRect()
      return {
        worldX: event.clientX - gameRect.left + gameState.scrollOffset.x,
        worldY: event.clientY - gameRect.top + gameState.scrollOffset.y
      }
    }

    const addPaintTile = (tileX, tileY) => {
      if (!gameState.mobileBuildPaintMode) {
        return
      }
      const tiles = gameState.mobileBuildPaintTiles
      const lastTile = tiles[tiles.length - 1]
      if (lastTile && lastTile.x === tileX && lastTile.y === tileY) {
        return
      }
      if (!tiles.some(tile => tile.x === tileX && tile.y === tileY)) {
        tiles.push({ x: tileX, y: tileY })
      }
    }

    const addPaintPath = (fromX, fromY, toX, toY) => {
      let x = fromX
      let y = fromY
      const dx = Math.abs(toX - fromX)
      const dy = Math.abs(toY - fromY)
      const sx = fromX < toX ? 1 : -1
      const sy = fromY < toY ? 1 : -1
      let err = dx - dy

      while (true) {
        addPaintTile(x, y)
        if (x === toX && y === toY) break
        const e2 = err * 2
        if (e2 > -dy) {
          err -= dy
          x += sx
        }
        if (e2 < dx) {
          err += dx
          y += sy
        }
      }
    }

    const applyMobilePlanningEdgeScroll = (event, rect, gesture) => {
      const mapGrid = gameState.mapGrid
      if (!Array.isArray(mapGrid) || mapGrid.length === 0 || !Array.isArray(mapGrid[0])) {
        return
      }
      const viewportWidth = getPlayableViewportWidth(gameCanvas)
      const viewportHeight = getPlayableViewportHeight(gameCanvas)
      const maxScrollX = Math.max(0, mapGrid[0].length * TILE_SIZE - viewportWidth)
      const maxScrollY = Math.max(0, mapGrid.length * TILE_SIZE - viewportHeight)

      let deltaX = 0
      let deltaY = 0
      if (event.clientX <= rect.left + EDGE_THRESHOLD) {
        deltaX = -EDGE_SCROLL_SPEED
      } else if (event.clientX >= rect.right - EDGE_THRESHOLD) {
        deltaX = EDGE_SCROLL_SPEED
      }
      if (event.clientY <= rect.top + EDGE_THRESHOLD) {
        deltaY = -EDGE_SCROLL_SPEED
      } else if (event.clientY >= rect.bottom - EDGE_THRESHOLD) {
        deltaY = EDGE_SCROLL_SPEED
      }

      if (deltaX !== 0 || deltaY !== 0) {
        gameState.scrollOffset.x = Math.max(0, Math.min(maxScrollX, gameState.scrollOffset.x + deltaX))
        gameState.scrollOffset.y = Math.max(0, Math.min(maxScrollY, gameState.scrollOffset.y + deltaY))
        gesture.lastClientX = event.clientX
        gesture.lastClientY = event.clientY
      }
    }

    const getBlueprintOccupiedTiles = () => {
      const occupiedTiles = new Set()
      ;(gameState.blueprints || []).forEach(bp => {
        const info = buildingData[bp.type]
        if (!info) {
          return
        }
        for (let y = 0; y < info.height; y++) {
          for (let x = 0; x < info.width; x++) {
            occupiedTiles.add(`${bp.x + x},${bp.y + y}`)
          }
        }
      })
      return occupiedTiles
    }

    const canPlaceWithoutBlueprintOverlap = (type, tileX, tileY, occupiedTiles, plannedTiles = []) => {
      const info = buildingData[type]
      if (!info) {
        return false
      }

      const planningBuildings = plannedTiles.map(tile => ({
        type,
        x: tile.x,
        y: tile.y,
        width: info.width,
        height: info.height,
        owner: gameState.humanPlayer
      }))

      if (!canPlaceBuilding(
        type,
        tileX,
        tileY,
        gameState.mapGrid || this.mapGrid,
        this.units,
        [...(gameState.buildings || []), ...planningBuildings],
        this.factories,
        gameState.humanPlayer
      )) {
        return false
      }

      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          if (occupiedTiles.has(`${tileX + x},${tileY + y}`)) {
            return false
          }
        }
      }

      return true
    }

    const addFootprintToOccupiedTiles = (type, tileX, tileY, occupiedTiles) => {
      const info = buildingData[type]
      if (!info) {
        return
      }

      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          occupiedTiles.add(`${tileX + x},${tileY + y}`)
        }
      }
    }

    const isWithinPlannedTileGap = (fromTile, toTile) => {
      if (!fromTile || !toTile) {
        return true
      }

      const deltaX = Math.abs(toTile.x - fromTile.x)
      const deltaY = Math.abs(toTile.y - fromTile.y)
      return Math.max(deltaX, deltaY) <= MAX_BUILDING_GAP_TILES
    }

    const queueMobilePaintedBuildings = () => {
      const buildingType = gameState.mobileBuildPaintType
      const button = gameState.mobileBuildPaintButton
      if (!buildingType || !button || !Array.isArray(gameState.mobileBuildPaintTiles) || gameState.mobileBuildPaintTiles.length === 0) {
        return
      }

      const occupiedTiles = getBlueprintOccupiedTiles()
      let lastQueuedTile = null
      const acceptedPlanningTiles = []

      gameState.mobileBuildPaintTiles.forEach(pos => {
        if (!isWithinPlannedTileGap(lastQueuedTile, pos)) {
          return
        }

        if (!canPlaceWithoutBlueprintOverlap(buildingType, pos.x, pos.y, occupiedTiles, acceptedPlanningTiles)) {
          return
        }

        const bp = { type: buildingType, x: pos.x, y: pos.y }
        gameState.blueprints.push(bp)
        if (productionQueue.addItem(buildingType, button, true, bp) === false) return
        addFootprintToOccupiedTiles(buildingType, pos.x, pos.y, occupiedTiles)
        acceptedPlanningTiles.push(pos)
        lastQueuedTile = pos
      })
    }

    gameCanvas.addEventListener('pointerdown', (event) => {
      if (event.pointerType !== 'touch') {
        return
      }
      if (!gameState.buildingPlacementMode || !gameState.currentBuildingType) {
        return
      }

      const { worldX, worldY } = toWorld(event)
      const tileX = Math.floor(worldX / TILE_SIZE)
      const tileY = Math.floor(worldY / TILE_SIZE)

      this.mobileChainBuildGesture = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        lastClientX: event.clientX,
        lastClientY: event.clientY,
        startTileX: tileX,
        startTileY: tileY,
        lastTileX: tileX,
        lastTileY: tileY,
        holdTimer: null,
        held: false,
        active: false
      }

      // Touch has no hover event, so drive the same placement-preview state as
      // desktop as soon as a finger rests on the battlefield.
      this.handleBuildingPlacementOverlay(event)

      this.mobileChainBuildGesture.holdTimer = window.setTimeout(() => {
        if (!this.mobileChainBuildGesture || this.mobileChainBuildGesture.pointerId !== event.pointerId) {
          return
        }
        this.mobileChainBuildGesture.held = true
      }, HOLD_DELAY_MS)
    }, { passive: true })

    gameCanvas.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'touch' || !this.mobileChainBuildGesture || this.mobileChainBuildGesture.pointerId !== event.pointerId) {
        return
      }

      const gesture = this.mobileChainBuildGesture
      this.handleBuildingPlacementOverlay(event)
      const moveDistance = Math.hypot(
        event.clientX - gesture.startClientX,
        event.clientY - gesture.startClientY
      )

      if (!gesture.held && moveDistance > 10) {
        resetGestureState()
        return
      }

      if (gesture.held && !gesture.active && moveDistance > 10) {
        const currentType = gameState.currentBuildingType
        const buttonRef = productionQueue.completedBuildings.find(building => building.type === currentType)?.button || null
        const occupiedTiles = getBlueprintOccupiedTiles()
        if (!currentType || !buttonRef || !canPlaceWithoutBlueprintOverlap(currentType, gesture.startTileX, gesture.startTileY, occupiedTiles, [])) {
          return
        }

        gesture.active = true
        gameState.mobileBuildPaintMode = true
        gameState.mobileBuildPaintType = currentType
        gameState.mobileBuildPaintButton = buttonRef
        gameState.mobileBuildPaintTiles = []
        addPaintTile(gesture.startTileX, gesture.startTileY)
      }

      if (gesture.active) {
        const gameRect = gameCanvas.getBoundingClientRect()
        applyMobilePlanningEdgeScroll(event, gameRect, gesture)

        const worldX = event.clientX - gameRect.left + gameState.scrollOffset.x
        const worldY = event.clientY - gameRect.top + gameState.scrollOffset.y
        const tileX = Math.floor(worldX / TILE_SIZE)
        const tileY = Math.floor(worldY / TILE_SIZE)

        addPaintPath(gesture.lastTileX, gesture.lastTileY, tileX, tileY)
        gesture.lastTileX = tileX
        gesture.lastTileY = tileY

        gameState.selectionActive = false
        gameState.selectionStart = { x: 0, y: 0 }
        gameState.selectionEnd = { x: 0, y: 0 }
      }
    }, { passive: true })

    const finalizeMobileChainGesture = (event) => {
      if (event.pointerType !== 'touch' || !this.mobileChainBuildGesture || this.mobileChainBuildGesture.pointerId !== event.pointerId) {
        return
      }

      const gestureWasActive = this.mobileChainBuildGesture.active
      resetGestureState()

      this.mobileChainBuildSuppressClickUntil = performance.now() + 250
      if (event.type === 'pointercancel') {
        return
      }

      if (gestureWasActive) {
        queueMobilePaintedBuildings()
        clearMobilePaintMode()
        gameState.chainBuildMode = false
        gameState.chainBuildingType = null
        gameState.chainBuildingButton = null
        gameState.chainBuildPrimed = false
        return
      }

      this.handleBuildingPlacementOverlay(event)
      this.handleBuildingPlacement(event)
      // An invalid release is the touch cancellation gesture. Keep the
      // completed building available, but close placement mode and its overlay.
      if (gameState.buildingPlacementMode) {
        productionQueue.exitBuildingPlacementMode()
      }
    }

    gameCanvas.addEventListener('pointerup', finalizeMobileChainGesture, { passive: true })
    gameCanvas.addEventListener('pointercancel', finalizeMobileChainGesture, { passive: true })

  }

  setupMobileDropListeners() {
    document.addEventListener('mobile-production-drop', (event) => {
      if (!event || !event.detail) {
        return
      }
      this.handleDragDropPlacement(event.detail)
    })
  }

  handleDragDropPlacement(detail) {
    if (!detail || !detail.type || !detail.button) {
      return
    }

    if (isReplayModeActive() || isLocalPartyAutomationLocked()) {
      showNotification('Build commands are disabled while replay mode or host-party automation is active.')
      return
    }

    // FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405) / FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406):
    // civilian orbital payloads complete as abstract owned purchases and are
    // never placed on the map. This covers the desktop canvas drop and the
    // mobile production drop alike.
    if (detail.kind === 'building' && isCivilianOrbitalPayloadType(detail.type)) {
      showNotification('Orbital payloads are not placed on the map.')
      gameState.draggedBuildingType = null
      gameState.draggedBuildingButton = null
      gameState.chainBuildPrimed = false
      return
    }

    const { kind, type, button, clientX, clientY } = detail
    const shiftHeld = typeof detail.shiftKey === 'boolean' ? detail.shiftKey : gameState.shiftKeyDown
    const gameCanvas = this.canvasManager.getGameCanvas()
    if (!gameCanvas) {
      return
    }

    const rect = gameCanvas.getBoundingClientRect()
    const insideCanvas = clientX >= rect.left && clientX <= rect.right &&
      clientY >= rect.top && clientY <= rect.bottom

    if (!insideCanvas) {
      return
    }

    const mouseX = clientX - rect.left + gameState.scrollOffset.x
    const mouseY = clientY - rect.top + gameState.scrollOffset.y
    const tileX = Math.floor(mouseX / TILE_SIZE)
    const tileY = Math.floor(mouseY / TILE_SIZE)

    if (kind === 'building') {
      const planningBuildings = mapBlueprintsToFootprints(gameState.blueprints || [], gameState.humanPlayer)
      if (canPlaceBuilding(type, tileX, tileY, gameState.mapGrid, this.units, [...gameState.buildings, ...planningBuildings], this.factories, gameState.humanPlayer)) {
        const blueprint = { type, x: tileX, y: tileY }
        if (!gameState.blueprints) {
          gameState.blueprints = []
        }
        gameState.blueprints.push(blueprint)
        if (productionQueue.addItem(type, button, true, blueprint) === false) {
          gameState.buildingPlacementMode = false
          gameState.currentBuildingType = null
          gameState.draggedBuildingType = null
          gameState.draggedBuildingButton = null
          clearChainBuildState()
          return
        }
        showNotification(`Blueprint placed for ${buildingData[type].displayName}`)

        if (gameState.chainBuildPrimed && shiftHeld) {
          gameState.chainBuildMode = true
          gameState.chainStartX = tileX
          gameState.chainStartY = tileY
          gameState.chainBuildingType = type
          gameState.chainBuildingButton = button
          gameState.chainBuildPrimed = false
        }
      } else {
        showNotification('Invalid blueprint location')
      }

      gameState.buildingPlacementMode = false
      gameState.currentBuildingType = null
      gameState.draggedBuildingType = null
      gameState.draggedBuildingButton = null
      gameState.chainBuildPrimed = false
    } else if (kind === 'unit') {
      productionQueue.addItem(type, button, false, null, { x: tileX, y: tileY })
      showNotification(`Queued ${type} with rally point`)
      gameState.draggedUnitType = null
      gameState.draggedUnitButton = null
    }
  }

  handleBuildingPlacement(e) {
    const gameCanvas = this.canvasManager.getGameCanvas()

    if (isReplayModeActive() || isReplayInteractionLocked() || isLocalPartyAutomationLocked()) return

    if (gameState.buildingPlacementMode && gameState.currentBuildingType) {
      const mouseX = e.clientX - gameCanvas.getBoundingClientRect().left + gameState.scrollOffset.x
      const mouseY = e.clientY - gameCanvas.getBoundingClientRect().top + gameState.scrollOffset.y

      // Convert to tile coordinates
      const tileX = Math.floor(mouseX / TILE_SIZE)
      const tileY = Math.floor(mouseY / TILE_SIZE)

      // Get building data
      const buildingType = gameState.currentBuildingType

      try {
        // Check if placement is valid - pass buildings and factories arrays
        const planningBuildings = mapBlueprintsToFootprints(gameState.blueprints || [], gameState.humanPlayer)
        if (canPlaceBuilding(buildingType, tileX, tileY, gameState.mapGrid, this.units, [...gameState.buildings, ...planningBuildings], this.factories, gameState.humanPlayer)) {
          // Create and place the building
          const newBuilding = createBuilding(buildingType, tileX, tileY)

          // Add owner property to the building
          newBuilding.owner = gameState.humanPlayer

          // Add the building to gameState.buildings
          if (!gameState.buildings) {
            gameState.buildings = []
          }
          gameState.buildings.push(newBuilding)
          updateDangerZoneMaps(gameState)

          // Mark building tiles in the map grid
          placeBuilding(newBuilding, this.mapGrid)

          // Update power supply
          updatePowerSupply(gameState.buildings, gameState)
          if (productionQueue.completedBuildings.some(item => item.type === buildingType)) recordScopedProductionCompletion(gameState, 'building', newBuilding)

          // Broadcast building placement to other players in multiplayer
          broadcastBuildingPlace(buildingType, tileX, tileY, gameState.humanPlayer, (() => {
            const id = productionQueue.completedBuildings.find(item => item.type === buildingType)?.completionReceiptId
            return id ? { receiptId: id, itemId: `${id}:building` } : null
          })())
          recordReplayCommand({
            type: 'build_place',
            buildingType,
            tilePosition: { space: 'tile', x: tileX, y: tileY },
            owner: gameState.humanPlayer
          }, { source: 'human' })

          // Exit placement mode
          gameState.buildingPlacementMode = false
          gameState.currentBuildingType = null
          clearChainBuildState()

          // Remove ready-for-placement class from the button
          document.querySelectorAll('.ready-for-placement').forEach(button => {
            button.classList.remove('ready-for-placement')
          })          // Remove the placed building from the completed buildings array
          const completedBuildingIndex = productionQueue.completedBuildings.findIndex(
            building => building.type === buildingType
          )
          let placedBuildingButton = null
          if (completedBuildingIndex !== -1) {
            placedBuildingButton = productionQueue.completedBuildings[completedBuildingIndex].button
            if (isHost() || !gameState.multiplayerSession?.isRemote) completeProductionItem(productionQueue.completedBuildings[completedBuildingIndex].completionReceiptId)
            productionQueue.completedBuildings.splice(completedBuildingIndex, 1)
          }

          // Update the ready counter for the button that had a building placed
          if (placedBuildingButton) {
            productionQueue.updateReadyBuildingCounter(placedBuildingButton)
          }

          // Restore ready-for-placement class for buttons that still have completed buildings
          productionQueue.completedBuildings.forEach(building => {
            if (!building.button.classList.contains('ready-for-placement')) {
              building.button.classList.add('ready-for-placement')
            }
            // Update ready building counter for remaining buildings
            productionQueue.updateReadyBuildingCounter(building.button)
          })

          if (productionQueue.reconcileBuildingLimits() && !productionQueue.currentBuilding) productionQueue.startNextBuildingProduction()
          productionQueue.advanceReadyBuildingPlacement()

          // Suppress rapid sound spam for mass street placement.
          if (buildingType !== 'street') {
            playSound('buildingPlaced')
          }

          // Show notification
          showNotification(`${buildingData[buildingType].displayName} constructed`)

          // Check for milestones after building placement
          milestoneSystem.checkMilestones(gameState)

          // Save player building patterns
          savePlayerBuildPatterns(buildingType)

          // UPDATE: Update button states after successful placement
          if (this.productionController) {
            this.productionController.updateVehicleButtonStates()
            this.productionController.updateBuildingButtonStates()
            // Sync tech tree to unlock new units based on new buildings
            this.productionController.syncTechTreeWithBuildings()
          }
          offerHangarStreet(newBuilding, gameState, this.units, this.factories, productionQueue)
        } else {
          // The civilian construction pilot can report the same neutral UI feedback.
          if (buildingType === 'powerPlant') showNotification('Power Plant placement blocked.')
          playSound('constructionObstructed', 1.0, 0, true)
        }
      } catch (error) {
        console.error('Error during building placement:', error)
        showNotification('Error placing building: ' + error.message, 5000)
        playSound('error')
      }
    }
  }

  handleBuildingPlacementOverlay(e) {
    const gameCanvas = this.canvasManager.getGameCanvas()

    if (isReplayModeActive() || isReplayInteractionLocked()) return

    if (gameState.buildingPlacementMode && gameState.currentBuildingType) {
      const mouseX = e.clientX - gameCanvas.getBoundingClientRect().left + gameState.scrollOffset.x
      const mouseY = e.clientY - gameCanvas.getBoundingClientRect().top + gameState.scrollOffset.y

      // Update cursor position for the overlay renderer
      gameState.cursorX = mouseX
      gameState.cursorY = mouseY
      if (gameState.currentBuildingType === 'planeFactory') {
        const x = Math.floor(mouseX / TILE_SIZE)
        const y = Math.floor(mouseY / TILE_SIZE)
        if (!getHangarStreetPreview(gameState, x, y)) {
          setHangarStreetPreview(gameState, x, y, planHangarStreet(gameState, { x, y }))
        }
      }

      // Force a redraw to show the overlay - this will be handled by the game loop
      // No need to manually trigger rendering here as the game loop handles it
    }
  }

  computeChainPositions(startX, startY, endX, endY, info) {
    const dx = endX - startX
    const dy = endY - startY
    const horizontal = Math.abs(dx) >= Math.abs(dy)
    const stepX = horizontal ? (dx >= 0 ? info.width : -info.width) : 0
    const stepY = horizontal ? 0 : (dy >= 0 ? info.height : -info.height)
    const count = horizontal
      ? Math.floor(Math.abs(dx) / info.width)
      : Math.floor(Math.abs(dy) / info.height)
    const positions = []
    for (let i = 1; i <= count; i++) {
      positions.push({ x: startX + stepX * i, y: startY + stepY * i })
    }
    return positions
  }


  handleChainBuildingPlacement(e) {
    const gameCanvas = this.canvasManager.getGameCanvas()

    if (isReplayModeActive()) return
    if (!gameState.chainBuildMode || !gameState.chainBuildingType) return

    const mouseX =
      e.clientX - gameCanvas.getBoundingClientRect().left + gameState.scrollOffset.x
    const mouseY =
      e.clientY - gameCanvas.getBoundingClientRect().top + gameState.scrollOffset.y

    const tileX = Math.floor(mouseX / TILE_SIZE)
    const tileY = Math.floor(mouseY / TILE_SIZE)

    const info = buildingData[gameState.chainBuildingType]
    const positions = this.computeChainPositions(
      gameState.chainStartX,
      gameState.chainStartY,
      tileX,
      tileY,
      info
    )

    let validPositions
    if (gameState.chainBuildingType === 'shipyard') {
      const count = getValidShipyardChainLength(positions, gameState.mapGrid || this.mapGrid, this.units, gameState.buildings, this.factories, gameState)
      validPositions = positions.slice(0, count)
    } else {
      const occ = new Set()
      gameState.blueprints.forEach(bp => {
        const bi = buildingData[bp.type]
        for (let y = 0; y < bi.height; y++) {
          for (let x = 0; x < bi.width; x++) {
            occ.add(`${bp.x + x},${bp.y + y}`)
          }
        }
      })

      validPositions = []
      for (const pos of positions) {
        let valid = true
        for (let y = 0; y < info.height; y++) {
          for (let x = 0; x < info.width; x++) {
            const tx = pos.x + x
            const ty = pos.y + y
            if (!isTileValid(tx, ty, this.mapGrid, this.units, [], [], gameState.chainBuildingType) || occ.has(`${tx},${ty}`)) {
              valid = false
              break
            }
          }
          if (!valid) break
        }
        if (!valid) break
        validPositions.push(pos)
        for (let y = 0; y < info.height; y++) {
          for (let x = 0; x < info.width; x++) {
            occ.add(`${pos.x + x},${pos.y + y}`)
          }
        }
      }
    }

    validPositions.forEach(p => {
      const bp = { type: gameState.chainBuildingType, x: p.x, y: p.y }
      gameState.blueprints.push(bp)
      productionQueue.addItem(gameState.chainBuildingType, gameState.chainBuildingButton, true, bp)
    })

    if (validPositions.length > 0) {
      const last = validPositions[validPositions.length - 1]
      gameState.chainStartX = last.x
      gameState.chainStartY = last.y
    }

    clearChainBuildState()
  }

  handleChainBuildingOverlay(e) {
    const gameCanvas = this.canvasManager.getGameCanvas()

    if (gameState.chainBuildMode && gameState.chainBuildingType) {
      const mouseX =
        e.clientX - gameCanvas.getBoundingClientRect().left + gameState.scrollOffset.x
      const mouseY =
        e.clientY - gameCanvas.getBoundingClientRect().top + gameState.scrollOffset.y

      gameState.cursorX = mouseX
      gameState.cursorY = mouseY
    }
  }

  setupRepairAndSellModes() {
    const gameCanvas = this.canvasManager.getGameCanvas()

    // Add repair button functionality
    document.getElementById('repairBtn').addEventListener('click', () => {
      if (isReplayModeActive() || isReplayInteractionLocked()) {
        showNotification('Replay mode: repair commands are disabled.')
        return
      }
      gameState.repairMode = !gameState.repairMode
      // Update button appearance
      const repairBtn = document.getElementById('repairBtn')
      if (gameState.repairMode) {
        repairBtn.classList.add('active')
        showNotification('Repair mode activated. Click on a building to repair it.')

        // Turn off sell mode if it's active
        if (gameState.sellMode) {
          gameState.sellMode = false
          document.getElementById('sellBtn').classList.remove('active')
        }
        if (gameState.powerDisconnectMode) {
          gameState.powerDisconnectMode = false
          const powerButton = document.getElementById('powerDisconnectBtn')
          powerButton?.classList.remove('active')
          powerButton?.setAttribute('aria-pressed', 'false')
          gameCanvas.classList.remove('power-disconnect-mode', 'power-disconnect-blocked-mode')
        }

        // Use CSS class for cursor
        gameCanvas.classList.add('repair-mode')
      } else {
        repairBtn.classList.remove('active')
        showNotification('Repair mode deactivated.')

        // Remove CSS cursor class
        gameCanvas.classList.remove('repair-mode', 'repair-blocked-mode')

        // Reset cursor to default
        gameCanvas.style.cursor = GAME_DEFAULT_CURSOR
      }
      // Exit building placement mode if active (don't cancel the building)
      if (gameState.buildingPlacementMode) {
        productionQueue.exitBuildingPlacementMode()
      }
    })

    // Add sell button functionality
    document.getElementById('sellBtn').addEventListener('click', () => {
      if (isReplayModeActive() || isReplayInteractionLocked()) {
        showNotification('Replay mode: sell commands are disabled.')
        return
      }
      gameState.sellMode = !gameState.sellMode
      // Update button appearance
      const sellBtn = document.getElementById('sellBtn')
      if (gameState.sellMode) {
        gameState.sellPlanCancellationPreview = null
        sellBtn.classList.add('active')
        showNotification('Sell mode activated. Buildings sell at 70%. Fully repaired units near a Vehicle Workshop sell at 66%.')

        // Turn off repair mode if it's active
        if (gameState.repairMode) {
          gameState.repairMode = false
          document.getElementById('repairBtn').classList.remove('active')
        }
        if (gameState.powerDisconnectMode) {
          gameState.powerDisconnectMode = false
          const powerButton = document.getElementById('powerDisconnectBtn')
          powerButton?.classList.remove('active')
          powerButton?.setAttribute('aria-pressed', 'false')
          gameCanvas.classList.remove('power-disconnect-mode', 'power-disconnect-blocked-mode')
        }

        // Use CSS class for cursor
        gameCanvas.classList.add('sell-mode')
      } else {
        sellBtn.classList.remove('active')
        gameState.sellPlanCancellationPreview = null
        showNotification('Sell mode deactivated.')

        // Remove CSS cursor class
        gameCanvas.classList.remove('sell-mode', 'sell-blocked-mode')

        // Reset cursor to default
        gameCanvas.style.cursor = GAME_DEFAULT_CURSOR
      }
      // Exit building placement mode if active (don't cancel the building)
      if (gameState.buildingPlacementMode) {
        productionQueue.exitBuildingPlacementMode()
      }
    })

    const powerDisconnectBtn = document.getElementById('powerDisconnectBtn')
    powerDisconnectBtn?.addEventListener('click', () => {
      if (isReplayModeActive() || isReplayInteractionLocked()) {
        showNotification('Replay mode: power commands are disabled.')
        return
      }
      gameState.powerDisconnectMode = !gameState.powerDisconnectMode
      if (gameState.powerDisconnectMode) {
        powerDisconnectBtn.classList.add('active')
        powerDisconnectBtn.setAttribute('aria-pressed', 'true')
        showNotification('Power mode activated. Click an ordinary civilian building to toggle power.')

        if (gameState.repairMode) {
          gameState.repairMode = false
          document.getElementById('repairBtn')?.classList.remove('active')
          gameCanvas.classList.remove('repair-mode', 'repair-blocked-mode')
        }
        if (gameState.sellMode) {
          gameState.sellMode = false
          document.getElementById('sellBtn')?.classList.remove('active')
          gameCanvas.classList.remove('sell-mode', 'sell-blocked-mode')
        }
        gameCanvas.classList.add('power-disconnect-mode')
      } else {
        powerDisconnectBtn.classList.remove('active')
        powerDisconnectBtn.setAttribute('aria-pressed', 'false')
        showNotification('Power mode deactivated.')
        gameCanvas.classList.remove('power-disconnect-mode', 'power-disconnect-blocked-mode')
        gameCanvas.style.cursor = GAME_DEFAULT_CURSOR
      }
      if (gameState.buildingPlacementMode) {
        productionQueue.exitBuildingPlacementMode()
      }
    })
  }

  setProductionController(productionController) {
    this.productionController = productionController
  }

  setupVolumeControl() {
    initMasterVolumeControl()
  }
}
