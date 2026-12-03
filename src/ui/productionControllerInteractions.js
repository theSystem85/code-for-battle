import { TILE_SIZE } from '../config.js'
import { gameState } from '../gameState.js'
import {
  getPlayableViewportHeight,
  getPlayableViewportWidth,
  getSafeAreaInset,
  getMobileActionBarWidth
} from '../utils/layoutMetrics.js'
import { isReplayModeActive } from '../replaySystem.js'

const MOBILE_EDGE_SCROLL_THRESHOLD = 20
const MOBILE_EDGE_SCROLL_SPEED_PER_MS = 0.14
const MOBILE_EDGE_SCROLL_DEFAULT_FRAME_MS = 16
const MOBILE_EDGE_SCROLL_MAX_FRAME_MS = 64
const PRODUCTION_TAP_MOVE_THRESHOLD = 5
const LANDSCAPE_SCROLL_SETTLE_MS = 50

export function attachMobileDragHandlers(controller, button, detail) {
  if (!window.PointerEvent) {
    return
  }

  button.addEventListener('pointerdown', (event) => {
    // Mouse input already has reliable native click and HTML drag/drop. Running
    // the touch gesture state machine for it races dragstart/drop on desktop.
    if (event.pointerType !== 'touch') {
      return
    }
    if (isReplayModeActive() || gameState.gamePaused || button.classList.contains('disabled')) {
      return
    }

    controller.suppressNextClick = false
    controller.productionBarWasDragged = false

    const state = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      mode: null,
      moved: false,
      scrolled: false,
      detail,
      button
    }

    const lockables = []
    const sidebarScroll = document.getElementById('sidebarScroll')
    const sidebar = document.getElementById('sidebar')
    const mobileBuildMenu = button.closest('#mobileBuildMenuContainer')
    const mobileProductionScroll = mobileBuildMenu ? button.closest('#production') : null
    const sidebarProductionScroll = button.closest('#sidebar.expanded-left-sidebar #productionTabContent .tab-content')

    const captureLockState = (element) => {
      if (!element) {
        return
      }
      lockables.push({
        element,
        previousTouchAction: element.style.touchAction,
        previousOverflowX: element.style.overflowX,
        previousOverflowY: element.style.overflowY,
        previousWebkitOverflowScrolling: element.style.webkitOverflowScrolling,
        applied: false
      })
    }

    const isInMobileBuildMenu = Boolean(mobileBuildMenu)
    const isMobileLandscapeBar = isInMobileBuildMenu && (
      mobileBuildMenu.dataset.orientation === 'landscape' ||
      document.body?.classList.contains('mobile-landscape')
    )
    if (isInMobileBuildMenu) {
      captureLockState(mobileProductionScroll)
      captureLockState(mobileBuildMenu)
    } else {
      captureLockState(sidebarProductionScroll)
      captureLockState(sidebarScroll)
      captureLockState(sidebar)
    }

    if (lockables.length > 0) {
      state.scrollLocks = lockables
      state.applyScrollLocks = () => {
        if (state.scrollLocksApplied) {
          return
        }
        lockables.forEach(lock => {
          if (!lock.element) {
            return
          }
          lock.element.style.touchAction = 'none'
          lock.element.style.overflowX = 'hidden'
          lock.element.style.overflowY = 'hidden'
          lock.element.style.webkitOverflowScrolling = 'auto'
          lock.applied = true
        })
        state.scrollLocksApplied = true
      }
      state.releaseScrollLocks = () => {
        lockables.forEach(lock => {
          if (!lock.element || !lock.applied) {
            return
          }
          const {
            element,
            previousTouchAction,
            previousOverflowX,
            previousOverflowY,
            previousWebkitOverflowScrolling
          } = lock
          element.style.touchAction = previousTouchAction || ''
          element.style.overflowX = previousOverflowX || ''
          element.style.overflowY = previousOverflowY || ''
          element.style.webkitOverflowScrolling = previousWebkitOverflowScrolling || ''
          lock.applied = false
        })
      }
    }

    state.scrollLocksApplied = false

    // In the expanded sidebar, scroll the grid but start a build drag at the sidebar edge.
    const dragBoundary = isInMobileBuildMenu
      ? (mobileProductionScroll || mobileBuildMenu)
      : (sidebarScroll || sidebar)

    state.interactionElement = sidebarProductionScroll || dragBoundary || button

    const initialScrollLeft = state.interactionElement.scrollLeft || 0
    const initialScrollTop = state.interactionElement.scrollTop || 0
    const handleScroll = () => {
      state.scrolled = true
      state.mode = 'scroll'
      if (!state.releasePending) {
        controller.productionBarWasDragged = true
      }
    }
    state.interactionElement.addEventListener('scroll', handleScroll, { passive: true })
    let scrollListenerAttached = true
    const detachScrollListener = () => {
      if (!scrollListenerAttached) {
        return
      }
      state.interactionElement.removeEventListener('scroll', handleScroll)
      scrollListenerAttached = false
    }

    controller.mobileDragState = state

    const handleMove = (moveEvent) => {
      if (moveEvent.pointerId !== state.pointerId) {
        return
      }

      const deltaX = moveEvent.clientX - state.startX
      const deltaY = moveEvent.clientY - state.startY
      if (Math.hypot(deltaX, deltaY) >= PRODUCTION_TAP_MOVE_THRESHOLD) {
        state.moved = true
        controller.productionBarWasDragged = true
      }
      const pointerOutsideBar = (() => {
        const bounds = (dragBoundary || button).getBoundingClientRect()
        return (
          moveEvent.clientX < bounds.left ||
          moveEvent.clientX > bounds.right ||
          moveEvent.clientY < bounds.top ||
          moveEvent.clientY > bounds.bottom
        )
      })()

      const activateDrag = () => {
        if (state.mode === 'drag') {
          return
        }
        if (typeof state.applyScrollLocks === 'function') {
          state.applyScrollLocks()
        }
        state.active = true
        state.mode = 'drag'
        controller.suppressNextClick = true
        if (detail.kind === 'building') {
          gameState.draggedBuildingType = detail.type
          gameState.draggedBuildingButton = button
          gameState.buildingPlacementMode = true
          gameState.currentBuildingType = detail.type
        } else if (detail.kind === 'unit') {
          gameState.draggedUnitType = detail.type
          gameState.draggedUnitButton = button
        }
      }

      if (!state.mode) {
        if (state.moved && pointerOutsideBar) {
          activateDrag()
        } else if (state.moved) {
          // Movement inside the action bar belongs to its native scroller. A
          // production drag begins only after the pointer leaves the bar.
          state.mode = 'scroll'
        }
      } else if (state.mode === 'scroll' && pointerOutsideBar) {
        activateDrag()
      }

      if (state.active && state.mode === 'drag') {
        moveEvent.preventDefault()
        controller.updateMobileDragHover(moveEvent, detail)
      }
    }

    const handleTouchMove = (touchEvent) => {
      const touch = touchEvent.touches?.[0] || touchEvent.changedTouches?.[0]
      if (!touch) {
        return
      }

      if (Math.hypot(touch.clientX - state.startX, touch.clientY - state.startY) >= PRODUCTION_TAP_MOVE_THRESHOLD) {
        // Native scrolling can consume pointermove before it reaches window.
        // touchmove remains observable and is the authoritative bar-drag flag.
        state.moved = true
        controller.productionBarWasDragged = true
        if (!state.active) {
          state.mode = 'scroll'
        }
      }
    }

    const handleEnd = (endEvent) => {
      if (endEvent.pointerId !== state.pointerId) {
        return
      }

      window.removeEventListener('pointermove', handleMove, true)
      window.removeEventListener('pointerup', handleEnd, true)
      window.removeEventListener('pointercancel', handleEnd, true)
      window.removeEventListener('touchmove', handleTouchMove, true)

      const scrollPositionChanged = (state.interactionElement.scrollLeft || 0) !== initialScrollLeft ||
        (state.interactionElement.scrollTop || 0) !== initialScrollTop

      const endX = Number.isFinite(endEvent.clientX) ? endEvent.clientX : state.startX
      const endY = Number.isFinite(endEvent.clientY) ? endEvent.clientY : state.startY
      if (Math.hypot(endX - state.startX, endY - state.startY) >= PRODUCTION_TAP_MOVE_THRESHOLD) {
        // Some mobile browsers coalesce or consume pointermove during native
        // scrolling. The release coordinate is the final independent guard.
        state.moved = true
        state.mode = state.mode || 'scroll'
        controller.productionBarWasDragged = true
      }

      if (scrollPositionChanged || state.scrolled || endEvent.type === 'pointercancel') {
        controller.productionBarWasDragged = true
      }

      const barWasDragged = controller.productionBarWasDragged

      const dispatchTapActivation = () => {
        button.dispatchEvent(new CustomEvent('production-button-activate', {
          bubbles: false,
          detail: { clientX: endEvent.clientX, clientY: endEvent.clientY }
        }))
      }

      if (endEvent.type !== 'pointercancel' && state.active && state.mode === 'drag') {
        detachScrollListener()
        document.dispatchEvent(new CustomEvent('mobile-production-drop', {
          detail: {
            kind: detail.kind,
            type: detail.type,
            button,
            clientX: endEvent.clientX,
            clientY: endEvent.clientY
          }
        }))
      } else if (endEvent.type !== 'pointercancel' && !barWasDragged) {
        button._suppressCompatibilityClick = true
        if (isMobileLandscapeBar) {
          // iOS performs overflow scrolling asynchronously in landscape and
          // may update scrollTop/emit scroll only after pointerup. Preserve the
          // lossless custom activation path, but give the asynchronous scroller
          // a short fixed window to veto it even on 120 Hz displays.
          state.releasePending = true
          const finishLandscapeTapDecision = () => {
            detachScrollListener()
            const lateScrollPositionChanged =
              (state.interactionElement.scrollLeft || 0) !== initialScrollLeft ||
              (state.interactionElement.scrollTop || 0) !== initialScrollTop
            if (!state.scrolled && !lateScrollPositionChanged) {
              dispatchTapActivation()
            }
          }
          window.setTimeout(finishLandscapeTapDecision, LANDSCAPE_SCROLL_SETTLE_MS)
        } else {
          detachScrollListener()
          // Portrait and sidebar taps activate on pointerup so rapid repeated
          // upper/lower taps remain immediate and lossless.
          dispatchTapActivation()
        }
      } else {
        detachScrollListener()
        button._suppressCompatibilityClick = true
      }

      // The release decision above must consume the flag before a future
      // gesture can reset it.
      controller.productionBarWasDragged = false

      if (detail.kind === 'building' && gameState.draggedBuildingType === detail.type) {
        gameState.draggedBuildingType = null
        gameState.draggedBuildingButton = null
        gameState.buildingPlacementMode = false
        gameState.currentBuildingType = null
      } else if (detail.kind === 'unit' && gameState.draggedUnitType === detail.type) {
        gameState.draggedUnitType = null
        gameState.draggedUnitButton = null
      }

      if (typeof state.releaseScrollLocks === 'function') {
        state.releaseScrollLocks()
      }

      state.scrollLocks = null
      state.applyScrollLocks = null
      state.releaseScrollLocks = null
      state.scrollLocksApplied = false

      controller.mobileDragState = null
      controller.lastMobileEdgeScrollTime = null
    }

    window.addEventListener('pointermove', handleMove, { passive: false, capture: true })
    window.addEventListener('pointerup', handleEnd, { passive: false, capture: true })
    window.addEventListener('pointercancel', handleEnd, { passive: false, capture: true })
    window.addEventListener('touchmove', handleTouchMove, { passive: true, capture: true })
  })

  button.addEventListener('click', (event) => {
    if (button._suppressCompatibilityClick) {
      button._suppressCompatibilityClick = false
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    if (controller.suppressNextClick) {
      event.preventDefault()
      event.stopImmediatePropagation()
      controller.suppressNextClick = false
    }
  }, true)
}

