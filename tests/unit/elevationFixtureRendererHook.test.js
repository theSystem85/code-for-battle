import { it, expect, vi } from 'vitest'
import '../setup.js'
import { surfaceAt, pitchSprite, drawTierRing, prepareRelief, drawRelief } from '../../src/rendering/landRelief.js'

it('[U11287] projects slope pitch along travel without changing a vehicle',() => {
  const grid = Array.from({ length:5 },() => Array.from({ length:5 },() => ({ landLevel:1 })))
  const ctx = { save:vi.fn(),translate:vi.fn(),transform:vi.fn() }
  const unit = Object.freeze({ x:0,y:64,direction:0 })
  expect(pitchSprite(ctx,grid,unit,16,80)).toBe(true)
  expect(ctx.transform.mock.calls[0][1]).toBeLessThan(0)
  expect(pitchSprite(ctx,grid,{ ...unit,x:128 },144,80)).toBe(true)
  expect(ctx.transform.mock.calls[1][1]).toBeGreaterThan(0)
  expect(pitchSprite(ctx,grid,{ ...unit,x:64 },80,80)).toBe(false)
  expect(pitchSprite(ctx,grid,{ ...unit,isAirUnit:true },16,80)).toBe(false)
  // The shared surface is exactly flat outside its support and level over a
  // uniform plateau, replacing the old per-tile mask domes.
  expect(surfaceAt(grid,7.5,2.5)).toBe(0)
  expect(surfaceAt(grid,2,2)).toBeCloseTo(1,10)
  expect(surfaceAt(grid,0.5,2.5)).toBeGreaterThan(surfaceAt(grid,-0.5,2.5))
})

it('[U11288] uses only supplied radii and culls offscreen tier boundaries',() => {
  const grid = Array.from({ length:9 },() => Array.from({ length:9 },(_,x) => ({ landLevel:x < 4 ? -1 : x > 4 ? 1 : 0 })))
  const colors = new Set()
  const ctx = { save:vi.fn(),restore:vi.fn(),beginPath:vi.fn(),arc:vi.fn(),stroke() {colors.add(this.strokeStyle)} }
  const unit = { x:128,y:128 }
  drawTierRing(ctx,grid,unit,144,144,64,300,300)
  expect(colors.size).toBe(3)
  expect(colors.has('#ff933e')).toBe(true)
  expect(ctx.arc.mock.calls.every(call => call[2] === 64)).toBe(true)
  ctx.arc.mockClear()
  drawTierRing(ctx,grid,unit,144,144,400,300,300)
  expect(ctx.arc).not.toHaveBeenCalled()
})

it('[U11289] draws prepared tiles at fractional offsets and skips outside the viewport',() => {
  const grid = [[{ landLevel:1 },{ landLevel:-1 }]]
  const ctx = { drawImage:vi.fn() }
  const mock = vi.spyOn(document,'createElement').mockReturnValue({ getContext:() => ({ createImageData:() => ({ data:[] }),putImageData:vi.fn() }) })
  try {
    prepareRelief(grid)
    drawRelief(ctx,grid,{ x:10.25,y:0.75 },1,0,2,1)
    expect(ctx.drawImage).toHaveBeenCalledExactlyOnceWith(expect.anything(),21.75,-0.75,32,32)
  } finally { mock.mockRestore() }
})
