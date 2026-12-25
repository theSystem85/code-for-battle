// FEAT-4876a677595045ad8d7b27d0f6b36866 / FEAT-0a09eb999bf5412eae0003d7b348e245
// Visual-only terrain elevation fixture for the actual map.
//
// This module renders manually authored, immutable raised/recessed patches on
// ordinary land as a purely decorative presentation layer. It is opt-in through
// the `terrainElevationTest` URL query parameter (same concept as
// `civilianLaunchTest`) and is intended for local single-player visual review.
//
// Hard guarantees:
// - No gameplay state is read or written. Nothing here touches simulation,
//   occupancy, damage, range, cover, weapons, pathfinding or collision.
// - The overlay is drawn between the terrain ground pages and the decoration
//   layer, so roads, buildings and decorative sprites always stay in front.
// - Tiles that are not ordinary land (street, water, rock) are punched out of
//   the overlay, keeping the existing ground art untouched (no seams/cracks).
// - Light comes from the upper left, matching the existing terrain study and
//   the game's shadow direction.
// - Every baked overlay canvas is bounded by an explicit byte budget and cached
//   per patch; per-frame work is a handful of drawImage calls (hot-loop safe).

import { TILE_SIZE } from '../config.js'
import { getMapMutationRevisionStore } from './prepared/mapMutationNotifier.js'
import { RENDER_REVISION_DOMAINS } from './prepared/renderRevisionStore.js'

export const ELEVATION_FIXTURE_QUERY_PARAM = 'terrainElevationTest'

// Bounded overlay budgets (rule: prepared rendering with byte budgets).
export const ELEVATION_FIXTURE_MAX_PATCH_BYTES = 1.25 * 1024 * 1024
export const ELEVATION_FIXTURE_MAX_TOTAL_BYTES = 6 * 1024 * 1024

// Shading constants. Colors stay in the warm/cool family of the existing
// terrain art study so the fixture reads as part of the current map style.
const FADE = 0.22 // normalized field support outside the patch boundary
const MAX_ALPHA = 0.64
const FACING_GAIN = 8
const FACING_SAMPLE = 4.5
const SHADOW_COLOR = Object.freeze([28, 24, 18])
const LIGHT_COLOR = Object.freeze([255, 238, 190])
const RAISED_TINT = Object.freeze([140, 112, 74]) // dry earth on raised banks
const RECESSED_TINT = Object.freeze([96, 100, 82]) // cool gravel in depressions
const RECESSED_SHADOW_COLOR = Object.freeze([24, 27, 22])
const RECESSED_LIGHT_COLOR = Object.freeze([240, 240, 210])

const clamp01 = value => Math.max(0, Math.min(1, value))

