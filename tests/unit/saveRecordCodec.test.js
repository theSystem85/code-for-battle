import { afterEach, describe, expect, it, vi } from 'vitest'
import { Blob } from 'node:buffer'
import { CompressionStream } from 'node:stream/web'
import { decodeStoredRecord, encodeIndexedDbRecord, encodeLegacyRecord, recordPayloadSize } from '../../src/storage/saveRecordCodec.js'
import { unpackBytes, decodeText } from '../../src/saveEnvelope.js'

const saveKey = 'rts_save_test'
const replayKey = 'rts_replay_test'
const raw = 'CFB2\n' + '{"unicode":"雪🗺","keep":[1,null,false],"whitespace":"  "}\n'.repeat(2000)

afterEach(() => vi.unstubAllGlobals())

describe('opaque save record compression', () => {
  it('[U99961] uses the portable CFBZ envelope with exact text and native compression', async() => {
    vi.stubGlobal('Blob', Blob)
    vi.stubGlobal('CompressionStream', CompressionStream)
    const encoded = await encodeIndexedDbRecord(saveKey, raw)
    expect(encoded).toBeInstanceOf(Uint8Array)
    expect(decodeText(unpackBytes(encoded))).toBe(raw)
    expect(recordPayloadSize(encoded)).toBeLessThan(recordPayloadSize(raw) / 10)
  })

  it('[U99962] compresses replays and reads legacy text without native streams', async() => {
    vi.stubGlobal('CompressionStream', undefined)
    const encoded = await encodeIndexedDbRecord(replayKey, raw)
    expect(encoded).toBeInstanceOf(Uint8Array)
    expect(decodeStoredRecord(replayKey, encoded)).toBe(raw)
    expect(decodeStoredRecord(saveKey, raw)).toBe(raw)
    const legacy = JSON.stringify({ label: 'Legacy', state: JSON.stringify({ nested: true }) })
    expect(decodeStoredRecord(saveKey, legacy)).toBe(legacy)
  })

  it('[U99963] stores base64 envelopes for localStorage with a synchronous lossless roundtrip', () => {
    const encoded = encodeLegacyRecord(saveKey, raw)
    expect(typeof encoded).toBe('string')
    expect(encoded).toMatch(/^CFBZ1:/)
    expect(decodeStoredRecord(saveKey, encoded)).toBe(raw)
    expect(recordPayloadSize(encoded)).toBeLessThan(recordPayloadSize(raw) / 10)
  })

  it('[U99964] leaves preferences, tiny data and invalid UTF16 records untouched', async() => {
    const malformed = 'x'.repeat(2000) + '\ud800'
    for (const [key, value] of [['unrelated', raw], ['rts_save_export_format', raw], [saveKey, 'tiny'], [saveKey, malformed]]) {
      expect(await encodeIndexedDbRecord(key, value)).toBe(value)
      expect(encodeLegacyRecord(key, value)).toBe(value)
    }
  })

  it('[U99965] rejects corrupt or unknown compressed records instead of treating them as text', async() => {
    vi.stubGlobal('CompressionStream', undefined)
    const encoded = await encodeIndexedDbRecord(saveKey, raw)
    encoded[20] ^= 0xff
    expect(() => decodeStoredRecord(saveKey, encoded)).toThrow('Corrupt envelope')
    expect(() => decodeStoredRecord(saveKey, 'CFBZ1:AAAA')).toThrow()
  })

  it('[U99966] falls back to local portable gzip when a native compression stream errors', async() => {
    vi.stubGlobal('CompressionStream', class { constructor() { throw new Error('Unavailable') } })
    const encoded = await encodeIndexedDbRecord(saveKey, raw)
    expect(encoded).toBeInstanceOf(Uint8Array)
    expect(decodeStoredRecord(saveKey, encoded)).toBe(raw)
  })
})
