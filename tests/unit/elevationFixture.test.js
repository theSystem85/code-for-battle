// FEAT-4876a677595045ad8d7b27d0f6b36866 / FEAT-0a09eb999bf5412eae0003d7b348e245
// Regression coverage for the opt-in decorative terrain elevation fixture.
// The fixture is presentation-only; these tests assert immutability, opt-in
// gating, shading direction, punch-out behavior, cache bounds and determinism
// without touching any gameplay state.
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../setup.js'
import { TILE_SIZE, PLAYER_POSITIONS } from '../../src/config.js'
import { gameState } from '../../src/gameState.js'
import { resetGameState } from '../testUtils.js'
import { generateMap } from '../../src/gameSetup.js'
import {
  ELEVATION_FIXTURE_MAX_PATCH_BYTES,
  ELEVATION_FIXTURE_QUERY_PARAM,
  TERRAIN_ELEVATION_FIXTURE_PATCHES,
  bakeElevationFixturePatch,
  computeElevationFixturePixels,
  drawElevationFixture,
  elevationFixtureField,
  elevationFixturePatchBounds,
  getElevationFixtureDiagnostics,
  hasElevationFixtureQuery,
  isElevationFixtureEnabled,
  resetElevationFixtureState
} from '../../src/rendering/elevationFixture.js'
import {
  beginMapMutationTransaction,
  commitMapMutationTransaction,
  resetMapMutationRevisionStore
} from '../../src/rendering/prepared/mapMutationNotifier.js'

const FIXTURE_SEED = 212
const FIXTURE_SIZE = 64

function makeLandGrid(width = FIXTURE_SIZE, height = FIXTURE_SIZE) {
  return Array.from({ length: height }, () =>
    Array.from({ length: width }, () => ({ type: 'land', biome: 'grass' })))
}

function samplePatchPixel(pixels, patch, worldX, worldY) {
  const bounds = elevationFixturePatchBounds(patch)
  const px = Math.floor(worldX - bounds.x)
  const py = Math.floor(worldY - bounds.y)
  if (px < 0 || py < 0 || px >= pixels.width || py >= pixels.height) return null
  const offset = (py * pixels.width + px) * 4
  return {
    r: pixels.data[offset],
    g: pixels.data[offset + 1],
    b: pixels.data[offset + 2],
    a: pixels.data[offset + 3]
  }
}

function luminance(sample) {
  return sample ? 0.2126 * sample.r + 0.7152 * sample.g + 0.0722 * sample.b : -1
}

function makeFakeCanvas() {
  const canvas = { width: 0, height: 0, lastImage: null }
  canvas.getContext = () => ({
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: image => { canvas.lastImage = image }
  })
  return canvas
}

function makeDrawContext() {
  return {
    imageSmoothingEnabled: true,
    draws: [],
    drawImage(image, x, y) {
      this.draws.push({ image, x, y })
    }
  }
}

