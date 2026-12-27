import { expect, it, vi } from 'vitest'
import { drawTerrainPreview, previewRadius, spriteTilt } from '../../src/rendering/terrainPreview.js'

const unit = Object.freeze({ x: 96, y: 96 })
function fixture() {
  return {
    mapGrid: Array.from({ length: 13 }, () => Array.from({ length: 13 }, () => ({ landLevel: -2 })))
  }
}

it('[U99039] keeps equal levels and bounds opposite adjustments for fractional and whole radii', () => {
  for (const base of [1.75, 2, 5]) {
    expect(previewRadius(base, -3, -3)).toBe(base)
    expect(previewRadius(base, -2, -3)).toBe(base + 0.25)
    expect(previewRadius(base, -3, -2)).toBe(base - 0.25)
    const cap = Math.min(1, base / 4)
    expect(previewRadius(base, 10, -10)).toBe(base + cap)
    expect(previewRadius(base, -10, 10)).toBe(base - cap)
  }
})

it('[U99040] joins the varying boundary at shared midpoints including the seam and culls distant previews', () => {
  const state = fixture()
  for (let y = 5; y <= 7; y++) {
    state.mapGrid[y][11].landLevel = -6
    state.mapGrid[y][1].landLevel = 2
  }
  const ctx = { save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), quadraticCurveTo: vi.fn(), stroke: vi.fn() }
  drawTerrainPreview(ctx, state, unit, -200, 104, 16, 5, 208, 208)
  expect(ctx.save).not.toHaveBeenCalled()
  drawTerrainPreview(ctx, state, unit, 104, 104, 16, 5, 208, 208)
  const curves = ctx.quadraticCurveTo.mock.calls
  expect(curves[0][0]).toBe(200)
  expect(curves[curves.length / 2][0]).toBe(40)
  expect(curves.at(-1).slice(2)).toEqual(ctx.moveTo.mock.calls[0])
  curves.forEach(([, , x, y], i) => {
    const next = curves[(i + 1) % curves.length]
    expect(x).toBeCloseTo((curves[i][0] + next[0]) / 2)
    expect(y).toBeCloseTo((curves[i][1] + next[1]) / 2)
  })
})

it('[U99041] tilts smoothly across a shared edge, reversing on opposite slopes and ignoring airborne sprites', () => {
  const state = fixture()
  expect(spriteTilt(state, unit, 16)).toBe(0)
  state.mapGrid[6][7].landLevel++
  const tilt = spriteTilt(state, unit, 16)
  expect(tilt).toBeLessThan(0)
  expect(spriteTilt(state, { x: 103.999, y: 96 }, 16)).toBeCloseTo(spriteTilt(state, { x: 104.001, y: 96 }, 16), 4)
  state.mapGrid[6][7].landLevel -= 2
  expect(spriteTilt(state, unit, 16)).toBe(-tilt)
  expect(spriteTilt(state, { ...unit, c5Drop: true }, 16)).toBe(0)
})

it('[U99042] never reads hidden terrain for either effect, even without a visibility map', () => {
  const state = fixture()
  state.shadowOfWarEnabled = true
  const hidden = { get landLevel() { throw new Error('hidden') } }
  state.mapGrid[6][7] = state.mapGrid[6][11] = hidden
  expect(spriteTilt(state, unit, 16)).toBe(0)
  drawTerrainPreview({}, state, unit, 104, 104, 16, 5, 208, 208)
  state.visibilityMap = { 6: { 6: { visible: true, discovered: true }, 7: { discovered: true }, 11: { discovered: true } } }
  expect(spriteTilt(state, unit, 16)).toBe(0)
  const ctx = { save() {}, restore() {}, beginPath() {}, moveTo() {}, quadraticCurveTo: vi.fn(), stroke() {} }
  drawTerrainPreview(ctx, state, unit, 104, 104, 16, 5, 208, 208)
  expect(ctx.quadraticCurveTo.mock.calls[0][0]).toBe(184)
})
