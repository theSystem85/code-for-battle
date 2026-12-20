import { describe, expect, it, vi } from 'vitest'
import { drawQuadcopterRotors } from '../../src/rendering/quadcopterRotor.js'

function context() {
  return Object.fromEntries(['save', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'restore'].map(key => [key, vi.fn()]))
}

describe('quadcopter rotor presentation', () => {
  it('[U07919] cycles four orientations from simulation time and batches the rotors for each variant', () => {
    for (const type of ['scoutQuadcopter', 'supplyQuadcopter', 'strikeQuadcopter']) {
      const orientations = [0, 50, 100, 150, 200].map(simulationTime => {
        const ctx = context()
        drawQuadcopterRotors(ctx, type, 8, 8, simulationTime)
        expect(ctx.moveTo).toHaveBeenCalledTimes(4)
        expect(ctx.lineTo).toHaveBeenCalledTimes(4)
        expect(ctx.stroke).toHaveBeenCalledOnce()
        expect(ctx.restore).toHaveBeenCalledOnce()
        return JSON.stringify([ctx.moveTo.mock.calls, ctx.lineTo.mock.calls])
      })
      expect(new Set(orientations).size).toBe(4)
      expect(orientations[4]).toBe(orientations[0])
    }
  })
})
