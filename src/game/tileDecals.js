import { TILE_SIZE } from '../config.js'
import {
  beginMapMutationTransaction,
  commitMapMutationTransaction,
  notifyDecalTileMutation
} from '../rendering/prepared/mapMutationNotifier.js'
import { hasBlockingBuilding } from '../utils/buildingPassability.js'

const DECAL_TAGS = new Set(['impact', 'crater', 'debris'])
const DEFAULT_SEED = 1
// Impact marks only belong on passable ground. Debris is exempt: it is the
// rubble stamped on a destroyed structure's own footprint.
const IMPACT_DECAL_TAGS = new Set(['impact', 'crater'])
const surfaceBlockers = new Map()

/**
 * Register (or clear with null) a named check that reports impassable
 * surfaces the tile data alone cannot see, such as living city buildings or
 * impassable decorations. Signature: (mapGrid, tileX, tileY, tile) => boolean.
 */
export function setDecalSurfaceBlocker(name, check) {
  if (typeof check === 'function') surfaceBlockers.set(name, check)
  else surfaceBlockers.delete(name)
}

/** True when an impact/crater decal must not be created or drawn on this tile. */
export function isDecalBlockedTile(mapGrid, tileX, tileY, tag) {
  if (!IMPACT_DECAL_TAGS.has(tag)) return false
  const tile = getTileForDecal(mapGrid, tileX, tileY)
  if (!tile) return true
  if (tile.type === 'water' || tile.type === 'rock' || tile.seedCrystal || hasBlockingBuilding(tile)) return true
  for (const check of surfaceBlockers.values()) {
    if (check(mapGrid, tileX, tileY, tile)) return true
  }
  return false
}

function shouldPreserveExistingDecal(existingTag, nextTag) {
  return existingTag === 'crater' && nextTag === 'impact'
}

function toSeedNumber(seedValue) {
  if (typeof seedValue === 'number' && Number.isFinite(seedValue)) {
    return Math.abs(Math.floor(seedValue)) || DEFAULT_SEED
  }

  const seedText = seedValue != null ? String(seedValue) : ''
  if (!seedText) return DEFAULT_SEED

  let hash = 0
  for (let i = 0; i < seedText.length; i++) {
    hash = ((hash << 5) - hash + seedText.charCodeAt(i)) | 0
  }
  return Math.abs(hash) || DEFAULT_SEED
}

function mixHash(value) {
  let hash = value >>> 0
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x7feb352d)
  hash ^= hash >>> 15
  hash = Math.imul(hash, 0x846ca68b)
  hash ^= hash >>> 16
  return hash >>> 0
}

function hashTag(tag = '') {
  let hash = 2166136261
  for (let i = 0; i < tag.length; i++) {
    hash ^= tag.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function getTileForDecal(mapGrid, tileX, tileY) {
  if (!Array.isArray(mapGrid) || tileX < 0 || tileY < 0) return null
  return mapGrid[tileY]?.[tileX] || null
}

export function setTileDecal(mapGrid, gameState, tileX, tileY, tag, options = {}) {
  if (!DECAL_TAGS.has(tag)) return null

  const tile = getTileForDecal(mapGrid, tileX, tileY)
  if (!tile) return null
  if (isDecalBlockedTile(mapGrid, tileX, tileY, tag)) return null

  if (shouldPreserveExistingDecal(tile.decal?.tag, tag)) {
    return tile.decal
  }

  const previousCounter = Number.isFinite(tile.decalCounter) ? tile.decalCounter : 0
  const nextCounter = previousCounter + 1
  tile.decalCounter = nextCounter

  const mapSeed = toSeedNumber(gameState?.mapSeed)
  const variantSeed = Number.isFinite(options.variantSeed)
    ? (options.variantSeed >>> 0)
    : mixHash((
      mapSeed ^
      Math.imul(tileX + 1, 374761393) ^
      Math.imul(tileY + 1, 668265263) ^
      Math.imul(nextCounter, 2246822519) ^
      hashTag(tag)
    ) >>> 0)
  tile.decal = {
    tag,
    variantSeed,
    groupWidth: Math.max(1, Math.floor(options.groupWidth || 1)),
    groupHeight: Math.max(1, Math.floor(options.groupHeight || 1)),
    groupOriginX: Number.isFinite(options.groupOriginX) ? Math.floor(options.groupOriginX) : tileX,
    groupOriginY: Number.isFinite(options.groupOriginY) ? Math.floor(options.groupOriginY) : tileY
  }
  notifyDecalTileMutation(mapGrid, tileX, tileY)

  return tile.decal
}

export function setWorldDecal(mapGrid, gameState, worldX, worldY, tag) {
  if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) return null
  const tileX = Math.floor(worldX / TILE_SIZE)
  const tileY = Math.floor(worldY / TILE_SIZE)
  return setTileDecal(mapGrid, gameState, tileX, tileY, tag)
}

export function setBuildingDebrisDecals(mapGrid, gameState, buildingLike) {
  if (!buildingLike) return
  const startX = Number.isFinite(buildingLike.x) ? Math.floor(buildingLike.x) : 0
  const startY = Number.isFinite(buildingLike.y) ? Math.floor(buildingLike.y) : 0
  const width = Math.max(1, Math.floor(buildingLike.width || 1))
  const height = Math.max(1, Math.floor(buildingLike.height || 1))

  const mapSeed = toSeedNumber(gameState?.mapSeed)
  const buildingSeed = toSeedNumber(buildingLike.id)
  const footprintVariantSeed = mixHash((
    mapSeed ^
    buildingSeed ^
    Math.imul(startX + 1, 2246822519) ^
    Math.imul(startY + 1, 3266489917) ^
    hashTag('debris')
  ) >>> 0)

  const transaction = beginMapMutationTransaction(mapGrid)
  try {
    for (let y = startY; y < startY + height; y++) {
      for (let x = startX; x < startX + width; x++) {
        setTileDecal(mapGrid, gameState, x, y, 'debris', {
          groupWidth: width,
          groupHeight: height,
          groupOriginX: startX,
          groupOriginY: startY,
          variantSeed: footprintVariantSeed
        })
      }
    }
  } finally {
    commitMapMutationTransaction(transaction)
  }
}

export function getTileDecalSignature(tile) {
  if (!tile?.decal || typeof tile.decal !== 'object') return 'none'
  const tag = DECAL_TAGS.has(tile.decal.tag) ? tile.decal.tag : 'none'
  const variantSeed = Number.isFinite(tile.decal.variantSeed)
    ? tile.decal.variantSeed
    : 0
  return `${tag}:${variantSeed}`
}
