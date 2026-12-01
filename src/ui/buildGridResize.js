// BUG-80e927190a094298a3b4d4eeeda2f756, IMP-eaab16dc029948799de15b959100d415
// The expanded build grid keeps its own scroll. At its edges the gesture continues
// into the sidebar, and the player can drag the grid's lower edge to change its height.
import { getStoredItem, initializeGameStorage, setStoredItem } from '../storage/indexedDbStorage.js'

export const BUILD_GRID_HEIGHT_STORAGE_KEY = 'rts-build-grid-max-height'
export const BUILD_GRID_DEFAULT_ROWS = 3
export const BUILD_GRID_MIN_ROWS = 1
export const BUILD_GRID_BELOW_RESERVE_PX = 72
export const BUILD_GRID_HANDLE_HEIGHT_PX = 32

const HEIGHT_VARIABLE = '--build-grid-max-height'

export function resolveBuildGridLimits({
  rowSize,
  gap,
  scrollport,
  handleHeight,
  belowReserve = BUILD_GRID_BELOW_RESERVE_PX
} = {}) {
  const safeRow = Number.isFinite(rowSize) && rowSize > 0 ? rowSize : 0
  const safeGap = Number.isFinite(gap) && gap > 0 ? gap : 0
  const safeHandle = Number.isFinite(handleHeight) && handleHeight > 0 ? handleHeight : BUILD_GRID_HANDLE_HEIGHT_PX
  const safePort = Number.isFinite(scrollport) && scrollport > 0 ? scrollport : 0
  const min = safeRow * BUILD_GRID_MIN_ROWS
  const available = safePort - safeHandle - belowReserve
  const max = Math.max(min, available)
  return {
    min,
    max,
    rowSize: safeRow,
    gap: safeGap,
    handleHeight: safeHandle,
    scrollport: safePort
  }
}

export function defaultBuildGridHeight(limits) {
  return BUILD_GRID_DEFAULT_ROWS * limits.rowSize + Math.max(0, BUILD_GRID_DEFAULT_ROWS - 1) * limits.gap
}

export function clampBuildGridMaxHeight(requested, limits) {
  const fallback = defaultBuildGridHeight(limits)
  const value = Number.isFinite(requested) ? requested : fallback
  if (!(limits?.min > 0) || !(limits?.max > 0)) return Math.max(0, Math.round(value))
  return Math.round(Math.min(limits.max, Math.max(limits.min, value)))
}

export function readStoredBuildGridHeight(raw) {
  if (raw == null || raw === '') return null
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) return null
  return value
}

/**
 * Pixel delta to apply to the parent sidebar scroller.
 * A nested build grid that can still scroll keeps the gesture. At its start or
 * end, or when the gesture continues past that edge, the same delta moves the sidebar.
 */
export function sidebarScrollDeltaForNestedGesture({ deltaY, scrollTop, clientHeight, scrollHeight } = {}) {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0
  const height = Number(clientHeight) || 0
  const total = Number(scrollHeight) || 0
  const top = Number(scrollTop) || 0
  const overflows = total > height + 1
  if (!overflows) return 0
  const atStart = top <= 0
  const atEnd = top + height >= total - 1
  if ((deltaY > 0 && atEnd) || (deltaY < 0 && atStart)) return deltaY
  return 0
}