function hash2(x, y, salt) {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(salt | 0, 1442695041)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

// Continuous bilinear value noise in [-1, 1]; deterministic per world pixel.
function grain(worldX, worldY, scale, salt) {
  const x = worldX / scale
  const y = worldY / scale
  const i = Math.floor(x)
  const j = Math.floor(y)
  const fx = x - i
  const fy = y - j
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const a = hash2(i, j, salt)
  const b = hash2(i + 1, j, salt)
  const c = hash2(i, j + 1, salt)
  const d = hash2(i + 1, j + 1, salt)
  return (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy) * 2 - 1
}

// Hand-authored fixture patches for the fixture map (seed 212, 64x64 tiles).
// Coordinates are tile units (center + radii); `harmonics` entries are
// [frequency, amplitude, phase] angular boundary modulations. These literals
// are the authored artwork of the fixture and must stay immutable.
export const TERRAIN_ELEVATION_FIXTURE_PATCHES = Object.freeze([
  Object.freeze({
    id: 'fixture-ridge-meadow',
    kind: 'raised',
    x: 24, y: 43.5,
    rx: 3.2, ry: 2.8,
    bank: 0.5,
    harmonics: Object.freeze([Object.freeze([3, 0.05, 0.7]), Object.freeze([5, 0.035, 2.1])]),
    seed: 11
  }),
  Object.freeze({
    // Crosses the east-west street at y=57; the road stays in front.
    id: 'fixture-bowl-road',
    kind: 'recessed',
    x: 41, y: 55.5,
    rx: 3.4, ry: 3.0,
    bank: 0.52,
    harmonics: Object.freeze([Object.freeze([4, 0.045, 1.3]), Object.freeze([7, 0.03, 0.4])]),
    seed: 23
  }),
  Object.freeze({
    // Adjacent to the rock cluster at x=30, y=52..55; rock tiles stay intact.
    id: 'fixture-shelf-rocks',
    kind: 'raised',
    x: 28, y: 53,
    rx: 3.0, ry: 2.4,
    bank: 0.48,
    harmonics: Object.freeze([Object.freeze([5, 0.055, 2.8]), Object.freeze([3, 0.03, 0.9])]),
    seed: 37
  }),
  Object.freeze({
    // Open ground beside the diagonal ore roads; a lone street tile at (18,50)
    // stays inside the footprint so the road punch-out is visible.
    id: 'fixture-hollow-roads',
    kind: 'recessed',
    x: 19, y: 50.5,
    rx: 2.6, ry: 2.6,
    bank: 0.5,
    harmonics: Object.freeze([Object.freeze([6, 0.04, 0.2]), Object.freeze([4, 0.035, 2.4])]),
    seed: 51
  }),
  Object.freeze({
    // Beside the human construction yard at (5..7, 56..58); buildings stay in front.
    id: 'fixture-yard-rise',
    kind: 'raised',
    x: 9.5, y: 56,
    rx: 2.4, ry: 2.4,
    bank: 0.5,
    harmonics: Object.freeze([Object.freeze([3, 0.045, 1.8]), Object.freeze([8, 0.025, 0.6])]),
    seed: 67
  })
].map(patch => Object.freeze(patch)))

export function hasElevationFixtureQuery(search) {
  if (typeof search !== 'string' || !search) return false
  try {
    return new URLSearchParams(search).has(ELEVATION_FIXTURE_QUERY_PARAM)
  } catch {
    return false
  }
}

let enabledCache = null

export function isElevationFixtureEnabled() {
  if (enabledCache === null) {
    enabledCache = typeof window !== 'undefined' &&
      hasElevationFixtureQuery(window.location?.search)
  }
  return enabledCache
}

// Signed boundary field in normalized units: > 0 inside, 0 on the rim,
// < 0 outside. Continuous everywhere so mixed tile boundaries never crack.
export function elevationFixtureField(patch, worldX, worldY) {
  const centerX = patch.x * TILE_SIZE
  const centerY = patch.y * TILE_SIZE
  const radiusX = patch.rx * TILE_SIZE
  const radiusY = patch.ry * TILE_SIZE
  const u = (worldX - centerX) / radiusX
  const v = (worldY - centerY) / radiusY
  const radius = Math.hypot(u, v)
  const angle = Math.atan2(v, u)
  let edge = 1
  for (const [frequency, amplitude, phase] of patch.harmonics) {
    edge += amplitude * Math.sin(frequency * angle + phase)
  }
  let field = 1 - radius / edge
  field += grain(worldX, worldY, 17, patch.seed) * 0.05
  field += grain(worldX, worldY, 5, patch.seed + 101) * 0.02
  return field
}

// Signed visual elevation: positive for raised patches, negative for recessed.
function elevationFixtureHeight(patch, worldX, worldY) {
  const field = elevationFixtureField(patch, worldX, worldY)
  const t = clamp01(field / patch.bank)
  const slope = t * t * (3 - 2 * t)
  return patch.kind === 'raised' ? slope : -slope
}

function currentTopologyGeneration() {
  try {
    const store = getMapMutationRevisionStore()
    return store?.getGeneration?.(RENDER_REVISION_DOMAINS.TOPOLOGY) ?? 0
  } catch {
    return 0
  }
}

export function elevationFixturePatchBounds(patch) {
  const margin = Math.max(patch.rx, patch.ry) * FADE + 2
  const left = (patch.x - patch.rx - margin) * TILE_SIZE
  const top = (patch.y - patch.ry - margin) * TILE_SIZE
  return Object.freeze({
    x: left,
    y: top,
    width: (patch.rx * 2 + margin * 2) * TILE_SIZE,
    height: (patch.ry * 2 + margin * 2) * TILE_SIZE
  })
}

const boundsCache = new Map()

function cachedPatchBounds(patch) {
  let bounds = boundsCache.get(patch.id)
  if (!bounds) {
    bounds = elevationFixturePatchBounds(patch)
    boundsCache.set(patch.id, bounds)
  }
  return bounds
}

function mixRGB(base, tint, amount) {
  return [
    Math.round(base[0] + (tint[0] - base[0]) * amount),
    Math.round(base[1] + (tint[1] - base[1]) * amount),
    Math.round(base[2] + (tint[2] - base[2]) * amount)
  ]
}

// Pure per-pixel shading computation. Returns { width, height, data } with
// RGBA modulation over the existing terrain. Non-land tiles keep alpha 0 so
// roads, water and cliffs remain untouched.
export function computeElevationFixturePixels(patch, mapGrid) {
  const bounds = cachedPatchBounds(patch)
  const width = Math.max(1, Math.ceil(bounds.width))
  const height = Math.max(1, Math.ceil(bounds.height))
  const data = new Uint8ClampedArray(width * height * 4)
  const punched = new Uint8Array(width * height)
  const raised = patch.kind === 'raised'
  const bank = patch.bank
  const shadowColor = raised ? SHADOW_COLOR : RECESSED_SHADOW_COLOR
  const lightColor = raised ? LIGHT_COLOR : RECESSED_LIGHT_COLOR
  const tint = raised ? RAISED_TINT : RECESSED_TINT

  for (let py = 0; py < height; py++) {
    const worldY = bounds.y + py + 0.5
    const tileY = Math.floor(worldY / TILE_SIZE)
    for (let px = 0; px < width; px++) {
      const worldX = bounds.x + px + 0.5
      const tile = mapGrid?.[tileY]?.[Math.floor(worldX / TILE_SIZE)]
      const visualType = tile ? (tile.airstripStreet ? 'land' : tile.type) : null
      if (visualType !== 'land') {
        punched[py * width + px] = 1
        continue
      }
      const field = elevationFixtureField(patch, worldX, worldY)
      if (field <= -FADE) {
        punched[py * width + px] = 1
        continue
      }
      // Light from the upper left: sample the height toward lower-right minus
      // upper-left so lit faces get positive facing for both patch kinds.
      const facing = Math.max(-1, Math.min(1,
        (elevationFixtureHeight(patch, worldX + FACING_SAMPLE, worldY + FACING_SAMPLE) -
          elevationFixtureHeight(patch, worldX - FACING_SAMPLE, worldY - FACING_SAMPLE)) * FACING_GAIN))
      const lit = clamp01(0.5 + facing * 0.5)
      let shadowA = 0
      let lightA = 0
      let tintA = 0

      if (field < 0) {
        // Soft contact fade outside the rim: no seam where the patch meets ground.
        const outer = 1 + field / FADE
        shadowA = outer * 0.08 * clamp01(0.5 - lit) * 2
        lightA = outer * 0.06 * clamp01(lit - 0.5) * 2
      } else if (field < bank) {
        const t = field / bank
        if (raised) {
          shadowA = (1 - lit) * 0.68 * (1 - 0.28 * t)
          lightA = lit * 0.47 * (0.48 + 0.52 * t)
          lightA += 0.22 * Math.exp(-(((1 - t) * 8) ** 2)) * lit
        } else {
          shadowA = (1 - lit) * (0.55 + 0.15 * t)
          lightA = lit * (0.43 + 0.12 * (1 - t))
          lightA += 0.18 * Math.exp(-((t * 8) ** 2)) * lit
        }
        tintA = 0.18 * Math.sin(Math.PI * t)
      } else {
        const beyond = field - bank
        const contact = Math.exp(-beyond * 16)
        if (raised) {
          lightA = 0.06 + 0.045 * facing
          shadowA = contact * 0.22 * (0.4 + 0.6 * clamp01(0.5 - lit) * 2)
        } else {
          shadowA = 0.15 + contact * 0.2 * (0.4 + 0.6 * clamp01(-facing))
          lightA = 0.03 * clamp01(facing)
          tintA = 0.07
        }
      }

      // Deterministic grain keeps the shading from looking flat/plastic.
      const grainModulation = 1 + grain(worldX, worldY, 9, patch.seed + 7) * 0.18 + grain(worldX, worldY, 2.4, patch.seed + 71) * 0.12
      shadowA *= grainModulation
      lightA *= grainModulation

      let color
      let alpha
      if (shadowA >= lightA) {
        color = shadowColor
        alpha = shadowA - lightA * 0.5
      } else {
        color = lightColor
        alpha = lightA - shadowA * 0.5
      }
      alpha = Math.min(MAX_ALPHA, Math.max(0, alpha))
      if (alpha <= 0.004) {
        punched[py * width + px] = 1
        continue
      }
      if (tintA > 0) {
        color = mixRGB(color, tint, Math.min(0.5, tintA / (alpha + tintA)))
      }
      const offset = (py * width + px) * 4
      data[offset] = color[0]
      data[offset + 1] = color[1]
      data[offset + 2] = color[2]
      data[offset + 3] = Math.round(alpha * 255)
    }
  }

  // Fade on the land side of excluded surfaces, not on the road/water itself.
  // A bounded two-pass distance field avoids an abrupt tile-square cut; the
  // original foreground pixels remain untouched. This is baked once per patch.
  const featherWidth = 9
  const distance = new Uint8Array(punched.length)
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const index = py * width + px
      distance[index] = punched[index] ? 0 : Math.min(featherWidth,
        px > 0 ? distance[index - 1] + 1 : featherWidth,
        py > 0 ? distance[index - width] + 1 : featherWidth)
    }
  }
  const feathered = new Uint8ClampedArray(data)
  for (let py = height - 1; py >= 0; py--) {
    for (let px = width - 1; px >= 0; px--) {
      const index = py * width + px
      if (punched[index]) continue
      distance[index] = Math.min(distance[index],
        px < width - 1 ? distance[index + 1] + 1 : featherWidth,
        py < height - 1 ? distance[index + width] + 1 : featherWidth)
      const t = distance[index] / featherWidth
      feathered[index * 4 + 3] = Math.round(data[index * 4 + 3] * t * t * (3 - 2 * t))
    }
  }

  return { width, height, data: feathered }
}

