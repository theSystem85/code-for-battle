import { delivery } from '../fixtures/ordinarySupplyQueue.js'
import { expect, it } from 'vitest'
import { travel } from '../fixtures/ordinarySupplyRoute.js'
it('[U99551] follows a neutral open water order without dodging', () => {
  for (const [x, y] of [
    [32, 20],
    [32, 26],
    [14, 38],
    [38, 38],
    [8, 8]
  ]) {
    const result = travel(x, y)
    expect(result.steps).toBeLessThan(4000)
    expect.soft(result).toMatchObject({ x, y, dodges: 0 })
  }
})
it('[U99552] parks, holds paid production, retries once and preserves rally', () => {
  expect(delivery()).toEqual({ spaced: true, held: true, released: true, rally: { x: 14, y: 25 } })
})

it('[U99553] replaces a manual route between tile centers without self-blocking', () => {
  expect(travel(6, 24, true)).toMatchObject({ x: 6, y: 24, dodges: 0 })
})