describe('elevationFixture.js', () => {
  afterEach(() => {
    resetElevationFixtureState()
    resetMapMutationRevisionStore()
  })

  it('[U11250] keeps the authored patch artwork frozen, unique and well-formed', () => {
    expect(Object.isFrozen(TERRAIN_ELEVATION_FIXTURE_PATCHES)).toBe(true)
    const ids = new Set()
    for (const patch of TERRAIN_ELEVATION_FIXTURE_PATCHES) {
      expect(Object.isFrozen(patch)).toBe(true)
      expect(Object.isFrozen(patch.harmonics)).toBe(true)
      expect(ids.has(patch.id)).toBe(false)
      ids.add(patch.id)
      expect(['raised', 'recessed']).toContain(patch.kind)
      for (const value of [patch.x, patch.y, patch.rx, patch.ry, patch.bank, patch.seed]) {
        expect(Number.isFinite(value)).toBe(true)
      }
      expect(patch.rx).toBeGreaterThan(0)
      expect(patch.ry).toBeGreaterThan(0)
      expect(patch.bank).toBeGreaterThan(0)
      expect(patch.bank).toBeLessThan(1)
      expect(Number.isInteger(patch.seed)).toBe(true)
      for (const [frequency, amplitude, phase] of patch.harmonics) {
        expect(Number.isFinite(frequency)).toBe(true)
        expect(Math.abs(amplitude)).toBeLessThanOrEqual(0.1)
        expect(Number.isFinite(phase)).toBe(true)
      }
    }
    expect(TERRAIN_ELEVATION_FIXTURE_PATCHES.length).toBeGreaterThanOrEqual(4)
    expect(TERRAIN_ELEVATION_FIXTURE_PATCHES.some(patch => patch.kind === 'raised')).toBe(true)
    expect(TERRAIN_ELEVATION_FIXTURE_PATCHES.some(patch => patch.kind === 'recessed')).toBe(true)
  })

  it('[U11251] only enables the fixture through the explicit opt-in query parameter', () => {
    expect(hasElevationFixtureQuery(`?${ELEVATION_FIXTURE_QUERY_PARAM}`)).toBe(true)
    expect(hasElevationFixtureQuery(`?seed=212&${ELEVATION_FIXTURE_QUERY_PARAM}&players=2`)).toBe(true)
    expect(hasElevationFixtureQuery('')).toBe(false)
    expect(hasElevationFixtureQuery('?seed=212&size=64&players=2')).toBe(false)
    expect(hasElevationFixtureQuery('?terrainElevationtest')).toBe(false)
    expect(hasElevationFixtureQuery(null)).toBe(false)
    // jsdom boots without the parameter; the cached reader stays disabled.
    expect(isElevationFixtureEnabled()).toBe(false)
  })

  it('[U11252] shapes a continuous signed field that fades to zero outside the rim', () => {
    const patch = TERRAIN_ELEVATION_FIXTURE_PATCHES[0]
    const centerX = patch.x * TILE_SIZE
    const centerY = patch.y * TILE_SIZE
    const inside = elevationFixtureField(patch, centerX, centerY)
    expect(inside).toBeGreaterThan(0.8)
    const rim = elevationFixtureField(patch, centerX + patch.rx * TILE_SIZE, centerY)
    expect(Math.abs(rim)).toBeLessThan(0.12)
    const outside = elevationFixtureField(patch, centerX + (patch.rx + 1.5) * TILE_SIZE, centerY)
    expect(outside).toBeLessThan(0)
    // The field is kind-independent; only the shading profile flips sign.
    const raised = TERRAIN_ELEVATION_FIXTURE_PATCHES.find(entry => entry.kind === 'raised')
    const recessed = TERRAIN_ELEVATION_FIXTURE_PATCHES.find(entry => entry.kind === 'recessed')
    expect(raised && recessed).toBeTruthy()
  })

  it('[U11253] shades the upper-left facing slopes consistently for both kinds', () => {
    const grid = makeLandGrid()
    const raised = TERRAIN_ELEVATION_FIXTURE_PATCHES.find(patch => patch.id === 'fixture-ridge-meadow')
    const recessed = TERRAIN_ELEVATION_FIXTURE_PATCHES.find(patch => patch.id === 'fixture-bowl-road')
    const raisedPixels = computeElevationFixturePixels(raised, grid)
    const recessedPixels = computeElevationFixturePixels(recessed, grid)
    const centerX = raised.x * TILE_SIZE
    const centerY = raised.y * TILE_SIZE
    const offsetX = raised.rx * TILE_SIZE * 0.6
    const offsetY = raised.ry * TILE_SIZE * 0.6
    const raisedNorthWest = samplePatchPixel(raisedPixels, raised, centerX - offsetX, centerY - offsetY)
    const raisedSouthEast = samplePatchPixel(raisedPixels, raised, centerX + offsetX, centerY + offsetY)
    // Light from upper left: the raised north-west bank is lit, the south-east
    // bank falls into shadow.
    expect(raisedNorthWest.a).toBeGreaterThan(0)
    expect(raisedSouthEast.a).toBeGreaterThan(0)
    expect(raisedNorthWest.r).toBeGreaterThan(raisedSouthEast.r)
    expect(luminance(raisedNorthWest)).toBeGreaterThan(luminance(raisedSouthEast))
    const bowlX = recessed.x * TILE_SIZE
    const bowlY = recessed.y * TILE_SIZE
    const bowlOffsetX = recessed.rx * TILE_SIZE * 0.6
    const bowlOffsetY = recessed.ry * TILE_SIZE * 0.6
    const recessedNorthWest = samplePatchPixel(recessedPixels, recessed, bowlX - bowlOffsetX, bowlY - bowlOffsetY)
    const recessedSouthEast = samplePatchPixel(recessedPixels, recessed, bowlX + bowlOffsetX, bowlY + bowlOffsetY)
    // A depression inverts the relationship: the upper-left inner wall shadows.
    expect(recessedNorthWest.a).toBeGreaterThan(0)
    expect(recessedSouthEast.a).toBeGreaterThan(0)
    expect(luminance(recessedNorthWest)).toBeLessThan(luminance(recessedSouthEast))
  })

  it('[U11254] punches out streets, water and rock while ordinary land stays shaded', () => {
    const patch = TERRAIN_ELEVATION_FIXTURE_PATCHES.find(entry => entry.id === 'fixture-bowl-road')
    const grid = makeLandGrid()
    // Carve a street, water and rock band through the patch.
    const streetX = Math.floor(patch.x)
    const rockY = Math.floor(patch.y) + 1
    for (let y = 0; y < grid.length; y++) grid[y][streetX] = { type: 'street', biome: 'grass' }
    for (let x = 0; x < grid[0].length; x++) grid[rockY][x] = { type: 'rock', biome: 'grass' }
    grid[Math.floor(patch.y) - 1][streetX + 1] = { type: 'water', biome: 'grass' }
    const pixels = computeElevationFixturePixels(patch, grid)
    const bounds = elevationFixturePatchBounds(patch)
    let streetSamples = 0
    let rockSamples = 0
    let waterSamples = 0
    let landSamples = 0
    let landShaded = 0
    for (let py = 0; py < pixels.height; py++) {
      for (let px = 0; px < pixels.width; px++) {
        const worldX = bounds.x + px + 0.5
        const worldY = bounds.y + py + 0.5
        const tile = grid[Math.floor(worldY / TILE_SIZE)]?.[Math.floor(worldX / TILE_SIZE)]
        const offset = (py * pixels.width + px) * 4
        const alpha = pixels.data[offset + 3]
        if (tile?.type === 'street') {
          streetSamples++
          expect(alpha).toBe(0)
        } else if (tile?.type === 'rock') {
          rockSamples++
          expect(alpha).toBe(0)
        } else if (tile?.type === 'water') {
          waterSamples++
          expect(alpha).toBe(0)
        } else {
          landSamples++
          if (alpha > 0) landShaded++
        }
      }
    }
    expect(streetSamples).toBeGreaterThan(0)
    expect(rockSamples).toBeGreaterThan(0)
    expect(waterSamples).toBeGreaterThan(0)
    expect(landSamples).toBeGreaterThan(0)
    expect(landShaded).toBeGreaterThan(0)
    // Airstrip streets render as ordinary land and carry the overlay.
    const airfieldGrid = makeLandGrid()
    airfieldGrid[Math.floor(patch.y)][Math.floor(patch.x)] = { type: 'street', airstripStreet: true, biome: 'grass' }
    const airfieldPixels = computeElevationFixturePixels(patch, airfieldGrid)
    const airfieldOffset = (Math.floor(patch.y * TILE_SIZE + 1 - bounds.y) * pixels.width +
      Math.floor(patch.x * TILE_SIZE + 1 - bounds.x)) * 4
    expect(airfieldPixels.data[airfieldOffset + 3]).toBeGreaterThan(0)
  })

  it('[U11255] bakes deterministic pixels for identical inputs', () => {
    const grid = makeLandGrid()
    for (const patch of TERRAIN_ELEVATION_FIXTURE_PATCHES) {
      const first = computeElevationFixturePixels(patch, grid)
      const second = computeElevationFixturePixels(patch, grid)
      expect(first.width).toBe(second.width)
      expect(first.height).toBe(second.height)
      expect(Array.from(first.data)).toEqual(Array.from(second.data))
    }
  })

  it('[U11256] reuses one cached canvas until the map topology changes', () => {
    const grid = makeLandGrid()
    const patch = TERRAIN_ELEVATION_FIXTURE_PATCHES[0]
    const createCanvas = vi.fn((width, height) => {
      const canvas = makeFakeCanvas()
      canvas.width = width
      canvas.height = height
      return canvas
    })
    const first = bakeElevationFixturePatch(patch, grid, { createCanvas })
    expect(first).toBeTruthy()
    expect(createCanvas).toHaveBeenCalledTimes(1)
    const second = bakeElevationFixturePatch(patch, grid, { createCanvas })
    expect(second.canvas).toBe(first.canvas)
    expect(createCanvas).toHaveBeenCalledTimes(1)
    // A different map grid identity forces exactly one rebuild.
    const otherGrid = makeLandGrid()
    const third = bakeElevationFixturePatch(patch, otherGrid, { createCanvas })
    expect(createCanvas).toHaveBeenCalledTimes(2)
    expect(third.canvas).not.toBe(first.canvas)
    // A topology mutation generation rebuilds the overlay again.
    const transaction = beginMapMutationTransaction({ width: FIXTURE_SIZE, height: FIXTURE_SIZE }, { replace: true })
    commitMapMutationTransaction(transaction)
    const fourth = bakeElevationFixturePatch(patch, otherGrid, { createCanvas })
    expect(createCanvas).toHaveBeenCalledTimes(3)
    expect(fourth.canvas).not.toBe(third.canvas)
  })

  it('[U11267] fades near a street without painting any street pixels', () => {
    const patch = TERRAIN_ELEVATION_FIXTURE_PATCHES.find(entry => entry.id === 'fixture-bowl-road')
    const grid = makeLandGrid()
    const streetX = Math.floor(patch.x)
    for (let y = 0; y < grid.length; y++) grid[y][streetX] = { type: 'street', biome: 'grass' }
    const pixels = computeElevationFixturePixels(patch, grid)
    const edge = streetX * TILE_SIZE
    const y = patch.y * TILE_SIZE
    expect(samplePatchPixel(pixels, patch, edge + 1, y).a).toBe(0)
    const near = samplePatchPixel(pixels, patch, edge - 1, y).a
    const far = samplePatchPixel(pixels, patch, edge - 12, y).a
    expect(far).toBeGreaterThan(0)
    expect(near).toBeLessThan(far)
  })

  it('[U11257] culls patches outside the visible view and draws visible ones', () => {
    const grid = makeLandGrid()
    const patch = TERRAIN_ELEVATION_FIXTURE_PATCHES[0]
    const bounds = elevationFixturePatchBounds(patch)
    const ctx = makeDrawContext()
    const createCanvas = (width, height) => {
      const canvas = makeFakeCanvas()
      canvas.width = width
      canvas.height = height
      return canvas
    }
    const farAway = { x: bounds.x + bounds.width + 4096, y: bounds.y + bounds.height + 4096, width: 1280, height: 844 }
    const stats = drawElevationFixture(ctx, grid, { x: 0, y: 0 }, farAway, { enabled: true, createCanvas })
    expect(stats.drawn).toBe(0)
    expect(stats.culled).toBe(TERRAIN_ELEVATION_FIXTURE_PATCHES.length)
    expect(ctx.draws).toHaveLength(0)
    const overPatch = {
      x: bounds.x - 200,
      y: bounds.y - 200,
      width: 600,
      height: 600
    }
    const visible = drawElevationFixture(ctx, grid, { x: 0, y: 0 }, overPatch, { enabled: true, createCanvas })
    expect(visible.drawn).toBeGreaterThanOrEqual(1)
    expect(ctx.draws.some(draw => Math.abs(draw.x - (bounds.x - 0)) < 0.001 && Math.abs(draw.y - bounds.y) < 0.001)).toBe(true)
    // Disabled calls never touch the context.
    const disabledCtx = makeDrawContext()
    const disabled = drawElevationFixture(disabledCtx, grid, { x: 0, y: 0 }, overPatch, { enabled: false })
    expect(disabled.drawn).toBe(0)
    expect(disabledCtx.draws).toHaveLength(0)
  })

  it('[U11258] keeps every baked overlay inside the bounded byte budget', () => {
    let total = 0
    for (const patch of TERRAIN_ELEVATION_FIXTURE_PATCHES) {
      const bounds = elevationFixturePatchBounds(patch)
      const bytes = Math.ceil(bounds.width) * Math.ceil(bounds.height) * 4
      expect(bytes).toBeLessThanOrEqual(ELEVATION_FIXTURE_MAX_PATCH_BYTES)
      total += bytes
    }
    expect(total).toBeLessThanOrEqual(6 * 1024 * 1024)
  })

  it('[U11259] never mutates the map grid or game state while drawing', () => {
    resetGameState()
    gameState.playerCount = 2
    const grid = []
    generateMap(FIXTURE_SEED, grid, FIXTURE_SIZE, FIXTURE_SIZE)
    const snapshot = JSON.stringify(grid)
    const stateSnapshot = JSON.stringify({
      money: gameState.money,
      units: gameState.units?.length ?? 0,
      buildings: gameState.buildings?.length ?? 0,
      mapSeed: gameState.mapSeed
    })
    const ctx = makeDrawContext()
    const createCanvas = (width, height) => {
      const canvas = makeFakeCanvas()
      canvas.width = width
      canvas.height = height
      return canvas
    }
    for (let pass = 0; pass < 3; pass++) {
      drawElevationFixture(ctx, grid, { x: 0, y: 0 }, { x: 0, y: 0, width: 4096, height: 4096 }, { enabled: true, createCanvas })
    }
    expect(JSON.stringify(grid)).toBe(snapshot)
    expect(JSON.stringify({
      money: gameState.money,
      units: gameState.units?.length ?? 0,
      buildings: gameState.buildings?.length ?? 0,
      mapSeed: gameState.mapSeed
    })).toBe(stateSnapshot)
  })

  it('[U11260] authors every patch on ordinary land of the deterministic fixture map', () => {
    resetGameState()
    gameState.playerCount = 2
    const grid = []
    generateMap(FIXTURE_SEED, grid, FIXTURE_SIZE, FIXTURE_SIZE)
    const base = PLAYER_POSITIONS.player1
    const baseX = Math.floor(FIXTURE_SIZE * base.x)
    const baseY = Math.floor(FIXTURE_SIZE * base.y)
    for (const patch of TERRAIN_ELEVATION_FIXTURE_PATCHES) {
      const centerX = Math.floor(patch.x)
      const centerY = Math.floor(patch.y)
      expect(grid[centerY]?.[centerX]?.type).toBe('land')
      let inside = 0
      let insideLand = 0
      let streets = 0
      let rocks = 0
      for (let y = Math.max(0, Math.floor(patch.y - patch.ry - 1)); y <= Math.min(FIXTURE_SIZE - 1, Math.ceil(patch.y + patch.ry + 1)); y++) {
        for (let x = Math.max(0, Math.floor(patch.x - patch.rx - 1)); x <= Math.min(FIXTURE_SIZE - 1, Math.ceil(patch.x + patch.rx + 1)); x++) {
          const tile = grid[y]?.[x]
          if (!tile) continue
          const field = elevationFixtureField(patch, (x + 0.5) * TILE_SIZE, (y + 0.5) * TILE_SIZE)
          if (field <= 0) continue
          inside++
          if (tile.type === 'land') insideLand++
          if (tile.type === 'street') streets++
          if (tile.type === 'rock') rocks++
        }
      }
      expect(inside).toBeGreaterThan(4)
      // The majority of the authored footprint is ordinary land. Patches that
      // deliberately cross a road corridor keep a slightly lower land share.
      const roadCrossing = patch.id === 'fixture-bowl-road' || patch.id === 'fixture-hollow-roads'
      expect(insideLand / inside).toBeGreaterThan(roadCrossing ? 0.35 : 0.5)
      if (roadCrossing) {
        expect(streets).toBeGreaterThan(0)
      }
      if (patch.id === 'fixture-shelf-rocks') {
        expect(rocks).toBeGreaterThan(0)
      }
      if (patch.id === 'fixture-yard-rise') {
        expect(Math.hypot(patch.x - baseX, patch.y - baseY)).toBeLessThan(8)
      }
    }
  })

  it('[U11261] clamps every baked channel into valid display ranges', () => {
    const grid = makeLandGrid()
    for (const patch of TERRAIN_ELEVATION_FIXTURE_PATCHES) {
      const pixels = computeElevationFixturePixels(patch, grid)
      for (let index = 0; index < pixels.data.length; index++) {
        const value = pixels.data[index]
        expect(Number.isFinite(value)).toBe(true)
        expect(value).toBeGreaterThanOrEqual(0)
        expect(value).toBeLessThanOrEqual(255)
      }
    }
  })

  it('[U11262] keeps the module free of simulation and gameplay imports', async() => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const source = readFileSync(resolve(process.cwd(), 'src/rendering/elevationFixture.js'), 'utf8')
    const imports = [...source.matchAll(/import\s+[^\n]*?from\s+'([^']+)'/g)].map(match => match[1])
    const forbidden = /gameState|units|buildings|combat|damage|occupancy|pathfinding|collision|production|factories|network|audio|saveGame|replay/i
    for (const specifier of imports) {
      expect(forbidden.test(specifier)).toBe(false)
    }
    expect(imports).toContain('../config.js')
  })

  it('[U11263] publishes read-only test diagnostics only while enabled', () => {
    const grid = makeLandGrid()
    const ctx = makeDrawContext()
    const createCanvas = (width, height) => {
      const canvas = makeFakeCanvas()
      canvas.width = width
      canvas.height = height
      return canvas
    }
    expect(window.terrainElevationFixture).toBeUndefined()
    drawElevationFixture(ctx, grid, { x: 0, y: 0 }, { x: 0, y: 0, width: 4096, height: 4096 }, { enabled: false })
    expect(window.terrainElevationFixture).toBeUndefined()
    const stats = drawElevationFixture(ctx, grid, { x: 0, y: 0 }, { x: 0, y: 0, width: 4096, height: 4096 }, { enabled: true, createCanvas })
    expect(window.terrainElevationFixture).toBe(stats)
    expect(stats.queryParam).toBe(ELEVATION_FIXTURE_QUERY_PARAM)
    expect(stats.enabled).toBe(true)
    expect(Array.from(stats.patchIds)).toEqual(TERRAIN_ELEVATION_FIXTURE_PATCHES.map(patch => patch.id))
    expect(stats.lastScreenRects).toHaveLength(TERRAIN_ELEVATION_FIXTURE_PATCHES.length)
    expect(getElevationFixtureDiagnostics()).toBe(stats)
    resetElevationFixtureState()
    expect(window.terrainElevationFixture).toBeUndefined()
  })

  it('[U11266] stays hidden while another human is connected', () => {
    const grid = makeLandGrid()
    const ctx = makeDrawContext()
    const createCanvas = (width, height) => {
      const canvas = makeFakeCanvas()
      canvas.width = width
      canvas.height = height
      return canvas
    }
    const view = { x: 0, y: 0, width: 4096, height: 4096 }
    const remoteState = { humanPlayer: 'player1', multiplayerSession: { isRemote: true, status: 'connected' } }
    const blocked = drawElevationFixture(ctx, grid, { x: 0, y: 0 }, view, { enabled: true, gameState: remoteState, createCanvas })
    expect(blocked.drawn).toBe(0)
    expect(blocked.blockedMultiplayer).toBe(true)
    expect(ctx.draws).toHaveLength(0)
    const humanPartyState = {
      humanPlayer: 'player1',
      partyStates: [{ partyId: 'player2', aiActive: false, lastConnectedAt: 1 }]
    }
    const blockedParty = drawElevationFixture(ctx, grid, { x: 0, y: 0 }, view, { enabled: true, gameState: humanPartyState, createCanvas })
    expect(blockedParty.drawn).toBe(0)
    expect(ctx.draws).toHaveLength(0)
    // A local game against AI opponents stays in scope.
    const localState = {
      humanPlayer: 'player1',
      multiplayerSession: { isRemote: false, status: 'host' },
      partyStates: [{ partyId: 'player2', aiActive: true, lastConnectedAt: null }]
    }
    const local = drawElevationFixture(ctx, grid, { x: 0, y: 0 }, view, { enabled: true, gameState: localState, createCanvas })
    expect(local.drawn).toBeGreaterThan(0)
    expect(local.blockedMultiplayer).toBe(false)
  })
})
