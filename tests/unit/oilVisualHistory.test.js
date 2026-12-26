import { expect, it } from 'vitest'
import { sampleOilVisualHistory, splitOilVisualSegment, puddleStampSize } from '../../src/rendering/oilVisualHistory.js'
import { rearVehicleFireAnchor } from '../../src/rendering/fireRenderer.js'

function fixture() {
  const state = { humanPlayer: 'player1', oilTrails: [{ x: 1, y: 1, expiresAt: 9000 }] }
  const unit = { owner: 'player1', type: 'harvester', x: 22, y: 24, oilLeakActive: true }
  const sample = now => sampleOilVisualHistory(state, [unit], now, (x, y) => state.oilTrails.find(t => t.x === x && t.y === y && t.expiresAt > now))
  return { state, unit, sample }
}

it('[U13100] splits a shallow arbitrary-angle stroke at exact tile boundaries without gaps', () => {
  const parts = splitOilVisualSegment(38, 40, 90, 53)
  expect(parts).toHaveLength(2)
  expect(parts[0].line.slice(2)).toEqual(parts[1].line.slice(0, 2))
  expect(parts[0].line.slice(0, 2)).toEqual([38, 40])
  expect(parts[1].line.slice(2)).toEqual([90, 53])
  expect(splitOilVisualSegment(0, 0, 1000, 1000)).toEqual([])
})

it('[U13101] continuously extends the existing visual mark within its tile before crossing', () => {
  const { state, unit, sample } = fixture()
  sample(0)
  unit.x += 8; unit.y += 2
  const h = sample(100)
  expect(h.segments.get(state.oilTrails[0])).toEqual([[38, 40, 46, 42]])
  unit.x += 8; unit.y += 2
  sample(200)
  expect(h.segments.get(state.oilTrails[0])).toEqual([[38, 40, 54, 44]])
  state.oilTrails.push({ x: 2, y: 1, expiresAt: 9000 })
  unit.x += 16; unit.y += 4
  sample(300)
  expect(h.segments.get(state.oilTrails[0])[0].slice(2)).toEqual(h.segments.get(state.oilTrails[1])[0].slice(0, 2))
  expect(state.oilTrails).toEqual([{ x: 1, y: 1, expiresAt: 9000 }, { x: 2, y: 1, expiresAt: 9000 }])
})

it('[U13102] stationary artwork grows gradually, claims only new neighbouring marks, and freezes when driving resumes', () => {
  const { state, unit, sample } = fixture()
  const unrelated = { x: 0, y: 1, expiresAt: 9000 }
  state.oilTrails.push(unrelated)
  sample(0)
  const h = sample(250)
  const puddle = h.markPuddle.get(state.oilTrails[0])
  expect(puddle).toBeDefined()
  expect(h.markPuddle.get(unrelated)).toBeUndefined()
  const early = puddleStampSize(puddle, 1)
  sample(500); sample(750)
  expect(puddleStampSize(puddle, 1)).toBeGreaterThan(early)
  const newlySpilled = { x: 2, y: 1, expiresAt: 9000 }
  state.oilTrails.push(newlySpilled)
  sample(1000)
  expect(h.markPuddle.get(newlySpilled)).toBe(puddle)
  sample(1250)
  const size = puddleStampSize(puddle, 2)
  unit.x += 8
  sample(1500)
  expect(puddleStampSize(puddle, 2)).toBe(size)
  expect(h.segments.get(state.oilTrails[0]).length).toBeGreaterThan(0)
  state.oilTrails = []
  sample(1750)
  expect(h.puddles.size).toBe(0)
})

it('[U13103] never collects hidden or absent marks and never extends an isolated jump', () => {
  const { state, unit, sample } = fixture()
  sample(0)
  unit.x += 8
  const h = sampleOilVisualHistory(state, [unit], 50, () => null)
  expect(h.segments.get(state.oilTrails[0])).toBeUndefined()
  unit.owner = 'opponent'
  sample(100)
  expect(h.puddles.size).toBe(0)
})

it('[U13104] anchors burning artwork in the rear third and turns with the body', () => {
  const close = (dir, x, y) => {
    const p = rearVehicleFireAnchor({ x: 0, y: 0, direction: dir })
    expect(p.x).toBeCloseTo(x); expect(p.y).toBeCloseTo(y)
  }
  close(0, 16 - 32 / 3, 16)
  close(Math.PI / 2, 16, 16 - 32 / 3)
  close(Math.PI, 16 + 32 / 3, 16)
  close(-Math.PI / 2, 16, 16 + 32 / 3)
})
