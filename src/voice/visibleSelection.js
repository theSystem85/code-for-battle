import { TILE_SIZE } from '../config.js'
import { getPlayableViewportWidth, getPlayableViewportHeight, getSafeAreaInset, getCanvasLogicalWidth, getCanvasLogicalHeight } from '../utils/layoutMetrics.js'

export function visibleOwnUnitsOfType(type, units, state, bounds, options = {}) {
  const {
    center = unit => ({ centerX: unit.x + TILE_SIZE / 2, centerY: unit.y + TILE_SIZE / 2 }),
    selectable = () => true,
    exposed = () => true
  } = options
  const { left, top, width, height } = bounds || {}
  if (!state?.humanPlayer || !Array.isArray(units) || !state.scrollOffset ||
      ![left, top, width, height, state.scrollOffset.x, state.scrollOffset.y].every(Number.isFinite) || width <= 0 || height <= 0) return []
  return units.filter(unit => {
    // Ownership is checked before coordinates or visibility are examined.
    if (!unit || unit.owner !== state.humanPlayer || unit.type !== type || unit.isBuilding || !(unit.health > 0) || !selectable(unit)) return false
    const { centerX, centerY } = center(unit)
    if (!Number.isFinite(centerX) || !Number.isFinite(centerY)) return false
    if (state.shadowOfWarEnabled) {
      const tile = state.visibilityMap?.[Math.floor(centerY / TILE_SIZE)]?.[Math.floor(centerX / TILE_SIZE)]
      if (!tile?.visible || !tile.discovered) return false
    }
    const x = centerX - state.scrollOffset.x, y = centerY - state.scrollOffset.y
    return x >= left && y >= top && x < left + width && y < top + height && exposed(x, y)
  })
}

export function selectVisibleOwnType(type, all, state, units, selectedUnits, canvas, selector, center, clearTooltip = () => {}) {
  if (!canvas || !selector || typeof center !== 'function' || !Array.isArray(selectedUnits)) return 0
  const width = getPlayableViewportWidth(canvas), height = getPlayableViewportHeight(canvas)
  const left = getSafeAreaInset('left'), top = getSafeAreaInset('top')
  const rect = canvas.getBoundingClientRect()
  const logicalWidth = getCanvasLogicalWidth(canvas), logicalHeight = getCanvasLogicalHeight(canvas)
  if (rect.width <= 0 || rect.height <= 0 || logicalWidth <= 0 || logicalHeight <= 0) return 0
  const exposed = (x, y) => {
    const sx = rect.left + x * rect.width / logicalWidth, sy = rect.top + y * rect.height / logicalHeight
    if (sx < 0 || sy < 0 || sx >= window.innerWidth || sy >= window.innerHeight) return false
    const element = document.elementFromPoint(sx, sy)
    return element === canvas || ['gameCanvasGPU', 'gameCanvasGL'].includes(element?.id)
  }
  const visible = visibleOwnUnitsOfType(type, units, state, { left, top, width, height }, { center, selectable: unit => selector.isSelectableUnit(unit), exposed })
  if (!visible.length) return 0
  const candidates = all ? visible : visible.slice(0, 1)
  // Reuse the normal selection-only routine, with a prefiltered subset. The
  // ordinary deselection flags maintain HUD consistency; no movement or target
  // orders, focus/camera changes, or attack-group state changes are issued.
  for (const entity of [...units, ...(state.buildings || []), ...(state.factories || []), ...selectedUnits]) entity.selected = false
  state.selectedWreckId = null
  clearTooltip()
  selector.resetDoubleClickTracking()
  return selector.selectAllOfType(type, candidates, selectedUnits, state.humanPlayer)
}