export function isUpperHalfClick(_controller, event, button) {
  if (!button) {
    return true
  }

  const rect = button.getBoundingClientRect()
  if (!rect || rect.height === 0) {
    return true
  }

  let clientY = typeof event?.clientY === 'number' ? event.clientY : event?.detail?.clientY

  if (!Number.isFinite(clientY)) {
    const touch = event?.changedTouches?.[0] || event?.touches?.[0]
    if (touch && typeof touch.clientY === 'number') {
      clientY = touch.clientY
    }
  }

  if (!Number.isFinite(clientY)) {
    return true
  }

  const relativeY = clientY - rect.top
  if (!Number.isFinite(relativeY)) {
    return true
  }

  return relativeY <= rect.height / 2
}

export function showStackDirectionIndicator(_controller, button, direction) {
  if (!button) {
    return
  }

  let indicator = button.querySelector('.stack-direction-indicator')
  if (!indicator) {
    indicator = document.createElement('div')
    indicator.className = 'stack-direction-indicator align-top'
    const arrow = document.createElement('div')
    arrow.className = 'arrow-shape'
    indicator.appendChild(arrow)
    button.appendChild(indicator)
  }

  indicator.classList.remove('align-top', 'align-bottom')
  indicator.classList.add(direction === 'increase' ? 'align-top' : 'align-bottom')
  indicator.classList.add('visible')

  if (indicator._hideTimer) {
    clearTimeout(indicator._hideTimer)
  }

  indicator._hideTimer = setTimeout(() => {
    indicator.classList.remove('visible')
    indicator._hideTimer = null
  }, 500)
}

