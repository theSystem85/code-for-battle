import { webcrypto } from 'node:crypto'
import { Blob as NodeBlob } from 'node:buffer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodeCompactSave } from '../../src/saveFormat.js'
import { buildResumeWorldTransfer, createResumeWorldReceiver } from '../../src/network/resumeWorldTransfer.js'

function fixture(override = {}) {
  const mapTileState = [[{ type: 'land', ore: false }, { type: 'water', ore: false }], [{ type: 'land', ore: true, oreDensity: 2 }, { type: 'rock', cliffLevel: 1.5 }]]
  return encodeCompactSave({ label: 'Edited neutral terrain', time: 1234, state: { gameState: { mapTilesX: 2, mapTilesY: 2, simulationTime: 12345, mapTopologySheets: ['fixture'] }, mapTileState, riverRoute: [], privateNote: 'must-not-transfer', ...override } })
}
afterEach(() => vi.unstubAllGlobals())

describe('bounded authorized restored-world preparation', () => {
  it('[U09611] transfers the exact edited map and clock from a normal save, not regenerated seed terrain or private save fields', async() => {
    vi.stubGlobal('Blob', NodeBlob)
    const sender = await buildResumeWorldTransfer(fixture(), webcrypto)
    const receiver = await createResumeWorldReceiver(sender.world, sender.manifest, webcrypto)
    for (let i = 0; i < sender.manifest.chunks; i++) expect(receiver.accept(sender.getChunk(i))).toBe(true)
    expect(receiver.accept(sender.getChunk(0))).toBe(false)
    const world = await receiver.finish()
    expect(world.manifest.simulationTime).toBe(12345)
    expect(world.mapTileState[0][1].type).toBe('water')
    expect(world.mapTileState[1][0].oreDensity).toBe(2)
    expect(world.mapTileState[1][1].cliffLevel).toBe(1.5)
    expect(JSON.stringify(world)).not.toContain('must-not-transfer')
  })

  it('[U09612] fails closed for foreign world, incomplete or altered chunks and unsupported map dimensions', async() => {
    vi.stubGlobal('Blob', NodeBlob)
    const sender = await buildResumeWorldTransfer(fixture(), webcrypto)
    await expect(createResumeWorldReceiver('f'.repeat(64), sender.manifest, webcrypto)).rejects.toThrow('authorized world')
    const receiver = await createResumeWorldReceiver(sender.world, sender.manifest, webcrypto)
    await expect(receiver.finish()).rejects.toThrow('incomplete')
    expect(() => receiver.accept({ index: sender.manifest.chunks, data: '' })).toThrow('chunk')
    const chunk = sender.getChunk(0)
    receiver.accept(chunk)
    const altered = { ...chunk, data: `${chunk.data[0] === 'A' ? 'B' : 'A'}${chunk.data.slice(1)}` }
    expect(() => receiver.accept(altered)).toThrow('Conflicting')
    await expect(buildResumeWorldTransfer(fixture({ gameState: { mapTilesX: 10000, mapTilesY: 10000, simulationTime: 1 } }), webcrypto)).rejects.toThrow('exact map')
  })
})
