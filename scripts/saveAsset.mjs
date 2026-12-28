import { readFileSync, writeFileSync } from 'node:fs'
import { Buffer } from 'node:buffer'
import { gzipSync } from 'node:zlib'
import { unpackBytes, wrapGzip } from '../src/saveEnvelope.js'

export function readAsset(path) {
  return Buffer.from(unpackBytes(readFileSync(path)))
}

export function writeAsset(path, save, raw = Buffer.from(JSON.stringify(save)), gzip = gzipSync(raw, { level: 9 })) {
  const packed = wrapGzip(gzip, raw.length)
  if (!raw.equals(unpackBytes(packed))) throw new Error('Save asset failed verification')
  writeFileSync(path, packed)
  if (!raw.equals(readAsset(path))) throw new Error('Asset readback failed')
  return packed.length
}
