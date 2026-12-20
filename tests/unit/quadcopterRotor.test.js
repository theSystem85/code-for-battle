import { describe, expect, it, vi } from 'vitest'
import { drawQuadcopterRotors, getQuadcopterRenderScale } from '../../src/rendering/quadcopterRotor.js'
import spriteManifest from '../../public/images/prepared/sprite-manifest.json' with { type: 'json' }

function context() {
  return Object.fromEntries(['save', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'restore'].map(key => [key, vi.fn()]))
}

describe('quadcopter rotor presentation', () => {
  it('[U07959] interpolates the small size change between ground and cruise', () => {
    expect(getQuadcopterRenderScale({ flightState: 'grounded', altitude: 0 })).toBe(0.9)
    expect(getQuadcopterRenderScale({ flightState: 'landing', altitude: 17.5 })).toBeCloseTo(0.95)
    expect(getQuadcopterRenderScale({ flightState: 'airborne', altitude: 35 })).toBe(1)
    expect(getQuadcopterRenderScale({ flightState: 'airborne', altitude: 35 }, 0.5)).toBeCloseTo(0.95)
    for (const type of ['scoutQuadcopter', 'supplyQuadcopter', 'strikeQuadcopter']) {
      const sprite = spriteManifest.entries.find(entry => entry.id === `aircraft:${type}:body`)
      expect(sprite).toMatchObject({ logicalWidth: 16, logicalHeight: 16 })
      expect(sprite.variants.map(({ backingWidth, backingHeight }) => [backingWidth, backingHeight])).toEqual([[16, 16], [32, 32], [48, 48]])
    }
  })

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