function parseCssPixel(value) {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

export function measureBuildGridLimits(grid, sidebarScroll, handle) {
  if (!grid || !sidebarScroll) return resolveBuildGridLimits()
  const button = grid.querySelector('.production-button')
  const buttonHeight = button?.getBoundingClientRect?.().height || 0
  const style = window.getComputedStyle(grid)
  const rowSize = buttonHeight || parseCssPixel(style.getPropertyValue('--production-button-size'))
  const gap = parseCssPixel(style.rowGap) || parseCssPixel(style.gap)
  const handleHeight = handle?.getBoundingClientRect?.().height || BUILD_GRID_HANDLE_HEIGHT_PX
  return resolveBuildGridLimits({
    rowSize,
    gap,
    scrollport: sidebarScroll.clientHeight,
    handleHeight: handleHeight > 0 ? handleHeight : BUILD_GRID_HANDLE_HEIGHT_PX
  })
}

function nestedGridFromEvent(event) {
  const target = event.target
  if (!target || typeof target.closest !== 'function') return null
  const grid = target.closest('.tab-content')
  if (!grid || !grid.closest('#sidebar.expanded-left-sidebar')) return null
  return grid
}

function activeGrid(root) {
  return root.querySelector('#sidebar.expanded-left-sidebar #productionTabContent .tab-content.active')
    || root.querySelector('#productionTabContent .tab-content.active')
}

export function bindBuildGridResize(options = {}) {
  const root = options.root || document
  const storage = options.storage || { getStoredItem, setStoredItem }
  const sidebar = root.querySelector('#sidebar.expanded-left-sidebar') || root.getElementById?.('sidebar')
  const sidebarScroll = root.getElementById?.('sidebarScroll') || root.querySelector('#sidebarScroll')
  const handle = root.getElementById?.('buildGridResizeHandle') || root.querySelector('#buildGridResizeHandle')
  const content = root.getElementById?.('productionTabContent') || root.querySelector('#productionTabContent')
  if (!sidebar || !sidebarScroll || !handle || !content || handle.dataset.buildGridResizeBound === 'true') {
    return { destroy() {} }
  }

  handle.dataset.buildGridResizeBound = 'true'
  let preferred = readStoredBuildGridHeight(storage.getStoredItem(BUILD_GRID_HEIGHT_STORAGE_KEY))
  let userAdjusted = false
  let drag = null
  const touches = new Map()
  let observer = null

  const limitsFor = () => measureBuildGridLimits(activeGrid(root) || content.querySelector('.tab-content'), sidebarScroll, handle)

  const apply = () => {
    const limits = limitsFor()
    if (!(limits.rowSize > 0) || !(limits.scrollport > 0)) return null
    const requested = preferred == null ? defaultBuildGridHeight(limits) : preferred
    const height = clampBuildGridMaxHeight(requested, limits)
    sidebar.style.setProperty(HEIGHT_VARIABLE, `${height}px`)
    handle.setAttribute('aria-valuemin', String(Math.round(limits.min)))
    handle.setAttribute('aria-valuemax', String(Math.round(limits.max)))
    handle.setAttribute('aria-valuenow', String(height))
    handle.setAttribute('aria-valuetext', `${height} pixels`)
    return { limits, height }
  }

  const persist = () => {
    if (preferred == null) return
    userAdjusted = true
    storage.setStoredItem(BUILD_GRID_HEIGHT_STORAGE_KEY, String(Math.round(preferred)))
  }

  const setPreferred = (requested, { store = false } = {}) => {
    const limits = limitsFor()
    if (!(limits.rowSize > 0) || !(limits.scrollport > 0)) return
    preferred = clampBuildGridMaxHeight(requested, limits)
    apply()
    if (store) persist()
  }

  const onPointerDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    if (typeof handle.setPointerCapture === 'function') {
      try { handle.setPointerCapture(event.pointerId) } catch { /* already released */ }
    }
    const current = apply()
    drag = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: current?.height || 0
    }
    handle.classList.add('is-dragging')
  }

  const onPointerMove = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return
    event.preventDefault()
    setPreferred(drag.startHeight + (event.clientY - drag.startY))
  }

  const finishDrag = (event) => {
    if (!drag || (event && event.pointerId !== drag.pointerId)) return
    drag = null
    handle.classList.remove('is-dragging')
    persist()
  }

  const onKeyDown = (event) => {
    const limits = limitsFor()
    if (!(limits.rowSize > 0)) return
    const current = Number.parseFloat(handle.getAttribute('aria-valuenow')) || defaultBuildGridHeight(limits)
    const step = limits.rowSize + limits.gap
    let next = null
    if (event.key === 'ArrowDown') next = current + step
    else if (event.key === 'ArrowUp') next = current - step
    else if (event.key === 'Home') next = limits.min
    else if (event.key === 'End') next = limits.max
    else return
    event.preventDefault()
    setPreferred(next, { store: true })
  }

  const onWheel = (event) => {
    const grid = nestedGridFromEvent(event)
    if (!grid) return
    const delta = sidebarScrollDeltaForNestedGesture({
      deltaY: event.deltaY,
      scrollTop: grid.scrollTop,
      clientHeight: grid.clientHeight,
      scrollHeight: grid.scrollHeight
    })
    if (delta) sidebarScroll.scrollTop += delta
  }

  const onTouchStart = (event) => {
    if (event.target === handle || handle.contains(event.target)) {
      event.stopPropagation()
    }
    const grid = nestedGridFromEvent(event)
    if (!grid) return
    for (const touch of event.changedTouches) {
      touches.set(touch.identifier, { y: touch.clientY, grid })
    }
  }

  const onHandleTouchMove = (event) => {
    event.preventDefault()
    event.stopPropagation()
  }

  const onTouchMove = (event) => {
    for (const touch of event.changedTouches) {
      const previous = touches.get(touch.identifier)
      if (!previous) continue
      const deltaY = previous.y - touch.clientY
      previous.y = touch.clientY
      const delta = sidebarScrollDeltaForNestedGesture({
        deltaY,
        scrollTop: previous.grid.scrollTop,
        clientHeight: previous.grid.clientHeight,
        scrollHeight: previous.grid.scrollHeight
      })
      if (delta) sidebarScroll.scrollTop += delta
    }
  }

  const onTouchEnd = (event) => {
    for (const touch of event.changedTouches) touches.delete(touch.identifier)
  }

  const onResize = () => { apply() }

  handle.addEventListener('pointerdown', onPointerDown)
  handle.addEventListener('pointermove', onPointerMove)
  handle.addEventListener('pointerup', finishDrag)
  handle.addEventListener('pointercancel', finishDrag)
  handle.addEventListener('keydown', onKeyDown)
  handle.addEventListener('touchstart', onTouchStart, { passive: true })
  handle.addEventListener('touchmove', onHandleTouchMove, { passive: false })
  content.addEventListener('wheel', onWheel, { passive: true })
  content.addEventListener('touchstart', onTouchStart, { passive: true })
  content.addEventListener('touchmove', onTouchMove, { passive: true })
  content.addEventListener('touchend', onTouchEnd, { passive: true })
  content.addEventListener('touchcancel', onTouchEnd, { passive: true })
  window.addEventListener('resize', onResize)
  window.visualViewport?.addEventListener('resize', onResize)
  if (typeof window.ResizeObserver === 'function') {
    observer = new window.ResizeObserver(onResize)
    observer.observe(sidebarScroll)
  }

  apply()
  if (options.storage == null && typeof initializeGameStorage === 'function') {
    initializeGameStorage().then(() => {
      if (userAdjusted) return
      preferred = readStoredBuildGridHeight(storage.getStoredItem(BUILD_GRID_HEIGHT_STORAGE_KEY))
      apply()
    }).catch(() => {})
  }

  return {
    apply,
    destroy() {
      handle.dataset.buildGridResizeBound = 'false'
      handle.removeEventListener('pointerdown', onPointerDown)
      handle.removeEventListener('pointermove', onPointerMove)
      handle.removeEventListener('pointerup', finishDrag)
      handle.removeEventListener('pointercancel', finishDrag)
      handle.removeEventListener('keydown', onKeyDown)
      handle.removeEventListener('touchstart', onTouchStart)
      handle.removeEventListener('touchmove', onHandleTouchMove)
      content.removeEventListener('wheel', onWheel)
      content.removeEventListener('touchstart', onTouchStart)
      content.removeEventListener('touchmove', onTouchMove)
      content.removeEventListener('touchend', onTouchEnd)
      content.removeEventListener('touchcancel', onTouchEnd)
      window.removeEventListener('resize', onResize)
      window.visualViewport?.removeEventListener('resize', onResize)
      observer?.disconnect()
    }
  }
}