const patchCache = new Map()
let totalBakedBytes = 0

function createDefaultCanvas(width, height) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

// Bakes (and caches) one patch overlay. The cache key is the patch id plus the
// map topology generation, so repeated frames reuse the identical canvas and a
// topology change rebuilds exactly once. Returns null when no canvas is
// available or the byte budget would be exceeded.
export function bakeElevationFixturePatch(patch, mapGrid, options = {}) {
  const generation = currentTopologyGeneration()
  const cached = patchCache.get(patch.id)
  if (cached && cached.generation === generation && cached.mapGrid === mapGrid) return cached
  const pixels = computeElevationFixturePixels(patch, mapGrid)
  const bytes = pixels.width * pixels.height * 4
  if (bytes > ELEVATION_FIXTURE_MAX_PATCH_BYTES) {
    diagnostics.skipped++
    return null
  }
  if (totalBakedBytes - (cached?.bytes || 0) + bytes > ELEVATION_FIXTURE_MAX_TOTAL_BYTES) {
    diagnostics.skipped++
    return null
  }
  const canvas = options.createCanvas ? options.createCanvas(pixels.width, pixels.height) : createDefaultCanvas(pixels.width, pixels.height)
  if (!canvas) return null
  const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null
  if (!ctx) return null
  if (typeof ctx.putImageData === 'function' && typeof ctx.createImageData === 'function') {
    const image = ctx.createImageData(pixels.width, pixels.height)
    image.data.set(pixels.data)
    ctx.putImageData(image, 0, 0)
  } else if (typeof globalThis.ImageData === 'function') {
    ctx.putImageData(new globalThis.ImageData(pixels.data, pixels.width, pixels.height), 0, 0)
  } else {
    return null
  }
  if (cached) totalBakedBytes -= cached.bytes
  totalBakedBytes += bytes
  const entry = { patchId: patch.id, generation, mapGrid, canvas, bytes, width: pixels.width, height: pixels.height }
  patchCache.set(patch.id, entry)
  diagnostics.baked++
  return entry
}

