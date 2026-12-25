// Synthetic visual-position tests for the decorative jet contrails.
// TODO: FEAT-9477cb920f3d4ce88a415cbda99849ca
// Only presentation data is exercised here: fake jet poses, bounds, culling,
// settings persistence and the disabled state. No flight, weapon, damage or
// pathfinding behaviour is involved.

import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('../../src/storage/indexedDbStorage.js', () => ({
  getStoredItem: vi.fn(() => null),
  setStoredItem: vi.fn()
}))

import {
  CONTRAIL_JET_TYPES,
  CONTRAIL_MAX_POINTS_PER_UNIT,
  CONTRAIL_MAX_TRAIL_UNITS,
  CONTRAIL_POINT_LIFETIME_MS,
  CONTRAIL_POINT_STEP_PX,
  CONTRAIL_TELEPORT_PX,
  DEFAULT_CONTRAIL_LENGTH_TILES,
  contrailTrailSettings,
  contrailTrails,
  clearContrailTrails,
  getContrailMaxPoints,
  getContrailPointAlpha,
  loadContrailTrailSettings,
  renderContrailTrails,
  resetContrailTrailsForTests,
  setContrailTrailLengthTiles,
  setContrailTrailsEnabled,
  updateContrailTrails as updateOwnedContrailTrails
} from '../../src/rendering/contrailTrails.js'
import { getStoredItem, setStoredItem } from '../../src/storage/indexedDbStorage.js'
import { TILE_SIZE } from '../../src/config.js'

const updateContrailTrails = (units, now) => updateOwnedContrailTrails(units, now, 'player1')

function makeJet(id, x, y, overrides = {}) {
  return {
    id,
    owner: 'player1',
    type: 'f22Raptor',
    x,
    y,
    altitude: 96,
    flightState: 'airborne',
    health: 80,
    direction: 0,
    ...overrides
  }
}

function fakeCtx() {
  const strokes = []
  const target = {
    canvas: { width: 640, height: 360 },
    stroke() { strokes.push({ style: target.strokeStyle, width: target.lineWidth }) },
    moveTo() {},
    lineTo() {},
    beginPath() {},
    save() {},
    restore() {}
  }
  const ctx = new Proxy(target, {
    get(t, prop) { return prop in t ? t[prop] : () => {} },
    set(t, prop, value) { t[prop] = value; return true }
  })
  ctx.__strokes = strokes
  return ctx
}

function trailOf(id) {
  return contrailTrails.get(id)
}

function moveJet(jet, dx, dy) {
  jet.x += dx
  jet.y += dy
}

beforeEach(() => {
  resetContrailTrailsForTests()
  vi.mocked(getStoredItem).mockReset().mockReturnValue(null)
  vi.mocked(setStoredItem).mockReset()
})

describe('contrail settings persistence', () => {
  it('[U10020] defaults to enabled trails with the default length bound', () => {
    expect(contrailTrailSettings.enabled).toBe(true)
    expect(contrailTrailSettings.lengthTiles).toBe(DEFAULT_CONTRAIL_LENGTH_TILES)
    const maxPoints = getContrailMaxPoints()
    expect(maxPoints).toBe(Math.round((DEFAULT_CONTRAIL_LENGTH_TILES * TILE_SIZE) / CONTRAIL_POINT_STEP_PX) + 1)
    expect(maxPoints).toBeLessThanOrEqual(CONTRAIL_MAX_POINTS_PER_UNIT)
  })

  it('[U10021] loads persisted enabled and clamped length values from storage', () => {
    vi.mocked(getStoredItem).mockImplementation(key => {
      if (key === 'rts_contrail_trails_enabled') return 'false'
      if (key === 'rts_contrail_trail_length_tiles') return '30'
      return null
    })
    loadContrailTrailSettings()
    expect(contrailTrailSettings.enabled).toBe(false)
    expect(contrailTrailSettings.lengthTiles).toBe(24)

    resetContrailTrailsForTests()
    vi.mocked(getStoredItem).mockImplementation(key => (key === 'rts_contrail_trail_length_tiles' ? '0' : null))
    loadContrailTrailSettings()
    expect(contrailTrailSettings.lengthTiles).toBe(2)

    resetContrailTrailsForTests()
    vi.mocked(getStoredItem).mockImplementation(key => (key === 'rts_contrail_trail_length_tiles' ? 'bogus' : null))
    loadContrailTrailSettings()
    expect(contrailTrailSettings.lengthTiles).toBe(DEFAULT_CONTRAIL_LENGTH_TILES)
  })

  it('[U10022] loading a disabled preference clears any stored trail history', () => {
    const jet = makeJet('jet-1', 200, 200)
    updateContrailTrails([jet], 0)
    moveJet(jet, 40, 0)
    updateContrailTrails([jet], 100)
    expect(trailOf('jet-1').count).toBeGreaterThan(1)

    vi.mocked(getStoredItem).mockReturnValue('false')
    loadContrailTrailSettings()
    expect(contrailTrails.size).toBe(0)
  })

  it('[U10023] setters persist every change and clamping bounds the length', () => {
    setContrailTrailsEnabled(false)
    expect(setStoredItem).toHaveBeenLastCalledWith('rts_contrail_trails_enabled', 'false')
    setContrailTrailsEnabled(true)
    expect(setStoredItem).toHaveBeenLastCalledWith('rts_contrail_trails_enabled', 'true')

    setContrailTrailLengthTiles(99)
    expect(contrailTrailSettings.lengthTiles).toBe(24)
    expect(setStoredItem).toHaveBeenLastCalledWith('rts_contrail_trail_length_tiles', '24')
    setContrailTrailLengthTiles(-4)
    expect(contrailTrailSettings.lengthTiles).toBe(2)
    setContrailTrailLengthTiles('7')
    expect(contrailTrailSettings.lengthTiles).toBe(7)
    expect(setStoredItem).toHaveBeenLastCalledWith('rts_contrail_trail_length_tiles', '7')
  })
})