export function updateMobileDragHover(controller, event, detail) {
  const gameCanvas = document.getElementById('gameCanvas')
  if (!gameCanvas) return

  const rect = gameCanvas.getBoundingClientRect()

  // Start continuous edge scrolling when drag enters edge zone
  if (!controller.edgeScrollAnimationFrame) {
    const edgeScrollLoop = () => {
      if (!controller.mobileDragState || !controller.mobileDragState.active) {
        controller.edgeScrollAnimationFrame = null
        controller.lastMobileEdgeScrollTime = null
        return
      }

      // Use last known pointer position from drag state
      const syntheticEvent = {
        clientX: controller.mobileDragState.lastClientX || event.clientX,
        clientY: controller.mobileDragState.lastClientY || event.clientY,
        timeStamp: performance.now()
      }

      const currentRect = gameCanvas.getBoundingClientRect()
      applyMobileEdgeScroll(controller, syntheticEvent, gameCanvas, currentRect)

      controller.edgeScrollAnimationFrame = requestAnimationFrame(edgeScrollLoop)
    }

    controller.edgeScrollAnimationFrame = requestAnimationFrame(edgeScrollLoop)
  }

  // Store last pointer position for edge scroll loop
  if (controller.mobileDragState) {
    controller.mobileDragState.lastClientX = event.clientX
    controller.mobileDragState.lastClientY = event.clientY
  }

  applyMobileEdgeScroll(controller, event, gameCanvas, rect)

  const inside = event.clientX >= rect.left && event.clientX <= rect.right &&
    event.clientY >= rect.top && event.clientY <= rect.bottom

  if (detail.kind === 'building') {
    if (inside) {
      gameState.buildingPlacementMode = true
      gameState.currentBuildingType = detail.type
      gameState.cursorX = event.clientX - rect.left + gameState.scrollOffset.x
      gameState.cursorY = event.clientY - rect.top + gameState.scrollOffset.y
      if (detail.type === 'planeFactory') window.gameInstance?.eventHandlers?.handleBuildingPlacementOverlay(event)
    } else if (
      gameState.currentBuildingType === detail.type &&
      gameState.draggedBuildingType === detail.type
    ) {
      gameState.buildingPlacementMode = false
    }
  } else if (detail.kind === 'unit' && inside) {
    gameState.cursorX = event.clientX - rect.left + gameState.scrollOffset.x
    gameState.cursorY = event.clientY - rect.top + gameState.scrollOffset.y
  }
}

