import { TILE_SIZE } from '../../config.js'
import { gameState } from '../../gameState.js'
import { FLARE_CARPET_MAX_CELLS } from '../../game/oilTrails.js'

let preview = null

export function getMapOrderPreview() { return preview }

// The renderer reads the same world-space points that will be sent with the order.
export function createMapOrderDraft({ canvas, locked, commit, resetInput, requestRender }) {
  let draft = null
  const pointers = new Map()
  let gesture = null
  const overlay = document.createElement('div')
  overlay.className = 'map-order-draft'
  overlay.hidden = true
  document.body.appendChild(overlay)
  const hint = document.createElement('div')
  hint.className = 'map-order-draft__hint'
  overlay.appendChild(hint)
  function clear() {
    if (draft && preview === draft) {
      preview = null
      requestRender?.()
    }
    draft = null
    gesture = null
    pointers.clear()
    overlay.hidden = true
    delete canvas.dataset.mapOrderDraft
  }
  function finish() {
    if (!draft || locked() || !draft.points.length) return false
    const order = draft
    clear()
    return commit(order.action === 'flameCarpetArea' ? 'flameCarpet' : order.action, { ...order.points[0], points: order.points }, order.entityIds)
  }
  function start(action, entityIds) {
    clear()
    draft = { action, entityIds: entityIds.slice(), points: [] }
    preview = draft
    canvas.dataset.mapOrderDraft = action
    overlay.hidden = false
    hint.textContent = action === 'flameCarpetArea' ? 'AGF area · Drag a rectangle · Release to apply · Esc to cancel' : action === 'flameCarpet' ? 'Draw a Flame Carpet · Release to apply · Esc to cancel' : action === 'patrol' ? 'Add patrol points · Right-click, two-finger tap or Enter to loop · One point returns to your starting position' : 'Add route points · Right-click, two-finger tap or Enter to start · Esc to cancel'
  }
  function stop(event) { event.preventDefault(); event.stopImmediatePropagation() }
  function appendStrokePoint(event) {
    const rect = canvas.getBoundingClientRect()
    const x = Math.floor((event.clientX - rect.left + gameState.scrollOffset.x) / TILE_SIZE)
    const y = Math.floor((event.clientY - rect.top + gameState.scrollOffset.y) / TILE_SIZE)
    if (!gameState.mapGrid?.[y]?.[x]) return
    const previous = draft.points.at(-1)
    const px = previous ? Math.floor(previous.x / TILE_SIZE) : x
    const py = previous ? Math.floor(previous.y / TILE_SIZE) : y
    const steps = Math.max(1, Math.abs(x - px), Math.abs(y - py))
    for (let i = 1; i <= steps && draft.points.length < FLARE_CARPET_MAX_CELLS; i++) {
      const tx = Math.round(px + (x - px) * i / steps)
      const ty = Math.round(py + (y - py) * i / steps)
      const tile = gameState.mapGrid?.[ty]?.[tx]
      if (!tile || ['water', 'rock'].includes(tile.type)) continue
      const wx = (tx + 0.5) * TILE_SIZE, wy = (ty + 0.5) * TILE_SIZE
      if (!draft.points.some(point => point.x === wx && point.y === wy)) draft.points.push({ x: wx, y: wy })
    }
    requestRender?.()
  }
  function updateArea(event) {
    const rect = canvas.getBoundingClientRect()
    const grid = gameState.mapGrid
    const width = grid?.[0]?.length || 0
    const height = grid?.length || 0
    if (!width || !height) return
    const x = Math.max(0, Math.min(width - 1, Math.floor((event.clientX - rect.left + gameState.scrollOffset.x) / TILE_SIZE)))
    const y = Math.max(0, Math.min(height - 1, Math.floor((event.clientY - rect.top + gameState.scrollOffset.y) / TILE_SIZE)))
    if (!draft.areaStart) draft.areaStart = { x, y }
    const left = Math.min(x, draft.areaStart.x), right = Math.max(x, draft.areaStart.x)
    const top = Math.min(y, draft.areaStart.y), bottom = Math.max(y, draft.areaStart.y)
    const area = (right - left + 1) * (bottom - top + 1)
    draft.points = []
    draft.areaBounds = { left, right, top, bottom, tooLarge: area > FLARE_CARPET_MAX_CELLS }
    if (!draft.areaBounds.tooLarge) {
      for (let ty = top; ty <= bottom; ty++) {
        for (let tx = left; tx <= right; tx++) {
          const tile = grid[ty]?.[tx]
          if (!tile || ['water', 'rock'].includes(tile.type) || tile.building || tile.seedCrystal) continue
          draft.points.push({ x: (tx + 0.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE })
        }
      }
    }
    hint.textContent = draft.areaBounds.tooLarge
      ? 'Area is too large · Reduce the rectangle before releasing'
      : `AGF area · ${draft.points.length} tiles · Release to apply · Esc to cancel`
    requestRender?.()
  }
  function handleStroke(event) {
    if (event.type === 'pointerdown') {
      if (event.target !== canvas || event.button === 2) { clear(); return false }
      if (event.button !== 0 || pointers.size) { stop(event); return true }
      pointers.set(event.pointerId, {})
      resetInput()
      if (draft.action === 'flameCarpetArea') updateArea(event)
      else appendStrokePoint(event)
    } else if (pointers.has(event.pointerId)) {
      if (event.type === 'pointermove' || event.type === 'pointerup') {
        if (draft.action === 'flameCarpetArea') updateArea(event)
        else appendStrokePoint(event)
      }
      if (event.type === 'pointerup') {
        pointers.delete(event.pointerId)
        if (!finish()) clear()
      } else if (event.type === 'pointercancel') clear()
    }
    stop(event)
    return true
  }
  function handle(event) {
    if (!draft) return false
    if (locked()) { clear(); return false }
    if (draft.action === 'flameCarpet' || draft.action === 'flameCarpetArea') return handleStroke(event)
    const tracked = pointers.get(event.pointerId)
    if (event.type === 'pointerdown') {
      if (event.target !== canvas) { clear(); return false }
      if (event.button === 2) { finish(); stop(event); return true }
      if (event.button !== 0) { stop(event); return true }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false })
      if (pointers.size > 1) gesture = { time: performance.now(), moved: false }
      resetInput()
    } else if (event.type === 'pointermove' && tracked) {
      const dx = event.clientX - tracked.lastX
      const dy = event.clientY - tracked.lastY
      if (Math.hypot(event.clientX - tracked.x, event.clientY - tracked.y) > 12) {
        tracked.moved = true
        if (gesture) gesture.moved = true
      }
      if (gesture?.moved && pointers.size >= 2) {
        const rect = canvas.getBoundingClientRect()
        gameState.scrollOffset.x = Math.max(0, Math.min(Math.max(0, gameState.mapGrid[0].length * TILE_SIZE - rect.width), gameState.scrollOffset.x - dx / pointers.size))
        gameState.scrollOffset.y = Math.max(0, Math.min(Math.max(0, gameState.mapGrid.length * TILE_SIZE - rect.height), gameState.scrollOffset.y - dy / pointers.size))
        requestRender?.()
      }
      tracked.lastX = event.clientX
      tracked.lastY = event.clientY
    } else if (event.type === 'pointerup' && tracked) {
      pointers.delete(event.pointerId)
      if (gesture) {
        if (!pointers.size) {
          const shouldFinish = !gesture.moved && performance.now() - gesture.time < 350
          gesture = null
          if (shouldFinish) finish()
        }
      } else if (!tracked.moved) {
        const rect = canvas.getBoundingClientRect()
        const point = { x: event.clientX - rect.left + gameState.scrollOffset.x, y: event.clientY - rect.top + gameState.scrollOffset.y }
        const tile = gameState.mapGrid?.[Math.floor(point.y / TILE_SIZE)]?.[Math.floor(point.x / TILE_SIZE)]
        if (tile && (draft.action === 'patrol' || !['water', 'rock'].includes(tile.type) && !tile.building && !tile.seedCrystal) && draft.points.length < 256) {
          draft.points.push(point)
          requestRender?.()
        }
      }
    } else if (event.type === 'pointercancel') clear()
    stop(event)
    return true
  }
  return { start, clear, finish, handle, active: () => Boolean(draft) }
}