describe('synthetic pose emission', () => {
  it('[U10024] emits evenly spaced points along the synthetic flight path', () => {
    const jet = makeJet('jet-1', 100, 100)
    updateContrailTrails([jet], 0)
    const state = trailOf('jet-1')
    expect(state.count).toBe(1)

    moveJet(jet, 100, 0)
    updateContrailTrails([jet], 100)
    expect(state.count).toBe(8)
    // Points step exactly CONTRAIL_POINT_STEP_PX along the +x path.
    for (let i = 1; i < state.count; i++) {
      const prev = state.xs[state.slotAt(i - 1)]
      const cur = state.xs[state.slotAt(i)]
      expect(cur - prev).toBeCloseTo(CONTRAIL_POINT_STEP_PX, 6)
      expect(state.ys[state.slotAt(i)]).toBeCloseTo(state.ys[state.slotAt(i - 1)], 6)
    }
    // The stored lift follows the sprite lift factor (altitude * 0.4).
    // Float32 storage keeps sub-pixel precision; compare at 4 decimals.
    expect(state.lifts[state.slotAt(0)]).toBeCloseTo(96 * 0.4, 4)
  })

  it('[U10025] only emits for airborne jet types and ignores other units', () => {
    const ignored = [
      makeJet('tank', 100, 100, { type: 'tank' }),
      makeJet('apache', 120, 100, { type: 'apache' }),
      makeJet('c5', 140, 100, { type: 'c5Galaxy' }),
      makeJet('landed-jet', 160, 100, { flightState: 'grounded' }),
      makeJet('takeoff-jet', 170, 100, { flightState: 'takeoff' }),
      makeJet('landing-jet', 175, 100, { flightState: 'landing' }),
      makeJet('dead-jet', 180, 100, { health: 0 }),
      makeJet('no-type', 200, 100, { type: undefined })
    ]
    updateContrailTrails(ignored, 0)
    expect(contrailTrails.size).toBe(0)

    const f35 = makeJet('f35-1', 300, 300, { type: 'f35' })
    updateContrailTrails([f35], 0)
    moveJet(f35, 40, 0)
    updateContrailTrails([f35], 50)
    expect(CONTRAIL_JET_TYPES.has('f35')).toBe(true)
    expect(trailOf('f35-1').count).toBeGreaterThan(1)
  })

  it('[U10026] restarts the trail on teleports larger than the bound', () => {
    const jet = makeJet('jet-1', 100, 100)
    updateContrailTrails([jet], 0)
    moveJet(jet, 40, 0)
    updateContrailTrails([jet], 100)
    expect(trailOf('jet-1').count).toBeGreaterThan(1)

    // A jump beyond the teleport bound drops the connecting line entirely.
    moveJet(jet, CONTRAIL_TELEPORT_PX + TILE_SIZE, 0)
    updateContrailTrails([jet], 200)
    const state = trailOf('jet-1')
    expect(state.count).toBe(1)
    expect(state.xs[state.slotAt(0)]).toBeCloseTo(jet.x + TILE_SIZE / 2, 6)
  })

  it('[U10027] keeps emitting after small steps and stays idempotent when stationary', () => {
    const jet = makeJet('jet-1', 100, 100)
    updateContrailTrails([jet], 0)
    const initialCount = trailOf('jet-1').count
    // Repeated frames without movement add no points and keep the state stable.
    for (let frame = 1; frame <= 10; frame++) updateContrailTrails([jet], frame * 16)
    expect(trailOf('jet-1').count).toBe(initialCount)
    expect(contrailTrails.size).toBe(1)

    moveJet(jet, 20, 0)
    updateContrailTrails([jet], 1000)
    expect(trailOf('jet-1').count).toBeGreaterThan(initialCount)
  })

  it('[U10028] reads unit poses without mutating them', () => {
    const jet = makeJet('jet-1', 100, 100)
    moveJet(jet, 40, 12)
    let expected = JSON.stringify(jet)
    updateContrailTrails([jet], 0)
    expect(JSON.stringify(jet)).toBe(expected)
    moveJet(jet, 8, 0)
    expected = JSON.stringify(jet)
    updateContrailTrails([jet], 50)
    expect(JSON.stringify(jet)).toBe(expected)
  })
})

