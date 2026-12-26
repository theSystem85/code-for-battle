import { TILE_SIZE } from '../config.js'
import { getRegisteredDecorationLayout } from './decorationLayoutRegistry.js'
import { getValidDecorationCell } from '../rendering/decorationLayout.js'
import { findWreckAtTile } from './unitWreckManager.js'
import { getCityAtWorld } from './cityBuildings.js'

const EXCLUDED_DECOR_TAGS = ['trees', 'farm', 'ground_detail', 'shore', 'offshore']

/** Substantial decorative props eligible for arcade cover (asset tags, not name guesses). */
export function decorationGroupProvidesCover(group) {
  if (!group?.tagSet?.has('decorative')) return false
  if (EXCLUDED_DECOR_TAGS.some(tag => group.tagSet.has(tag))) return false
  if (group.tagSet.has('roadside') && group.tagSet.has('passable')) return true
  if (group.tagSet.has('impassable') && (group.tagSet.has('ruins') || group.tagSet.has('rocks') || group.tagSet.has('stones'))) {
    return true
  }
  return false
}

export function cityBuildingProvidesCover(building) {
  return Boolean(building?.health > 0 && building.type === 'city')
}

function tileOnFire(grid, x, y) {
  const tile = grid?.[y]?.[x]
  return Boolean(tile?.fire || tile?.burnedFuel)
}

export function isCoverObjectCompromised(descriptor, mapGrid) {
  if (!descriptor || !mapGrid) return true
  if (descriptor.kind === 'wreck') {
    const wreck = descriptor.wreck
    return !wreck || wreck.health <= 0 || wreck.isBeingRecycled
  }
  if (descriptor.kind === 'decoration') {
    const { anchorX, anchorY, footprintWidth, footprintHeight } = descriptor
    const w = footprintWidth || 1
    const h = footprintHeight || 1
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        if (tileOnFire(mapGrid, anchorX + dx, anchorY + dy)) return true
      }
    }
    return false
  }
  if (descriptor.kind === 'cityEdge') {
    const building = descriptor.building
    if (!cityBuildingProvidesCover(building)) return true
    const left = building.x
    const top = building.y
    const right = left + building.width
    const bottom = top + building.height
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        if (tileOnFire(mapGrid, x, y)) return true
      }
    }
    return false
  }
  return true
}

function wreckDescriptor(wreck) {
  if (!wreck || wreck.health <= 0) return null
  const tileX = Math.floor((wreck.x + TILE_SIZE / 2) / TILE_SIZE)
  const tileY = Math.floor((wreck.y + TILE_SIZE / 2) / TILE_SIZE)
  return {
    kind: 'wreck',
    id: wreck.id,
    anchorX: tileX,
    anchorY: tileY,
    wreck
  }
}

function decorationDescriptor(cell) {
  if (!cell || !decorationGroupProvidesCover(cell.group)) return null
  return {
    kind: 'decoration',
    id: `decor-${cell.anchorX},${cell.anchorY}`,
    anchorX: cell.anchorX,
    anchorY: cell.anchorY,
    footprintWidth: cell.footprintWidth || cell.group.width,
    footprintHeight: cell.footprintHeight || cell.group.height,
    cell
  }
}

function cityEdgeDescriptor(building) {
  if (!cityBuildingProvidesCover(building)) return null
  return {
    kind: 'cityEdge',
    id: building.id,
    anchorX: building.x,
    anchorY: building.y,
    building,
    footprintWidth: building.width,
    footprintHeight: building.height
  }
}

export function findCoverTargetAtTile(gameState, tileX, tileY, mapGrid = gameState?.mapGrid) {
  if (!mapGrid || tileX < 0 || tileY < 0 || tileY >= mapGrid.length || tileX >= mapGrid[0]?.length) return null
  const wreck = findWreckAtTile(gameState, tileX, tileY)
  if (wreck) return wreckDescriptor(wreck)

  const layout = getRegisteredDecorationLayout(mapGrid)
  if (layout) {
    const cell = getValidDecorationCell(layout, mapGrid, tileX, tileY)
    const decor = decorationDescriptor(cell)
    if (decor && !isCoverObjectCompromised(decor, mapGrid)) return decor
  }

  const city = getCityAtWorld(mapGrid, (tileX + 0.5) * TILE_SIZE, (tileY + 0.5) * TILE_SIZE)
  if (city) {
    const edge = cityEdgeDescriptor(city)
    if (edge && !isCoverObjectCompromised(edge, mapGrid)) return edge
  }
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = tileX + dx
    const ny = tileY + dy
    const neighborCity = getCityAtWorld(mapGrid, (nx + 0.5) * TILE_SIZE, (ny + 0.5) * TILE_SIZE)
    if (neighborCity) {
      const edge = cityEdgeDescriptor(neighborCity)
      if (edge && !isCoverObjectCompromised(edge, mapGrid)) return edge
    }
  }
  return null
}

export function findCoverTargetAtWorld(gameState, worldX, worldY, mapGrid = gameState?.mapGrid) {
  const tileX = Math.floor(worldX / TILE_SIZE)
  const tileY = Math.floor(worldY / TILE_SIZE)
  return findCoverTargetAtTile(gameState, tileX, tileY, mapGrid)
}

export function coverDescriptorsMatch(a, b) {
  if (!a || !b) return false
  return a.kind === b.kind && a.id === b.id
}
