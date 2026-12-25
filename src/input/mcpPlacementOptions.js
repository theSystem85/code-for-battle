import { MAX_BUILDING_GAP_TILES } from '../config.js'
import { buildingData } from '../data/buildingData.js'

import { ORDINARY_CIVILIAN_BUILDING_TYPES } from '../planning/ordinaryBlueprintReservation.js'

export const MCP_PLACEMENT_TYPES = ORDINARY_CIVILIAN_BUILDING_TYPES
export const MCP_PLACEMENT_LIMIT = 32
export const MCP_PLACEMENT_MAX_OPTIONS = 256
const MAX_ORIGINS = 2048
const MAX_ANCHORS = 32

// Only the currently visible tiles consulted by the canonical civilian validator
// may participate. In particular refinery borders and workshop waiting areas
// can otherwise disclose a hidden blocker by changing a returned option.
export function isOrdinaryPlacementFootprintVisible(type, x, y, mapWidth, mapHeight, isVisible) {
  const footprint = buildingData[type]
  if (!MCP_PLACEMENT_TYPES.includes(type) || !footprint || !Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x < 0 || y < 0 || x + footprint.width > mapWidth || y + footprint.height > mapHeight) return false
  const { width, height } = footprint
  const border = type === 'oreRefinery' ? 1 : 0
  const below = type === 'vehicleWorkshop' ? 2 : type === 'vehicleFactory' || type === 'oreRefinery' ? 1 : 0
  for (let ty = Math.max(0, y - border); ty < Math.min(mapHeight, y + height + below); ty++) {
    for (let tx = Math.max(0, x - border); tx < Math.min(mapWidth, x + width + border); tx++) {
      if (!isVisible(tx, ty)) return false
    }
  }
  return true
}

// The caller passes only owner-filtered anchors and the same placement validator
// used by the normal UI. Never return tested failures, terrain, or entity data.
// This is an advisory live view; the regular action still revalidates the tile.
export function getMcpPlacementOptions({ type, anchors, mapWidth, mapHeight, isVisible, isValid, offset = 0, limit = MCP_PLACEMENT_LIMIT }) {
  const columns = ['x', 'y']
  const footprint = buildingData[type]
  if (!MCP_PLACEMENT_TYPES.includes(type) || !footprint || !Number.isSafeInteger(offset) || offset < 0 || offset >= MCP_PLACEMENT_MAX_OPTIONS ||
    !Number.isSafeInteger(limit) || limit < 1 || limit > MCP_PLACEMENT_LIMIT) return { error: 'INVALID_ACTION' }
  const points = [], visited = new Set()
  const ownAnchors = anchors.filter(a => [a.x, a.y, a.width, a.height].every(Number.isSafeInteger) && a.width > 0 && a.height > 0)
    .sort((a, b) => a.y - b.y || a.x - b.x || a.width - b.width || a.height - b.height)
  const { width, height } = footprint
  let truncated = ownAnchors.length > MAX_ANCHORS
  scan: for (const anchor of ownAnchors.slice(0, MAX_ANCHORS)) {
    const left = Math.max(0, anchor.x - MAX_BUILDING_GAP_TILES - width + 1)
    const top = Math.max(0, anchor.y - MAX_BUILDING_GAP_TILES - height + 1)
    const right = Math.min(mapWidth - width, anchor.x + anchor.width - 1 + MAX_BUILDING_GAP_TILES)
    const bottom = Math.min(mapHeight - height, anchor.y + anchor.height - 1 + MAX_BUILDING_GAP_TILES)
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const key = y * mapWidth + x
        if (visited.has(key)) continue
        if (visited.size >= MAX_ORIGINS || points.length >= MCP_PLACEMENT_MAX_OPTIONS) { truncated = true; break scan }
        visited.add(key)
        if (isOrdinaryPlacementFootprintVisible(type, x, y, mapWidth, mapHeight, isVisible) && isValid(x, y)) points.push([x, y])
      }
    }
  }
  const rows = points.slice(offset, offset + limit)
  return { itemType: type, status: 'ready', columns, rows, nextOffset: offset + rows.length < points.length ? offset + rows.length : null, truncated }
}