describe('bounded history', () => {
  it('[U10029] trims points to the configured length without exceeding the ring', () => {
    setContrailTrailLengthTiles(4)
    const maxPoints = getContrailMaxPoints()
    const jet = makeJet('jet-1', 100, 100)
    updateContrailTrails([jet], 0)
    for (let step = 1; step <= 40; step++) {
      moveJet(jet, 12, 0)
      updateContrailTrails([jet], step * 100)
    }
    const state = trailOf('jet-1')
    expect(state.count).toBeLessThanOrEqual(maxPoints)
    expect(state.count).toBe(maxPoints)

    // Shortening the setting trims existing trails immediately.
    setContrailTrailLengthTiles(2)
    expect(state.count).toBeLessThanOrEqual(getContrailMaxPoints())
    // The hard ring bound always holds, even at the maximum length.
    setContrailTrailLengthTiles(24)
    expect(getContrailMaxPoints()).toBeLessThanOrEqual(CONTRAIL_MAX_POINTS_PER_UNIT)
  })

  it('[U10030] caps the number of tracked aircraft and evicts the oldest seen', () => {
    const jets = []
    for (let i = 0; i < CONTRAIL_MAX_TRAIL_UNITS + 8; i++) jets.push(makeJet(`jet-${i}`, 100 + i * 3, 100))
    updateContrailTrails(jets, 0)
    expect(contrailTrails.size).toBe(CONTRAIL_MAX_TRAIL_UNITS)
    // Same-frame inserts evict in insertion order, keeping the newest aircraft.
    expect(contrailTrails.has('jet-0')).toBe(false)
    expect(contrailTrails.has(`jet-${CONTRAIL_MAX_TRAIL_UNITS + 7}`)).toBe(true)
  })

  it('[U10031] dissolves aged points, including trails of jets that stopped flying', () => {
    const jet = makeJet('jet-1', 100, 100)
    updateContrailTrails([jet], 0)
    moveJet(jet, 60, 0)
    updateContrailTrails([jet], 100)
    expect(trailOf('jet-1').count).toBeGreaterThan(1)

    // The jet lands: its trail is no longer sampled but keeps dissolving.
    jet.flightState = 'grounded'
    updateContrailTrails([], CONTRAIL_POINT_LIFETIME_MS - 1)
    expect(trailOf('jet-1').count).toBeGreaterThan(0)
    updateContrailTrails([], CONTRAIL_POINT_LIFETIME_MS + 200)
    expect(trailOf('jet-1').count).toBe(0)
  })

  it('[U10032] clearContrailTrails removes all presentation history', () => {
    const jet = makeJet('jet-1', 100, 100)
    updateContrailTrails([jet], 0)
    expect(contrailTrails.size).toBe(1)
    clearContrailTrails()
    expect(contrailTrails.size).toBe(0)
  })
})