// The fixture is a local single-player visual test. This mirrors the
// single-player scope of isMultiplayerActive() in src/pwa/liveUpdate.js using
// the same authoritative state fields, without pulling that PWA module into
// the terrain render path. While another human is connected the overlay stays
// hidden so multiplayer views are never decorated by the test fixture.
function isFixtureMultiplayerBlocked(state) {
  const session = state?.multiplayerSession
  if (session?.isRemote) return true
  if (session?.status === 'connected') return true
  const parties = Array.isArray(state?.partyStates) ? state.partyStates : []
  return parties.some(party => party && party.partyId !== state.humanPlayer &&
    party.aiActive === false && Boolean(party.lastConnectedAt))
}

const diagnostics = {
  queryParam: ELEVATION_FIXTURE_QUERY_PARAM,
  enabled: false,
  blockedMultiplayer: false,
  patchIds: Object.freeze(TERRAIN_ELEVATION_FIXTURE_PATCHES.map(patch => patch.id)),
  baked: 0,
  drawn: 0,
  culled: 0,
  skipped: 0,
  lastScreenRects: TERRAIN_ELEVATION_FIXTURE_PATCHES.map(patch => ({
    id: patch.id, x: 0, y: 0, width: 0, height: 0, drawn: false
  }))
}

const viewScratch = { x: 0, y: 0, width: 0, height: 0 }

