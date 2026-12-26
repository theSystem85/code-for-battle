import { expect, it, vi } from 'vitest'
import { isCriticalVehicleSmoke, renderCriticalVehicleSmoke } from '../../src/rendering/criticalVehicleSmoke.js'

const unit = (overrides = {}) => ({ type: 'tank-v2', x: 32, y: 32, direction: 0, health: 24, maxHealth: 100, ...overrides })
const context = () => ({ canvas: { width: 256, height: 256 }, save: vi.fn(), restore: vi.fn(), drawImage: vi.fn() })
const batch = { ensure: () => true, sprites: { smoke: {} } }
const state = { simulationTime: 300, smokeParticles: [] }

it('[U13105] covers all tank name casing and howitzers at the exact red threshold', () => {
  for (const type of ['tank', 'tank-v2', 'lightTank', 'rocketTank', 'howitzer']) {
    expect(isCriticalVehicleSmoke(unit({ type }))).toBe(true)
  }
  expect(isCriticalVehicleSmoke(unit({ health: 25 }))).toBe(false)
  expect(isCriticalVehicleSmoke(unit({ health: 0 }))).toBe(false)
  expect(isCriticalVehicleSmoke(unit({ type: 'ambulance' }))).toBe(false)
})

it('[U13106] uses bounded cached puffs at the rear without changing smoke state', () => {
  const ctx = context()
  const snapshots = JSON.stringify(state)
  expect(renderCriticalVehicleSmoke(ctx, state, [unit()], { x: 0, y: 0 }, batch)).toBe(1)
  expect(ctx.drawImage).toHaveBeenCalledTimes(2)
  expect(ctx.drawImage.mock.calls[0][1] + ctx.drawImage.mock.calls[0][3] / 2).toBeLessThan(48)
  expect(JSON.stringify(state)).toBe(snapshots)
})

it('[U13107] skips existing nearby smoke and invisible or offscreen vehicles', () => {
  const ctx = context()
  const near = { ...state, smokeParticles: [{ x: 37, y: 48, size: 10, alpha: 0.6 }] }
  expect(renderCriticalVehicleSmoke(ctx, near, [unit()], { x: 0, y: 0 }, batch)).toBe(0)
  expect(renderCriticalVehicleSmoke(ctx, { ...state, shadowOfWarEnabled: true, visibilityMap: [] }, [unit()], { x: 0, y: 0 }, batch)).toBe(0)
  expect(renderCriticalVehicleSmoke(ctx, state, [unit({ x: 3000 })], { x: 0, y: 0 }, batch)).toBe(0)
  expect(ctx.drawImage).not.toHaveBeenCalled()
})

it('[U13108] adds a fallback even if the global chimney smoke budget is saturated elsewhere', () => {
  const ctx = context()
  const saturated = { ...state, smokeParticles: Array.from({ length: 300 }, () => ({ x: 2000, y: 2000, size: 10, alpha: 0.6 })) }
  expect(renderCriticalVehicleSmoke(ctx, saturated, [unit(), unit({ type: 'howitzer', direction: Math.PI, x: 100 })], { x: 0, y: 0 }, batch)).toBe(2)
  expect(ctx.drawImage).toHaveBeenCalledTimes(4)
  expect(saturated.smokeParticles.length).toBe(300)
})