describe('fade and rendering bounds', () => {
  it('[U10033] alpha fades smoothly toward the tail and with age', () => {
    expect(getContrailPointAlpha(0, 1)).toBeCloseTo(1, 6)
    expect(getContrailPointAlpha(0, 0)).toBe(0)
    // Monotonic tail ramp at full opacity age (0 = oldest, faded).
    let previous = -Infinity
    for (let t = 0; t <= 1.0001; t += 0.1) {
      const alpha = getContrailPointAlpha(0, t)
      expect(alpha).toBeGreaterThanOrEqual(previous - 1e-9)
      previous = alpha
    }
    // Monotonic age fade for the newest point.
    previous = Infinity
    for (let age = 0; age <= CONTRAIL_POINT_LIFETIME_MS; age += 200) {
      const alpha = getContrailPointAlpha(age, 1)
      expect(alpha).toBeLessThanOrEqual(previous + 1e-9)
      previous = alpha
    }
    expect(getContrailPointAlpha(CONTRAIL_POINT_LIFETIME_MS, 1)).toBe(0)
    expect(getContrailPointAlpha(CONTRAIL_POINT_LIFETIME_MS + 1000, 1)).toBe(0)
    expect(getContrailPointAlpha(NaN, 1)).toBe(0)
  })

  it('[U10034] renders visible trails and culls segments outside the viewport', () => {
    const jet = makeJet('jet-1', 100, 100)
    updateContrailTrails([jet], 0)
    moveJet(jet, 80, 0)
    updateContrailTrails([jet], 100)

    const ctx = fakeCtx()
    renderContrailTrails(ctx, { x: 0, y: 0 }, 640, 360, 100)
    expect(ctx.__strokes.length).toBeGreaterThan(0)

    // Scrolled far away: every segment is outside the viewport plus margin.
    const culled = fakeCtx()
    renderContrailTrails(culled, { x: 100000, y: 100000 }, 640, 360, 100)
    expect(culled.__strokes.length).toBe(0)

    // A partially visible trail still draws only its inside segments.
    const partial = fakeCtx()
    renderContrailTrails(partial, { x: 150, y: 0 }, 640, 360, 100)
    expect(partial.__strokes.length).toBeGreaterThan(0)
    expect(partial.__strokes.length).toBeLessThan(ctx.__strokes.length)
  })

  it('[U10035] renders nothing when disabled or when a trail has a single point', () => {
    const jet = makeJet('jet-1', 100, 100)
    updateContrailTrails([jet], 0)
    const single = fakeCtx()
    renderContrailTrails(single, { x: 0, y: 0 }, 640, 360, 0)
    expect(single.__strokes.length).toBe(0)

    setContrailTrailsEnabled(false)
    const ctx = fakeCtx()
    renderContrailTrails(ctx, { x: 0, y: 0 }, 640, 360, 0)
    expect(ctx.__strokes.length).toBe(0)
    // Updating while disabled keeps the history empty (clean removal).
    moveJet(jet, 40, 0)
    updateContrailTrails([jet], 100)
    expect(contrailTrails.size).toBe(0)

    setContrailTrailsEnabled(true)
    updateContrailTrails([jet], 200)
    moveJet(jet, 40, 0)
    updateContrailTrails([jet], 300)
    const reenabled = fakeCtx()
    renderContrailTrails(reenabled, { x: 0, y: 0 }, 640, 360, 300)
    expect(reenabled.__strokes.length).toBeGreaterThan(0)
  })

  it('[U10036] ages the rendered trail with simulation time so it dissolves', () => {
    const jet = makeJet('jet-1', 100, 100)
    updateContrailTrails([jet], 0)
    moveJet(jet, 120, 0)
    updateContrailTrails([jet], 100)
    const fresh = fakeCtx()
    renderContrailTrails(fresh, { x: 0, y: 0 }, 640, 360, 100)
    const dissolved = fakeCtx()
    renderContrailTrails(dissolved, { x: 0, y: 0 }, 640, 360, 100 + CONTRAIL_POINT_LIFETIME_MS)
    expect(fresh.__strokes.length).toBeGreaterThan(0)
    expect(dissolved.__strokes.length).toBe(0)
  })
})


it('[U10037] samples only the active owner and clears presentation history on owner change or time rewind', () => {
  const own = makeJet('own', 80, 80)
  const other = makeJet('other', 80, 80, { owner: 'player2' })
  updateOwnedContrailTrails([own, other], 100, 'player1')
  expect([...contrailTrails.keys()]).toEqual(['own'])
  updateOwnedContrailTrails([own, other], 100, 'player2')
  expect([...contrailTrails.keys()]).toEqual(['other'])
  other.x += 32
  updateOwnedContrailTrails([other], 200, 'player2')
  expect(contrailTrails.get('other').count).toBeGreaterThan(1)
  updateOwnedContrailTrails([other], 50, 'player2')
  expect(contrailTrails.get('other').count).toBe(1)
  updateOwnedContrailTrails([other], 100, null)
  expect(contrailTrails.size).toBe(0)
})

it('[U10038] ignores invalid presentation coordinates and missing identities', () => {
  updateOwnedContrailTrails([makeJet('invalid', NaN, 0), makeJet('', 20, 20)], 100, 'player1')
  expect(contrailTrails.size).toBe(0)
})


it('[U10039] a fully dissolved presentation trail restarts locally without linking stale points', () => {
  const jet = makeJet('idle', 50, 50)
  updateContrailTrails([jet], 0)
  moveJet(jet, 32, 0)
  updateContrailTrails([jet], 100)
  updateContrailTrails([], CONTRAIL_POINT_LIFETIME_MS + 200)
  expect(trailOf('idle').count).toBe(0)
  moveJet(jet, 64, 0)
  updateContrailTrails([jet], CONTRAIL_POINT_LIFETIME_MS + 300)
  expect(trailOf('idle').count).toBe(1)
})