function publishDiagnostics() {
  if (typeof window === 'undefined') return
  diagnostics.enabled = true
  try {
    window.terrainElevationFixture = diagnostics
  } catch {
    // Read-only window: the fixture still renders, diagnostics stay internal.
  }
}

// Draws every visible fixture patch over the terrain. Returns the frame stats
// object (persistent, no per-frame allocation). Disabled calls return without
// touching the canvas or allocating anything.
export function drawElevationFixture(ctx, mapGrid, scrollOffset, view, options = {}) {
  const enabled = options.enabled ?? isElevationFixtureEnabled()
  if (!enabled || !ctx || typeof ctx.drawImage !== 'function') {
    diagnostics.drawn = 0
    diagnostics.culled = 0
    return diagnostics
  }
  if (isFixtureMultiplayerBlocked(options.gameState)) {
    diagnostics.blockedMultiplayer = true
    diagnostics.drawn = 0
    diagnostics.culled = 0
    return diagnostics
  }
  diagnostics.blockedMultiplayer = false
  viewScratch.x = view?.x ?? 0
  viewScratch.y = view?.y ?? 0
  viewScratch.width = view?.width ?? 0
  viewScratch.height = view?.height ?? 0
  publishDiagnostics()
  let drawn = 0
  let culled = 0
  const previousSmoothing = ctx.imageSmoothingEnabled
  ctx.imageSmoothingEnabled = false
  try {
    for (let index = 0; index < TERRAIN_ELEVATION_FIXTURE_PATCHES.length; index++) {
      const patch = TERRAIN_ELEVATION_FIXTURE_PATCHES[index]
      const bounds = cachedPatchBounds(patch)
      const screenX = bounds.x - (scrollOffset?.x ?? 0)
      const screenY = bounds.y - (scrollOffset?.y ?? 0)
      const rect = diagnostics.lastScreenRects[index]
      rect.x = screenX
      rect.y = screenY
      rect.width = bounds.width
      rect.height = bounds.height
      const offscreen = screenX + bounds.width < viewScratch.x ||
        screenY + bounds.height < viewScratch.y ||
        screenX > viewScratch.x + viewScratch.width ||
        screenY > viewScratch.y + viewScratch.height
      if (offscreen) {
        rect.drawn = false
        culled++
        continue
      }
      const baked = bakeElevationFixturePatch(patch, mapGrid, options.createCanvas ? { createCanvas: options.createCanvas } : undefined)
      if (!baked) {
        rect.drawn = false
        continue
      }
      ctx.drawImage(baked.canvas, screenX, screenY)
      rect.drawn = true
      drawn++
    }
  } finally {
    ctx.imageSmoothingEnabled = previousSmoothing
  }
  diagnostics.drawn = drawn
  diagnostics.culled = culled
  return diagnostics
}

export function getElevationFixtureDiagnostics() {
  return diagnostics
}

// Test helper: clears caches, counters and the published diagnostics object.
export function resetElevationFixtureState() {
  patchCache.clear()
  boundsCache.clear()
  totalBakedBytes = 0
  enabledCache = null
  diagnostics.baked = 0
  diagnostics.drawn = 0
  diagnostics.culled = 0
  diagnostics.skipped = 0
  diagnostics.enabled = false
  diagnostics.blockedMultiplayer = false
  for (const rect of diagnostics.lastScreenRects) {
    rect.x = 0
    rect.y = 0
    rect.width = 0
    rect.height = 0
    rect.drawn = false
  }
  if (typeof window !== 'undefined') {
    try {
      if (window.terrainElevationFixture === diagnostics) delete window.terrainElevationFixture
    } catch {
      // Ignore read-only windows.
    }
  }
}