export function applyMobileEdgeScroll(controller, event, gameCanvas, rect) {
  const mapGrid = gameState.mapGrid
  if (!Array.isArray(mapGrid) || mapGrid.length === 0 || !Array.isArray(mapGrid[0])) {
    return
  }

  const viewportWidth = getPlayableViewportWidth(gameCanvas)
  const viewportHeight = getPlayableViewportHeight(gameCanvas)
  if (viewportWidth <= 0 || viewportHeight <= 0) {
    return
  }

  const maxScrollX = Math.max(0, mapGrid[0].length * TILE_SIZE - viewportWidth)
  const maxScrollY = Math.max(0, mapGrid.length * TILE_SIZE - viewportHeight)
  if (maxScrollX <= 0 && maxScrollY <= 0) {
    return
  }

  const thresholdX = Math.min(MOBILE_EDGE_SCROLL_THRESHOLD, rect.width / 2)
  const thresholdY = Math.min(MOBILE_EDGE_SCROLL_THRESHOLD, rect.height / 2)
  const hasHorizontalScroll = maxScrollX > 0 && thresholdX > 0
  const hasVerticalScroll = maxScrollY > 0 && thresholdY > 0

  if (!hasHorizontalScroll && !hasVerticalScroll) {
    return
  }

  const timestamp = Number.isFinite(event.timeStamp) ? event.timeStamp : performance.now()
  let deltaMs = MOBILE_EDGE_SCROLL_DEFAULT_FRAME_MS
  if (typeof controller.lastMobileEdgeScrollTime === 'number') {
    const elapsed = timestamp - controller.lastMobileEdgeScrollTime
    if (Number.isFinite(elapsed) && elapsed > 0) {
      deltaMs = Math.min(MOBILE_EDGE_SCROLL_MAX_FRAME_MS, elapsed)
    }
  }
  controller.lastMobileEdgeScrollTime = timestamp

  const speedPerMs = MOBILE_EDGE_SCROLL_SPEED_PER_MS
  let scrollDeltaX = 0
  let scrollDeltaY = 0

  const safeLeftInset = getSafeAreaInset('left')
  const safeTopInset = getSafeAreaInset('top')
  const safeBottomInset = getSafeAreaInset('bottom')
  const actionBarInset = getMobileActionBarWidth()
  const horizontalViewport = Math.max(0, viewportWidth - actionBarInset)

  // Calculate effective edges accounting for mobile overlays and safe areas
  const effectiveLeft = rect.left + safeLeftInset + actionBarInset
  const effectiveRight = effectiveLeft + horizontalViewport
  const effectiveTop = rect.top + safeTopInset
  const effectiveBottom = Math.max(effectiveTop, rect.bottom - safeBottomInset)

  if (hasHorizontalScroll) {
    if (event.clientX <= effectiveLeft + thresholdX) {
      const distance = Math.max(0, (effectiveLeft + thresholdX) - event.clientX)
      const ratio = Math.min(1, distance / thresholdX)
      const intensity = ratio * (1 + ratio)
      scrollDeltaX = -speedPerMs * intensity * deltaMs
    } else if (event.clientX >= effectiveRight - thresholdX) {
      const distance = Math.max(0, event.clientX - (effectiveRight - thresholdX))
      const ratio = Math.min(1, distance / thresholdX)
      const intensity = ratio * (1 + ratio)
      scrollDeltaX = speedPerMs * intensity * deltaMs
    }
  }

  if (hasVerticalScroll) {
    if (event.clientY <= effectiveTop + thresholdY) {
      const distance = Math.max(0, (effectiveTop + thresholdY) - event.clientY)
      const ratio = Math.min(1, distance / thresholdY)
      const intensity = ratio * (1 + ratio)
      scrollDeltaY = -speedPerMs * intensity * deltaMs
    } else if (event.clientY >= effectiveBottom - thresholdY) {
      const distance = Math.max(0, event.clientY - (effectiveBottom - thresholdY))
      const ratio = Math.min(1, distance / thresholdY)
      const intensity = ratio * (1 + ratio)
      scrollDeltaY = speedPerMs * intensity * deltaMs
    }
  }

  if (scrollDeltaX !== 0 || scrollDeltaY !== 0) {
    const nextScrollX = Math.max(0, Math.min(gameState.scrollOffset.x + scrollDeltaX, maxScrollX))
    const nextScrollY = Math.max(0, Math.min(gameState.scrollOffset.y + scrollDeltaY, maxScrollY))

    if (nextScrollX !== gameState.scrollOffset.x || nextScrollY !== gameState.scrollOffset.y) {
      gameState.scrollOffset.x = nextScrollX
      gameState.scrollOffset.y = nextScrollY
      gameState.dragVelocity.x = 0
      gameState.dragVelocity.y = 0
    }
  }
}
