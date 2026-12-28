import { test, expect, vi, afterAll } from 'vitest'
import { Blob, Buffer } from 'node:buffer'
import { webcrypto } from 'node:crypto'
import { CompressionStream, DecompressionStream } from 'node:stream/web'
import { createHash } from 'node:crypto'
import { packFile, unpackFile } from '../../src/saveEnvelope.js'
import { corpus } from '../experiments/saveCorpus.js'

for (const [key, value] of Object.entries({ Blob, crypto: webcrypto, CompressionStream, DecompressionStream })) vi.stubGlobal(key, value)
afterAll(() => vi.unstubAllGlobals())

async function verify(bytes) {
  const restored = await unpackFile(await packFile(new Blob([bytes])))
  expect(Buffer.from(await restored.arrayBuffer()).equals(bytes)).toBe(true)
}

test('[U99901] preserves mission envelopes and both forms of every scenario', async() => {
  for (const [, json, gzip] of corpus()) {
    await verify(json)
    if (gzip) await verify(gzip)
  }
  await verify(Buffer.from(' \r\n{"name":"雪🗺","value":-0.00,"extra":null}\n'))
})

test('[U99902] rejects unknown, truncated, oversized and corrupt envelopes', async() => {
  const packed = await packFile(new Blob(['example']))
  for (const length of [0, 9, packed.size - 1]) await expect(unpackFile(packed.slice(0, length))).rejects.toThrow()
  for (const index of [0, 4, 5, 12, packed.size - 1]) {
    const bytes = new Uint8Array(await packed.arrayBuffer())
    bytes[index] ^= 255
    await expect(unpackFile(new Blob([bytes]))).rejects.toThrow()
  }
  await expect(packFile(new Blob())).rejects.toThrow()
})

test('[U99903] enforces actual inflation length and gzip validity even with a matching digest', async() => {
  const packed = await packFile(new Blob(['example']))
  for (const [index, value] of [[8, 1], [8, 8], [9, 0]]) {
    const bytes = new Uint8Array(await packed.slice(0, -32).arrayBuffer())
    bytes[index] = value
    const digest = createHash('sha256').update(bytes).digest()
    await expect(unpackFile(new Blob([bytes, digest]))).rejects.toThrow()
  }
})
