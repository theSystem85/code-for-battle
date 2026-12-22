import { describe, expect, it, vi } from 'vitest'
import { satellitePatches, startSatellitePreparation } from '../../src/rendering/prepared/satelliteMinimap.js'

const grid = Array.from({ length: 19 }, () => Array(13).fill({ type: 'land' }))
function fixture(workerSupported) {
  const callbacks = []
  const schedule = callback => {
    const item = { callback, cancelled: false }
    callbacks.push(item)
    return () => { item.cancelled = true }
  }
  const drawImage = vi.fn()
  const makeCanvas = () => ({ getContext: () => ({ drawImage }), width: 0, height: 0 })
  const worker = { postMessage: vi.fn(), terminate: vi.fn() }
  const publish = vi.fn(), renderPatch = vi.fn(), onError = vi.fn()
  const bitmap = { close: vi.fn() }
  const cancel = startSatellitePreparation({
    grid, width: 31, height: 47, schedule, makeCanvas, workerSupported,
    makeWorker: () => worker, bitmapFactory: async() => bitmap, publish, renderPatch, onError
  })
  const tick = async() => {
    const item = callbacks.shift()
    if (item && !item.cancelled) await item.callback()
  }
  return { callbacks, tick, drawImage, worker, publish, renderPatch, onError, bitmap, cancel }
}
describe('Satellite minimap background preparation', () => {
  it('[U09052] covers every output pixel exactly once with adjacent clipped patches and halo', () => {
    const area = new Uint8Array(31 * 47)
    for (const patch of satellitePatches(13, 19, 31, 47)) {
      expect(patch.startX).toBeGreaterThanOrEqual(0)
      expect(patch.endX).toBeLessThanOrEqual(13)
      expect(patch.startY).toBeGreaterThanOrEqual(0)
      expect(patch.endY).toBeLessThanOrEqual(19)
      for (let y = patch.top; y < patch.top + patch.height; y++) {
        for (let x = patch.left; x < patch.left + patch.width; x++) area[y * 31 + x]++
      }
    }
    expect([...area].every(n => n === 1)).toBe(true)
  })
  it('[U09053] returns immediately and renders one chunk per idle slice without a worker', async() => {
    const f = fixture(false)
    expect(f.renderPatch).not.toHaveBeenCalled()
    expect(f.publish).not.toHaveBeenCalled()
    await f.tick()
    await f.tick()
    expect(f.renderPatch).toHaveBeenCalledTimes(1)
    while (f.callbacks.length) await f.tick()
    expect(f.renderPatch).toHaveBeenCalledTimes(6)
    expect(f.publish).toHaveBeenCalledTimes(1)
  })
  it('[U09054] hands compact patches to worker and publishes only completed bitmap', async() => {
    const f = fixture(true)
    await f.tick()
    expect(f.worker.postMessage).toHaveBeenCalledWith({ type: 'start', width: 31, height: 47 }, [])
    for (let i = 0; i < 7; i++) {
      f.worker.onmessage({ data: { type: 'ready' } })
      await f.tick()
    }
    expect(f.publish).not.toHaveBeenCalled()
    const result = { close: vi.fn() }
    f.worker.onmessage({ data: { type: 'complete', bitmap: result } })
    expect(f.publish).toHaveBeenCalledWith(result)
    expect(f.worker.terminate).toHaveBeenCalled()
  })
  it('[U09055] cancels stale work and releases a late bitmap; failed worker falls back', async() => {
    const f = fixture(true)
    await f.tick()
    f.worker.onmessage({ data: { type: 'ready' } })
    await f.tick()
    f.cancel()
    f.worker.onmessage({ data: { type: 'complete', bitmap: f.bitmap } })
    expect(f.bitmap.close).toHaveBeenCalled()
    expect(f.publish).not.toHaveBeenCalled()
    const g = fixture(true)
    await g.tick()
    g.worker.onmessage({ data: { type: 'failed' } })
    while (g.callbacks.length) await g.tick()
    expect(g.publish).toHaveBeenCalledTimes(1)
  })
})
